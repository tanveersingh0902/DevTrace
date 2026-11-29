from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, field_validator, model_validator

from app.schemas.projects import Input
from app.schemas.repositories import checked_ref


class AnalysisCreate(Input):
    snapshot_id: UUID | None = None
    repository_source_id: UUID | None = None
    ref: str | None = None

    @field_validator("ref")
    @classmethod
    def valid_ref(cls, value):
        return checked_ref(value)

    @model_validator(mode="after")
    def require_source(self):
        if not (self.snapshot_id or self.repository_source_id):
            raise ValueError("Supply snapshot_id or repository_source_id.")
        return self


class RunResponse(BaseModel):
    id: UUID
    project_id: UUID
    repository_source_id: UUID
    snapshot_id: UUID
    content_digest: str
    source_revision: str | None
    analyzer_version: str
    configuration: dict[str, int | float]
    status: Literal["queued", "running", "completed", "failed", "cancelled"]
    counts: dict[str, int] | None
    diagnostic_summary: dict[str, int] | None
    error_code: str | None
    created_at: datetime
    started_at: datetime | None
    finished_at: datetime | None
