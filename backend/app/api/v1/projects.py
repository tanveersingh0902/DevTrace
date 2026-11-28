from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, Response
from sqlalchemy.orm import Session

from app.api.auth_dependencies import current_user
from app.core.database import get_db
from app.models import User
from app.schemas.projects import (
    MemberCreate, MemberResponse, Page, ProjectCreate, ProjectResponse, ProjectUpdate, RoleChange, Transfer,
)
from app.services.projects import Projects

router = APIRouter(prefix="/projects", tags=["projects"])


def project_service(request: Request, user: User = Depends(current_user),
                    db: Session = Depends(get_db)) -> Projects:
    return Projects(db, user.id, request.state.request_id)


Service = Annotated[Projects, Depends(project_service)]
Limit = Annotated[int, Query(ge=1, le=100)]


@router.post("", status_code=201)
def create_project(body: ProjectCreate, service: Service) -> ProjectResponse:
    return service.create(body)


@router.get("")
def list_projects(service: Service, cursor: UUID | None = None, limit: Limit = 50) -> Page[ProjectResponse]:
    return service.list_projects(cursor, limit)


@router.get("/{project_id}")
def get_project(project_id: UUID, service: Service) -> ProjectResponse:
    return service.details(project_id)


@router.patch("/{project_id}")
def update_project(project_id: UUID, body: ProjectUpdate, service: Service) -> ProjectResponse:
    return service.update(project_id, body)


@router.delete("/{project_id}", status_code=204)
def delete_project(project_id: UUID, service: Service) -> Response:
    service.delete(project_id)
    return Response(status_code=204)


@router.get("/{project_id}/members")
def list_members(project_id: UUID, service: Service, cursor: UUID | None = None,
                 limit: Limit = 50) -> Page[MemberResponse]:
    return service.members(project_id, cursor, limit)


@router.post("/{project_id}/members", status_code=201)
def add_member(project_id: UUID, body: MemberCreate, service: Service) -> MemberResponse:
    return service.add(project_id, body.user_id, body.role)


@router.patch("/{project_id}/members/{user_id}")
def change_role(project_id: UUID, user_id: UUID, body: RoleChange, service: Service) -> MemberResponse:
    return service.change_role(project_id, user_id, body.role)


@router.delete("/{project_id}/members/{user_id}", status_code=204)
def remove_member(project_id: UUID, user_id: UUID, service: Service) -> Response:
    service.remove(project_id, user_id)
    return Response(status_code=204)


@router.post("/{project_id}/transfer-ownership")
def transfer_ownership(project_id: UUID, body: Transfer, service: Service) -> MemberResponse:
    return service.transfer(project_id, body.user_id)
