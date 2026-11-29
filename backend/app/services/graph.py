"""Dependency graph job lifecycle and explorer query service."""
from __future__ import annotations

import posixpath
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.errors import ApplicationError
from app.dependencies.graph import GraphLimits, _node_id
from app.dependencies.processor import GRAPH_VERSION, graph_configuration
from app.flows.engine import VERSION as FLOW_VERSION
from app.models import ExecutionFlow, Job
from app.models.analysis import AnalysisFile, AnalysisRun, StructuralEntry
from app.models.graph import DependencyGraph, GraphEdge, GraphNode
from app.models.job import ACTIVE, JobKind, JobStatus
from app.models.project import Role
from app.repositories.jobs import active_count
from app.schemas.jobs import utc
from app.services.jobs import constraint, fingerprint

VALID_NODE_KINDS = frozenset({"file", "module", "symbol", "external", "unresolved"})
VALID_EDGE_KINDS = frozenset({"import", "export", "re_export", "containment", "dependency"})
VALID_RESOLUTIONS = frozenset({"resolved", "external", "unresolved", "ambiguous"})
VALID_CONFIDENCES = frozenset({"high", "medium", "low", "none"})


def graph_not_found() -> ApplicationError:
    return ApplicationError(404, "graph_not_found", "Dependency graph not found.")


def graph_not_complete() -> ApplicationError:
    return ApplicationError(409, "graph_not_complete", "Dependency graph generation is not complete.")


def analysis_not_complete() -> ApplicationError:
    return ApplicationError(409, "analysis_not_complete", "Analysis run is not complete.")


# ── Serialization helpers ───────────────────────────────────────────────────

def _node_dict(node: GraphNode) -> dict[str, Any]:
    return {
        "id": node.stable_id,
        "kind": node.kind,
        "path": node.path,
        "label": node.label,
        "name": node.name,
        "qualified_name": node.qualified_name,
        "symbol_kind": node.symbol_kind,
        "language": node.language,
        "fan_in": node.fan_in,
        "fan_out": node.fan_out,
        "metadata": node.metadata_,
    }


def _edge_dict(edge: GraphEdge) -> dict[str, Any]:
    return {
        "id": edge.stable_id,
        "source": edge.source_id,
        "target": edge.target_id,
        "kind": edge.kind,
        "import_kind": edge.import_kind,
        "imported_name": edge.imported_name,
        "local_name": edge.local_name,
        "original_name": edge.original_name,
        "specifier": edge.specifier,
        "resolution": edge.resolution,
        "confidence": edge.confidence,
        "is_type_only": edge.is_type_only,
        "evidence": edge.evidence,
        "source_line": edge.source_line,
        "source_column": edge.source_column,
        "end_line": edge.end_line,
        "end_column": edge.end_column,
        "metadata": edge.metadata_,
    }


def _status_dict(job: Job, graph: DependencyGraph) -> dict[str, Any]:
    return {
        "job_id": job.id,
        "run_id": graph.analysis_run_id,
        "project_id": job.project_id,
        "repository_source_id": job.repository_id,
        "snapshot_id": job.input_snapshot_id,
        "version": graph.version,
        "configuration": graph.configuration,
        "status": {"SUCCEEDED": "completed"}.get(job.status, job.status.lower()),
        "stage": job.stage,
        "node_count": graph.node_count,
        "edge_count": graph.edge_count,
        "truncated": graph.truncated,
        "error_code": job.error_code,
        "created_at": utc(job.created_at),
        "started_at": utc(job.started_at),
        "finished_at": utc(job.finished_at),
    }


# ── Access guards & run/graph lookup ────────────────────────────────────────

def require_completed_run(
    service,
    project_id: UUID,
    run_id: UUID,
    *,
    minimum: Role = Role.VIEWER,
    write: bool = False,
) -> Job:
    """Enforce project RBAC, cross-project scoping and structural run completion."""
    service.projects.require(project_id, minimum, write=write)
    job = service.db.scalar(
        select(Job).where(
            Job.id == run_id,
            Job.project_id == project_id,
            Job.kind == JobKind.STRUCTURAL,
        )
    )
    if job is None:
        raise ApplicationError(404, "analysis_not_found", "Analysis run not found.")
    if job.status != JobStatus.SUCCEEDED:
        raise analysis_not_complete()
    return job


