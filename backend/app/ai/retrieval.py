"""Bounded lexical + graph retrieval from an authorized, immutable analysis run."""
from __future__ import annotations

import json
import re
import time
from dataclasses import dataclass

from sqlalchemy import case, or_, select

from app.ai.security import redact, sensitive_path
from app.core.errors import ApplicationError
from app.models import Job, RepositorySnapshot
from app.models.analysis import AnalysisFile, AnalysisRun, StructuralEntry
from app.models.graph import DependencyGraph, GraphNode, GraphEdge
from app.models.flow import ExecutionFlow, FlowNode, FlowEdge
from app.source.storage import LocalStorage


@dataclass
class Context:
    evidence: list[dict]
    limitations: list[str]
    metadata: dict

    def serialize(self):
        return json.dumps(dict(metadata=self.metadata, evidence=self.evidence,
                               limitations=self.limitations), ensure_ascii=True)


def require_run(projects, project_id, run_id):
    projects.require(project_id)
    job = projects.db.scalar(select(Job).where(Job.id == run_id, Job.project_id == project_id,
                                               Job.kind == "STRUCTURAL"))
    if job is None:
        raise ApplicationError(404, "analysis_not_found", "Analysis run not found.")
    if job.status != "SUCCEEDED":
        raise ApplicationError(409, "analysis_not_complete", "Complete structural analysis first.")
    return job


MODES = ("explain", "architecture", "flow", "impact")
# Ordinary English words never identify a file or symbol; matching them only adds noise.
_STOP = frozenset("the and for with this that what which does how why are its from into about explain "
                  "repository code codebase file files show could would should there their main "
                  "change changes affected affect architecture responsibilities relationships possible "
                  "flows flow execution dependency dependencies evidence uncertainty".split())


def _overview(db, run_id, graph):
    """Non-citable structural summary derived only from persisted analysis rows."""
    rows = db.execute(select(AnalysisFile.path, AnalysisFile.language)
                      .where(AnalysisFile.run_id == run_id).limit(5000)).all()
    directories, languages = {}, {}
    for p, language in rows:
        parts = p.split("/")
        key = "/".join(parts[:2]) if len(parts) > 2 else (parts[0] if len(parts) > 1 else ".")
        directories[key] = directories.get(key, 0) + 1
        languages[language or "other"] = languages.get(language or "other", 0) + 1
    top = sorted(directories.items(), key=lambda kv: (-kv[1], kv[0]))[:16]
    central = []
    if graph is not None:
        central = [dict(path=n.path, fan_in=n.fan_in, fan_out=n.fan_out) for n in db.scalars(
            select(GraphNode).where(GraphNode.graph_id == graph.id, GraphNode.kind == "file")
            .order_by(GraphNode.fan_in.desc(), GraphNode.path).limit(12)) if not sensitive_path(n.path)][:8]
    return dict(file_count=len(rows), directories=[dict(path=k, files=v) for k, v in top],
                languages=languages, most_depended_upon=central)


