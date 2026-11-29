from datetime import datetime, timezone
from uuid import UUID

from pydantic import BaseModel, ConfigDict, field_validator

from app.models.job import AttemptOutcome, JobKind, JobStage, JobStatus
from app.schemas.projects import Input, TimestampResponse
from app.schemas.repositories import checked_ref


class JobCreate(Input):
    """GitHub imports accept an optional ref override. ZIP imports require a staged upload."""

    upload_id: UUID | None = None
    requested_ref: str | None = None

    @field_validator("requested_ref")
    @classmethod
    def valid_ref(cls, value: str | None):
        return checked_ref(value)


def utc(value: datetime | None) -> datetime | None:
    return value.astimezone(timezone.utc) if value is not None else None


class AttemptResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    number: int
    outcome: AttemptOutcome
    error_code: str | None
    started_at: datetime
    finished_at: datetime | None

    @field_validator("started_at", "finished_at")
    @classmethod
    def as_utc(cls, value):
        return utc(value)


class JobResponse(TimestampResponse):
    id: UUID
    project_id: UUID
    repository_id: UUID
    requested_by: UUID
    retry_of_id: UUID | None
    kind: JobKind
    status: JobStatus
    stage: JobStage
    requested_ref: str | None
    upload_id: UUID | None
    attempt_count: int
    max_attempts: int
    available_at: datetime
    cancel_requested: bool
    error_code: str | None
    error_retryable: bool | None
    snapshot_id: UUID | None
    resolved_revision: str | None
    started_at: datetime | None
    finished_at: datetime | None

    @field_validator("available_at", "started_at", "finished_at")
    @classmethod
    def times_utc(cls, value):
        return utc(value)

    @classmethod
    def of(cls, job) -> "JobResponse":
        return cls.model_validate({**{key: getattr(job, key) for key in cls.model_fields if key != "cancel_requested"},
                                   "cancel_requested": job.cancel_requested_at is not None})


class JobDetail(JobResponse):
    attempts: list[AttemptResponse]
