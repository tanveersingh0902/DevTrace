from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Response

from app.api.v1.projects import Limit, project_service
from app.schemas.projects import Page
from app.schemas.repositories import RepositoryCreate, RepositoryResponse, RepositoryUpdate
from app.services.projects import Projects
from app.services.repositories import Repositories

router = APIRouter(prefix="/projects/{project_id}/repositories", tags=["repositories"])


def repository_service(projects: Projects = Depends(project_service)) -> Repositories:
    return Repositories(projects)


Service = Annotated[Repositories, Depends(repository_service)]


@router.post("", status_code=201)
def register(project_id: UUID, body: RepositoryCreate, service: Service) -> RepositoryResponse:
    return service.create(project_id, body)


@router.get("")
def list_repositories(project_id: UUID, service: Service, cursor: UUID | None = None,
                      limit: Limit = 50) -> Page[RepositoryResponse]:
    return service.list(project_id, cursor, limit)


@router.get("/{repository_id}")
def details(project_id: UUID, repository_id: UUID, service: Service) -> RepositoryResponse:
    return service.details(project_id, repository_id)


@router.patch("/{repository_id}")
def update(project_id: UUID, repository_id: UUID, body: RepositoryUpdate, service: Service) -> RepositoryResponse:
    return service.update(project_id, repository_id, body)


@router.delete("/{repository_id}", status_code=204)
def remove(project_id: UUID, repository_id: UUID, service: Service) -> Response:
    service.delete(project_id, repository_id)
    return Response(status_code=204)
