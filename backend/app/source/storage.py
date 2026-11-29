import hashlib
import json
import os
import shutil
from contextlib import contextmanager
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import UUID


class LocalStorage:
    def __init__(self, root: Path):
        self.root = root

    @contextmanager
    def staging(self):
        self.root.mkdir(parents=True, exist_ok=True, mode=0o700)
        with TemporaryDirectory(prefix=".stage-", dir=self.root) as directory:
            yield Path(directory)

    def publish(self, staging: Path, identifier: UUID) -> str:
        name = identifier.hex
        target = self.root / name
        # A UUID collision must fail before rename. The root is private to the service.
        if target.exists():
            raise FileExistsError("Storage identifier exists")
        os.rename(staging, target)
        return name

    def verified_files(self, identifier, digest, file_count, total_size, limits, checkpoint):
        """Stream manifest v1 entries, retaining only bounded file bodies."""
        from app.workers.errors import WorkerError

        root = self.root.resolve() / identifier.hex
        tree = root / "tree"

        def regular_path(path):
            if path.resolve() != path or not path.is_file():
                raise WorkerError("snapshot_integrity")
            return path

        if file_count > limits["max_files"]:
            raise WorkerError("analysis_file_limit")
        try:
            manifest_path = regular_path(root / "manifest.json")
            # A manifest path can contain 240 non-BMP characters, each escaped as 12 ASCII bytes.
            bound = 8192 + file_count * 3072
            if manifest_path.stat().st_size > bound:
                raise WorkerError("snapshot_integrity")
            with manifest_path.open("rb") as stream:
                payload = stream.read(min(bound, manifest_path.stat().st_size) + 1)
            if len(payload) > bound:
                raise WorkerError("snapshot_integrity")
            document = json.loads(payload)
            entries = document["files"]
            encoded = json.dumps({"version": 1, "files": entries}, sort_keys=True, separators=(",", ":")).encode()
            if (document["normalization_version"] != 1 or document["content_digest"] != digest
                    or hashlib.sha256(encoded).hexdigest() != digest or len(entries) != file_count
                    or sum(entry["size"] for entry in entries) != total_size):
                raise WorkerError("snapshot_integrity")
            for entry in entries:
                checkpoint()
                path = tree / entry["path"]
                if not path.resolve().is_relative_to(tree) or regular_path(path).stat().st_size != entry["size"]:
                    raise WorkerError("snapshot_integrity")
                checksum = hashlib.sha256()
                body = bytearray() if entry["size"] <= limits["file_bytes"] else None
                size = 0
                with path.open("rb") as stream:
                    while chunk := stream.read(65536):
                        checkpoint()
                        size += len(chunk)
                        if size > entry["size"]:
                            raise WorkerError("snapshot_integrity")
                        checksum.update(chunk)
                        if body is not None:
                            body.extend(chunk)
                if checksum.hexdigest() != entry["sha256"] or size != entry["size"]:
                    raise WorkerError("snapshot_integrity")
                yield entry, bytes(body) if body is not None else None
        except (FileNotFoundError, ValueError, KeyError, TypeError, RecursionError) as exc:
            raise WorkerError("snapshot_integrity") from exc

    def remove(self, identifier: UUID):
        target = self.root / identifier.hex
        if target.exists():
            shutil.rmtree(target)


def manifest(path: Path, value: dict):
    with path.open("x", encoding="utf-8") as output:
        json.dump(value, output, ensure_ascii=True, sort_keys=True, separators=(",", ":"))
        output.flush()
        os.fsync(output.fileno())