def require_published_graph(
    service,
    project_id: UUID,
    run_id: UUID,
    *,
    minimum: Role = Role.VIEWER,
) -> DependencyGraph:
    """Require a completed analysis run and a published, immutable dependency graph."""
    require_completed_run(service, project_id, run_id, minimum=minimum)
    db = service.db
    published = db.scalar(
        select(DependencyGraph).where(
            DependencyGraph.analysis_run_id == run_id,
            DependencyGraph.metrics.isnot(None),
        )
    )
    if published is not None:
        return published

    latest_job = db.scalar(
        select(Job)
        .where(
            Job.source_run_id == run_id,
            Job.project_id == project_id,
            Job.kind == JobKind.DEPENDENCY_GRAPH,
        )
        .order_by(Job.created_at.desc(), Job.id.desc())
        .limit(1)
    )
    if latest_job is None:
        raise graph_not_found()
    raise graph_not_complete()


# ── Durable graph job submission & status ───────────────────────────────────

def submit_graph_job(
    service,
    project_id: UUID,
    run_id: UUID,
    key: str | None = None,
    *,
    previous: Job | None = None,
    flow: bool = False,
) -> tuple[Job, bool]:
    """Queue a durable DEPENDENCY_GRAPH job scoped to a completed structural run."""
    structural_job = require_completed_run(
        service, project_id, run_id, minimum=Role.MEMBER, write=True
    )
    db = service.db

    job_kind = JobKind.EXECUTION_FLOW if flow else JobKind.DEPENDENCY_GRAPH
    result_model = ExecutionFlow if flow else DependencyGraph
    version = FLOW_VERSION if flow else GRAPH_VERSION
    result_name = "flow" if flow else "graph"
    conflict_message = ("Execution flow generation is already queued or running." if flow else
                        "Dependency graph generation is already queued or running.")
    digest = fingerprint(
        kind=job_kind,
        project=project_id,
        run=run_id,
        snapshot=structural_job.input_snapshot_id,
        version=version,
        previous=previous.id if previous else None,
    )
    if key is not None:
        existing_replay = service.replay(key, digest)
        if existing_replay is not None:
            return existing_replay, False

    if previous is None:
        # If graph already published cleanly, return it idempotently without duplicating work
        existing_published = db.scalar(
            select(Job)
            .where(
                Job.source_run_id == run_id,
                Job.project_id == project_id,
                Job.kind == job_kind,
                Job.status == JobStatus.SUCCEEDED,
            )
            .limit(1)
        )
        if existing_published is not None:
            return existing_published, False

    active = db.scalar(
        select(Job).where(
            Job.source_run_id == run_id,
            Job.project_id == project_id,
            Job.kind == job_kind,
            Job.status.in_(ACTIVE),
        )
    )
    if active is not None:
        raise ApplicationError(409, f"{result_name}_in_progress", conflict_message)

    if active_count(db, project_id) >= service.settings.job_max_active_per_project:
        raise ApplicationError(429, "job_limit", "Too many active jobs in this project.")

    job = Job(
        id=uuid4(),
        kind=job_kind,
        project_id=project_id,
        requested_by=service.projects.actor_id,
        repository_id=structural_job.repository_id,
        input_snapshot_id=structural_job.input_snapshot_id,
        source_run_id=run_id,
        request_hash=digest if key else None,
        idempotency_key=key,
        retry_of_id=previous.id if previous else None,
        max_attempts=service.settings.job_max_attempts,
    )
    db.add(job)
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        cname = constraint(exc)
        if cname == "uq_jobs_idempotency" and key is not None and (replay := service.replay(key, digest)):
            return replay, False
        if cname == f"uq_jobs_active_{result_name}_run":
            raise ApplicationError(
                409, f"{result_name}_in_progress", conflict_message
            ) from None
        if cname == f"uq_jobs_succeeded_{result_name}_run":
            done = db.scalar(
                select(Job).where(
                    Job.source_run_id == run_id,
                    Job.project_id == project_id,
                    Job.kind == job_kind,
                    Job.status == JobStatus.SUCCEEDED,
                )
            )
            if done is not None:
                return done, False
        raise

    prior = db.get(result_model, previous.id) if previous else None
    db.add(
        result_model(
            id=job.id,
            analysis_run_id=run_id,
            version=prior.version if prior else version,
            configuration=prior.configuration if prior else graph_configuration(service.settings),
        )
    )
    service.event("job.retried" if previous else "job.submitted", job)
    db.commit()
    return job, True


