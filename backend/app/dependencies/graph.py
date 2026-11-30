"""NetworkX-based dependency graph construction, validation, metrics and traversal.

Constructs deterministic directed multigraphs (nx.MultiDiGraph) from resolved
static dependency relationships. Keeps static structural/dependency semantics
explicitly separate from any runtime execution inference.
"""
from __future__ import annotations

import hashlib
import json
from collections import Counter
from dataclasses import dataclass, field
from enum import StrEnum
from typing import Any, Callable

import networkx as nx

from app.dependencies.resolver import (
    Confidence,
    RelationshipType,
    ResolvedRelationship,
    ResolutionKind,
)


class NodeKind(StrEnum):
    FILE = "file"
    MODULE = "module"
    SYMBOL = "symbol"
    EXTERNAL = "external"
    UNRESOLVED = "unresolved"


class EdgeKind(StrEnum):
    IMPORT = "import"
    EXPORT = "export"
    RE_EXPORT = "re_export"
    CONTAINMENT = "containment"
    DEPENDENCY = "dependency"


DEPENDENCY_EDGE_KINDS: frozenset[str] = frozenset({
    EdgeKind.IMPORT.value,
    EdgeKind.RE_EXPORT.value,
    EdgeKind.DEPENDENCY.value,
})

CONFIDENCE_RANK: dict[str, int] = {
    Confidence.NONE.value: 0,
    Confidence.LOW.value: 1,
    Confidence.MEDIUM.value: 2,
    Confidence.HIGH.value: 3,
}


@dataclass(frozen=True)
class GraphLimits:
    max_nodes: int = 50_000
    max_edges: int = 200_000
    max_traversal_depth: int = 10
    max_neighborhood_size: int = 500
    max_neighborhood_edges: int = 2000
    max_scc_report: int = 100
    max_config_bytes: int = 262_144


def _node_id(kind: str, path: str, name: str | None = None) -> str:
    """Deterministic 32-char node identity from (kind, path, name)."""
    key = json.dumps([kind, path, name], separators=(",", ":"))
    return hashlib.sha256(key.encode()).hexdigest()[:32]


def _edge_id(
    source: str,
    target: str,
    rel_type: str,
    specifier: str | None,
    name: str | None,
    ordinal: int = 0,
) -> str:
    """Deterministic 32-char edge identity preserving MultiDiGraph multiplicity."""
    key = json.dumps([source, target, rel_type, specifier, name, ordinal], separators=(",", ":"))
    return hashlib.sha256(key.encode()).hexdigest()[:32]


@dataclass
class GraphResult:
    """Result of graph construction, metrics and integrity validation."""
    graph: nx.MultiDiGraph
    node_count: int = 0
    edge_count: int = 0
    file_count: int = 0
    module_count: int = 0
    symbol_count: int = 0
    external_count: int = 0
    unresolved_count: int = 0
    diagnostics: list[dict[str, Any]] = field(default_factory=list)
    truncated: bool = False
    metrics: dict[str, Any] = field(default_factory=dict)


