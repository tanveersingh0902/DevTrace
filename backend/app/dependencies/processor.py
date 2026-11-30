"""Durable worker processor for DEPENDENCY_GRAPH jobs."""
from __future__ import annotations

import time
from typing import Any

from sqlalchemy import select

from app.dependencies.graph import (
    GraphLimits,
    build_graph,
    validate_graph,
)
from app.dependencies.resolver import (
    PathAliasConfig,
    parse_tsconfig_aliases,
    resolve_structural_entries,
)
from app.core.bulk import copy_rows
from app.models import Job, RepositorySnapshot
from app.models.analysis import AnalysisFile, AnalysisRun, StructuralEntry
from app.models.graph import DependencyGraph, GraphEdge, GraphNode
from app.models.job import JobKind, JobStatus
from app.models.project import Role
from app.source.storage import LocalStorage
from app.workers.errors import JobTimeout, WorkerError

GRAPH_VERSION = "depgraph-2"
# depgraph-1 output is unchanged for JS/TS runs; depgraph-2 adds Python and resolution-quality metrics.
SUPPORTED_GRAPH_VERSIONS = ("depgraph-1", "depgraph-2")
MAX_BUFFERED_SOURCE_BYTES = 16 * 1024 * 1024


def graph_configuration(settings) -> dict[str, Any]:
    """Snapshot effective graph limits into the durable job record."""
    return {
        "max_nodes": settings.graph_max_nodes,
        "max_edges": settings.graph_max_edges,
        "max_traversal_depth": settings.graph_max_traversal_depth,
        "max_neighborhood_size": settings.graph_max_neighborhood_size,
        "max_scc_report": settings.graph_max_scc_report,
        "execution_seconds": settings.job_timeout_seconds,
    }