def describe_graph_status(service, project_id: UUID, run_id: UUID) -> dict[str, Any]:
    """Return status for the latest DEPENDENCY_GRAPH job on a completed run."""
    require_completed_run(service, project_id, run_id, minimum=Role.VIEWER)
    db = service.db

    published = db.scalar(
        select(DependencyGraph).where(
            DependencyGraph.analysis_run_id == run_id,
            DependencyGraph.metrics.isnot(None),
        )
    )
    if published is not None:
        job = db.get(Job, published.id)
        if job is not None:
            return _status_dict(job, published)

    latest = db.scalar(
        select(Job)
        .where(
            Job.source_run_id == run_id,
            Job.project_id == project_id,
            Job.kind == JobKind.DEPENDENCY_GRAPH,
        )
        .order_by(Job.created_at.desc(), Job.id.desc())
        .limit(1)
    )
    if latest is None:
        raise graph_not_found()
    graph = db.get(DependencyGraph, latest.id)
    if graph is None:
        raise graph_not_found()
    return _status_dict(latest, graph)


def describe_job_and_graph(db: Session, job: Job) -> dict[str, Any]:
    graph = db.get(DependencyGraph, job.id)
    if graph is None:
        raise graph_not_found()
    return _status_dict(job, graph)


def latest_graph_job(db: Session, project_id: UUID, run_id: UUID) -> Job:
    job = db.scalar(
        select(Job)
        .where(
            Job.source_run_id == run_id,
            Job.project_id == project_id,
            Job.kind == JobKind.DEPENDENCY_GRAPH,
        )
        .order_by(Job.created_at.desc(), Job.id.desc())
        .limit(1)
    )
    if job is None:
        raise graph_not_found()
    return job


# ── Explorer queries ────────────────────────────────────────────────────────

def get_graph_summary(graph: DependencyGraph) -> dict[str, Any]:
    cycles = (graph.metrics or {}).get("circular_dependencies") or []
    return {
        "run_id": graph.analysis_run_id,
        "graph_id": graph.id,
        "version": graph.version,
        "configuration": graph.configuration,
        "node_count": graph.node_count,
        "edge_count": graph.edge_count,
        "file_count": graph.file_count,
        "module_count": graph.module_count,
        "symbol_count": graph.symbol_count,
        "external_count": graph.external_count,
        "unresolved_count": graph.unresolved_count,
        "truncated": graph.truncated,
        "metrics": graph.metrics,
        "diagnostics": graph.diagnostics,
        "has_circular_dependencies": len(cycles) > 0,
        "circular_dependency_count": len(cycles),
    }


def get_run_explorer_summary(service, project_id: UUID, run_id: UUID) -> dict[str, Any]:
    structural_job = require_completed_run(service, project_id, run_id, minimum=Role.VIEWER)
    db = service.db
    run = db.get(AnalysisRun, run_id)

    published = db.scalar(
        select(DependencyGraph).where(
            DependencyGraph.analysis_run_id == run_id,
            DependencyGraph.metrics.isnot(None),
        )
    )
    if published is not None:
        cycles = (published.metrics or {}).get("circular_dependencies") or []
        return {
            "run_id": run_id,
            "snapshot_id": structural_job.input_snapshot_id,
            "analyzer_version": run.version if run else "",
            "status": "completed",
            "counts": run.counts if run else None,
            "diagnostic_summary": run.diagnostics if run else None,
            "graph_status": "completed",
            "graph_id": published.id,
            "graph_version": published.version,
            "graph_node_count": published.node_count,
            "graph_edge_count": published.edge_count,
            "has_circular_dependencies": len(cycles) > 0,
        }

    latest_job = db.scalar(
        select(Job)
        .where(
            Job.source_run_id == run_id,
            Job.project_id == project_id,
            Job.kind == JobKind.DEPENDENCY_GRAPH,
        )
        .order_by(Job.created_at.desc(), Job.id.desc())
        .limit(1)
    )
    graph_status = (
        {"SUCCEEDED": "completed"}.get(latest_job.status, latest_job.status.lower())
        if latest_job is not None
        else "not_started"
    )
    return {
        "run_id": run_id,
        "snapshot_id": structural_job.input_snapshot_id,
        "analyzer_version": run.version if run else "",
        "status": "completed",
        "counts": run.counts if run else None,
        "diagnostic_summary": run.diagnostics if run else None,
        "graph_status": graph_status,
        "graph_id": latest_job.id if latest_job else None,
    }


