"""Reconcile private storage against committed metadata. Dry run unless --apply.

python -m app.workers.reconcile [--apply]
python -m app.workers.reconcile --verify   # after a restore: re-hash every snapshot, read-only

Only entries whose names this application creates are considered, links and junctions
are never followed or removed, and database rows are never modified.
"""

import argparse
import json
import os
import re
import shutil
import time
from dataclasses import asdict, dataclass
from pathlib import Path
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import Settings, get_settings
from app.models import Job, Repository, RepositorySnapshot
from app.models.job import ACTIVE, JobStatus
from app.source.uploads import read_upload, uploads_root

STORAGE_ID = re.compile(r"[0-9a-f]{32}")


@dataclass(frozen=True)
class Finding:
    category: str
    path: str
    action: str  # delete | report
    age_hours: float | None = None


def linked(path: Path) -> bool:
    return path.is_symlink() or bool(getattr(os.path, "isjunction", lambda _: False)(path))


def age_hours(path: Path, now: float) -> float:
    return max(0.0, (now - path.lstat().st_mtime) / 3600)


def entries(root: Path):
    if not root.is_dir() or linked(root):
        return []
    return sorted(root.iterdir())


def references(db: Session):
    stored = set(db.scalars(select(RepositorySnapshot.storage_ref)).all())
    uploads = set(db.scalars(select(Job.upload_id).where(Job.upload_id.is_not(None),
                                                         Job.status == JobStatus.SUCCEEDED)).all())
    active = set(db.scalars(select(Job.upload_id).where(Job.upload_id.is_not(None), Job.status.in_(ACTIVE))).all())
    repositories = set(db.scalars(select(Repository.id)).all())
    return stored, uploads, active, repositories


def plan(settings: Settings, db: Session, now: float | None = None) -> list[Finding]:
    now = time.time() if now is None else now
    grace = settings.storage_grace_hours
    retention = settings.upload_retention_hours
    stored, uploads, active, repositories = references(db)
    findings: list[Finding] = []
    root = settings.snapshot_storage_root

    def add(category, path: Path, action, age=None):
        findings.append(Finding(category, str(path), action, None if age is None else round(age, 2)))

    for path in entries(root):
        if path.name == "uploads":
            continue
        age = age_hours(path, now)
        if linked(path):
            add("linked_entry", path, "report")
        elif path.name.startswith(".stage-") and path.is_dir():
            if age >= grace:
                add("stale_staging", path, "delete", age)
        elif STORAGE_ID.fullmatch(path.name) and path.is_dir():
            if path.name not in stored and age >= grace:
                add("orphan_snapshot", path, "delete", age)
        else:
            add("unknown_entry", path, "report", age)
    for ref in sorted(stored):
        target = root / ref
        if not STORAGE_ID.fullmatch(ref) or not (target / "manifest.json").is_file():
            add("missing_snapshot", target, "report")

    for path in entries(uploads_root(settings)):
        age = age_hours(path, now)
        if linked(path):
            add("linked_entry", path, "report")
            continue
        if path.name.startswith(".stage-") and path.is_dir():
            if age >= grace:
                add("stale_staging", path, "delete", age)
            continue
        if not (STORAGE_ID.fullmatch(path.name) and path.is_dir()):
            add("unknown_entry", path, "report", age)
            continue
        upload_id = UUID(path.name)
        if upload_id in active:
            continue
        receipt = read_upload(settings, upload_id)
        if receipt is None or receipt.repository_id not in repositories:
            if age >= grace:
                add("orphan_upload", path, "delete", age)
        elif upload_id in uploads:
            if age >= grace:
                add("consumed_upload", path, "delete", age)
        elif age >= retention:
            add("expired_upload", path, "delete", age)

    for path in entries(settings.acquisition_temp_dir):
        age = age_hours(path, now)
        if path.name.startswith("artifact-") and path.is_dir() and not linked(path) and age >= grace:
            add("stale_artifact", path, "delete", age)
    return findings


def remove(path: Path) -> bool:
    if linked(path) or not path.is_dir():
        return False
    shutil.rmtree(path)
    return True


def reconcile(settings: Settings, sessions: sessionmaker[Session], *, apply: bool = False) -> dict:
    with sessions() as db:
        findings = plan(settings, db)
    deleted = 0
    if apply:
        with sessions() as db:
            # Re-read references so a snapshot or job committed since planning is never removed.
            stored, _, active, _ = references(db)
        for finding in findings:
            path = Path(finding.path)
            if finding.action != "delete":
                continue
            if finding.category == "orphan_snapshot" and path.name in stored:
                continue
            if finding.category.endswith("_upload") and UUID(path.name) in active:
                continue
            deleted += remove(path)
    return {"applied": apply, "deleted": deleted, "findings": [asdict(f) for f in findings]}


def verify(settings: Settings, sessions: sessionmaker[Session], limit: int | None = None) -> dict:
    """Re-hash every committed snapshot against its manifest digest. Never modifies anything."""
    from app.source.storage import LocalStorage
    from app.workers.errors import WorkerError

    with sessions() as db:
        query = select(RepositorySnapshot.id, RepositorySnapshot.storage_ref, RepositorySnapshot.content_digest,
                       RepositorySnapshot.file_count, RepositorySnapshot.total_size).order_by(RepositorySnapshot.id)
        snapshots = db.execute(query.limit(limit) if limit else query).all()
    storage = LocalStorage(settings.snapshot_storage_root)
    limits = {"max_files": max([row.file_count for row in snapshots] + [1]), "file_bytes": 0}
    failed, files = [], 0
    for row in snapshots:
        try:
            if row.storage_ref != row.id.hex:
                raise WorkerError("snapshot_integrity")
            files += sum(1 for _ in storage.verified_files(row.id, row.content_digest, row.file_count,
                                                             row.total_size, limits, lambda: None))
        except WorkerError as exc:
            failed.append({"snapshot_id": str(row.id), "code": exc.code})
    return {"verified": len(snapshots) - len(failed), "failed": failed, "files_hashed": files}


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(prog="python -m app.workers.reconcile")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--apply", action="store_true", help="Delete eligible entries. Default is a dry run.")
    mode.add_argument("--verify", action="store_true", help="Re-hash all snapshots (restore check). Read-only.")
    args = parser.parse_args(argv)
    from app.core.database import database
    try:
        if args.verify:
            result = verify(get_settings(), database.session_factory)
            print(json.dumps(result, indent=2))
            return 1 if result["failed"] else 0
        print(json.dumps(reconcile(get_settings(), database.session_factory, apply=args.apply), indent=2))
    finally:
        database.dispose()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