def process(projects, settings, claim, lease, finalizer) -> None:
    """Execute a claimed DEPENDENCY_GRAPH job with fenced atomic publication."""
    db = projects.db
    projects.require(claim.project_id, Role.MEMBER)

    graph_row = db.get(DependencyGraph, claim.job_id)
    if graph_row is None or graph_row.version not in SUPPORTED_GRAPH_VERSIONS:
        raise WorkerError("graph_version_unavailable")
    if graph_row.metrics is not None:
        raise WorkerError("graph_already_published")

    run_id = graph_row.analysis_run_id
    structural_job = db.get(Job, run_id)
    analysis_run = db.get(AnalysisRun, run_id)
    if (
        structural_job is None
        or structural_job.kind != JobKind.STRUCTURAL
        or structural_job.status != JobStatus.SUCCEEDED
        or structural_job.project_id != claim.project_id
        or analysis_run is None
        or analysis_run.counts is None
    ):
        raise WorkerError("analysis_incomplete")

    snapshot = db.get(RepositorySnapshot, structural_job.input_snapshot_id)
    if snapshot is None or snapshot.storage_ref != snapshot.id.hex:
        raise WorkerError("snapshot_integrity")

    # Load structural entries and file inventory from completed structural run
    entries = db.execute(
        select(StructuralEntry.__table__)
        .where(StructuralEntry.run_id == run_id)
        .order_by(StructuralEntry.path, StructuralEntry.ordinal)
    ).mappings().all()
    entry_dicts = [dict(row) for row in entries]

    analysis_files = db.scalars(
        select(AnalysisFile).where(AnalysisFile.run_id == run_id).order_by(AnalysisFile.path)
    ).all()

    file_paths = frozenset(f.path for f in analysis_files if f.language is not None)
    file_metadata = {
        f.path: {
            "language": f.language,
            "file_status": f.status,
            "size": f.size,
            "sha256": f.sha256,
        }
        for f in analysis_files
        if f.language is not None
    }
    files_with_links = {
        e.get("path", "") for e in entry_dicts if e.get("category") in ("import", "export")
    }

    limits_cfg = dict(graph_row.configuration or {})
    graph_version = graph_row.version
    run_cfg = dict(analysis_run.configuration or {})
    source = (snapshot.id, snapshot.content_digest, snapshot.file_count, snapshot.total_size)
    db.rollback()

    exec_seconds = float(limits_cfg.get("execution_seconds", settings.job_timeout_seconds))
    deadline = time.monotonic() + exec_seconds

    def checkpoint() -> None:
        lease.check()
        if time.monotonic() >= deadline:
            raise JobTimeout()

    lease.stage("EXTRACTING")

    # Passively inspect verified snapshot files for static tsconfig/jsconfig aliases
    # and type-only import/export declaration modifiers without executing any code.
    storage = LocalStorage(settings.snapshot_storage_root)
    config_candidates: list[tuple[str, bytes]] = []
    source_bodies: dict[str, bytes] = {}
    buffered_bytes = 0

    for entry, body in storage.verified_files(*source, run_cfg, checkpoint):
        checkpoint()
        if body is None:
            continue
        path = entry["path"]
        base_name = path.rsplit("/", 1)[-1]
        if base_name in ("tsconfig.json", "jsconfig.json"):
            config_candidates.append((path, body))
        elif path in files_with_links and buffered_bytes + len(body) <= MAX_BUFFERED_SOURCE_BYTES:
            source_bodies[path] = body
            buffered_bytes += len(body)

    path_aliases: PathAliasConfig | None = None
    extra_diagnostics: list[dict[str, Any]] = []
    if config_candidates:
        # Prefer root tsconfig.json, then jsconfig.json, then shallowest path
        config_candidates.sort(
            key=lambda item: (
                item[0].count("/"),
                0 if item[0].endswith("tsconfig.json") else 1,
                item[0],
            )
        )
        for cfg_path, cfg_bytes in config_candidates[:1]:
            parsed_cfg, cfg_diag = parse_tsconfig_aliases(cfg_bytes, cfg_path)
            if cfg_diag:
                extra_diagnostics.append({"kind": "alias_config", "path": cfg_path, "detail": cfg_diag})
            if parsed_cfg is not None:
                path_aliases = parsed_cfg

    relationships, res_diagnostics = resolve_structural_entries(
        entry_dicts,
        file_paths,
        path_aliases=path_aliases,
        source_bodies=source_bodies,
    )
    checkpoint()

    limit_fields = {k: v for k, v in limits_cfg.items() if k in GraphLimits.__dataclass_fields__}
    limits = GraphLimits(**limit_fields)

    result = build_graph(
        relationships,
        entry_dicts,
        file_paths,
        file_metadata=file_metadata,
        limits=limits,
        checkpoint=checkpoint,
    )
    issues = validate_graph(result.graph)
    if issues:
        raise WorkerError("graph_integrity")

    combined_diags = [*extra_diagnostics, *result.diagnostics, *res_diagnostics]

    lease.stage("PUBLISHING")
    projects.require(claim.project_id, Role.MEMBER, write=True)
    checkpoint()

    # Guard against duplicate publication for the same completed structural run
    already_published = db.scalar(
        select(DependencyGraph.id).where(
            DependencyGraph.analysis_run_id == run_id,
            DependencyGraph.metrics.isnot(None),
        )
    )
    if already_published is not None:
        raise WorkerError("graph_already_published")

    live_graph = db.get(DependencyGraph, claim.job_id)
    live_snapshot = db.get(RepositorySnapshot, source[0])
    if live_graph is None or live_snapshot is None:
        raise WorkerError("snapshot_integrity")

    # Verify fence and mark job succeeded atomically in the publishing transaction
    finalizer(db, live_snapshot, True)
    db.flush()  # the seal trigger requires the SUCCEEDED job row before metrics are written

    G = result.graph
    in_degrees = dict(G.in_degree())
    out_degrees = dict(G.out_degree())

    # Uniform dictionaries published with COPY: no ORM objects, no per-row parameter binding.
    nodes = [
        dict(
            graph_id=claim.job_id,
            stable_id=nid,
            kind=data.get("kind", "file"),
            path=data.get("path", "")[:240],
            label=data.get("label", ""),
            name=data.get("name"),
            qualified_name=data.get("qualified_name"),
            symbol_kind=data.get("symbol_kind"),
            language=data.get("language"),
            fan_in=in_degrees.get(nid, 0),
            fan_out=out_degrees.get(nid, 0),
            metadata_=data.get("metadata"),
        )
        for nid, data in sorted(G.nodes(data=True), key=lambda item: item[0])
    ]
    copy_rows(db, GraphNode, nodes)

    edges = [
        dict(
            graph_id=claim.job_id,
            stable_id=key,
            source_id=u,
            target_id=v,
            kind=data.get("kind", "dependency"),
            import_kind=data.get("import_kind"),
            imported_name=data.get("imported_name"),
            local_name=data.get("local_name"),
            original_name=data.get("original_name"),
            specifier=data.get("specifier"),
            resolution=data.get("resolution"),
            confidence=data.get("confidence", "high"),
            is_type_only=data.get("is_type_only", False),
            evidence=data.get("evidence"),
            source_line=data.get("source_line"),
            source_column=data.get("source_column"),
            end_line=data.get("end_line"),
            end_column=data.get("end_column"),
            metadata_=data.get("metadata"),
        )
        for u, v, key, data in sorted(G.edges(keys=True, data=True), key=lambda e: (e[0], e[1], e[2]))
    ]
    copy_rows(db, GraphEdge, edges)

    live_graph.node_count = result.node_count
    live_graph.edge_count = result.edge_count
    live_graph.file_count = result.file_count
    live_graph.module_count = result.module_count
    live_graph.symbol_count = result.symbol_count
    live_graph.external_count = result.external_count
    live_graph.unresolved_count = result.unresolved_count
    live_graph.truncated = result.truncated
    live_graph.diagnostics = combined_diags if combined_diags else None
    db.flush()

    # Setting metrics last seals the graph via protect_graph_output trigger
    metrics = dict(result.metrics)
    if graph_version != "depgraph-1":
        metrics["resolution_quality"] = resolution_quality(relationships, file_metadata)
    live_graph.metrics = metrics
    db.commit()


