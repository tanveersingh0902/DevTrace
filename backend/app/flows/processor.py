"""Build and seal execution flows using verified snapshot bytes and structural identities."""
from collections import Counter, defaultdict
import time

from sqlalchemy import select

from app.analysis.parser import parser_process
from app.core.bulk import copy_rows
from app.dependencies.resolver import parse_tsconfig_aliases
from app.flows.engine import SUPPORTED, extract_file, resolve
from app.models import AnalysisFile, AnalysisRun, ExecutionFlow, FlowEdge, FlowNode, Job, RepositorySnapshot, StructuralEntry
from app.models.project import Role
from app.source.storage import LocalStorage
from app.workers.errors import JobTimeout, WorkerError


def process(projects, settings, claim, lease, finalizer):
    db = projects.db
    projects.require(claim.project_id, Role.MEMBER)
    flow = db.get(ExecutionFlow, claim.job_id)
    if flow is None or flow.version not in SUPPORTED or flow.summary is not None:
        raise WorkerError("flow_version_unavailable")
    run = db.get(AnalysisRun, flow.analysis_run_id)
    snapshot = db.get(RepositorySnapshot, db.get(Job, claim.job_id).input_snapshot_id)
    if snapshot is None or snapshot.storage_ref != snapshot.id.hex or run is None or run.counts is None:
        raise WorkerError("snapshot_integrity")
    source = snapshot.id, snapshot.content_digest, snapshot.file_count, snapshot.total_size
    cfg, limits, version = dict(run.configuration), dict(flow.configuration), flow.version
    candidate_paths = db.scalars(select(AnalysisFile.path).where(AnalysisFile.run_id == run.id,
                                        AnalysisFile.language.isnot(None))).all()
    inventory = dict(db.execute(select(AnalysisFile.path, AnalysisFile.language).where(
        AnalysisFile.run_id == run.id, AnalysisFile.status == "parsed")).all())
    entries = defaultdict(list)
    for row in db.execute(select(StructuralEntry.__table__).where(StructuralEntry.run_id == run.id)
                          .order_by(StructuralEntry.path, StructuralEntry.ordinal)).mappings():
        entries[row["path"]].append(dict(row))
    db.rollback()
    deadline = time.monotonic() + limits["execution_seconds"]

    def checkpoint():
        lease.check()
        if time.monotonic() >= deadline:
            raise JobTimeout()

    lease.stage("EXTRACTING")
    files = {}
    best_config = None
    nodes_left, edges_left = limits["max_nodes"], limits["max_edges"]
    storage = LocalStorage(settings.snapshot_storage_root)
    with parser_process(cfg, checkpoint, extract_file) as parse:
        for entry, body in storage.verified_files(*source, cfg, checkpoint):
            path = entry["path"]
            if body is None:
                continue
            if path in inventory:
                file = parse(path, inventory[path], body, entries[path], nodes_left + edges_left)
                nodes_left -= len(file["nodes"])
                edges_left -= len(file["edges"])
                if min(nodes_left, edges_left) < 0:
                    raise WorkerError("flow_record_limit")
                files[path] = file
            basename = path.rsplit("/", 1)[-1]
            if basename in {"tsconfig.json", "jsconfig.json"}:
                rank = (path.count("/"), basename != "tsconfig.json", path)
                if best_config is None or rank < best_config[0]:
                    best_config = rank, parse_tsconfig_aliases(body, path)[0]
    nodes, edges = resolve(files, best_config[1] if best_config else None, checkpoint, candidate_paths, version)
    lease.stage("PUBLISHING")
    projects.require(claim.project_id, Role.MEMBER, write=True)
    checkpoint()
    finalizer(db, db.get(RepositorySnapshot, source[0]), True)
    db.flush()  # the seal trigger requires the SUCCEEDED job row before summary is written
    copy_rows(db, FlowNode, (dict(flow_id=claim.job_id, id=n["id"], kind=n["kind"], entry=n.get("entry", False),
                                  detail=n) for n in nodes.values()))
    copy_rows(db, FlowEdge, (dict(flow_id=claim.job_id, id=e["id"], source=e["source"], target=e["target"],
                                  kind=e["kind"], detail=e) for e in edges))
    flow.summary = dict(nodes=len(nodes), relationships=len(edges), parsed_files=len(files), skipped_language_files=len(candidate_paths) - len(files),
                        resolutions=dict(Counter(e["resolution"] for e in edges)),
                        recursive_components=len({n["cycle"] for n in nodes.values() if "cycle" in n}))
    db.commit()
