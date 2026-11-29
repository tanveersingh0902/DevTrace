from datetime import datetime
from enum import StrEnum
from uuid import UUID, uuid4

from sqlalchemy import (BigInteger, Boolean, CheckConstraint, DateTime, ForeignKey, Index, Integer, String,
                        UniqueConstraint, func, text)
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base
from app.models.project import Timestamps


class JobKind(StrEnum):
    GITHUB_IMPORT = "GITHUB_IMPORT"
    ZIP_IMPORT = "ZIP_IMPORT"
    STRUCTURAL = "STRUCTURAL"
    EXECUTION_FLOW = "EXECUTION_FLOW"
    DEPENDENCY_GRAPH = "DEPENDENCY_GRAPH"


class JobStatus(StrEnum):
    QUEUED = "QUEUED"
    RUNNING = "RUNNING"
    SUCCEEDED = "SUCCEEDED"
    FAILED = "FAILED"
    CANCELLED = "CANCELLED"


class JobStage(StrEnum):
    QUEUED = "QUEUED"
    ACQUIRING = "ACQUIRING"
    EXTRACTING = "EXTRACTING"
    PUBLISHING = "PUBLISHING"
    COMPLETE = "COMPLETE"


class AttemptOutcome(StrEnum):
    RUNNING = "RUNNING"
    SUCCEEDED = "SUCCEEDED"
    FAILED = "FAILED"
    RETRY = "RETRY"
    CANCELLED = "CANCELLED"
    EXPIRED = "EXPIRED"


ACTIVE = (JobStatus.QUEUED, JobStatus.RUNNING)
TERMINAL = (JobStatus.SUCCEEDED, JobStatus.FAILED, JobStatus.CANCELLED)