def _validate_enum_list(values: list[str] | None, allowed: frozenset[str], field: str) -> list[str] | None:
    if not values:
        return None
    bad = [v for v in values if v not in allowed]
    if bad:
        raise ApplicationError(422, f"invalid_{field}", f"Unsupported {field} value.")
    return values


def get_nodes_page(
    db: Session,
    graph_id: UUID,
    *,
    kind: str | None = None,
    path_prefix: str | None = None,
    cursor: str | None = None,
    limit: int = 50,
    search: str | None = None,
) -> dict[str, Any]:
    if kind is not None and kind not in VALID_NODE_KINDS:
        raise ApplicationError(422, "invalid_node_kind", "Unsupported node kind.")

    query = select(GraphNode).where(GraphNode.graph_id == graph_id)
    if kind:
        query = query.where(GraphNode.kind == kind)
    if path_prefix:
        query = query.where(GraphNode.path.startswith(path_prefix))
    if search:
        pattern = f"%{search}%"
        query = query.where(
            GraphNode.label.ilike(pattern)
            | GraphNode.path.ilike(pattern)
            | GraphNode.qualified_name.ilike(pattern)
        )

    total = db.scalar(
        select(func.count()).select_from(query.with_only_columns(GraphNode.stable_id).subquery())
    )

    if cursor:
        query = query.where(GraphNode.stable_id > cursor)

    rows = db.scalars(query.order_by(GraphNode.stable_id).limit(limit + 1)).all()
    return {
        "items": [_node_dict(n) for n in rows[:limit]],
        "next_cursor": rows[limit - 1].stable_id if len(rows) > limit else None,
        "total": total,
    }


def get_edges_page(
    db: Session,
    graph_id: UUID,
    *,
    kind: str | None = None,
    source_id: str | None = None,
    target_id: str | None = None,
    resolution: str | None = None,
    confidence: str | None = None,
    is_type_only: bool | None = None,
    cursor: str | None = None,
    limit: int = 50,
) -> dict[str, Any]:
    if kind is not None and kind not in VALID_EDGE_KINDS:
        raise ApplicationError(422, "invalid_edge_kind", "Unsupported edge kind.")
    if resolution is not None and resolution not in VALID_RESOLUTIONS:
        raise ApplicationError(422, "invalid_resolution", "Unsupported resolution value.")
    if confidence is not None and confidence not in VALID_CONFIDENCES:
        raise ApplicationError(422, "invalid_confidence", "Unsupported confidence value.")

    query = select(GraphEdge).where(GraphEdge.graph_id == graph_id)
    if kind:
        query = query.where(GraphEdge.kind == kind)
    if source_id:
        query = query.where(GraphEdge.source_id == source_id)
    if target_id:
        query = query.where(GraphEdge.target_id == target_id)
    if resolution:
        query = query.where(GraphEdge.resolution == resolution)
    if confidence:
        query = query.where(GraphEdge.confidence == confidence)
    if is_type_only is not None:
        query = query.where(GraphEdge.is_type_only == is_type_only)

    total = db.scalar(
        select(func.count()).select_from(query.with_only_columns(GraphEdge.stable_id).subquery())
    )

    if cursor:
        query = query.where(GraphEdge.stable_id > cursor)

    rows = db.scalars(query.order_by(GraphEdge.stable_id).limit(limit + 1)).all()
    return {
        "items": [_edge_dict(e) for e in rows[:limit]],
        "next_cursor": rows[limit - 1].stable_id if len(rows) > limit else None,
        "total": total,
    }


def get_edge_detail(db: Session, graph_id: UUID, edge_id: str) -> dict[str, Any]:
    edge = db.scalar(
        select(GraphEdge).where(GraphEdge.graph_id == graph_id, GraphEdge.stable_id == edge_id)
    )
    if edge is None:
        raise ApplicationError(404, "edge_not_found", "Graph edge not found.")
    src = db.get(GraphNode, (graph_id, edge.source_id))
    tgt = db.get(GraphNode, (graph_id, edge.target_id))
    if src is None or tgt is None:
        raise ApplicationError(404, "edge_not_found", "Graph edge endpoints not found.")
    return {
        "edge": _edge_dict(edge),
        "source_node": _node_dict(src),
        "target_node": _node_dict(tgt),
    }


