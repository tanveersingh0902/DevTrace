from datetime import datetime
from enum import StrEnum
from uuid import UUID, uuid4

from sqlalchemy import BigInteger, CheckConstraint, DateTime, ForeignKey, Index, String, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base
from app.models.project import Timestamps


class SourceType(StrEnum):
    GITHUB = "GITHUB"
    ZIP_UPLOAD = "ZIP_UPLOAD"


class RepositoryStatus(StrEnum):
    REGISTERED = "REGISTERED"
    PENDING = "PENDING"
    FETCHING = "FETCHING"
    READY = "READY"
    FAILED = "FAILED"


class Repository(Timestamps, Base):
    __tablename__ = "repository_sources"

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    project_id: Mapped[UUID] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"))
    created_by: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"))
    name: Mapped[str] = mapped_column(String(120))
    description: Mapped[str | None] = mapped_column(String(2000))
    source_type: Mapped[str] = mapped_column(String(10))
    source_url: Mapped[str | None] = mapped_column(String(200))
    requested_ref: Mapped[str | None] = mapped_column(String(255))
    status: Mapped[str] = mapped_column(String(16), server_default="REGISTERED")

    __table_args__ = (
        CheckConstraint("name ~ '^[A-Za-z0-9][A-Za-z0-9 ._-]{0,119}$' AND name = btrim(name)", name="ck_repository_name"),
        CheckConstraint("(source_type = 'GITHUB' AND source_url IS NOT NULL AND source_url ~ '^https://github[.]com/[a-z0-9-]+/[a-z0-9._-]+$') OR (source_type = 'ZIP_UPLOAD' AND source_url IS NULL AND requested_ref IS NULL)", name="ck_repository_source"),
        CheckConstraint("status IN ('REGISTERED','PENDING','FETCHING','READY','FAILED')", name="ck_repository_status"),
        Index("uq_repository_project_name", project_id, func.lower(name), unique=True),
        Index("ix_repository_project_id", project_id, id),
    )


class RepositorySnapshot(Base):
    __tablename__ = "repository_snapshots"
    __table_args__ = (
        CheckConstraint("content_digest ~ '^[0-9a-f]{64}$'", name="ck_snapshot_digest"),
        CheckConstraint("file_count >= 0 AND total_size >= 0", name="ck_snapshot_counts"),
        CheckConstraint("length(btrim(storage_ref)) > 0", name="ck_snapshot_storage"),
        CheckConstraint("source_revision IS NULL OR length(btrim(source_revision)) > 0", name="ck_snapshot_revision"),
        UniqueConstraint("repository_id", "content_digest", name="uq_snapshot_repository_digest"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    repository_id: Mapped[UUID] = mapped_column(ForeignKey("repository_sources.id", ondelete="CASCADE"))
    source_revision: Mapped[str | None] = mapped_column(String(255))
    content_digest: Mapped[str] = mapped_column(String(64))
    storage_ref: Mapped[str] = mapped_column(String(1024))
    file_count: Mapped[int] = mapped_column(BigInteger)
    total_size: Mapped[int] = mapped_column(BigInteger)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
