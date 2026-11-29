import hashlib
import json
from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.core.config import Settings
from app.core.errors import ApplicationError
from app.models import Job
from app.models.job import JobKind, JobStatus
from app.models.project import Role
from app.models.repository import RepositoryStatus, SourceType
from app.repositories import jobs as store
from app.repositories.audit_events import record_job_event
from app.schemas.jobs import AttemptResponse, JobCreate, JobDetail, JobResponse
from app.schemas.projects import Page
from app.services.repositories import Repositories
from app.source.uploads import read_upload

CANCELLABLE = (JobStatus.QUEUED, JobStatus.RUNNING)
RETRYABLE = (JobStatus.FAILED, JobStatus.CANCELLED)


def fingerprint(**fields) -> str:
    encoded = json.dumps({k: str(v) if v is not None else None for k, v in fields.items()},
                         sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(encoded.encode()).hexdigest()


def not_found():
    return ApplicationError(404, "job_not_found", "Job not found.")


def constraint(exc: IntegrityError) -> str | None:
    return getattr(getattr(exc.orig, "diag", None), "constraint_name", None)


class Jobs:
    def __init__(self, repositories: Repositories, settings: Settings):
        self.repositories = repositories
        self.projects = repositories.projects
        self.db = repositories.db
        self.settings = settings

    def event(self, event: str, job: Job):
        record_job_event(self.db, event, self.projects.actor_id, job.project_id, self.projects.request_id, job.id)

    def detail(self, job: Job) -> JobDetail:
        return JobDetail(**JobResponse.of(job).model_dump(),
                         attempts=[AttemptResponse.model_validate(a) for a in store.attempts(self.db, job.id)])

    def replay(self, key: str | None, request_hash: str) -> Job | None:
        if key is None:
            return None
        existing = self.db.scalar(select(Job).where(Job.requested_by == self.projects.actor_id,
                                                    Job.idempotency_key == key))
        if existing is None:
            return None
        if existing.request_hash != request_hash:
            raise ApplicationError(422, "idempotency_key_reused",
                                   "This idempotency key was already used for a different request.")
        return existing

    def enqueue(self, project_id: UUID, repository_id: UUID, *, upload_id: UUID | None,
                requested_ref: str | None, key: str | None, retry_of: Job | None = None):
        """Return (job, created). Runs under the project write lock; unique indexes are the backstop."""
        repository = self.repositories.lookup(project_id, repository_id)
        kind = JobKind.GITHUB_IMPORT if repository.source_type == SourceType.GITHUB else JobKind.ZIP_IMPORT
        if kind == JobKind.GITHUB_IMPORT:
            if upload_id is not None:
                raise ApplicationError(422, "invalid_job", "GitHub imports do not accept an upload.")
            requested_ref = requested_ref if requested_ref is not None else repository.requested_ref
        elif upload_id is None or requested_ref is not None:
            raise ApplicationError(422, "invalid_job", "ZIP imports require a staged upload and no reference.")
        request_hash = fingerprint(project=project_id, repository=repository_id, kind=kind, upload=upload_id,
                                   ref=requested_ref, retry_of=retry_of.id if retry_of else None)
        if (existing := self.replay(key, request_hash)) is not None:
            self.db.rollback()
            return existing, False
        if store.active_job(self.db, repository_id) is not None:
            raise ApplicationError(409, "import_in_progress", "An import is already queued or running.")
        if store.active_count(self.db, project_id) >= self.settings.job_max_active_per_project:
            raise ApplicationError(429, "job_limit", "Too many active imports in this project.")
        if kind == JobKind.ZIP_IMPORT:
            receipt = read_upload(self.settings, upload_id)
            if receipt is None or receipt.project_id != project_id or receipt.repository_id != repository_id:
                raise ApplicationError(409, "upload_unavailable", "The staged upload is unavailable. Upload again.")
        job = Job(project_id=project_id, repository_id=repository_id, requested_by=self.projects.actor_id,
                  kind=kind, requested_ref=requested_ref, upload_id=upload_id, idempotency_key=key,
                  request_hash=request_hash if key else None, max_attempts=self.settings.job_max_attempts,
                  retry_of_id=retry_of.id if retry_of else None)
        self.db.add(job)
        try:
            self.db.flush()
        except IntegrityError as exc:
            self.db.rollback()
            if constraint(exc) == "uq_jobs_active_repository":
                raise ApplicationError(409, "import_in_progress", "An import is already queued or running.") from None
            if constraint(exc) == "uq_jobs_idempotency" and (existing := self.replay(key, request_hash)):
                return existing, False
            raise
        repository.status = RepositoryStatus.PENDING
        self.event("job.retried" if retry_of else "job.submitted", job)
        self.db.flush()
        self.db.refresh(job)
        self.db.commit()
        return job, True

    def submit(self, project_id: UUID, repository_id: UUID, body: JobCreate, key: str | None):
        self.projects.require(project_id, Role.ADMIN, write=True)
        job, created = self.enqueue(project_id, repository_id, upload_id=body.upload_id,
                                    requested_ref=body.requested_ref, key=key)
        return self.detail(job), created

    def retry(self, project_id: UUID, job_id: UUID, key: str | None):
        self.projects.require(project_id, Role.ADMIN, write=True)
        previous = store.scoped_job(self.db, project_id, job_id)
        if previous is None:
            raise not_found()
        if previous.status not in RETRYABLE:
            raise ApplicationError(409, "job_not_retryable", "Only failed or cancelled imports can be retried.")
        if previous.kind == JobKind.STRUCTURAL:
            from app.services.analysis import submit
            job, created = submit(self, project_id, previous.repository_id, previous.input_snapshot_id, None, key, previous)
            return self.detail(job), created
        if previous.kind in (JobKind.DEPENDENCY_GRAPH, JobKind.EXECUTION_FLOW):
            from app.services.graph import submit_graph_job
            job, created = submit_graph_job(self, project_id, previous.source_run_id, key, previous=previous,
                                            flow=previous.kind == JobKind.EXECUTION_FLOW)
            return self.detail(job), created
        job, created = self.enqueue(project_id, previous.repository_id, upload_id=previous.upload_id,
                                    requested_ref=previous.requested_ref, key=key, retry_of=previous)
        return self.detail(job), created

    def cancel(self, project_id: UUID, job_id: UUID, *, analysis_only=False, graph_only=False, flow_only=False):
        """Queued jobs end immediately. Running jobs stop at the worker's next safe checkpoint."""
        member_role = analysis_only or graph_only or flow_only
        self.projects.require(project_id, Role.MEMBER if member_role else Role.ADMIN, write=True)
        job = store.scoped_job(self.db, project_id, job_id, lock=True)
        if job is None or (analysis_only and job.kind != JobKind.STRUCTURAL) or (
            graph_only and job.kind != JobKind.DEPENDENCY_GRAPH
        ) or (
            flow_only and job.kind != JobKind.EXECUTION_FLOW
        ):
            raise not_found()
        if job.status not in CANCELLABLE:
            raise ApplicationError(409, "job_finished", "This job has already finished.")
        now = datetime.now(timezone.utc)
        if job.status == JobStatus.QUEUED:
            repository = self.repositories.lookup(project_id, job.repository_id)
            job.status, job.finished_at, job.cancel_requested_at = JobStatus.CANCELLED, now, now
            job.error_code, job.error_retryable = "cancelled", False
            if job.kind in (JobKind.GITHUB_IMPORT, JobKind.ZIP_IMPORT):
                repository.status = store.settled_status(self.db, job.repository_id, job.id)
            self.event("job.cancelled", job)
        elif job.cancel_requested_at is None:
            job.cancel_requested_at = now
            self.event("job.cancel_requested", job)
        self.db.flush()
        self.db.refresh(job)
        result = self.detail(job)
        self.db.commit()
        return result, job.status == JobStatus.CANCELLED

    def get(self, project_id: UUID, job_id: UUID):
        self.projects.require(project_id)
        job = store.scoped_job(self.db, project_id, job_id)
        if job is None:
            raise not_found()
        return self.detail(job)

    def page(self, project_id: UUID, cursor: UUID | None, limit: int, *,
             repository_id: UUID | None = None, status: JobStatus | None = None):
        self.projects.require(project_id)
        if repository_id is not None:
            self.repositories.lookup(project_id, repository_id)
        rows = store.job_page(self.db, project_id, cursor, limit, repository_id=repository_id, status=status)
        return Page(items=[JobResponse.of(row) for row in rows[:limit]],
                    next_cursor=rows[limit - 1].id if len(rows) > limit else None)

