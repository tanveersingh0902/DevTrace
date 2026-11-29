"""Staged ZIP receipts: uploads/<upload UUID hex>/{source.zip,upload.json} under the storage root."""

import json
import re
import shutil
from dataclasses import dataclass
from pathlib import Path
from uuid import UUID

from app.core.config import Settings

HEX = re.compile(r"[0-9a-f]{64}")


@dataclass(frozen=True)
class StagedUpload:
    id: UUID
    project_id: UUID
    repository_id: UUID
    actor_id: UUID
    archive_sha256: str
    byte_count: int
    path: Path


def uploads_root(settings: Settings) -> Path:
    return settings.snapshot_storage_root / "uploads"


def read_upload(settings: Settings, upload_id: UUID) -> StagedUpload | None:
    """Return a well-formed receipt or None. Never follows links out of the private root."""
    directory = uploads_root(settings) / upload_id.hex
    source = directory / "source.zip"
    try:
        if directory.is_symlink() or not directory.is_dir() or source.is_symlink() or not source.is_file():
            return None
        with (directory / "upload.json").open(encoding="utf-8") as handle:
            data = json.loads(handle.read(65536))
        receipt = StagedUpload(
            id=UUID(data["id"]), project_id=UUID(data["project_id"]), repository_id=UUID(data["repository_id"]),
            actor_id=UUID(data["actor_id"]), archive_sha256=str(data["archive_sha256"]),
            byte_count=int(data["byte_count"]), path=source,
        )
    except (OSError, ValueError, KeyError, TypeError):
        return None
    if receipt.id != upload_id or not HEX.fullmatch(receipt.archive_sha256) or receipt.byte_count < 0:
        return None
    return receipt


def remove_upload(settings: Settings, upload_id: UUID) -> None:
    directory = uploads_root(settings) / upload_id.hex
    if directory.is_dir() and not directory.is_symlink():
        shutil.rmtree(directory, ignore_errors=True)