def get_node_neighborhood(
    db: Session,
    graph_id: UUID,
    node_id: str,
    *,
    depth: int = 1,
    direction: str = "both",
    edge_kinds: list[str] | None = None,
    exclude_type_only: bool = False,
    max_nodes: int = 200,
    max_edges: int = 1000,
    max_allowed_depth: int = 10,
    max_allowed_nodes: int = 500,
) -> dict[str, Any]:
    """Deterministic bounded BFS neighborhood from persisted graph rows."""
    _validate_enum_list(edge_kinds, VALID_EDGE_KINDS, "edge_kind")

    center = db.scalar(
        select(GraphNode).where(GraphNode.graph_id == graph_id, GraphNode.stable_id == node_id)
    )
    if center is None:
        raise ApplicationError(404, "node_not_found", "Graph node not found.")

    eff_depth = max(1, min(depth, max_allowed_depth))
    eff_nodes = max(1, min(max_nodes, max_allowed_nodes))
    eff_edges = max(1, min(max_edges, 2000))

    visited: set[str] = {node_id}
    frontier: set[str] = {node_id}
    truncated = False
    depth_reached = 0

    for step in range(eff_depth):
        next_frontier: set[str] = set()
        for nid in sorted(frontier):
            neighbors: set[str] = set()
            if direction in ("out", "both"):
                out_q = select(GraphEdge.target_id).where(
                    GraphEdge.graph_id == graph_id,
                    GraphEdge.source_id == nid,
                )
                if edge_kinds:
                    out_q = out_q.where(GraphEdge.kind.in_(edge_kinds))
                if exclude_type_only:
                    out_q = out_q.where(GraphEdge.is_type_only.is_(False))
                neighbors.update(db.scalars(out_q).all())

            if direction in ("in", "both"):
                in_q = select(GraphEdge.source_id).where(
                    GraphEdge.graph_id == graph_id,
                    GraphEdge.target_id == nid,
                )
                if edge_kinds:
                    in_q = in_q.where(GraphEdge.kind.in_(edge_kinds))
                if exclude_type_only:
                    in_q = in_q.where(GraphEdge.is_type_only.is_(False))
                neighbors.update(db.scalars(in_q).all())

            for neighbor in sorted(neighbors):
                if neighbor not in visited:
                    if len(visited) >= eff_nodes:
                        truncated = True
                        break
                    visited.add(neighbor)
                    next_frontier.add(neighbor)
            if truncated:
                break

        if next_frontier:
            depth_reached = step + 1
        if truncated or not next_frontier:
            break
        frontier = next_frontier

    visited_sorted = sorted(visited)
    node_rows = db.scalars(
        select(GraphNode)
        .where(GraphNode.graph_id == graph_id, GraphNode.stable_id.in_(visited_sorted))
        .order_by(GraphNode.stable_id)
    ).all()

    edge_q = select(GraphEdge).where(
        GraphEdge.graph_id == graph_id,
        GraphEdge.source_id.in_(visited_sorted),
        GraphEdge.target_id.in_(visited_sorted),
    )
    if edge_kinds:
        edge_q = edge_q.where(GraphEdge.kind.in_(edge_kinds))
    if exclude_type_only:
        edge_q = edge_q.where(GraphEdge.is_type_only.is_(False))

    edge_rows = db.scalars(edge_q.order_by(GraphEdge.stable_id).limit(eff_edges + 1)).all()
    if len(edge_rows) > eff_edges:
        truncated = True
        edge_rows = edge_rows[:eff_edges]

    return {
        "center_id": node_id,
        "nodes": [_node_dict(n) for n in node_rows],
        "edges": [_edge_dict(e) for e in edge_rows],
        "depth_reached": depth_reached,
        "truncated": truncated,
        "limits": {
            "center_node_id": node_id,
            "depth": eff_depth,
            "direction": direction,
            "max_nodes": eff_nodes,
            "max_edges": eff_edges,
            "edge_kinds": edge_kinds,
            "exclude_type_only": exclude_type_only,
        },
    }