def build_graph(
    relationships: list[ResolvedRelationship],
    structural_entries: list[dict[str, Any]],
    file_paths: frozenset[str],
    *,
    file_metadata: dict[str, dict[str, Any]] | None = None,
    limits: GraphLimits | None = None,
    checkpoint: Callable[[], None] | None = None,
) -> GraphResult:
    """Build a deterministic NetworkX MultiDiGraph from resolved relationships.

    Nodes: file, module, symbol, external, unresolved (including ambiguous refs).
    Edges: import, export, re_export, containment, dependency.
    """
    limits = limits or GraphLimits()
    file_metadata = file_metadata or {}
    G = nx.MultiDiGraph()
    result = GraphResult(graph=G)

    def tick() -> None:
        if checkpoint is not None:
            checkpoint()

    # ── 1. File nodes ───────────────────────────────────────────────────
    for path in sorted(file_paths):
        tick()
        if G.number_of_nodes() >= limits.max_nodes:
            result.truncated = True
            result.diagnostics.append({
                "kind": "node_limit",
                "detail": f"stopped adding nodes at max_nodes={limits.max_nodes}",
            })
            break
        nid = _node_id(NodeKind.FILE.value, path)
        fmeta = file_metadata.get(path, {})
        G.add_node(
            nid,
            kind=NodeKind.FILE.value,
            path=path,
            label=path,
            name=path.rsplit("/", 1)[-1],
            language=fmeta.get("language"),
            metadata={k: v for k, v in fmeta.items() if k != "language"} or None,
            stable_id=nid,
        )
        result.file_count += 1

    # ── 2. Module nodes (one per structural module entry) ───────────────
    module_by_path: dict[str, str] = {}
    sorted_entries = sorted(
        structural_entries,
        key=lambda e: (e.get("path", ""), int(e.get("ordinal", 0))),
    )
    for entry in sorted_entries:
        tick()
        if entry.get("category") != "module":
            continue
        if G.number_of_nodes() >= limits.max_nodes:
            result.truncated = True
            break
        path = entry.get("path", "")
        if not path or path in module_by_path:
            continue
        mid = _node_id(NodeKind.MODULE.value, path)
        meta: dict[str, Any] = {}
        if "start_line" in entry:
            meta["start_line"] = entry["start_line"]
            meta["end_line"] = entry["end_line"]
        G.add_node(
            mid,
            kind=NodeKind.MODULE.value,
            path=path,
            label=f"module:{path}",
            name=path.rsplit("/", 1)[-1],
            language=entry.get("kind"),
            metadata=meta or None,
            stable_id=mid,
        )
        module_by_path[path] = mid
        result.module_count += 1

    # ── 3. Symbol nodes ─────────────────────────────────────────────────
    for entry in sorted_entries:
        tick()
        if G.number_of_nodes() >= limits.max_nodes:
            result.truncated = True
            break
        if entry.get("category") == "symbol" and entry.get("stable_id"):
            sid = entry["stable_id"]
            if sid in G:
                continue
            meta = {}
            if "start_line" in entry:
                meta["start_line"] = entry["start_line"]
                meta["end_line"] = entry["end_line"]
            G.add_node(
                sid,
                kind=NodeKind.SYMBOL.value,
                path=entry.get("path", ""),
                label=entry.get("qualified_name") or entry.get("name", ""),
                name=entry.get("name"),
                qualified_name=entry.get("qualified_name"),
                symbol_kind=entry.get("kind"),
                language=(file_metadata.get(entry.get("path", ""), {})).get("language"),
                metadata=meta or None,
                stable_id=sid,
            )
            result.symbol_count += 1

    # ── 4. External and unresolved/ambiguous nodes ──────────────────────
    external_meta: dict[str, bool] = {}
    unresolved_meta: dict[tuple[str, str], dict[str, Any]] = {}

    for rel in relationships:
        if rel.resolution == ResolutionKind.EXTERNAL and rel.external_package:
            external_meta[rel.external_package] = (
                external_meta.get(rel.external_package, False) or rel.is_builtin
            )
        elif rel.resolution in (ResolutionKind.UNRESOLVED, ResolutionKind.AMBIGUOUS):
            key = (rel.source_path, rel.specifier or "")
            existing = unresolved_meta.get(key)
            entry_meta = {
                "resolution": rel.resolution.value,
                "candidates": list(rel.candidates),
                "reason": rel.evidence,
            }
            if existing is None:
                unresolved_meta[key] = entry_meta

    for pkg in sorted(external_meta):
        tick()
        if G.number_of_nodes() >= limits.max_nodes:
            result.truncated = True
            break
        nid = _node_id(NodeKind.EXTERNAL.value, pkg)
        is_builtin = external_meta[pkg]
        G.add_node(
            nid,
            kind=NodeKind.EXTERNAL.value,
            path=pkg,
            label=pkg,
            name=pkg,
            metadata={"builtin": True} if is_builtin else None,
            stable_id=nid,
        )
        result.external_count += 1

    for src_path, spec in sorted(unresolved_meta):
        tick()
        if G.number_of_nodes() >= limits.max_nodes:
            result.truncated = True
            break
        meta = unresolved_meta[(src_path, spec)]
        nid = _node_id(NodeKind.UNRESOLVED.value, src_path, spec)
        is_ambig = meta["resolution"] == ResolutionKind.AMBIGUOUS.value
        label = (
            f"? {spec} (ambiguous: {len(meta['candidates'])})"
            if is_ambig
            else f"? {spec}"
        )
        G.add_node(
            nid,
            kind=NodeKind.UNRESOLVED.value,
            path=spec,
            label=label,
            name=spec,
            metadata=meta,
            stable_id=nid,
        )
        result.unresolved_count += 1

    # ── 5. Edges (ordered deterministically) ────────────────────────────
    edge_ordinals: Counter[tuple[str, str, str, str | None, str | None]] = Counter()
    dependency_summary: dict[tuple[str, str], dict[str, Any]] = {}
    # MultiDiGraph.number_of_edges() is O(E); counting here keeps graph construction linear.
    edge_total = [G.number_of_edges()]

    def _add_edge(
        u: str,
        v: str,
        kind: EdgeKind,
        *,
        specifier: str | None = None,
        imported_name: str | None = None,
        local_name: str | None = None,
        original_name: str | None = None,
        import_kind: str | None = None,
        resolution: str | None = ResolutionKind.RESOLVED.value,
        confidence: str = Confidence.HIGH.value,
        is_type_only: bool = False,
        evidence: str = "",
        span_data: dict[str, int] | None = None,
        metadata: dict[str, Any] | None = None,
    ) -> bool:
        if edge_total[0] >= limits.max_edges:
            if not result.truncated:
                result.truncated = True
                result.diagnostics.append({
                    "kind": "edge_limit",
                    "detail": f"stopped adding edges at max_edges={limits.max_edges}",
                })
            return False

        sig = (u, v, kind.value, specifier, imported_name)
        ordinal = edge_ordinals[sig]
        edge_ordinals[sig] += 1
        eid = _edge_id(u, v, kind.value, specifier, imported_name, ordinal)

        attrs: dict[str, Any] = {
            "kind": kind.value,
            "import_kind": import_kind,
            "imported_name": imported_name,
            "local_name": local_name,
            "original_name": original_name,
            "specifier": specifier,
            "resolution": resolution,
            "confidence": confidence,
            "is_type_only": is_type_only,
            "evidence": evidence or kind.value,
            "stable_id": eid,
            "metadata": metadata,
        }
        if span_data:
            attrs.update(span_data)
        if not G.has_edge(u, v, key=eid):
            edge_total[0] += 1
        G.add_edge(u, v, key=eid, **attrs)
        return True

    # 5a. Containment: file -> module -> top-level symbol -> child symbol
    for path, mid in sorted(module_by_path.items()):
        tick()
        fid = _node_id(NodeKind.FILE.value, path)
        if fid in G and mid in G:
            _add_edge(
                fid,
                mid,
                EdgeKind.CONTAINMENT,
                imported_name=path,
                evidence="file contains parsed module",
                metadata={"relationship_mode": "structural"},
            )

    for entry in sorted_entries:
        tick()
        if entry.get("category") != "symbol" or not entry.get("stable_id"):
            continue
        child_id = entry["stable_id"]
        if child_id not in G:
            continue
        parent_raw = entry.get("parent_id")
        path = entry.get("path", "")
        if parent_raw:
            parent_id = parent_raw
            evidence = "lexical symbol containment"
        else:
            parent_id = module_by_path.get(path) or _node_id(NodeKind.FILE.value, path)
            evidence = "module lexical containment"

        if parent_id in G and parent_id != child_id:
            span = (
                {
                    "source_line": entry["start_line"],
                    "source_column": entry["start_column"],
                    "end_line": entry["end_line"],
                    "end_column": entry["end_column"],
                }
                if "start_line" in entry
                else None
            )
            _add_edge(
                parent_id,
                child_id,
                EdgeKind.CONTAINMENT,
                imported_name=entry.get("name"),
                evidence=evidence,
                span_data=span,
                metadata={"relationship_mode": "structural"},
            )

    # 5b. Resolved import, export and re_export edges
    for rel in relationships:
        tick()
        if rel.relationship_type == RelationshipType.CONTAINMENT:
            # Already handled directly via symbol/module entries above without self-loops
            continue

        source_nid = _node_id(NodeKind.FILE.value, rel.source_path)
        if source_nid not in G:
            continue

        span = (
            {
                "source_line": rel.span.start_line,
                "source_column": rel.span.start_column,
                "end_line": rel.span.end_line,
                "end_column": rel.span.end_column,
            }
            if rel.span is not None
            else None
        )

        # Local exports target the symbol node (or module node if alias-only)
        if rel.relationship_type == RelationshipType.EXPORT:
            target_nid = None
            if rel.target_symbol_id and rel.target_symbol_id in G:
                target_nid = rel.target_symbol_id
            elif rel.source_path in module_by_path:
                target_nid = module_by_path[rel.source_path]
            if target_nid is None or target_nid not in G or target_nid == source_nid:
                continue

            _add_edge(
                source_nid,
                target_nid,
                EdgeKind.EXPORT,
                imported_name=rel.imported_name,
                local_name=rel.local_name,
                original_name=rel.original_name,
                resolution=ResolutionKind.RESOLVED.value,
                confidence=rel.confidence.value,
                is_type_only=rel.is_type_only,
                evidence=rel.evidence,
                span_data=span,
                metadata={"relationship_mode": rel.relationship_mode},
            )
            continue

        # Imports and re-exports target resolved file, external package, or unresolved/ambiguous node
        target_nid = None
        if rel.resolution == ResolutionKind.RESOLVED and rel.target_path:
            target_nid = _node_id(NodeKind.FILE.value, rel.target_path)
        elif rel.resolution == ResolutionKind.EXTERNAL and rel.external_package:
            target_nid = _node_id(NodeKind.EXTERNAL.value, rel.external_package)
        elif rel.resolution in (ResolutionKind.UNRESOLVED, ResolutionKind.AMBIGUOUS):
            target_nid = _node_id(NodeKind.UNRESOLVED.value, rel.source_path, rel.specifier or "")

        if target_nid is None or target_nid not in G:
            continue

        edge_kind = EdgeKind(rel.relationship_type.value)
        meta: dict[str, Any] = {"relationship_mode": rel.relationship_mode}
        if rel.candidates:
            meta["candidates"] = list(rel.candidates)
        if rel.target_symbol_id:
            meta["target_symbol_id"] = rel.target_symbol_id
        if rel.is_builtin:
            meta["builtin"] = True

        added = _add_edge(
            source_nid,
            target_nid,
            edge_kind,
            specifier=rel.specifier,
            imported_name=rel.imported_name,
            local_name=rel.local_name,
            original_name=rel.original_name,
            import_kind=rel.import_kind.value if rel.import_kind else None,
            resolution=rel.resolution.value,
            confidence=rel.confidence.value,
            is_type_only=rel.is_type_only,
            evidence=rel.evidence,
            span_data=span,
            metadata=meta,
        )
        if not added:
            break

        # Accumulate module-level DEPENDENCY edge summary for resolved & external targets
        if (
            rel.resolution in (ResolutionKind.RESOLVED, ResolutionKind.EXTERNAL)
            and source_nid != target_nid
        ):
            pair = (source_nid, target_nid)
            agg = dependency_summary.get(pair)
            if agg is None:
                dependency_summary[pair] = {
                    "bindings": 1,
                    "type_only_count": 1 if rel.is_type_only else 0,
                    "value_count": 0 if rel.is_type_only else 1,
                    "confidence": rel.confidence.value,
                    "resolution": rel.resolution.value,
                    "specifiers": [rel.specifier] if rel.specifier else [],
                }
            else:
                agg["bindings"] += 1
                if rel.is_type_only:
                    agg["type_only_count"] += 1
                else:
                    agg["value_count"] += 1
                if CONFIDENCE_RANK[rel.confidence.value] > CONFIDENCE_RANK[agg["confidence"]]:
                    agg["confidence"] = rel.confidence.value
                if rel.specifier and rel.specifier not in agg["specifiers"] and len(agg["specifiers"]) < 5:
                    agg["specifiers"].append(rel.specifier)

    # 5c. Coalesced module-level DEPENDENCY edges
    for (src_nid, tgt_nid), agg in sorted(dependency_summary.items()):
        tick()
        all_type_only = agg["value_count"] == 0 and agg["type_only_count"] > 0
        spec = agg["specifiers"][0] if len(agg["specifiers"]) == 1 else None
        ok = _add_edge(
            src_nid,
            tgt_nid,
            EdgeKind.DEPENDENCY,
            specifier=spec,
            resolution=agg["resolution"],
            confidence=agg["confidence"],
            is_type_only=all_type_only,
            evidence=f"aggregated dependency ({agg['bindings']} binding(s))",
            metadata={
                "binding_count": agg["bindings"],
                "type_only_bindings": agg["type_only_count"],
                "value_bindings": agg["value_count"],
                "relationship_mode": "type_only" if all_type_only else "value",
            },
        )
        if not ok:
            break

    # Annotate file nodes with afferent/efferent coupling metadata
    _annotate_file_coupling(G)

    result.node_count = G.number_of_nodes()
    result.edge_count = G.number_of_edges()
    result.metrics = compute_metrics(G, limits, checkpoint=checkpoint)
    return result