class Job(Timestamps, Base):
    """Durable unit of background work. Workers may only write rows whose fence they hold."""

    __tablename__ = "jobs"
    __table_args__ = (
        CheckConstraint("kind IN ('GITHUB_IMPORT','ZIP_IMPORT','STRUCTURAL','DEPENDENCY_GRAPH','EXECUTION_FLOW')", name="ck_job_kind"),
        CheckConstraint("status IN ('QUEUED','RUNNING','SUCCEEDED','FAILED','CANCELLED')", name="ck_job_status"),
        CheckConstraint("stage IN ('QUEUED','ACQUIRING','EXTRACTING','PUBLISHING','COMPLETE')", name="ck_job_stage"),
        CheckConstraint("(kind = 'ZIP_IMPORT' AND upload_id IS NOT NULL AND requested_ref IS NULL)"
                        " OR (kind = 'GITHUB_IMPORT' AND upload_id IS NULL)"
                        " OR (kind = 'STRUCTURAL' AND upload_id IS NULL AND requested_ref IS NULL)"
                        " OR (kind IN ('DEPENDENCY_GRAPH','EXECUTION_FLOW') AND upload_id IS NULL AND requested_ref IS NULL)",
                        name="ck_job_source"),
        CheckConstraint("(kind = 'STRUCTURAL' AND input_snapshot_id IS NOT NULL AND source_run_id IS NULL)"
                        " OR (kind IN ('DEPENDENCY_GRAPH','EXECUTION_FLOW') AND input_snapshot_id IS NOT NULL AND source_run_id IS NOT NULL)"
                        " OR (kind IN ('GITHUB_IMPORT','ZIP_IMPORT') AND input_snapshot_id IS NULL AND source_run_id IS NULL)",
                        name="ck_job_input"),
        CheckConstraint("max_attempts BETWEEN 1 AND 10 AND attempt_count BETWEEN 0 AND max_attempts AND fence >= 0",
                        name="ck_job_attempts"),
        CheckConstraint("(status = 'RUNNING' AND lease_owner IS NOT NULL AND lease_expires_at IS NOT NULL)"
                        " OR (status <> 'RUNNING' AND lease_owner IS NULL AND lease_expires_at IS NULL)",
                        name="ck_job_lease"),
        CheckConstraint("(status IN ('SUCCEEDED','FAILED','CANCELLED')) = (finished_at IS NOT NULL)",
                        name="ck_job_finished"),
        CheckConstraint("idempotency_key IS NULL OR (idempotency_key ~ '^[A-Za-z0-9._:-]{1,128}$'"
                        " AND request_hash IS NOT NULL AND request_hash ~ '^[0-9a-f]{64}$')", name="ck_job_idempotency"),
        CheckConstraint("error_code IS NULL OR error_code ~ '^[a-z_]{1,64}$'", name="ck_job_error"),
        CheckConstraint("resolved_revision IS NULL OR resolved_revision ~ '^[0-9a-f]{40}$'", name="ck_job_revision"),
        Index("uq_jobs_active_repository", "repository_id", unique=True,
              postgresql_where=text("status IN ('QUEUED','RUNNING') AND kind IN ('GITHUB_IMPORT','ZIP_IMPORT')")),
        Index("uq_jobs_active_graph_run", "source_run_id", unique=True,
              postgresql_where=text("status IN ('QUEUED','RUNNING') AND kind = 'DEPENDENCY_GRAPH'")),
        Index("uq_jobs_succeeded_graph_run", "source_run_id", unique=True,
              postgresql_where=text("status = 'SUCCEEDED' AND kind = 'DEPENDENCY_GRAPH'")),
        Index("uq_jobs_active_flow_run", "source_run_id", unique=True,
              postgresql_where=text("status IN ('QUEUED','RUNNING') AND kind = 'EXECUTION_FLOW'")),
        Index("uq_jobs_succeeded_flow_run", "source_run_id", unique=True,
              postgresql_where=text("status = 'SUCCEEDED' AND kind = 'EXECUTION_FLOW'")),
        Index("uq_jobs_idempotency", "requested_by", "idempotency_key", unique=True,
              postgresql_where=text("idempotency_key IS NOT NULL")),
        Index("ix_jobs_claimable", "available_at", "created_at", postgresql_where=text("status = 'QUEUED'")),
        Index("ix_jobs_lease", "lease_expires_at", postgresql_where=text("status = 'RUNNING'")),
        Index("ix_jobs_project_created", "project_id", "created_at", "id"),
        Index("ix_jobs_repository_created", "repository_id", "created_at", "id"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    project_id: Mapped[UUID] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"))
    repository_id: Mapped[UUID] = mapped_column(ForeignKey("repository_sources.id", ondelete="CASCADE"))
    requested_by: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"))
    retry_of_id: Mapped[UUID | None] = mapped_column(ForeignKey("jobs.id", ondelete="SET NULL"))
    kind: Mapped[str] = mapped_column(String(24))
    status: Mapped[str] = mapped_column(String(16), server_default="QUEUED")
    stage: Mapped[str] = mapped_column(String(16), server_default="QUEUED")
    input_snapshot_id: Mapped[UUID | None] = mapped_column(ForeignKey("repository_snapshots.id", ondelete="CASCADE"))
    source_run_id: Mapped[UUID | None] = mapped_column(ForeignKey("jobs.id", ondelete="CASCADE"))
    requested_ref: Mapped[str | None] = mapped_column(String(255))
    upload_id: Mapped[UUID | None] = mapped_column()
    idempotency_key: Mapped[str | None] = mapped_column(String(128))
    request_hash: Mapped[str | None] = mapped_column(String(64))
    attempt_count: Mapped[int] = mapped_column(Integer, server_default="0")
    max_attempts: Mapped[int] = mapped_column(Integer)
    fence: Mapped[int] = mapped_column(BigInteger, server_default="0")
    available_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    lease_owner: Mapped[str | None] = mapped_column(String(128))
    lease_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    heartbeat_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    cancel_requested_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    error_code: Mapped[str | None] = mapped_column(String(64))
    error_retryable: Mapped[bool | None] = mapped_column(Boolean)
    snapshot_id: Mapped[UUID | None] = mapped_column(ForeignKey("repository_snapshots.id", ondelete="SET NULL"))
    resolved_revision: Mapped[str | None] = mapped_column(String(40))
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class JobAttempt(Base):
    __tablename__ = "job_attempts"
    __table_args__ = (
        CheckConstraint("outcome IN ('RUNNING','SUCCEEDED','FAILED','RETRY','CANCELLED','EXPIRED')",
                        name="ck_attempt_outcome"),
        CheckConstraint("(outcome = 'RUNNING') = (finished_at IS NULL)", name="ck_attempt_finished"),
        CheckConstraint("number >= 1 AND fence >= 1", name="ck_attempt_number"),
        CheckConstraint("error_code IS NULL OR error_code ~ '^[a-z_]{1,64}$'", name="ck_attempt_error"),
        UniqueConstraint("job_id", "number", name="uq_attempt_job_number"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    job_id: Mapped[UUID] = mapped_column(ForeignKey("jobs.id", ondelete="CASCADE"))
    number: Mapped[int] = mapped_column(Integer)
    fence: Mapped[int] = mapped_column(BigInteger)
    worker_id: Mapped[str] = mapped_column(String(128))
    outcome: Mapped[str] = mapped_column(String(16), server_default="RUNNING")
    error_code: Mapped[str | None] = mapped_column(String(64))
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
