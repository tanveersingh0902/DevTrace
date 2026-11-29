"""Dependency graph job lifecycle and bounded explorer endpoints."""
from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Query, Response

from app.api.v1.jobs import Key, Service
from app.models import Job
from app.models.project import Role
from app.schemas.graph import (
    CircularDependencyResponse,
    EdgeDetailResponse,
    FileDetailResponse,
    FilesPage,
    GraphEdgesPage,
    GraphNodesPage,
    GraphProjectionResponse,
    GraphSearchResult,
    GraphStatusResponse,
    GraphSummaryResponse,
    NeighborhoodResponse,
    RunExplorerSummaryResponse,
    SymbolDetailResponse,
    SymbolsPage,
)
from app.services import graph as graph_svc

router = APIRouter(
    prefix="/projects/{project_id}/analysis-runs/{run_id}",
    tags=["graph"],
)


# ── Run-level explorer endpoints (API_DESIGN.md) ────────────────────────────

@router.get("/summary", response_model=RunExplorerSummaryResponse)
def run_summary(project_id: UUID, run_id: UUID, service: Service, response: Response):
    """Structural summary combined with dependency graph generation status."""
    response.headers["Cache-Control"] = "no-store"
    return graph_svc.get_run_explorer_summary(service, project_id, run_id)


@router.get("/files", response_model=FilesPage)
def list_run_files(
    project_id: UUID,
    run_id: UUID,
    service: Service,
    language: str | None = None,
    status: str | None = None,
    cursor: str | None = None,
    limit: int = Query(default=50, ge=1, le=100),
):
    """Paginated file inventory for a completed analysis run."""
    graph_svc.require_completed_run(service, project_id, run_id, minimum=Role.VIEWER)
    return graph_svc.get_files_page(
        service.db, run_id, language=language, status=status, cursor=cursor, limit=limit
    )


@router.get("/files/{path:path}", response_model=FileDetailResponse)
def run_file_detail(project_id: UUID, run_id: UUID, path: str, service: Service):
    """Detailed file declarations, imports, exports, diagnostics and graph edges."""
    graph_svc.require_completed_run(service, project_id, run_id, minimum=Role.VIEWER)
    return graph_svc.get_file_detail(service.db, run_id, path)


@router.get("/symbols", response_model=SymbolsPage)
def list_run_symbols(
    project_id: UUID,
    run_id: UUID,
    service: Service,
    path: str | None = None,
    kind: str | None = None,
    search: str | None = Query(default=None, max_length=200),
    cursor: str | None = None,
    limit: int = Query(default=50, ge=1, le=100),
):
    """Searchable, paginated symbol inventory for a completed analysis run."""
    graph_svc.require_completed_run(service, project_id, run_id, minimum=Role.VIEWER)
    return graph_svc.get_symbols_page(
        service.db, run_id, path=path, kind=kind, search=search, cursor=cursor, limit=limit
    )


@router.get("/symbols/{stable_id}", response_model=SymbolDetailResponse)
def run_symbol_detail(project_id: UUID, run_id: UUID, stable_id: str, service: Service):
    """Detailed symbol metadata, lexical children and graph edges."""
    graph_svc.require_completed_run(service, project_id, run_id, minimum=Role.VIEWER)
    return graph_svc.get_symbol_detail(service.db, run_id, stable_id)


# ── Dependency graph lifecycle (durable worker jobs) ────────────────────────

@router.post("/graph", status_code=202, response_model=GraphStatusResponse)
def submit_graph(
    project_id: UUID,
    run_id: UUID,
    service: Service,
    key: Key,
    response: Response,
):
    """Submit or reuse a durable DEPENDENCY_GRAPH job for a completed analysis run."""
    job, created = graph_svc.submit_graph_job(service, project_id, run_id, key)
    response.status_code = 202 if created else 200
    return graph_svc.describe_job_and_graph(service.db, job)


@router.get("/graph/status", response_model=GraphStatusResponse)
def graph_status(project_id: UUID, run_id: UUID, service: Service, response: Response):
    """Poll dependency graph generation job status."""
    response.headers["Cache-Control"] = "no-store"
    return graph_svc.describe_graph_status(service, project_id, run_id)