def _module_dependency_subgraph(G: nx.MultiDiGraph) -> nx.DiGraph:
    """Build a simple directed module dependency graph (imports + re-exports + dependencies)."""
    D = nx.DiGraph()
    for nid, data in G.nodes(data=True):
        if data.get("kind") in (NodeKind.FILE.value, NodeKind.EXTERNAL.value, NodeKind.UNRESOLVED.value):
            D.add_node(nid, **data)
    for u, v, data in G.edges(data=True):
        if data.get("kind") in DEPENDENCY_EDGE_KINDS and u in D and v in D:
            D.add_edge(u, v)
    return D


def _annotate_file_coupling(G: nx.MultiDiGraph) -> None:
    """Record Ca (afferent), Ce (efferent) and instability index on file nodes."""
    D = _module_dependency_subgraph(G)
    for nid, data in G.nodes(data=True):
        if data.get("kind") != NodeKind.FILE.value or nid not in D:
            continue
        ca = D.in_degree(nid)
        ce = D.out_degree(nid)
        instability = round(ce / (ca + ce), 4) if (ca + ce) > 0 else 0.0
        meta = dict(data.get("metadata") or {})
        meta.update({"ca": ca, "ce": ce, "instability": instability})
        data["metadata"] = meta


def compute_metrics(
    G: nx.MultiDiGraph,
    limits: GraphLimits | None = None,
    *,
    checkpoint: Callable[[], None] | None = None,
) -> dict[str, Any]:
    """Compute fan-in, fan-out, connectivity, coupling and SCC cycle metrics."""
    limits = limits or GraphLimits()
    if checkpoint is not None:
        checkpoint()

    node_counts_by_kind = Counter(d.get("kind", "") for _, d in G.nodes(data=True))
    edge_counts_by_kind = Counter(d.get("kind", "") for _, _, d in G.edges(data=True))
    resolution_counts = Counter(
        d.get("resolution", "")
        for _, _, d in G.edges(data=True)
        if d.get("kind") in (EdgeKind.IMPORT.value, EdgeKind.RE_EXPORT.value)
    )
    type_only_count = sum(
        1 for _, _, d in G.edges(data=True)
        if d.get("kind") in (EdgeKind.IMPORT.value, EdgeKind.RE_EXPORT.value) and d.get("is_type_only")
    )
    value_edge_count = sum(
        1 for _, _, d in G.edges(data=True)
        if d.get("kind") in (EdgeKind.IMPORT.value, EdgeKind.RE_EXPORT.value) and not d.get("is_type_only")
    )

    metrics: dict[str, Any] = {
        "node_count": G.number_of_nodes(),
        "edge_count": G.number_of_edges(),
        "node_counts_by_kind": dict(sorted(node_counts_by_kind.items())),
        "edge_counts_by_kind": dict(sorted(edge_counts_by_kind.items())),
        "resolution_counts": dict(sorted(resolution_counts.items())),
        "type_only_edges": type_only_count,
        "value_edges": value_edge_count,
    }

    if G.number_of_nodes() == 0:
        metrics.update(
            avg_fan_in=0.0,
            avg_fan_out=0.0,
            max_fan_in=0,
            max_fan_out=0,
            dependency_avg_fan_in=0.0,
            dependency_avg_fan_out=0.0,
            dependency_max_fan_in=0,
            dependency_max_fan_out=0,
            connected_components=0,
            dependency_connected_components=0,
            strongly_connected_components=0,
            circular_dependencies=[],
            density=0.0,
            dependency_density=0.0,
            coupling={
                "internal_module_links": 0,
                "external_package_links": 0,
                "avg_instability": 0.0,
                "top_coupled_nodes": [],
            },
        )
        return metrics

    in_degrees = dict(G.in_degree())
    out_degrees = dict(G.out_degree())
    n = G.number_of_nodes() or 1
    metrics["avg_fan_in"] = round(sum(in_degrees.values()) / n, 2)
    metrics["avg_fan_out"] = round(sum(out_degrees.values()) / n, 2)
    metrics["max_fan_in"] = max(in_degrees.values()) if in_degrees else 0
    metrics["max_fan_out"] = max(out_degrees.values()) if out_degrees else 0

    undirected = G.to_undirected(as_view=True)
    metrics["connected_components"] = nx.number_connected_components(undirected)
    metrics["density"] = round(nx.density(G), 6)

    # Module dependency subgraph (imports + re_exports + dependency edges)
    D = _module_dependency_subgraph(G)
    dn = D.number_of_nodes() or 1
    d_in = dict(D.in_degree())
    d_out = dict(D.out_degree())
    metrics["dependency_avg_fan_in"] = round(sum(d_in.values()) / dn, 2) if D.number_of_nodes() else 0.0
    metrics["dependency_avg_fan_out"] = round(sum(d_out.values()) / dn, 2) if D.number_of_nodes() else 0.0
    metrics["dependency_max_fan_in"] = max(d_in.values()) if d_in else 0
    metrics["dependency_max_fan_out"] = max(d_out.values()) if d_out else 0
    metrics["dependency_connected_components"] = (
        nx.number_connected_components(D.to_undirected(as_view=True))
        if D.number_of_nodes()
        else 0
    )
    metrics["dependency_density"] = round(nx.density(D), 6) if D.number_of_nodes() > 1 else 0.0

    # Circular dependencies: non-trivial SCCs (>= 2 nodes) plus self-loops
    sccs = [c for c in nx.strongly_connected_components(D) if len(c) > 1 or D.has_edge(next(iter(c)), next(iter(c)))]
    metrics["strongly_connected_components"] = len(sccs)

    circular: list[dict[str, Any]] = []
    sorted_sccs = sorted(
        sccs,
        key=lambda comp: (-len(comp), sorted(G.nodes[nid].get("path", nid) for nid in comp)),
    )
    for scc in sorted_sccs[: limits.max_scc_report]:
        if checkpoint is not None:
            checkpoint()
        scc_set = set(scc)
        cycle_nodes = []
        for nid in sorted(scc, key=lambda x: (G.nodes[x].get("path", ""), x)):
            node = G.nodes[nid]
            cycle_nodes.append({
                "node_id": nid,
                "kind": node.get("kind", ""),
                "path": node.get("path", ""),
                "label": node.get("label", ""),
            })
        cycle_edges = []
        for u, v, key, edata in G.edges(keys=True, data=True):
            if u in scc_set and v in scc_set and edata.get("kind") in (
                EdgeKind.IMPORT.value, EdgeKind.RE_EXPORT.value,
            ):
                cycle_edges.append({
                    "edge_id": key,
                    "source": u,
                    "target": v,
                    "kind": edata.get("kind", ""),
                    "specifier": edata.get("specifier"),
                    "confidence": edata.get("confidence"),
                    "is_type_only": edata.get("is_type_only", False),
                })
        cycle_edges.sort(key=lambda e: (e["source"], e["target"], e["edge_id"]))
        circular.append({
            "size": len(scc),
            "nodes": cycle_nodes,
            "edges": cycle_edges[:100],
        })
    metrics["circular_dependencies"] = circular

    # Coupling breakdown across file nodes
    internal_links = 0
    external_links = 0
    for _source, v in D.edges():
        if G.nodes[v].get("kind") == NodeKind.FILE.value:
            internal_links += 1
        elif G.nodes[v].get("kind") == NodeKind.EXTERNAL.value:
            external_links += 1

    file_coupling_rows: list[dict[str, Any]] = []
    instabilities: list[float] = []
    for nid, node in G.nodes(data=True):
        if node.get("kind") != NodeKind.FILE.value or nid not in D:
            continue
        ca = d_in.get(nid, 0)
        ce = d_out.get(nid, 0)
        instab = round(ce / (ca + ce), 4) if (ca + ce) > 0 else 0.0
        instabilities.append(instab)
        if ca + ce > 0:
            file_coupling_rows.append({
                "node_id": nid,
                "path": node.get("path", ""),
                "afferent_coupling": ca,
                "efferent_coupling": ce,
                "instability": instab,
            })

    file_coupling_rows.sort(
        key=lambda r: (-(r["afferent_coupling"] + r["efferent_coupling"]), r["path"])
    )
    metrics["coupling"] = {
        "internal_module_links": internal_links,
        "external_package_links": external_links,
        "avg_instability": round(sum(instabilities) / len(instabilities), 4) if instabilities else 0.0,
        "top_coupled_nodes": file_coupling_rows[:20],
    }

    return metrics