def get_graph_projection(
    db: Session,
    graph: DependencyGraph,
    *,
    center_node_id: str | None = None,
    depth: int = 1,
    direction: str = "both",
    kinds: list[str] | None = None,
    edge_kinds: list[str] | None = None,
    exclude_type_only: bool = False,
    max_nodes: int = 200,
    max_edges: int = 500,
    max_allowed_depth: int = 10,
    max_allowed_nodes: int = 500,
) -> dict[str, Any]:
    """Build bounded React Flow projection DTO for GET /graph."""
    _validate_enum_list(kinds, VALID_NODE_KINDS, "node_kind")
    _validate_enum_list(edge_kinds, VALID_EDGE_KINDS, "edge_kind")

    summary = get_graph_summary(graph)
    eff_nodes = max(1, min(max_nodes, max_allowed_nodes))
    eff_edges = max(1, min(max_edges, 2000))
    eff_depth = max(1, min(depth, max_allowed_depth))

    if center_node_id is not None:
        nbr = get_node_neighborhood(
            db,
            graph.id,
            center_node_id,
            depth=eff_depth,
            direction=direction,
            edge_kinds=edge_kinds,
            exclude_type_only=exclude_type_only,
            max_nodes=eff_nodes,
            max_edges=eff_edges,
            max_allowed_depth=max_allowed_depth,
            max_allowed_nodes=max_allowed_nodes,
        )
        nodes = nbr["nodes"]
        if kinds:
            allowed_k = set(kinds)
            nodes = [n for n in nodes if n["kind"] in allowed_k]
            kept_ids = {n["id"] for n in nodes}
            edges = [e for e in nbr["edges"] if e["source"] in kept_ids and e["target"] in kept_ids]
        else:
            edges = nbr["edges"]
        return {
            "run_id": graph.analysis_run_id,
            "graph_id": graph.id,
            "version": graph.version,
            "summary": summary,
            "nodes": nodes,
            "edges": edges,
            "limits": {
                "center_node_id": center_node_id,
                "depth": eff_depth,
                "direction": direction,
                "max_nodes": eff_nodes,
                "max_edges": eff_edges,
                "kinds": kinds,
                "edge_kinds": edge_kinds,
                "exclude_type_only": exclude_type_only,
            },
            "truncated": nbr["truncated"] or graph.truncated,
            "diagnostics": graph.diagnostics,
        }

    # Global bounded overview projection: default to module-level entities if unfiltered
    effective_kinds = kinds or ["file", "external", "unresolved"]
    node_q = select(GraphNode).where(
        GraphNode.graph_id == graph.id,
        GraphNode.kind.in_(effective_kinds),
    )
    node_rows = db.scalars(
        node_q.order_by((GraphNode.fan_in + GraphNode.fan_out).desc(), GraphNode.path, GraphNode.stable_id)
        .limit(eff_nodes + 1)
    ).all()
    nodes_truncated = len(node_rows) > eff_nodes
    selected_nodes = node_rows[:eff_nodes]
    node_ids = [n.stable_id for n in selected_nodes]

    edge_rows: list[GraphEdge] = []
    edges_truncated = False
    if node_ids:
        edge_q = select(GraphEdge).where(
            GraphEdge.graph_id == graph.id,
            GraphEdge.source_id.in_(node_ids),
            GraphEdge.target_id.in_(node_ids),
        )
        if edge_kinds:
            edge_q = edge_q.where(GraphEdge.kind.in_(edge_kinds))
        if exclude_type_only:
            edge_q = edge_q.where(GraphEdge.is_type_only.is_(False))
        fetched = db.scalars(edge_q.order_by(GraphEdge.stable_id).limit(eff_edges + 1)).all()
        edges_truncated = len(fetched) > eff_edges
        edge_rows = fetched[:eff_edges]

    any_excluded_kind = len(effective_kinds) < len(VALID_NODE_KINDS) and graph.node_count > len(selected_nodes)
    return {
        "run_id": graph.analysis_run_id,
        "graph_id": graph.id,
        "version": graph.version,
        "summary": summary,
        "nodes": [_node_dict(n) for n in selected_nodes],
        "edges": [_edge_dict(e) for e in edge_rows],
        "limits": {
            "center_node_id": None,
            "depth": None,
            "direction": None,
            "max_nodes": eff_nodes,
            "max_edges": eff_edges,
            "kinds": effective_kinds,
            "edge_kinds": edge_kinds,
            "exclude_type_only": exclude_type_only,
        },
        "truncated": graph.truncated or nodes_truncated or edges_truncated or any_excluded_kind,
        "diagnostics": graph.diagnostics,
    }


