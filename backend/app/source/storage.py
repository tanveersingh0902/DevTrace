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

    def remove(self, identifier: UUID):
        target = self.root / identifier.hex
        if target.exists():
            shutil.rmtree(target)


def manifest(path: Path, value: dict):
    with path.open("x", encoding="utf-8") as output:
        json.dump(value, output, ensure_ascii=True, sort_keys=True, separators=(",", ":"))
        output.flush()
        os.fsync(output.fileno())
