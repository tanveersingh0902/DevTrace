"""Fenced job state transitions. Every write after a claim matches (id, fence, RUNNING)."""

import random
from dataclasses import dataclass
from datetime import timedelta
from uuid import UUID

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import Settings
from app.models import Job, JobAttempt, Repository, RepositorySnapshot
from app.models.job import AttemptOutcome, JobKind, JobStage, JobStatus
from app.models.repository import RepositoryStatus
from app.repositories.audit_events import record_job_event
from app.repositories.jobs import settled_status
from app.workers.errors import JobCancelled, LeaseLost


@dataclass(frozen=True)
class Claim:
    job_id: UUID
    fence: int
    attempt: int
    kind: str
    project_id: UUID
    repository_id: UUID
    requested_by: UUID
    upload_id: UUID | None
    requested_ref: str | None
    source_run_id: UUID | None = None


class JobStore:
    def __init__(self, sessions: sessionmaker[Session], settings: Settings, worker_id: str):
        self.sessions = sessions
        self.settings = settings
        self.worker_id = worker_id

    def lease_until(self):
        return func.now() + timedelta(seconds=self.settings.job_lease_seconds)

    def backoff(self, attempt: int) -> timedelta:
        base = self.settings.job_retry_base_seconds * 2 ** max(0, attempt - 1)
        return timedelta(seconds=min(self.settings.job_retry_max_seconds, base) * (0.5 + random.random() / 2))

    def event(self, db: Session, name: str, job: Job):
        record_job_event(db, name, None, job.project_id, "worker:" + self.worker_id[:120], job.id)

    def set_repository(self, db: Session, job: Job, status: RepositoryStatus):
        if job.kind in (JobKind.GITHUB_IMPORT, JobKind.ZIP_IMPORT):
            db.execute(update(Repository).where(Repository.id == job.repository_id).values(status=status))

    def close_attempt(self, db: Session, job: Job, outcome: AttemptOutcome, code: str | None = None):
        db.execute(update(JobAttempt).where(
            JobAttempt.job_id == job.id, JobAttempt.number == job.attempt_count,
            JobAttempt.outcome == AttemptOutcome.RUNNING,
        ).values(outcome=outcome, error_code=code, finished_at=func.now()))

    @staticmethod
    def release(job: Job):
        job.lease_owner = None
        job.lease_expires_at = None

    def end(self, db: Session, job: Job, status: JobStatus, code: str | None, retryable: bool | None):
        self.release(job)
        job.status, job.finished_at = status, func.now()
        job.error_code, job.error_retryable = code, retryable

    def cancelled(self, db: Session, job: Job, outcome: AttemptOutcome = AttemptOutcome.CANCELLED,
                  code: str | None = None):
        self.close_attempt(db, job, outcome, code)
        self.end(db, job, JobStatus.CANCELLED, "cancelled", False)
        self.set_repository(db, job, settled_status(db, job.repository_id, job.id))
        self.event(db, "job.cancelled", job)

    def failed_or_retry(self, db: Session, job: Job, code: str, retryable: bool,
                        outcome: AttemptOutcome | None = None, delay: bool = True) -> str:
        if retryable and job.attempt_count < job.max_attempts:
            self.close_attempt(db, job, outcome or AttemptOutcome.RETRY, code)
            self.release(job)
            job.status, job.stage = JobStatus.QUEUED, JobStage.QUEUED
            job.available_at = func.now() + (self.backoff(job.attempt_count) if delay else timedelta())
            job.error_code, job.error_retryable = code, True
            self.set_repository(db, job, RepositoryStatus.PENDING)
            self.event(db, "job.retry_scheduled", job)
            return "RETRY"
        self.close_attempt(db, job, outcome or AttemptOutcome.FAILED, code)
        self.end(db, job, JobStatus.FAILED, code, retryable)
        self.set_repository(db, job, RepositoryStatus.FAILED)
        self.event(db, "job.failed", job)
        return "FAILED"

    def recover_expired(self, limit: int = 20) -> int:
        """Reclaim leases a crashed or partitioned worker stopped renewing."""
        with self.sessions() as db, db.begin():
            rows = db.scalars(select(Job).where(
                Job.status == JobStatus.RUNNING, Job.lease_expires_at < func.now(),
            ).order_by(Job.lease_expires_at).limit(limit).with_for_update(skip_locked=True)).all()
            for job in rows:
                job.fence += 1  # Any write by the previous holder now fails its fence check.
                self.event(db, "job.lease_expired", job)
                if job.cancel_requested_at is not None:
                    self.cancelled(db, job, AttemptOutcome.EXPIRED, "lease_expired")
                else:
                    # A lost worker is not evidence against the job: requeue without backoff.
                    # Attempts stay bounded, so a job that crashes every worker still ends.
                    self.failed_or_retry(db, job, "lease_expired", True, AttemptOutcome.EXPIRED, delay=False)
            return len(rows)

    def claim(self) -> Claim | None:
        with self.sessions() as db, db.begin():
            job = db.scalar(select(Job).where(
                Job.status == JobStatus.QUEUED, Job.available_at <= func.now(),
            ).order_by(Job.available_at, Job.created_at).limit(1).with_for_update(skip_locked=True))
            if job is None:
                return None
            job.status, job.stage = JobStatus.RUNNING, JobStage.QUEUED
            job.attempt_count += 1
            job.fence += 1
            job.lease_owner = self.worker_id
            job.lease_expires_at = self.lease_until()
            job.heartbeat_at = func.now()
            if job.started_at is None:
                job.started_at = func.now()
            db.add(JobAttempt(job_id=job.id, number=job.attempt_count, fence=job.fence, worker_id=self.worker_id))
            self.set_repository(db, job, RepositoryStatus.FETCHING)
            self.event(db, "job.started", job)
            return Claim(job.id, job.fence, job.attempt_count, job.kind, job.project_id, job.repository_id,
                         job.requested_by, job.upload_id, job.requested_ref, job.source_run_id)

    def renew(self, claim: Claim, stage: str | None = None) -> bool | None:
        """Extend the lease. Returns whether cancellation was requested, or None if the lease is lost."""
        values = {"lease_expires_at": self.lease_until(), "heartbeat_at": func.now()}
        if stage is not None:
            values["stage"] = stage
        with self.sessions() as db, db.begin():
            row = db.execute(update(Job).where(
                Job.id == claim.job_id, Job.fence == claim.fence, Job.status == JobStatus.RUNNING,
                Job.lease_expires_at > func.clock_timestamp(),
            ).values(**values).returning(Job.cancel_requested_at)).first()
        return None if row is None else row[0] is not None

    def held(self, db: Session, claim: Claim) -> Job | None:
        return db.scalar(select(Job).where(Job.id == claim.job_id, Job.fence == claim.fence,
                                           Job.status == JobStatus.RUNNING,
                                           Job.lease_expires_at > func.clock_timestamp()).with_for_update())

    def finalizer(self, claim: Claim):
        """Mark success in the same transaction that publishes or reuses the snapshot."""
        def apply(db: Session, snapshot: RepositorySnapshot, created: bool):
            job = self.held(db, claim)
            if job is None:
                raise LeaseLost()
            if job.cancel_requested_at is not None:
                raise JobCancelled()
            self.close_attempt(db, job, AttemptOutcome.SUCCEEDED)
            self.end(db, job, JobStatus.SUCCEEDED, None, None)
            job.stage, job.snapshot_id, job.resolved_revision = JobStage.COMPLETE, snapshot.id, snapshot.source_revision
            self.set_repository(db, job, RepositoryStatus.READY)
            self.event(db, "job.succeeded" if created else "job.succeeded_existing", job)
        return apply

    def fail(self, claim: Claim, code: str, retryable: bool) -> str | None:
        with self.sessions() as db, db.begin():
            job = self.held(db, claim)
            if job is None:
                return None
            if job.cancel_requested_at is not None:
                self.cancelled(db, job)
                return "CANCELLED"
            return self.failed_or_retry(db, job, code, retryable)

    def cancel(self, claim: Claim) -> str | None:
        with self.sessions() as db, db.begin():
            job = self.held(db, claim)
            if job is None:
                return None
            self.cancelled(db, job)
            return "CANCELLED"