def retrieve(projects, settings, project_id, run_id, question, selection, mode="explain") -> Context:
    if mode not in MODES:
        raise ApplicationError(422, "ai_mode_invalid", "Unsupported question type.")
    job = require_run(projects, project_id, run_id)
    db = projects.db
    snapshot = db.get(RepositorySnapshot, job.input_snapshot_id)
    run = db.get(AnalysisRun, run_id)
    metadata = dict(project_id=str(project_id), repository_id=str(job.repository_id),
                    run_id=str(run_id), snapshot_id=str(snapshot.id),
                    revision=snapshot.source_revision or snapshot.content_digest,
                    content_digest=snapshot.content_digest, analyzer_version=run.version,
                    counts=run.counts, diagnostics=run.diagnostics, mode=mode)
    limits = ["Static evidence only; runtime behavior and actual impact are unknown.",
              "Retrieval is bounded: 8 files, 24 evidence records, 2 graph hops, 40 relationships."]
    terms = [t for t in dict.fromkeys(re.findall(r"[A-Za-z0-9_./-]{3,80}", question.lower()))
             if t not in _STOP][:12]
    paths = []
    candidates = []
    symbols = selection.get("symbol_id")
    path = selection.get("path")
    if symbols:
        entry = db.scalar(select(StructuralEntry).where(StructuralEntry.run_id == run_id,
                                                         StructuralEntry.stable_id == symbols))
        if entry is None:
            raise ApplicationError(404, "ai_context_not_found", "Selected symbol not found in this run.")
        path = entry.path
        candidates.append((path, entry.start_line, entry.end_line, "symbol", symbols, {}))
    if path:
        if db.get(AnalysisFile, (run_id, path)) is None:
            raise ApplicationError(404, "ai_context_not_found", "Selected file not found in this run.")
        paths.append(path)
    metadata["focus"] = "symbol" if symbols else "file" if path else "repository"
    graph = db.scalar(select(DependencyGraph).where(DependencyGraph.analysis_run_id == run_id,
                                                    DependencyGraph.metrics.is_not(None)))
    flow = db.scalar(select(ExecutionFlow).where(ExecutionFlow.analysis_run_id == run_id,
                                                ExecutionFlow.summary.is_not(None)))
    if mode == "architecture":
        metadata["overview"] = _overview(db, run_id, graph)
        if not path:
            # Structural centrality, not lexical luck, chooses architecture evidence.
            paths += [c["path"] for c in metadata["overview"]["most_depended_upon"][:5]]
    if mode == "flow" and not path and flow is not None:
        paths += list(dict.fromkeys(db.scalars(
            select(FlowNode.detail["path"].astext).where(FlowNode.flow_id == flow.id, FlowNode.entry.is_(True))
            .order_by(FlowNode.id).limit(12))))[:3]
    score = sum((case((AnalysisFile.path.ilike("%" + term.replace("_", "\\_") + "%", escape="\\"), 1), else_=0)
                 for term in terms), 0)
    files = list(db.scalars(select(AnalysisFile).where(AnalysisFile.run_id == run_id,
        AnalysisFile.status.in_(["parsed", "partial"])).order_by(
            score.desc() if terms else AnalysisFile.path, AnalysisFile.path).limit(8)))
    # Symbol names rank alongside paths; selected context always comes first.
    if terms:
        found = db.scalars(select(StructuralEntry).where(StructuralEntry.run_id == run_id,
            StructuralEntry.category == "symbol", or_(*[StructuralEntry.name.ilike(
                "%" + t.replace("_", "\\_") + "%", escape="\\") for t in terms]))
            .order_by(StructuralEntry.path, StructuralEntry.ordinal).limit(8))
        for entry in found:
            paths.append(entry.path)
            candidates.append((entry.path, entry.start_line, entry.end_line, "symbol", entry.stable_id, {}))
    paths = list(dict.fromkeys(paths + [f.path for f in files]))[:8]
    if path:
        paths = paths[:3]
    relations = []
    seed_paths = paths[:1] if path else paths[:3]
    order = ((graph, GraphNode, GraphEdge), (flow, FlowNode, FlowEdge))
    for header, node_cls, edge_cls in (order[::-1] if mode == "flow" else order):
        if header is None:
            limits.append("Dependency graph unavailable." if node_cls is GraphNode else "Execution flow unavailable.")
            continue
        is_flow = node_cls is FlowNode
        metadata["flow_version" if is_flow else "graph_version"] = header.version
        if (is_flow and (header.summary or {}).get("truncated")) or (not is_flow and header.truncated):
            limits.append("Published graph is truncated.")
        gid = node_cls.flow_id if is_flow else node_cls.graph_id
        node_path = node_cls.detail["path"].astext if is_flow else node_cls.path
        seeds = list(db.scalars(select(node_cls).where(gid == header.id, node_path.in_(seed_paths)).limit(24)))
        frontier = {n.id if is_flow else n.stable_id for n in seeds}
        seen = set(frontier)
        for depth in range(2):
            if not frontier or len(relations) >= 40:
                break
            eid = edge_cls.flow_id if is_flow else edge_cls.graph_id
            src = edge_cls.source if is_flow else edge_cls.source_id
            dst = edge_cls.target if is_flow else edge_cls.target_id
            predicate = dst.in_(frontier) if mode == "impact" else or_(src.in_(frontier), dst.in_(frontier))
            edge_id = edge_cls.id if is_flow else edge_cls.stable_id
            edges = list(db.scalars(select(edge_cls).where(eid == header.id, predicate)
                                    .order_by(edge_id).limit(41 - len(relations))))
            if len(edges) > 40 - len(relations):
                limits.append("Relationship retrieval truncated.")
            next_ids = set()
            edges = edges[:40 - len(relations)]
            source_paths = {}
            if edges and not is_flow:
                source_paths = dict(db.execute(select(GraphNode.stable_id, GraphNode.path).where(
                    GraphNode.graph_id == header.id, GraphNode.stable_id.in_({edge.source_id for edge in edges})
                )).all())
            for edge in edges:
                source, target = (edge.source, edge.target) if is_flow else (edge.source_id, edge.target_id)
                detail = edge.detail if is_flow else {}
                ep = detail.get("path") if is_flow else source_paths[source]
                line = detail.get("start_line") if is_flow else edge.source_line
                end = detail.get("end_line") if is_flow else edge.end_line
                if ep and line is not None:
                    info = dict(relationship_id=edge.id if is_flow else edge.stable_id,
                                version=header.version, source=source, target=target, kind=edge.kind,
                                confidence=detail.get("confidence") if is_flow else edge.confidence,
                                resolution=detail.get("resolution") if is_flow else edge.resolution,
                                depth=depth + 1, potential_impact=mode == "impact")
                    relations.append((ep, line, end if end is not None else line,
                                      "flow" if is_flow else "dependency", None, info))
                    paths.append(ep)
                next_ids.update(x for x in (source, target) if x and x not in seen)
            seen.update(next_ids)
            frontier = next_ids
    # Prioritize relationship witnesses over generic file summaries.
    candidates += relations
    paths = list(dict.fromkeys(paths))[:8]
    for p in paths:
        candidates.append((p, 0, 39, "file", None, {}))
    paths = [p for p in paths if not sensitive_path(p)]
    evidence, bodies = [], {}
    started = time.monotonic()

    def checkpoint():
        if time.monotonic() - started > 10:
            raise ApplicationError(503, "ai_retrieval_timeout", "Source verification exceeded its time budget.")

    # Existing manifest/hash validation remains authoritative. No imported code executes.
    if paths:
        for item, body in LocalStorage(settings.snapshot_storage_root).verified_files(
                snapshot.id, snapshot.content_digest, snapshot.file_count, snapshot.total_size,
                {"max_files": settings.analysis_max_files, "file_bytes": min(settings.analysis_file_bytes, 524288)}, checkpoint):
            if item["path"] in paths and body is not None:
                bodies[item["path"]] = body
            if len(bodies) == len(paths):
                break
    used = set()
    # Instruction, escaped question and metadata share the provider byte limit with evidence.
    fixed = 4000 + len(json.dumps(question, ensure_ascii=True)) + len(json.dumps(metadata, ensure_ascii=True))
    budget = min(16000, settings.ai_max_input_bytes - fixed)
    if budget < 2000:
        limits.append("The question and repository metadata left too little room for source evidence.")
        budget = max(budget, 0)
    for p, start, end, kind, sid, info in candidates:
        if p not in bodies or (p, start, kind) in used or len(evidence) >= 24:
            continue
        try:
            lines = bodies[p].decode("utf-8").splitlines()
        except UnicodeError:
            continue
        if start < 0 or start >= len(lines):
            continue
        end = min(end, start + 39, len(lines) - 1)
        # Keep whole lines so a displayed range always matches the excerpt.
        while end > start and len("\n".join(lines[start:end + 1]).encode()) > 1800:
            end -= 1
        excerpt = redact("\n".join(lines[start:end + 1]))
        if len(excerpt.encode()) > 1800:
            limits.append("An oversized source line was omitted.")
            continue
        citation = dict(id=f"E{len(evidence) + 1}", repository_id=str(job.repository_id),
                        snapshot_id=str(snapshot.id), run_id=str(run_id), revision=metadata["revision"],
                        path=p, symbol_id=sid, start_line=start + 1, end_line=end + 1,
                        kind=kind, relationship=info or None, excerpt=excerpt)
        cost = len(json.dumps(citation, ensure_ascii=True).encode())
        if cost > budget:
            limits.append("Context byte/token budget reached; evidence is incomplete.")
            break
        budget -= cost
        evidence.append(citation)
        used.add((p, start, kind))
    return Context(evidence, list(dict.fromkeys(limits)), metadata)
