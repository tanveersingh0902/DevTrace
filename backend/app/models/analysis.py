from uuid import UUID

from sqlalchemy import CheckConstraint, ForeignKey, ForeignKeyConstraint, Index, String
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class AnalysisRun(Base):
    __tablename__ = "analysis_runs"

    id: Mapped[UUID] = mapped_column(ForeignKey("jobs.id", ondelete="CASCADE"), primary_key=True)
    version: Mapped[str] = mapped_column(String(64))
    configuration: Mapped[dict] = mapped_column(JSONB)
    counts: Mapped[dict | None] = mapped_column(JSONB(none_as_null=True))
    diagnostics: Mapped[dict | None] = mapped_column(JSONB(none_as_null=True))


class AnalysisFile(Base):
    __tablename__ = "analysis_files"
    __table_args__ = (
        Index("ix_analysis_files_language", "run_id", "language"),
        CheckConstraint("size >= 0", name="ck_analysis_file_size"),
        CheckConstraint("status IN ('parsed','partial','malformed','oversized','ignored','unsupported')",
                        name="ck_analysis_file_status"),
    )

    run_id: Mapped[UUID] = mapped_column(ForeignKey("analysis_runs.id", ondelete="CASCADE"), primary_key=True)
    path: Mapped[str] = mapped_column(String(240), primary_key=True)
    sha256: Mapped[str] = mapped_column(String(64))
    size: Mapped[int]
    language: Mapped[str | None] = mapped_column(String(16))
    status: Mapped[str] = mapped_column(String(16))


class StructuralEntry(Base):
    __tablename__ = "structural_entries"
    __table_args__ = (
        ForeignKeyConstraint(["run_id", "path"], ["analysis_files.run_id", "analysis_files.path"], ondelete="CASCADE"),
        ForeignKeyConstraint(["run_id", "parent_id"], ["structural_entries.run_id", "structural_entries.stable_id"],
                             name="fk_structural_parent", deferrable=True, initially="DEFERRED"),
        CheckConstraint("(category = 'symbol') = (stable_id IS NOT NULL)", name="ck_structural_identity"),
        CheckConstraint("category IN ('module','symbol','import','export','diagnostic')", name="ck_structural_category"),
        CheckConstraint("start_byte >= 0 AND end_byte >= start_byte", name="ck_structural_span"),
        Index("ix_structural_category", "run_id", "category"),
        Index("uq_structural_identity", "run_id", "stable_id", unique=True),
    )

    run_id: Mapped[UUID] = mapped_column(primary_key=True)
    path: Mapped[str] = mapped_column(String(240), primary_key=True)
    ordinal: Mapped[int] = mapped_column(primary_key=True)
    category: Mapped[str] = mapped_column(String(16))
    kind: Mapped[str] = mapped_column(String(32))
    name: Mapped[str | None]
    start_byte: Mapped[int]
    end_byte: Mapped[int]
    start_line: Mapped[int]
    start_column: Mapped[int]
    end_line: Mapped[int]
    end_column: Mapped[int]
    stable_id: Mapped[str | None] = mapped_column(String(64))
    parent_id: Mapped[str | None] = mapped_column(String(64))
    qualified_name: Mapped[str | None]
    original: Mapped[str | None]
    specifier: Mapped[str | None]