def resolution_quality(relationships, file_metadata) -> dict[str, Any]:
    """Per-language resolution/confidence counts and explicit cross-language boundaries.

    A cross-language boundary is a resolved import whose target file is in another language
    family. Nothing is inferred for unresolved references; they are only counted.
    """
    from app.analysis.engine import FAMILIES

    by_language: dict[str, dict[str, dict[str, int]]] = {}
    boundaries: list[dict[str, str]] = []
    for rel in relationships:
        if rel.relationship_type.value not in ("import", "re_export"):
            continue
        language = file_metadata.get(rel.source_path, {}).get("language") or "unknown"
        bucket = by_language.setdefault(language, {"resolution": {}, "confidence": {}})
        for group, value in (("resolution", rel.resolution.value), ("confidence", rel.confidence.value)):
            bucket[group][value] = bucket[group].get(value, 0) + 1
        target_language = file_metadata.get(rel.target_path or "", {}).get("language")
        if (target_language and FAMILIES.get(target_language) != FAMILIES.get(language)
                and len(boundaries) < 100):
            boundaries.append({"source": rel.source_path, "target": rel.target_path,
                               "source_language": language, "target_language": target_language})
    for bucket in by_language.values():
        total = sum(bucket["resolution"].values())
        local = bucket["resolution"].get("resolved", 0)
        unknown = bucket["resolution"].get("unresolved", 0) + bucket["resolution"].get("ambiguous", 0)
        bucket["total"] = total
        bucket["resolved_ratio"] = round(local / total, 4) if total else None
        bucket["uncertain_ratio"] = round(unknown / total, 4) if total else None
    return {"by_language": dict(sorted(by_language.items())), "cross_language_boundaries": boundaries}
