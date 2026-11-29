from uuid import UUID

from fastapi import APIRouter, Response

from app.api.v1.jobs import Key, Service
from app.api.v1.projects import Limit
from app.models import Job
from app.schemas.analysis import AnalysisCreate, RunResponse
from app.schemas.projects import Page
from app.services import analysis

router = APIRouter(prefix="/projects/{project_id}/analysis-runs", tags=["analysis"])


@router.post("", status_code=202, response_model=RunResponse)
def submit(project_id: UUID, body: AnalysisCreate, key: Key, service: Service, response: Response):
    job, created = analysis.submit(service, project_id, body.repository_source_id, body.snapshot_id, body.ref, key)
    response.status_code = 202 if created else 200
    return analysis.describe(service, job)


@router.get("", response_model=Page[RunResponse])
def list_runs(project_id: UUID, service: Service, cursor: UUID | None = None, limit: Limit = 20,
              repository_source_id: UUID | None = None, snapshot_id: UUID | None = None):
    return analysis.page(service, project_id, cursor, limit, repository_id=repository_source_id,
                         snapshot_id=snapshot_id)


@router.get("/{run_id}", response_model=RunResponse)
def get_run(project_id: UUID, run_id: UUID, service: Service, response: Response):
    response.headers["Cache-Control"] = "no-store"
    return analysis.describe(service, analysis.scoped(service, project_id, run_id))


@router.post("/{run_id}/cancel", status_code=202, response_model=RunResponse)
def cancel(project_id: UUID, run_id: UUID, service: Service, response: Response):
    _, finished = service.cancel(project_id, run_id, analysis_only=True)
    response.status_code = 200 if finished else 202
    return analysis.describe(service, service.db.get(Job, run_id))
