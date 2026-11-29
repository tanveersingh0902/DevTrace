import re
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Header, Request, Response

from app.api.v1.projects import Limit
from app.api.v1.repositories import repository_service
from app.core.errors import ApplicationError
from app.models.job import JobStatus
from app.schemas.jobs import JobCreate, JobDetail, JobResponse
from app.schemas.projects import Page
from app.services.jobs import Jobs
from app.services.repositories import Repositories

router = APIRouter(prefix="/projects/{project_id}", tags=["jobs"])


def job_service(request: Request, repositories: Repositories = Depends(repository_service)) -> Jobs:
    return Jobs(repositories, request.app.state.settings)


def idempotency_key(key: str | None = Header(default=None, alias="Idempotency-Key")) -> str | None:
    if key is not None and not re.fullmatch(r"[A-Za-z0-9._:-]{1,128}", key):
        raise ApplicationError(422, "invalid_idempotency_key", "Idempotency-Key must be 1-128 safe characters.")
    return key


Service = Annotated[Jobs, Depends(job_service)]
Key = Annotated[str | None, Depends(idempotency_key)]


@router.post("/repositories/{repository_id}/jobs", status_code=201, response_model=JobDetail)
def submit(project_id: UUID, repository_id: UUID, body: JobCreate, service: Service, key: Key,
           response: Response) -> JobDetail:
    job, created = service.submit(project_id, repository_id, body, key)
    response.status_code = 201 if created else 200
    return job


@router.get("/repositories/{repository_id}/jobs")
def repository_jobs(project_id: UUID, repository_id: UUID, service: Service, cursor: UUID | None = None,
                    limit: Limit = 20, status: JobStatus | None = None) -> Page[JobResponse]:
    return service.page(project_id, cursor, limit, repository_id=repository_id, status=status)


@router.get("/jobs")
def project_jobs(project_id: UUID, service: Service, cursor: UUID | None = None, limit: Limit = 20,
                 status: JobStatus | None = None) -> Page[JobResponse]:
    return service.page(project_id, cursor, limit, status=status)


@router.get("/jobs/{job_id}")
def job(project_id: UUID, job_id: UUID, service: Service, response: Response) -> JobDetail:
    response.headers["Cache-Control"] = "no-store"
    return service.get(project_id, job_id)


@router.post("/jobs/{job_id}/cancel", status_code=202, response_model=JobDetail)
def cancel(project_id: UUID, job_id: UUID, service: Service, response: Response) -> JobDetail:
    job, finished = service.cancel(project_id, job_id)
    response.status_code = 200 if finished else 202
    return job


@router.post("/jobs/{job_id}/retry", status_code=201, response_model=JobDetail)
def retry(project_id: UUID, job_id: UUID, service: Service, key: Key, response: Response) -> JobDetail:
    job, created = service.retry(project_id, job_id, key)
    response.status_code = 201 if created else 200
    return job