@router.post("/graph/cancel", status_code=202, response_model=GraphStatusResponse)
def cancel_graph(project_id: UUID, run_id: UUID, service: Service, response: Response):
    """Cancel an active or queued dependency graph job."""
    graph_svc.require_completed_run(service, project_id, run_id, minimum=Role.MEMBER)
    job = graph_svc.latest_graph_job(service.db, project_id, run_id)
    _, finished = service.cancel(project_id, job.id, graph_only=True)
    response.status_code = 200 if finished else 202
    refreshed = service.db.get(Job, job.id)
    return graph_svc.describe_job_and_graph(service.db, refreshed)


@router.post("/graph/retry", status_code=202, response_model=GraphStatusResponse)
def retry_graph(
    project_id: UUID,
    run_id: UUID,
    service: Service,
    key: Key,
    response: Response,
):
    """Retry a failed or cancelled dependency graph job."""
    graph_svc.require_completed_run(service, project_id, run_id, minimum=Role.MEMBER)
    previous = graph_svc.latest_graph_job(service.db, project_id, run_id)
    if previous.status not in ("FAILED", "CANCELLED"):
        from app.core.errors import ApplicationError
        raise ApplicationError(409, "job_not_retryable", "Only failed or cancelled graph jobs can be retried.")
    job, created = graph_svc.submit_graph_job(service, project_id, run_id, key, previous=previous)
    response.status_code = 202 if created else 200
    return graph_svc.describe_job_and_graph(service.db, job)


# ── Bounded explorer & graph queries ────────────────────────────────────────

@router.get("/graph", response_model=GraphProjectionResponse)
def get_graph(
    project_id: UUID,
    run_id: UUID,
    service: Service,
    response: Response,
    center_node_id: str | None = None,
    depth: int = Query(default=1, ge=1, le=10),
    direction: str = Query(default="both", pattern="^(in|out|both)$"),
    kind: list[str] | None = Query(default=None),
    edge_kind: list[str] | None = Query(default=None),
    exclude_type_only: bool = False,
    max_nodes: int = Query(default=200, ge=1, le=500),
    max_edges: int = Query(default=500, ge=1, le=2000),
):
    """Bounded React Flow graph projection with summary, nodes, edges and limits."""
    graph = graph_svc.require_published_graph(service, project_id, run_id, minimum=Role.VIEWER)
    settings = service.settings
    if depth > settings.graph_max_traversal_depth:
        from app.core.errors import ApplicationError
        raise ApplicationError(
            422,
            "traversal_depth_exceeded",
            f"Requested depth exceeds maximum limit of {settings.graph_max_traversal_depth}.",
        )
    response.headers["Cache-Control"] = "no-store"
    return graph_svc.get_graph_projection(
        service.db,
        graph,
        center_node_id=center_node_id,
        depth=depth,
        direction=direction,
        kinds=kind,
        edge_kinds=edge_kind,
        exclude_type_only=exclude_type_only,
        max_nodes=max_nodes,
        max_edges=max_edges,
        max_allowed_depth=settings.graph_max_traversal_depth,
        max_allowed_nodes=settings.graph_max_neighborhood_size,
    )


@router.get("/graph/summary", response_model=GraphSummaryResponse)
def graph_summary(project_id: UUID, run_id: UUID, service: Service, response: Response):
    """Graph summary, coupling metrics and diagnostics without full topology payload."""
    graph = graph_svc.require_published_graph(service, project_id, run_id, minimum=Role.VIEWER)
    response.headers["Cache-Control"] = "no-store"
    return graph_svc.get_graph_summary(graph)


@router.get("/graph/nodes", response_model=GraphNodesPage)
def list_nodes(
    project_id: UUID,
    run_id: UUID,
    service: Service,
    kind: str | None = None,
    path_prefix: str | None = Query(default=None, max_length=240),
    search: str | None = Query(default=None, max_length=200),
    cursor: str | None = None,
    limit: int = Query(default=50, ge=1, le=100),
):
    """Paginated graph nodes with optional kind filter, path prefix and search."""
    graph = graph_svc.require_published_graph(service, project_id, run_id, minimum=Role.VIEWER)
    return graph_svc.get_nodes_page(
        service.db, graph.id, kind=kind, path_prefix=path_prefix, cursor=cursor, limit=limit, search=search
    )


