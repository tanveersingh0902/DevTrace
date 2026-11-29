from uuid import uuid4

from sqlalchemy import or_, select, tuple_
from sqlalchemy.exc import IntegrityError

from app.analysis.engine import VERSION, configuration
from app.core.errors import ApplicationError
from app.models import Job, Repository, RepositorySnapshot
from app.models.analysis import AnalysisRun
from app.models.job import JobKind
from app.models.project import Role
from app.repositories.jobs import active_count
from app.schemas.jobs import utc
from app.services.jobs import constraint, fingerprint


def missing():
    return ApplicationError(404, "analysis_not_found", "Analysis run not found.")


def submit(service, project_id, repository_id, snapshot_id, ref, key, previous=None):
    service.projects.require(project_id, Role.MEMBER, write=True)
    if not key and previous is None:
        raise ApplicationError(422, "idempotency_key_required", "Supply an Idempotency-Key.")
    digest = fingerprint(kind=JobKind.STRUCTURAL, project=project_id, repository=repository_id,
                         snapshot=snapshot_id, ref=ref, previous=previous.id if previous else None)
    existing = service.replay(key, digest)
    if existing:
        return existing, False
    db = service.db
    query = select(RepositorySnapshot).join(Repository).where(Repository.project_id == project_id)
    if repository_id:
        query = query.where(Repository.id == repository_id)
    if snapshot_id:
        query = query.where(RepositorySnapshot.id == snapshot_id)
    if ref:
        imported = select(Job.snapshot_id).where(Job.project_id == project_id, Job.kind == JobKind.GITHUB_IMPORT,
                                                 Job.status == "SUCCEEDED", Job.requested_ref == ref)
        query = query.where(or_(RepositorySnapshot.source_revision == ref, RepositorySnapshot.id.in_(imported)))
    snapshot = db.scalar(query.order_by(RepositorySnapshot.created_at.desc(), RepositorySnapshot.id.desc()).limit(1))
    if snapshot is None:
        raise ApplicationError(404, "snapshot_not_found", "Snapshot not found.")
    if active_count(db, project_id) >= service.settings.job_max_active_per_project:
        raise ApplicationError(429, "job_limit", "Too many active jobs in this project.")
    job = Job(id=uuid4(), kind=JobKind.STRUCTURAL, project_id=project_id, requested_by=service.projects.actor_id,
              repository_id=snapshot.repository_id, input_snapshot_id=snapshot.id, request_hash=digest,
              idempotency_key=key, retry_of_id=previous.id if previous else None,
              max_attempts=service.settings.job_max_attempts)
    db.add(job)
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        if constraint(exc) == "uq_jobs_idempotency" and (existing := service.replay(key, digest)):
            return existing, False
        raise
    prior = db.get(AnalysisRun, previous.id) if previous else None
    db.add(AnalysisRun(id=job.id, version=prior.version if prior else VERSION,
                       configuration=prior.configuration if prior else configuration(service.settings)))
    service.event("job.retried" if previous else "job.submitted", job)
    db.commit()
    return job, True


def describe(service, job):
    run = service.db.get(AnalysisRun, job.id)
    snapshot = service.db.get(RepositorySnapshot, job.input_snapshot_id)
    return metadata(job, run, snapshot)


def metadata(job, run, snapshot):
    return dict(id=job.id, project_id=job.project_id, repository_source_id=job.repository_id,
                snapshot_id=snapshot.id, content_digest=snapshot.content_digest, source_revision=snapshot.source_revision,
                analyzer_version=run.version, configuration=run.configuration,
                status={"SUCCEEDED": "completed"}.get(job.status, job.status.lower()),
                counts=run.counts, diagnostic_summary=run.diagnostics, error_code=job.error_code,
                created_at=utc(job.created_at), started_at=utc(job.started_at), finished_at=utc(job.finished_at))


def scoped(service, project_id, run_id):
    service.projects.require(project_id)
    job = service.db.scalar(select(Job).where(Job.id == run_id, Job.project_id == project_id,
                                               Job.kind == JobKind.STRUCTURAL))
    if job is None:
        raise missing()
    return job


def page(service, project_id, cursor, limit, repository_id=None, snapshot_id=None):
    service.projects.require(project_id)
    query = (select(Job, AnalysisRun, RepositorySnapshot).join(AnalysisRun, AnalysisRun.id == Job.id)
             .join(RepositorySnapshot, RepositorySnapshot.id == Job.input_snapshot_id)
             .where(Job.project_id == project_id, Job.kind == JobKind.STRUCTURAL))
    # Optional filters only narrow the project-scoped query, so other projects stay concealed.
    if repository_id:
        query = query.where(Job.repository_id == repository_id)
    if snapshot_id:
        query = query.where(Job.input_snapshot_id == snapshot_id)
    if cursor:
        anchor = scoped(service, project_id, cursor)
        query = query.where(tuple_(Job.created_at, Job.id) < tuple_(anchor.created_at, anchor.id))
    rows = service.db.execute(query.order_by(Job.created_at.desc(), Job.id.desc()).limit(limit + 1)).all()
    return dict(items=[metadata(*row) for row in rows[:limit]],
                next_cursor=rows[limit - 1][0].id if len(rows) > limit else None)
