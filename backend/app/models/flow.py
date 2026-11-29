from uuid import UUID

from sqlalchemy import ForeignKey, ForeignKeyConstraint, Index, String
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class ExecutionFlow(Base):
    __tablename__ = "execution_flows"

    id: Mapped[UUID] = mapped_column(ForeignKey("jobs.id", ondelete="CASCADE"), primary_key=True)
    analysis_run_id: Mapped[UUID] = mapped_column(ForeignKey("analysis_runs.id", ondelete="CASCADE"), index=True)
    version: Mapped[str] = mapped_column(String(64))
    configuration: Mapped[dict] = mapped_column(JSONB)
    summary: Mapped[dict | None] = mapped_column(JSONB(none_as_null=True))


class FlowNode(Base):
    __tablename__ = "flow_nodes"

    flow_id: Mapped[UUID] = mapped_column(ForeignKey("execution_flows.id", ondelete="CASCADE"), primary_key=True)
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    kind: Mapped[str] = mapped_column(String(16))
    entry: Mapped[bool]
    detail: Mapped[dict] = mapped_column(JSONB)


class FlowEdge(Base):
    __tablename__ = "flow_edges"
    __table_args__ = (
        ForeignKeyConstraint(["flow_id", "source"], ["flow_nodes.flow_id", "flow_nodes.id"], ondelete="CASCADE"),
        ForeignKeyConstraint(["flow_id", "target"], ["flow_nodes.flow_id", "flow_nodes.id"], ondelete="CASCADE"),
        Index("ix_flow_edges_in", "flow_id", "target", "id"),
        Index("ix_flow_edges_out", "flow_id", "source", "id"),
    )

    flow_id: Mapped[UUID] = mapped_column(primary_key=True)
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    source: Mapped[str] = mapped_column(String(64))
    target: Mapped[str | None] = mapped_column(String(64))
    kind: Mapped[str] = mapped_column(String(16))
    detail: Mapped[dict] = mapped_column(JSONB)