@router.get("/graph/nodes/{node_id}/neighbors", response_model=NeighborhoodResponse)
def node_neighborhood(
    project_id: UUID,
    run_id: UUID,
    node_id: str,
    service: Service,
    depth: int = Query(default=1, ge=1, le=10),
    direction: str = Query(default="both", pattern="^(in|out|both)$"),
    edge_kind: list[str] | None = Query(default=None),
    exclude_type_only: bool = False,
    max_nodes: int = Query(default=200, ge=1, le=500),
    max_edges: int = Query(default=1000, ge=1, le=2000),
):
    """Bounded deterministic BFS neighborhood traversal around a node."""
    graph = graph_svc.require_published_graph(service, project_id, run_id, minimum=Role.VIEWER)
    settings = service.settings
    if depth > settings.graph_max_traversal_depth:
        from app.core.errors import ApplicationError
        raise ApplicationError(
            422,
            "traversal_depth_exceeded",
            f"Requested depth exceeds maximum limit of {settings.graph_max_traversal_depth}.",
        )
    return graph_svc.get_node_neighborhood(
        service.db,
        graph.id,
        node_id,
        depth=depth,
        direction=direction,
        edge_kinds=edge_kind,
        exclude_type_only=exclude_type_only,
        max_nodes=max_nodes,
        max_edges=max_edges,
        max_allowed_depth=settings.graph_max_traversal_depth,
        max_allowed_nodes=settings.graph_max_neighborhood_size,
    )


@router.get("/graph/edges", response_model=GraphEdgesPage)
def list_edges(
    project_id: UUID,
    run_id: UUID,
    service: Service,
    kind: str | None = None,
    source_id: str | None = None,
    target_id: str | None = None,
    resolution: str | None = None,
    confidence: str | None = None,
    is_type_only: bool | None = None,
    cursor: str | None = None,
    limit: int = Query(default=50, ge=1, le=100),
):
    """Paginated graph edges with optional relationship, resolution and confidence filters."""
    graph = graph_svc.require_published_graph(service, project_id, run_id, minimum=Role.VIEWER)
    return graph_svc.get_edges_page(
        service.db,
        graph.id,
        kind=kind,
        source_id=source_id,
        target_id=target_id,
        resolution=resolution,
        confidence=confidence,
        is_type_only=is_type_only,
        cursor=cursor,
        limit=limit,
    )


@router.get("/graph/edges/{edge_id}", response_model=EdgeDetailResponse)
def edge_detail(project_id: UUID, run_id: UUID, edge_id: str, service: Service):
    """Detailed relationship evidence and endpoint summaries for a graph edge."""
    graph = graph_svc.require_published_graph(service, project_id, run_id, minimum=Role.VIEWER)
    return graph_svc.get_edge_detail(service.db, graph.id, edge_id)


@router.get("/graph/circular-dependencies", response_model=CircularDependencyResponse)
def circular_dependencies(project_id: UUID, run_id: UUID, service: Service):
    """Circular dependency / SCC summary and participating cycle edges."""
    graph = graph_svc.require_published_graph(service, project_id, run_id, minimum=Role.VIEWER)
    return graph_svc.get_circular_dependencies(graph)


@router.get("/graph/search", response_model=GraphSearchResult)
def search_graph(
    project_id: UUID,
    run_id: UUID,
    service: Service,
    q: str = Query(min_length=1, max_length=200),
    kind: str | None = None,
    limit: int = Query(default=50, ge=1, le=100),
):
    """Search graph nodes deterministically by label, path, or qualified name."""
    graph = graph_svc.require_published_graph(service, project_id, run_id, minimum=Role.VIEWER)
    result = graph_svc.get_nodes_page(service.db, graph.id, kind=kind, search=q, limit=limit)
    return {
        "nodes": result["items"],
        "total": result["total"] or 0,
        "truncated": len(result["items"]) < (result["total"] or 0),
    }
