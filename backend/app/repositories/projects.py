from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Membership, Project


def lock_visible_project(db: Session, project_id: UUID, actor_id: UUID, *, write: bool) -> Project | None:
    membership = select(Membership.user_id).where(
        Membership.project_id == Project.id, Membership.user_id == actor_id,
    ).exists()
    return db.scalar(select(Project).where(Project.id == project_id, membership)
                     .with_for_update(read=not write))


def project_page(db: Session, actor_id: UUID, cursor: UUID | None, limit: int):
    query = select(Project, Membership.role).join(Membership).where(Membership.user_id == actor_id)
    if cursor is not None:
        query = query.where(Project.id > cursor)
    return db.execute(query.order_by(Project.id).limit(limit + 1)).all()


def member_page(db: Session, project_id: UUID, cursor: UUID | None, limit: int):
    query = select(Membership).where(Membership.project_id == project_id)
    if cursor is not None:
        query = query.where(Membership.user_id > cursor)
    return db.scalars(query.order_by(Membership.user_id).limit(limit + 1)).all()