def get_files_page(
    db: Session,
    run_id: UUID,
    *,
    language: str | None = None,
    status: str | None = None,
    cursor: str | None = None,
    limit: int = 50,
) -> dict[str, Any]:
    query = select(AnalysisFile).where(AnalysisFile.run_id == run_id)
    if language:
        query = query.where(AnalysisFile.language == language)
    if status:
        query = query.where(AnalysisFile.status == status)
    total = db.scalar(
        select(func.count()).select_from(query.with_only_columns(AnalysisFile.path).subquery())
    )
    if cursor:
        query = query.where(AnalysisFile.path > cursor)
    rows = db.scalars(query.order_by(AnalysisFile.path).limit(limit + 1)).all()
    items = [
        {
            "path": f.path,
            "language": f.language,
            "status": f.status,
            "size": f.size,
            "sha256": f.sha256,
        }
        for f in rows[:limit]
    ]
    return {
        "items": items,
        "next_cursor": rows[limit - 1].path if len(rows) > limit else None,
        "total": total,
    }


def _safe_relative_path(raw_path: str) -> str:
    cleaned = raw_path.strip().lstrip("/")
    if not cleaned or cleaned.startswith("../") or "/../" in cleaned or cleaned == "..":
        raise ApplicationError(422, "invalid_path", "Path must stay relative to snapshot root.")
    norm = posixpath.normpath(cleaned)
    if norm == ".." or norm.startswith("../") or norm.startswith("/"):
        raise ApplicationError(422, "invalid_path", "Path must stay relative to snapshot root.")
    return norm


def get_file_detail(db: Session, run_id: UUID, raw_path: str) -> dict[str, Any]:
    """File declarations, imports, exports, diagnostics and graph edges (never internal paths)."""
    path = _safe_relative_path(raw_path)
    file = db.scalar(
        select(AnalysisFile).where(AnalysisFile.run_id == run_id, AnalysisFile.path == path)
    )
    if file is None:
        raise ApplicationError(404, "file_not_found", "File not found in this analysis run.")

    entries = db.scalars(
        select(StructuralEntry)
        .where(StructuralEntry.run_id == run_id, StructuralEntry.path == path)
        .order_by(StructuralEntry.ordinal)
    ).all()

    symbols, imports, exports, diagnostics = [], [], [], []
    for e in entries:
        item = {
            "name": e.name,
            "kind": e.kind,
            "ordinal": e.ordinal,
            "start_line": e.start_line,
            "end_line": e.end_line,
            "start_column": e.start_column,
            "end_column": e.end_column,
        }
        if e.category == "symbol":
            item.update(stable_id=e.stable_id, qualified_name=e.qualified_name, parent_id=e.parent_id)
            symbols.append(item)
        elif e.category == "import":
            item.update(specifier=e.specifier, original=e.original)
            imports.append(item)
        elif e.category == "export":
            item.update(specifier=e.specifier, original=e.original)
            exports.append(item)
        elif e.category == "diagnostic":
            diagnostics.append(item)

    incoming_edges: list[dict[str, Any]] = []
    outgoing_edges: list[dict[str, Any]] = []
    published = db.scalar(
        select(DependencyGraph).where(
            DependencyGraph.analysis_run_id == run_id,
            DependencyGraph.metrics.isnot(None),
        )
    )
    if published is not None:
        file_nid = _node_id("file", path)
        in_rows = db.scalars(
            select(GraphEdge)
            .where(GraphEdge.graph_id == published.id, GraphEdge.target_id == file_nid)
            .order_by(GraphEdge.stable_id)
            .limit(100)
        ).all()
        out_rows = db.scalars(
            select(GraphEdge)
            .where(GraphEdge.graph_id == published.id, GraphEdge.source_id == file_nid)
            .order_by(GraphEdge.stable_id)
            .limit(100)
        ).all()
        incoming_edges = [_edge_dict(edge) for edge in in_rows]
        outgoing_edges = [_edge_dict(edge) for edge in out_rows]

    return {
        "path": file.path,
        "language": file.language,
        "status": file.status,
        "size": file.size,
        "sha256": file.sha256,
        "symbols": symbols,
        "imports": imports,
        "exports": exports,
        "diagnostics": diagnostics,
        "incoming_edges": incoming_edges,
        "outgoing_edges": outgoing_edges,
    }


