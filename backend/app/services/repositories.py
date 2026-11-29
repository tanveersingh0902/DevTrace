from uuid import UUID

from sqlalchemy.exc import IntegrityError

from app.core.errors import ApplicationError
from app.models.project import Role
from app.models.repository import Repository
from app.repositories.audit_events import record_repository_event
from app.repositories.repositories import repository_page, scoped_repository
from app.schemas.projects import Page
from app.schemas.repositories import RepositoryCreate, RepositoryResponse, RepositoryUpdate
from app.services.projects import Projects


class Repositories:
    def __init__(self, projects: Projects):
        self.projects = projects
        self.db = projects.db

    def lookup(self, project_id: UUID, repository_id: UUID):
        row = scoped_repository(self.db, project_id, repository_id)
        if row is None:
            raise ApplicationError(404, "repository_not_found", "Repository not found.")
        return row

    def save(self, row: Repository, event: str):
        try:
            self.db.flush()
            result = RepositoryResponse.model_validate(row)
            record_repository_event(self.db, event, self.projects.actor_id, row.project_id,
                                    self.projects.request_id, row.id)
            self.db.commit()
            return result
        except IntegrityError as exc:
            self.db.rollback()
            if getattr(getattr(exc.orig, "diag", None), "constraint_name", None) == "uq_repository_project_name":
                raise ApplicationError(409, "repository_exists", "Repository name already in use.") from None
            raise

    def create(self, project_id: UUID, body: RepositoryCreate):
        self.projects.require(project_id, Role.ADMIN, write=True)
        row = Repository(project_id=project_id, created_by=self.projects.actor_id, **body.model_dump())
        self.db.add(row)
        return self.save(row, "repository.created")

    def list(self, project_id: UUID, cursor: UUID | None, limit: int):
        self.projects.require(project_id)
        rows = repository_page(self.db, project_id, cursor, limit)
        return Page(items=[RepositoryResponse.model_validate(row) for row in rows[:limit]],
                    next_cursor=rows[limit - 1].id if len(rows) > limit else None)

    def details(self, project_id: UUID, repository_id: UUID):
        self.projects.require(project_id)
        return self.lookup(project_id, repository_id)

    def update(self, project_id: UUID, repository_id: UUID, body: RepositoryUpdate):
        self.projects.require(project_id, Role.ADMIN, write=True)
        row = self.lookup(project_id, repository_id)
        for field, value in body.model_dump(exclude_unset=True).items():
            setattr(row, field, value)
        return self.save(row, "repository.updated")

    def delete(self, project_id: UUID, repository_id: UUID):
        self.projects.require(project_id, Role.ADMIN, write=True)
        self.db.delete(self.lookup(project_id, repository_id))
        record_repository_event(self.db, "repository.deleted", self.projects.actor_id, project_id,
                                self.projects.request_id, repository_id)
        self.db.commit()
