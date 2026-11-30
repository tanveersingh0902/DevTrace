import time
from collections import Counter

from sqlalchemy import insert, select

from app.analysis.engine import PROFILES, discover
from app.analysis.parser import parser_process
from app.core.bulk import copy_rows
from app.models import Job, RepositorySnapshot
from app.models.analysis import AnalysisFile, AnalysisRun, StructuralEntry
from app.models.project import Role
from app.source.storage import LocalStorage
from app.workers.errors import JobTimeout, WorkerError


# Every row carries every optional column: COPY takes its column list from the first row,
# so records with different key sets (symbols vs imports vs diagnostics) must be normalized.
OPTIONAL = dict.fromkeys(("name", "stable_id", "parent_id", "qualified_name", "original", "specifier"))
BATCH_ROWS = 5000


def process(projects, settings, claim, lease, finalizer):
    db = projects.db
    projects.require(claim.project_id, Role.MEMBER)
    run = db.get(AnalysisRun, claim.job_id)
    if run.version not in PROFILES:
        raise WorkerError("analyzer_unavailable")
    snapshot = db.scalar(select(RepositorySnapshot).join(Job, Job.input_snapshot_id == RepositorySnapshot.id)
                         .where(Job.id == claim.job_id, RepositorySnapshot.repository_id == claim.repository_id))
    if snapshot is None or snapshot.storage_ref != snapshot.id.hex:
        raise WorkerError("snapshot_integrity")
    source = snapshot.id, snapshot.content_digest, snapshot.file_count, snapshot.total_size
    limits, version = run.configuration.copy(), run.version
    db.rollback()
    deadline = time.monotonic() + limits["execution_seconds"]

    def checkpoint():
        lease.check()
        if time.monotonic() >= deadline:
            raise JobTimeout()

    counts = dict.fromkeys(("files", "modules", "symbols", "imports", "exports", "diagnostics"), 0)
    summary = Counter()
    remaining = limits["max_records"]
    lease.stage("EXTRACTING")
    storage = LocalStorage(settings.snapshot_storage_root)
    pending_files, pending_rows = [], []

    def flush():
        if pending_files:
            db.execute(insert(AnalysisFile), pending_files)
        if pending_rows:
            copy_rows(db, StructuralEntry, pending_rows)
        pending_files.clear()
        pending_rows.clear()

    with parser_process(limits, checkpoint) as parse:
        for entry, body in storage.verified_files(*source, limits, checkpoint):
            path = entry["path"]
            language, status = discover(path, body is not None, version)
            rows = []
            if status == "parsed":
                rows, status = parse(path, language, body, remaining)
            else:
                summary[status] += 1
            checkpoint()
            pending_files.append(entry | dict(run_id=claim.job_id, language=language, status=status))
            counts["files"] += 1
            for ordinal, row in enumerate(rows):
                counts[row["category"] + "s"] += 1
                if row["category"] == "diagnostic":
                    summary[row["kind"]] += 1
                pending_rows.append(OPTIONAL | row | dict(run_id=claim.job_id, path=path, ordinal=ordinal))
            remaining -= len(rows)
            if len(pending_rows) >= BATCH_ROWS:
                flush()
    flush()

    lease.stage("PUBLISHING")
    projects.require(claim.project_id, Role.MEMBER, write=True)
    checkpoint()
    finalizer(db, db.get(RepositorySnapshot, source[0]), True)
    run.counts, run.diagnostics = counts, dict(summary)
    db.commit()