# ── Bounded deterministic traversal ─────────────────────────────────────────

@dataclass
class NeighborhoodResult:
    nodes: list[dict[str, Any]]
    edges: list[dict[str, Any]]
    truncated: bool = False
    depth_reached: int = 0


def neighborhood(
    G: nx.MultiDiGraph,
    center_id: str,
    *,
    depth: int = 1,
    direction: str = "both",
    max_nodes: int = 200,
    max_edges: int = 1000,
    edge_kinds: frozenset[str] | None = None,
    exclude_type_only: bool = False,
) -> NeighborhoodResult:
    """Deterministic bounded BFS neighborhood around a center node."""
    if center_id not in G:
        return NeighborhoodResult(nodes=[], edges=[])

    depth = max(1, min(depth, 10))
    visited: set[str] = {center_id}
    frontier: set[str] = {center_id}
    result = NeighborhoodResult(nodes=[], edges=[])
    truncated = False

    def _edge_allowed(edata: dict[str, Any]) -> bool:
        if edge_kinds and edata.get("kind") not in edge_kinds:
            return False
        if exclude_type_only and edata.get("is_type_only"):
            return False
        return True

    for d in range(depth):
        next_frontier: set[str] = set()
        for nid in sorted(frontier):
            neighbors: set[str] = set()
            if direction in ("out", "both"):
                for _, tgt, edata in G.out_edges(nid, data=True):
                    if _edge_allowed(edata):
                        neighbors.add(tgt)
            if direction in ("in", "both"):
                for src, _, edata in G.in_edges(nid, data=True):
                    if _edge_allowed(edata):
                        neighbors.add(src)
            for neighbor in sorted(neighbors):
                if neighbor not in visited:
                    if len(visited) >= max_nodes:
                        truncated = True
                        break
                    visited.add(neighbor)
                    next_frontier.add(neighbor)
            if truncated:
                break
        if next_frontier:
            result.depth_reached = d + 1
        if truncated or not next_frontier:
            break
        frontier = next_frontier

    result.truncated = truncated

    for nid in sorted(visited):
        node_data = serialise_node(
            nid,
            dict(G.nodes[nid]),
            fan_in=G.in_degree(nid),
            fan_out=G.out_degree(nid),
        )
        result.nodes.append(node_data)

    edge_count = 0
    for u, v, key, data in sorted(G.edges(keys=True, data=True), key=lambda e: (e[0], e[1], e[2])):
        if u in visited and v in visited and _edge_allowed(data):
            if edge_count >= max_edges:
                result.truncated = True
                break
            result.edges.append(serialise_edge(u, v, key, dict(data)))
            edge_count += 1

    return result


