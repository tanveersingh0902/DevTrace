"""Pydantic schemas for dependency graph jobs and explorer APIs."""
from __future__ import annotations

from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, Field


class GraphStatusResponse(BaseModel):
    """Status of durable dependency graph generation for an analysis run."""
    job_id: UUID
    run_id: UUID
    project_id: UUID
    repository_source_id: UUID
    snapshot_id: UUID
    version: str
    configuration: dict[str, Any]
    status: Literal["queued", "running", "completed", "failed", "cancelled"]
    stage: str
    node_count: int = 0
    edge_count: int = 0
    truncated: bool = False
    error_code: str | None = None
    created_at: datetime
    started_at: datetime | None = None
    finished_at: datetime | None = None


class GraphSummaryResponse(BaseModel):
    """Summary and metrics of a completed dependency graph."""
    run_id: UUID
    graph_id: UUID
    version: str
    configuration: dict[str, Any]
    node_count: int
    edge_count: int
    file_count: int
    module_count: int
    symbol_count: int
    external_count: int
    unresolved_count: int
    truncated: bool
    metrics: dict[str, Any] | None
    diagnostics: list[dict[str, Any]] | None
    has_circular_dependencies: bool
    circular_dependency_count: int = 0


class GraphNodeResponse(BaseModel):
    """Node contract ready for Phase 6 React Flow projection."""
    id: str
    kind: str
    path: str
    label: str
    name: str | None = None
    qualified_name: str | None = None
    symbol_kind: str | None = None
    language: str | None = None
    fan_in: int = 0
    fan_out: int = 0
    metadata: dict[str, Any] | None = None


class GraphEdgeResponse(BaseModel):
    """Directed edge contract with confidence, resolution status and provenance span."""
    id: str
    source: str
    target: str
    kind: str
    import_kind: str | None = None
    imported_name: str | None = None
    local_name: str | None = None
    original_name: str | None = None
    specifier: str | None = None
    resolution: str | None = None
    confidence: str = "high"
    is_type_only: bool = False
    evidence: str | None = None
    source_line: int | None = None
    source_column: int | None = None
    end_line: int | None = None
    end_column: int | None = None
    metadata: dict[str, Any] | None = None


class AppliedGraphLimits(BaseModel):
    center_node_id: str | None = None
    depth: int | None = None
    direction: str | None = None
    max_nodes: int
    max_edges: int
    kinds: list[str] | None = None
    edge_kinds: list[str] | None = None
    exclude_type_only: bool = False


class GraphProjectionResponse(BaseModel):
    """Bounded graph projection DTO for the React Flow architecture explorer."""
    run_id: UUID
    graph_id: UUID
    version: str
    summary: GraphSummaryResponse
    nodes: list[GraphNodeResponse]
    edges: list[GraphEdgeResponse]
    limits: AppliedGraphLimits
    truncated: bool
    diagnostics: list[dict[str, Any]] | None = None


class GraphNodesPage(BaseModel):
    items: list[GraphNodeResponse]
    next_cursor: str | None
    total: int | None = None


class GraphEdgesPage(BaseModel):
    items: list[GraphEdgeResponse]
    next_cursor: str | None
    total: int | None = None


class NeighborhoodResponse(BaseModel):
    center_id: str
    nodes: list[GraphNodeResponse]
    edges: list[GraphEdgeResponse]
    depth_reached: int
    truncated: bool
    limits: AppliedGraphLimits


class EdgeDetailResponse(BaseModel):
    edge: GraphEdgeResponse
    source_node: GraphNodeResponse
    target_node: GraphNodeResponse


class FileSummaryResponse(BaseModel):
    path: str
    language: str | None
    status: str
    size: int
    sha256: str


class FilesPage(BaseModel):
    items: list[FileSummaryResponse]
    next_cursor: str | None
    total: int | None = None


class FileDetailResponse(BaseModel):
    path: str
    language: str | None
    status: str
    size: int
    sha256: str
    symbols: list[dict[str, Any]]
    imports: list[dict[str, Any]]
    exports: list[dict[str, Any]]
    diagnostics: list[dict[str, Any]]
    incoming_edges: list[GraphEdgeResponse] = Field(default_factory=list)
    outgoing_edges: list[GraphEdgeResponse] = Field(default_factory=list)


class SymbolListItem(BaseModel):
    stable_id: str
    name: str | None
    qualified_name: str | None
    kind: str
    path: str
    start_line: int
    end_line: int
    parent_id: str | None = None


class SymbolsPage(BaseModel):
    items: list[SymbolListItem]
    next_cursor: str | None
    total: int | None = None


class SymbolDetailResponse(BaseModel):
    stable_id: str
    name: str | None
    qualified_name: str | None
    kind: str
    path: str
    start_line: int
    end_line: int
    parent_id: str | None
    children: list[dict[str, Any]]
    incoming_edges: list[GraphEdgeResponse]
    outgoing_edges: list[GraphEdgeResponse]


class CircularDependencyResponse(BaseModel):
    count: int
    truncated: bool = False
    cycles: list[dict[str, Any]]


class GraphSearchResult(BaseModel):
    nodes: list[GraphNodeResponse]
    total: int
    truncated: bool


class RunExplorerSummaryResponse(BaseModel):
    """Combined structural and graph availability summary for an analysis run."""
    run_id: UUID
    snapshot_id: UUID
    analyzer_version: str
    status: str
    counts: dict[str, Any] | None
    diagnostic_summary: dict[str, Any] | None
    graph_status: Literal["not_started", "queued", "running", "completed", "failed", "cancelled"]
    graph_id: UUID | None = None
    graph_version: str | None = None
    graph_node_count: int | None = None
    graph_edge_count: int | None = None
    has_circular_dependencies: bool | None = None
