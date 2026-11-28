from dataclasses import dataclass
from uuid import UUID

from sqlalchemy.orm import Session

from app.core.errors import ApplicationError
from app.models import Membership, Project, User
from app.models.project import Role
from app.repositories.audit_events import record_project_event
from app.repositories.projects import lock_visible_project, member_page, project_page
from app.schemas.projects import MemberResponse, Page, ProjectCreate, ProjectResponse, ProjectUpdate


RANK = {Role.VIEWER: 0, Role.MEMBER: 1, Role.ADMIN: 2, Role.OWNER: 3}


def can_manage_role(actor: Role, target: Role) -> bool:
    return (actor == Role.OWNER and target != Role.OWNER
            or actor == Role.ADMIN and target in (Role.MEMBER, Role.VIEWER))


def project_view(project: Project, role: Role) -> ProjectResponse:
    return ProjectResponse(id=project.id, name=project.name, description=project.description,
                           role=role, created_at=project.created_at, updated_at=project.updated_at)


@dataclass
class Projects:
    db: Session
    actor_id: UUID
    request_id: str

    def event(self, event: str, project_id: UUID, member_id: UUID | None = None):
        record_project_event(self.db, event, self.actor_id, project_id, self.request_id, member_id)

    def deny(self, project_id: UUID, *, conceal: bool = False):
        # Discard any pending work before persisting the security event independently.
        self.db.rollback()
        self.event("project.access_denied", project_id)
        self.db.commit()
        if conceal:
            raise ApplicationError(404, "project_not_found", "Project not found.")
        raise ApplicationError(403, "project_forbidden", "Insufficient project permissions.")

    def require(self, project_id: UUID, minimum: Role = Role.VIEWER, *, write: bool = False):
        # Lock only accessible projects. Re-read the membership after acquiring the
        # lock since an earlier writer could have changed it while we waited.
        project = lock_visible_project(self.db, project_id, self.actor_id, write=write)
        if project is None:
            self.deny(project_id, conceal=True)
        member = self.db.get(Membership, (project_id, self.actor_id), populate_existing=True)
        if member is None:
            self.deny(project_id, conceal=True)
        if RANK[member.role] < RANK[minimum]:
            self.deny(project_id)
        return project, member

    def check_target_role(self, project_id: UUID, actor: Role, target: Role):
        if not can_manage_role(actor, target):
            self.deny(project_id)

    def target(self, project_id: UUID, user_id: UUID) -> Membership:
        member = self.db.get(Membership, (project_id, user_id))
        if member is None:
            raise ApplicationError(404, "membership_not_found", "Project membership not found.")
        return member

    def create(self, data: ProjectCreate):
        project = Project(name=data.name, description=data.description)
        self.db.add(project)
        self.db.flush()
        self.db.add(Membership(project_id=project.id, user_id=self.actor_id, role=Role.OWNER))
        self.event("project.created", project.id)
        self.event("membership.created", project.id, self.actor_id)
        self.db.commit()
        return project_view(project, Role.OWNER)

    def list_projects(self, cursor: UUID | None, limit: int):
        rows = project_page(self.db, self.actor_id, cursor, limit)
        return Page(items=[project_view(project, role) for project, role in rows[:limit]],
                    next_cursor=rows[limit - 1][0].id if len(rows) > limit else None)

    def details(self, project_id: UUID):
        project, member = self.require(project_id)
        return project_view(project, member.role)

    def update(self, project_id: UUID, data: ProjectUpdate):
        project, member = self.require(project_id, Role.ADMIN, write=True)
        if "name" in data.model_fields_set:
            project.name = data.name
        if "description" in data.model_fields_set:
            project.description = data.description
        self.event("project.updated", project_id)
        self.db.flush()
        result = project_view(project, member.role)
        self.db.commit()
        return result

    def delete(self, project_id: UUID):
        project, _ = self.require(project_id, Role.OWNER, write=True)
        self.db.delete(project)
        self.event("project.deleted", project_id)
        self.db.commit()

    def members(self, project_id: UUID, cursor: UUID | None, limit: int):
        self.require(project_id)
        rows = member_page(self.db, project_id, cursor, limit)
        return Page(items=[MemberResponse.model_validate(m) for m in rows[:limit]],
                    next_cursor=rows[limit - 1].user_id if len(rows) > limit else None)

    def add(self, project_id: UUID, user_id: UUID, role: Role):
        _, actor = self.require(project_id, Role.ADMIN, write=True)
        self.check_target_role(project_id, actor.role, role)
        if self.db.get(Membership, (project_id, user_id)):
            raise ApplicationError(409, "membership_exists", "User already belongs to the project.")
        user = self.db.get(User, user_id)
        if user is None or not user.is_active:
            raise ApplicationError(404, "user_unavailable", "User unavailable for assignment.")
        member = Membership(project_id=project_id, user_id=user_id, role=role)
        self.db.add(member)
        self.event("membership.created", project_id, user_id)
        self.db.commit()
        return member

    def change_role(self, project_id: UUID, user_id: UUID, role: Role):
        _, actor = self.require(project_id, Role.ADMIN, write=True)
        self.check_target_role(project_id, actor.role, role)
        member = self.target(project_id, user_id)
        self.check_target_role(project_id, actor.role, member.role)
        member.role = role
        self.event("membership.role_changed", project_id, user_id)
        self.db.commit()
        return member

    def remove(self, project_id: UUID, user_id: UUID):
        _, actor = self.require(project_id, Role.ADMIN, write=True)
        member = self.target(project_id, user_id)
        self.check_target_role(project_id, actor.role, member.role)
        self.db.delete(member)
        self.event("membership.removed", project_id, user_id)
        self.db.commit()

    def transfer(self, project_id: UUID, user_id: UUID):
        _, owner = self.require(project_id, Role.OWNER, write=True)
        if user_id == self.actor_id:
            raise ApplicationError(409, "already_owner", "Recipient already owns the project.")
        recipient = self.target(project_id, user_id)
        if not self.db.get(User, user_id).is_active:
            raise ApplicationError(409, "inactive_recipient", "Recipient must be active.")
        owner.role = Role.ADMIN
        self.db.flush()  # Release the unique owner slot inside this transaction.
        recipient.role = Role.OWNER
        self.event("project.ownership_transferred", project_id, user_id)
        self.db.commit()
        return recipient
