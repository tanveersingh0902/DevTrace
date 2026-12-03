"""Scheduled backup (Phase 14): PostgreSQL dump plus snapshot storage, taken together, with retention.

    python scripts/backup.py --dest /var/backups/devtrace [--keep 14]

Reads PG_BACKUP_URL (a libpq postgresql:// URI with read access to every table, normally the owner role) and
SNAPSHOT_STORAGE_ROOT from the environment. pg_dump and pg_restore come from PATH or PG_BIN.

Each run writes <dest>/<UTC stamp>/devtrace.dump and a manifest.json with the dump's SHA-256 and table of
contents check. Snapshots are immutable and content-addressed, so <dest>/snapshots is one shared mirror that
only gains directories; the dump is taken first, so every snapshot it references is copied afterwards.
Runs older than the newest --keep are deleted. Exit status is non-zero on any failure, for the timer to alert on.
Restore and verification are in docs/OPERATIONS.md.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
from datetime import UTC, datetime
from pathlib import Path
from urllib.parse import parse_qsl, unquote, urlsplit


def tool(name: str) -> str:
    folder = os.environ.get("PG_BIN")
    found = str(Path(folder) / name) if folder else shutil.which(name)
    if not found:
        sys.exit(f"{name} not found: put it on PATH or set PG_BIN")
    return found


def libpq_env(url: str) -> dict[str, str]:
    parts = urlsplit(url)
    values = {"PGHOST": parts.hostname, "PGPORT": str(parts.port) if parts.port else None,
              "PGUSER": unquote(parts.username or "") or None, "PGPASSWORD": unquote(parts.password or "") or None,
              "PGDATABASE": unquote(parts.path.lstrip("/")) or None}
    for key, value in parse_qsl(parts.query):
        if key == "sslmode":
            values["PGSSLMODE"] = value
    return {key: value for key, value in values.items() if value}


def digest(path: Path) -> str:
    sha = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1 << 20), b""):
            sha.update(block)
    return sha.hexdigest()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--dest", type=Path, required=True)
    parser.add_argument("--keep", type=int, default=14)
    args = parser.parse_args()
    url = os.environ.get("PG_BACKUP_URL", "")
    storage = Path(os.environ.get("SNAPSHOT_STORAGE_ROOT", ""))
    if not url.startswith(("postgresql://", "postgres://")):
        sys.exit("PG_BACKUP_URL must be a libpq postgresql:// URI (not the SQLAlchemy +psycopg URL)")
    if not storage.is_dir():
        sys.exit("SNAPSHOT_STORAGE_ROOT must name the existing snapshot directory")
    if args.keep < 1:
        sys.exit("--keep must be at least 1")

    stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
    run = args.dest / stamp
    partial = args.dest / (stamp + ".partial")
    partial.mkdir(parents=True, mode=0o700)
    dump = partial / "devtrace.dump"
    # The URI goes through the environment, never the command line, so it does not appear in process listings.
    env = dict(os.environ, **libpq_env(url))
    subprocess.run([tool("pg_dump"), "--format=custom", "--file", str(dump)], env=env, check=True)
    toc = subprocess.run([tool("pg_restore"), "--list", str(dump)], capture_output=True, text=True, check=True).stdout
    tables = sum(1 for line in toc.splitlines() if " TABLE DATA " in line)

    mirror = args.dest / "snapshots"
    mirror.mkdir(exist_ok=True, mode=0o700)
    copied = 0
    for entry in sorted(storage.iterdir()):
        target = mirror / entry.name
        # Only finished snapshots (the layout reconcile checks). Pending uploads and .stage-* directories are
        # transient: an upload that has not been imported yet has to be uploaded again after a restore.
        if re.fullmatch(r"[0-9a-f]{32}", entry.name) and (entry / "manifest.json").is_file() and not target.exists():
            shutil.copytree(entry, mirror / (entry.name + ".partial"), dirs_exist_ok=True)
            (mirror / (entry.name + ".partial")).rename(target)  # a crash never leaves a half-copied snapshot
            copied += 1

    manifest = {"created_at": stamp, "dump": dump.name, "dump_sha256": digest(dump), "dump_bytes": dump.stat().st_size,
                "table_data_entries": tables,
                "snapshots_mirrored": sum(1 for p in mirror.iterdir() if re.fullmatch(r"[0-9a-f]{32}", p.name)),
                "snapshots_copied": copied}
    (partial / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    partial.rename(run)

    runs = sorted(p for p in args.dest.iterdir() if p.is_dir() and p.name[:8].isdigit() and not p.name.endswith(".partial"))
    for old in runs[:-args.keep]:
        shutil.rmtree(old)
    print(json.dumps(dict(manifest, path=str(run), pruned=len(runs[:-args.keep]))))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
