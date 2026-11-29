from uuid import UUID

from sqlalchemy import func, select, tuple_
from sqlalchemy.orm import Session

from app.models import Job, JobAttempt, RepositorySnapshot
from app.models.job import ACTIVE, JobKind, JobStatus
from app.models.repository import RepositoryStatus

IMPORT_KINDS = (JobKind.GITHUB_IMPORT, JobKind.ZIP_IMPORT)


def job_page(db: Session, project_id: UUID, cursor: UUID | None, limit: int, *,
             repository_id: UUID | None = None, status: str | None = None):
    """Newest first. The cursor is the last job ID of the previous page within the same project."""
    query = select(Job).where(Job.project_id == project_id)
    if repository_id is not None:
        query = query.where(Job.repository_id == repository_id, Job.kind.in_(IMPORT_KINDS))
    if status is not None:
        query = query.where(Job.status == status)
    if cursor is not None:
        anchor = db.execute(select(Job.created_at, Job.id).where(
            Job.id == cursor, Job.project_id == project_id)).first()
        if anchor is None:
            return []
        query = query.where(tuple_(Job.created_at, Job.id) < tuple_(anchor.created_at, anchor.id))
    return db.scalars(query.order_by(Job.created_at.desc(), Job.id.desc()).limit(limit + 1)).all()


def scoped_job(db: Session, project_id: UUID, job_id: UUID, *, lock: bool = False) -> Job | None:
    query = select(Job).where(Job.project_id == project_id, Job.id == job_id)
    return db.scalar(query.with_for_update() if lock else query)


def attempts(db: Session, job_id: UUID):
    return db.scalars(select(JobAttempt).where(JobAttempt.job_id == job_id).order_by(JobAttempt.number)).all()


def active_job(db: Session, repository_id: UUID) -> Job | None:
    return db.scalar(select(Job).where(Job.repository_id == repository_id, Job.kind.in_(IMPORT_KINDS), Job.status.in_(ACTIVE)))


def active_count(db: Session, project_id: UUID) -> int:
    return db.scalar(select(func.count()).select_from(Job).where(Job.project_id == project_id,
                                                                  Job.status.in_(ACTIVE)))


def settled_status(db: Session, repository_id: UUID, exclude: UUID) -> RepositoryStatus:
    """Lifecycle after a job ends without its own outcome: the latest decided import wins."""
    latest = db.scalar(select(Job.status).where(
        Job.repository_id == repository_id, Job.id != exclude, Job.kind.in_(IMPORT_KINDS),
        Job.status.in_((JobStatus.SUCCEEDED, JobStatus.FAILED)),
    ).order_by(Job.finished_at.desc()).limit(1))
    if latest == JobStatus.SUCCEEDED:
        return RepositoryStatus.READY
    if latest == JobStatus.FAILED:
        return RepositoryStatus.FAILED
    has_snapshot = db.scalar(select(RepositorySnapshot.id).where(
        RepositorySnapshot.repository_id == repository_id).limit(1))
    return RepositoryStatus.READY if has_snapshot else RepositoryStatus.REGISTERED