# ── Graph validation ────────────────────────────────────────────────────────

def validate_graph(G: nx.MultiDiGraph) -> list[dict[str, str]]:
    """Validate structural invariants of the dependency graph."""
    issues: list[dict[str, str]] = []
    valid_node_kinds = {k.value for k in NodeKind}
    valid_edge_kinds = {k.value for k in EdgeKind}
    valid_confidences = {c.value for c in Confidence}

    for nid, data in G.nodes(data=True):
        kind = data.get("kind")
        if not kind or kind not in valid_node_kinds:
            issues.append({"node_id": nid, "issue": "missing or invalid node kind"})
        if data.get("stable_id") != nid:
            issues.append({"node_id": nid, "issue": "missing or mismatched stable_id"})
        if "path" not in data or "label" not in data:
            issues.append({"node_id": nid, "issue": "missing path or label"})

    containment_graph = nx.DiGraph()
    for u, v, key, data in G.edges(keys=True, data=True):
        if u not in G:
            issues.append({"edge": str(key), "issue": "source node missing"})
        if v not in G:
            issues.append({"edge": str(key), "issue": "target node missing"})
        kind = data.get("kind")
        if not kind or kind not in valid_edge_kinds:
            issues.append({"edge": str(key), "issue": "missing or invalid edge kind"})
        conf = data.get("confidence")
        if not conf or conf not in valid_confidences:
            issues.append({"edge": str(key), "issue": "missing or invalid confidence"})
        if not data.get("evidence"):
            issues.append({"edge": str(key), "issue": "missing provenance evidence"})
        if data.get("stable_id") != key:
            issues.append({"edge": str(key), "issue": "missing or mismatched edge stable_id"})
        if kind == EdgeKind.CONTAINMENT.value:
            containment_graph.add_edge(u, v)

    if containment_graph.number_of_edges() > 0 and not nx.is_directed_acyclic_graph(containment_graph):
        issues.append({"edge": "containment", "issue": "cycle detected in lexical containment edges"})

    return issues


