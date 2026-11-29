"""Graph persistence models — versioned graphs, nodes and edges scoped to analysis runs."""
from uuid import UUID

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    Text,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class DependencyGraph(Base):
    """A dependency graph result backed by a DEPENDENCY_GRAPH job and scoped to an analysis run."""

    __tablename__ = "dependency_graphs"
    __table_args__ = (
        CheckConstraint("node_count >= 0", name="ck_graph_node_count"),
        CheckConstraint("edge_count >= 0", name="ck_graph_edge_count"),
        CheckConstraint("file_count >= 0", name="ck_graph_file_count"),
        CheckConstraint("module_count >= 0", name="ck_graph_module_count"),
        CheckConstraint("symbol_count >= 0", name="ck_graph_symbol_count"),
        CheckConstraint("external_count >= 0", name="ck_graph_external_count"),
        CheckConstraint("unresolved_count >= 0", name="ck_graph_unresolved_count"),
        CheckConstraint("version ~ '^[a-z0-9._-]{1,64}$'", name="ck_graph_version"),
        Index("ix_dependency_graphs_run", "analysis_run_id"),
        Index(
            "uq_dependency_graph_published",
            "analysis_run_id",
            unique=True,
            postgresql_where=text("metrics IS NOT NULL"),
        ),
    )

    id: Mapped[UUID] = mapped_column(ForeignKey("jobs.id", ondelete="CASCADE"), primary_key=True)
    analysis_run_id: Mapped[UUID] = mapped_column(ForeignKey("analysis_runs.id", ondelete="CASCADE"))
    version: Mapped[str] = mapped_column(String(64))
    configuration: Mapped[dict] = mapped_column(JSONB)
    node_count: Mapped[int] = mapped_column(Integer, server_default="0")
    edge_count: Mapped[int] = mapped_column(Integer, server_default="0")
    file_count: Mapped[int] = mapped_column(Integer, server_default="0")
    module_count: Mapped[int] = mapped_column(Integer, server_default="0")
    symbol_count: Mapped[int] = mapped_column(Integer, server_default="0")
    external_count: Mapped[int] = mapped_column(Integer, server_default="0")
    unresolved_count: Mapped[int] = mapped_column(Integer, server_default="0")
    truncated: Mapped[bool] = mapped_column(Boolean, server_default="false")
    metrics: Mapped[dict | None] = mapped_column(JSONB(none_as_null=True))
    diagnostics: Mapped[list | None] = mapped_column(JSONB(none_as_null=True))


class GraphNode(Base):
    """A node in a dependency graph."""

    __tablename__ = "graph_nodes"
    __table_args__ = (
        CheckConstraint("kind IN ('file','module','symbol','external','unresolved')", name="ck_gnode_kind"),
        CheckConstraint("fan_in >= 0 AND fan_out >= 0", name="ck_gnode_degrees"),
        Index("ix_graph_nodes_kind", "graph_id", "kind"),
        Index("ix_graph_nodes_path", "graph_id", "path"),
    )

    graph_id: Mapped[UUID] = mapped_column(ForeignKey("dependency_graphs.id", ondelete="CASCADE"), primary_key=True)
    stable_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    kind: Mapped[str] = mapped_column(String(16))
    path: Mapped[str] = mapped_column(String(240))
    label: Mapped[str] = mapped_column(Text)
    name: Mapped[str | None] = mapped_column(Text)
    qualified_name: Mapped[str | None] = mapped_column(Text)
    symbol_kind: Mapped[str | None] = mapped_column(String(32))
    language: Mapped[str | None] = mapped_column(String(16))
    fan_in: Mapped[int] = mapped_column(Integer, server_default="0")
    fan_out: Mapped[int] = mapped_column(Integer, server_default="0")
    metadata_: Mapped[dict | None] = mapped_column("metadata", JSONB(none_as_null=True))


class GraphEdge(Base):
    """A directed edge in a dependency graph."""

    __tablename__ = "graph_edges"
    __table_args__ = (
        ForeignKeyConstraint(
            ["graph_id", "source_id"],
            ["graph_nodes.graph_id", "graph_nodes.stable_id"],
            ondelete="CASCADE",
            name="fk_gedge_source",
        ),
        ForeignKeyConstraint(
            ["graph_id", "target_id"],
            ["graph_nodes.graph_id", "graph_nodes.stable_id"],
            ondelete="CASCADE",
            name="fk_gedge_target",
        ),
        CheckConstraint("kind IN ('import','export','re_export','containment','dependency')", name="ck_gedge_kind"),
        CheckConstraint("confidence IN ('high','medium','low','none')", name="ck_gedge_confidence"),
        CheckConstraint(
            "resolution IS NULL OR resolution IN ('resolved','external','unresolved','ambiguous')",
            name="ck_gedge_resolution",
        ),
        Index("ix_graph_edges_source", "graph_id", "source_id"),
        Index("ix_graph_edges_target", "graph_id", "target_id"),
        Index("ix_graph_edges_kind", "graph_id", "kind"),
    )

    graph_id: Mapped[UUID] = mapped_column(ForeignKey("dependency_graphs.id", ondelete="CASCADE"), primary_key=True)
    stable_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    source_id: Mapped[str] = mapped_column(String(64))
    target_id: Mapped[str] = mapped_column(String(64))
    kind: Mapped[str] = mapped_column(String(16))
    import_kind: Mapped[str | None] = mapped_column(String(16))
    imported_name: Mapped[str | None] = mapped_column(Text)
    local_name: Mapped[str | None] = mapped_column(Text)
    original_name: Mapped[str | None] = mapped_column(Text)
    specifier: Mapped[str | None] = mapped_column(Text)
    resolution: Mapped[str | None] = mapped_column(String(16))
    confidence: Mapped[str] = mapped_column(String(8))
    is_type_only: Mapped[bool] = mapped_column(Boolean, server_default="false")
    evidence: Mapped[str | None] = mapped_column(Text)
    source_line: Mapped[int | None] = mapped_column(Integer)
    source_column: Mapped[int | None] = mapped_column(Integer)
    end_line: Mapped[int | None] = mapped_column(Integer)
    end_column: Mapped[int | None] = mapped_column(Integer)
    metadata_: Mapped[dict | None] = mapped_column("metadata", JSONB(none_as_null=True))