def get_symbols_page(
    db: Session,
    run_id: UUID,
    *,
    path: str | None = None,
    kind: str | None = None,
    search: str | None = None,
    cursor: str | None = None,
    limit: int = 50,
) -> dict[str, Any]:
    query = select(StructuralEntry).where(
        StructuralEntry.run_id == run_id,
        StructuralEntry.category == "symbol",
    )
    if path:
        query = query.where(StructuralEntry.path == path)
    if kind:
        query = query.where(StructuralEntry.kind == kind)
    if search:
        pattern = f"%{search}%"
        query = query.where(
            StructuralEntry.name.ilike(pattern) | StructuralEntry.qualified_name.ilike(pattern)
        )
    total = db.scalar(
        select(func.count()).select_from(query.with_only_columns(StructuralEntry.stable_id).subquery())
    )
    if cursor:
        query = query.where(StructuralEntry.stable_id > cursor)
    rows = db.scalars(query.order_by(StructuralEntry.stable_id).limit(limit + 1)).all()
    items = [
        {
            "stable_id": s.stable_id,
            "name": s.name,
            "qualified_name": s.qualified_name,
            "kind": s.kind,
            "path": s.path,
            "start_line": s.start_line,
            "end_line": s.end_line,
            "parent_id": s.parent_id,
        }
        for s in rows[:limit]
    ]
    return {
        "items": items,
        "next_cursor": rows[limit - 1].stable_id if len(rows) > limit else None,
        "total": total,
    }


def get_symbol_detail(db: Session, run_id: UUID, stable_id: str) -> dict[str, Any]:
    entry = db.scalar(
        select(StructuralEntry).where(
            StructuralEntry.run_id == run_id,
            StructuralEntry.category == "symbol",
            StructuralEntry.stable_id == stable_id,
        )
    )
    if entry is None:
        raise ApplicationError(404, "symbol_not_found", "Symbol not found.")

    children = db.scalars(
        select(StructuralEntry)
        .where(StructuralEntry.run_id == run_id, StructuralEntry.parent_id == stable_id)
        .order_by(StructuralEntry.ordinal)
    ).all()
    child_list = [
        {
            "stable_id": c.stable_id,
            "name": c.name,
            "kind": c.kind,
            "qualified_name": c.qualified_name,
            "start_line": c.start_line,
            "end_line": c.end_line,
        }
        for c in children
    ]

    incoming: list[dict[str, Any]] = []
    outgoing: list[dict[str, Any]] = []
    published = db.scalar(
        select(DependencyGraph).where(
            DependencyGraph.analysis_run_id == run_id,
            DependencyGraph.metrics.isnot(None),
        )
    )
    if published is not None:
        in_edges = db.scalars(
            select(GraphEdge)
            .where(GraphEdge.graph_id == published.id, GraphEdge.target_id == stable_id)
            .order_by(GraphEdge.stable_id)
            .limit(100)
        ).all()
        out_edges = db.scalars(
            select(GraphEdge)
            .where(GraphEdge.graph_id == published.id, GraphEdge.source_id == stable_id)
            .order_by(GraphEdge.stable_id)
            .limit(100)
        ).all()
        incoming = [_edge_dict(e) for e in in_edges]
        outgoing = [_edge_dict(e) for e in out_edges]

    return {
        "stable_id": entry.stable_id,
        "name": entry.name,
        "qualified_name": entry.qualified_name,
        "kind": entry.kind,
        "path": entry.path,
        "start_line": entry.start_line,
        "end_line": entry.end_line,
        "parent_id": entry.parent_id,
        "children": child_list,
        "incoming_edges": incoming,
        "outgoing_edges": outgoing,
    }


def get_circular_dependencies(graph: DependencyGraph) -> dict[str, Any]:
    metrics = graph.metrics or {}
    cycles = metrics.get("circular_dependencies") or []
    total_sccs = int(metrics.get("strongly_connected_components", len(cycles)))
    return {
        "count": total_sccs,
        "truncated": total_sccs > len(cycles),
        "cycles": cycles,
    }
