import re
from typing import Annotated
from uuid import UUID

from pydantic import StringConstraints, field_validator, model_validator

from app.models.repository import RepositoryStatus, SourceType
from app.schemas.projects import Description, Input, TimestampResponse

RepositoryName = Annotated[str, StringConstraints(strip_whitespace=True, pattern=r"^[A-Za-z0-9][A-Za-z0-9 ._-]{0,119}$")]
GITHUB_URL = re.compile(
    r"https://github\.com/([a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?)/([a-z0-9._-]{1,104})/?",
    re.ASCII | re.IGNORECASE,
)


def checked_ref(value: str | None) -> str | None:
    if value is None:
        return None
    if (not re.fullmatch(r"[A-Za-z0-9_][A-Za-z0-9._/-]{0,254}", value)
            or ".." in value or value.endswith(".")
            or any(not part or part.startswith(".") or part.endswith(".lock")
                   for part in value.split("/"))):
        raise ValueError("Invalid branch or revision.")
    return value


class RepositoryCreate(Input):
    name: RepositoryName
    description: Description | None = None
    source_type: SourceType
    source_url: str | None = None
    requested_ref: str | None = None

    @field_validator("source_url")
    @classmethod
    def canonical_url(cls, value: str | None):
        if value is None:
            return None
        match = GITHUB_URL.fullmatch(value)
        if not match:
            raise ValueError("Expected an HTTPS GitHub repository URL.")
        owner, repo = (part.lower() for part in match.groups())
        repo = repo.removesuffix(".git")
        if not repo or repo in {".", ".."} or repo.endswith(".git") or len(repo) > 100 or "--" in owner:
            raise ValueError("Invalid GitHub repository identifier.")
        return f"https://github.com/{owner}/{repo}"

    @field_validator("requested_ref")
    @classmethod
    def valid_ref(cls, value: str | None):
        return checked_ref(value)

    @model_validator(mode="after")
    def source_fields(self):
        if self.source_type == SourceType.GITHUB and self.source_url is None:
            raise ValueError("GitHub registrations require a repository URL.")
        if self.source_type == SourceType.ZIP_UPLOAD and (self.source_url or self.requested_ref):
            raise ValueError("ZIP registrations accept no URL or reference.")
        return self


class RepositoryUpdate(Input):
    name: RepositoryName | None = None
    description: Description | None = None

    @model_validator(mode="after")
    def require_changes(self):
        if not self.model_fields_set or ("name" in self.model_fields_set and self.name is None):
            raise ValueError("Supply a repository name or description.")
        return self


class RepositoryResponse(TimestampResponse):
    id: UUID
    project_id: UUID
    created_by: UUID
    name: str
    description: str | None
    source_type: SourceType
    source_url: str | None
    requested_ref: str | None
    status: RepositoryStatus