# ── Serialisation helpers ───────────────────────────────────────────────────

def serialise_node(nid: str, data: dict[str, Any], *, fan_in: int = 0, fan_out: int = 0) -> dict[str, Any]:
    """Serialise a node into an API-safe dictionary."""
    return {
        "id": nid,
        "kind": data.get("kind", ""),
        "path": data.get("path", ""),
        "label": data.get("label", ""),
        "name": data.get("name"),
        "qualified_name": data.get("qualified_name"),
        "symbol_kind": data.get("symbol_kind"),
        "language": data.get("language"),
        "fan_in": fan_in,
        "fan_out": fan_out,
        "metadata": data.get("metadata"),
        "stable_id": data.get("stable_id", nid),
    }


def serialise_edge(u: str, v: str, key: str, data: dict[str, Any]) -> dict[str, Any]:
    """Serialise an edge into an API-safe dictionary."""
    return {
        "id": key,
        "source": u,
        "target": v,
        "kind": data.get("kind", ""),
        "import_kind": data.get("import_kind"),
        "imported_name": data.get("imported_name"),
        "local_name": data.get("local_name"),
        "original_name": data.get("original_name"),
        "specifier": data.get("specifier"),
        "resolution": data.get("resolution", ""),
        "confidence": data.get("confidence", Confidence.NONE.value),
        "is_type_only": data.get("is_type_only", False),
        "evidence": data.get("evidence", ""),
        "source_line": data.get("source_line"),
        "source_column": data.get("source_column"),
        "end_line": data.get("end_line"),
        "end_column": data.get("end_column"),
        "metadata": data.get("metadata"),
        "stable_id": data.get("stable_id", key),
    }
