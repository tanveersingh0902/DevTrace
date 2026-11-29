from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.repository import Repository


def scoped_repository(db: Session, project_id: UUID, repository_id: UUID):
    return db.scalar(select(Repository).where(
        Repository.project_id == project_id, Repository.id == repository_id,
    ))


def repository_page(db: Session, project_id: UUID, cursor: UUID | None, limit: int):
    query = select(Repository).where(Repository.project_id == project_id)
    if cursor is not None:
        query = query.where(Repository.id > cursor)
    return db.scalars(query.order_by(Repository.id).limit(limit + 1)).all()
