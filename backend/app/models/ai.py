from datetime import datetime
from uuid import UUID, uuid4

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, String, UniqueConstraint, func, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class AIConversation(Base):
    __tablename__ = "ai_conversations"
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    project_id: Mapped[UUID] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"))
    run_id: Mapped[UUID] = mapped_column(ForeignKey("analysis_runs.id", ondelete="CASCADE"))
    creator_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    title: Mapped[str] = mapped_column(String(120))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    __table_args__ = (Index("ix_ai_conversation_scope", "project_id", "creator_id", "run_id", "created_at"),)


class AIMessage(Base):
    """One durable question/answer exchange; provider data is never stored before validation."""
    __tablename__ = "ai_messages"
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    conversation_id: Mapped[UUID] = mapped_column(ForeignKey("ai_conversations.id", ondelete="CASCADE"))
    session_id: Mapped[UUID] = mapped_column(ForeignKey("refresh_sessions.id", ondelete="CASCADE"))
    request_key: Mapped[UUID]
    question: Mapped[str] = mapped_column(String(4000))
    selection: Mapped[dict] = mapped_column(JSONB)
    mode: Mapped[str] = mapped_column(String(16))
    status: Mapped[str] = mapped_column(String(16), server_default="queued")
    answer: Mapped[dict | None] = mapped_column(JSONB(none_as_null=True))
    error_code: Mapped[str | None] = mapped_column(String(64))
    provider: Mapped[str] = mapped_column(String(16))
    model: Mapped[str] = mapped_column(String(120))
    reserved_tokens: Mapped[int]
    input_tokens: Mapped[int | None]
    output_tokens: Mapped[int | None]
    fence: Mapped[UUID | None]
    deadline: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    __table_args__ = (
        UniqueConstraint("conversation_id", "request_key", name="uq_ai_request"),
        CheckConstraint("status IN ('queued','running','completed','failed','cancelled')", name="ck_ai_status"),
        CheckConstraint("mode IN ('explain','architecture','flow','impact')", name="ck_ai_mode"),
        CheckConstraint("reserved_tokens > 0 AND (input_tokens IS NULL OR input_tokens >= 0) AND "
                        "(output_tokens IS NULL OR output_tokens >= 0)", name="ck_ai_usage"),
        CheckConstraint("(status='completed') = (answer IS NOT NULL)", name="ck_ai_answer"),
        CheckConstraint("(status IN ('completed','failed','cancelled')) = (finished_at IS NOT NULL)", name="ck_ai_finished"),
        Index("ix_ai_message_history", "conversation_id", "created_at", "id"),
        Index("ix_ai_message_queue", "status", "created_at"),
        Index("uq_ai_active_conversation", "conversation_id", unique=True,
              postgresql_where=text("status IN ('queued','running')")),
    )
