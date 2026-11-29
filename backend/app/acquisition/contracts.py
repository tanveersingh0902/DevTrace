from contextlib import AbstractAsyncContextManager, contextmanager
from dataclasses import dataclass
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Protocol

from app.models.repository import Repository
from app.schemas.repositories import RepositoryCreate


class AcquisitionError(Exception):
    """Only the stable code and retry classification cross the provider boundary."""

    def __init__(self, code: str):
        super().__init__(code)
        self.code = code
        self.retryable = code in {
            "rate_limited", "network_timeout", "network_unavailable", "upstream_unavailable",
            "incomplete_download", "temporary_storage_failure",
        }


@dataclass(frozen=True)
class Metadata:
    identity: str
    provider_id: int
    default_branch: str


@dataclass(frozen=True)
class Revision:
    kind: str
    reference: str
    commit_sha: str


@dataclass(frozen=True)
class Artifact:
    path: Path
    archive_sha256: str
    byte_count: int


@dataclass(frozen=True)
class Acquisition:
    artifact: Artifact
    metadata: Metadata | None = None
    revision: Revision | None = None


class SourceProvider(Protocol):
    def acquire(self, source: Repository | RepositoryCreate) -> AbstractAsyncContextManager[Acquisition]: ...


@contextmanager
def temporary_artifact(root: Path):
    try:
        root.mkdir(mode=0o700, parents=True, exist_ok=True)
        directory = TemporaryDirectory(prefix="artifact-", dir=root)
    except OSError:
        raise AcquisitionError("temporary_storage_failure") from None
    try:
        yield Path(directory.name) / "source.zip"
    finally:
        try:
            directory.cleanup()
        except OSError:
            raise AcquisitionError("temporary_storage_failure") from None
