"""Phase 5 — Dependency graph engine unit and integration tests.

Covers resolution rules, tsconfig aliases, re-exports, type-only vs value links,
ambiguous/unresolved/external references, NetworkX MultiDiGraph topology,
multiplicity, confidence, provenance, integrity validation, SCC cycles, metrics,
bounded traversal, worker recovery/fencing/cancellation/retries, DB immutability,
cascade deletion, Alembic 0007<->0008 round trips, RBAC, and Explorer APIs.
"""
from __future__ import annotations

import asyncio
import json
import os
import subprocess
import sys
from pathlib import Path
from uuid import UUID, uuid4

import networkx as nx
import pytest
from alembic import command
from sqlalchemy import select, text
from sqlalchemy.exc import DBAPIError

from app.analysis.engine import discover, extract
from app.dependencies.graph import (
    EdgeKind,
    GraphLimits,
    NodeKind,
    build_graph,
    compute_metrics,
    neighborhood,
    validate_graph,
)
from app.dependencies.resolver import (
    Confidence,
    ImportKind,
    PathAliasConfig,
    RelationshipType,
    ResolutionKind,
    ResolvedRelationship,
    ResolverContext,
    parse_tsconfig_aliases,
    resolve_specifier,
    resolve_structural_entries,
)
from app.models.graph import DependencyGraph, GraphEdge, GraphNode
from app.workers.errors import LeaseLost

from test_jobs import archive, env, expire

DEP_FIXTURE = Path(__file__).parent / "fixtures" / "dependency_graph"

FILE_SET = frozenset([
    "src/service.ts",
    "src/config.ts",
    "src/ambig.ts",
    "src/ambig.tsx",
    "src/view.tsx",
    "src/broken.js",
    "src/utils/index.ts",
    "src/utils/helper.ts",
])


def _extract_fixture_tree(root: Path) -> tuple[list[dict], frozenset[str], dict[str, bytes], PathAliasConfig | None]:
    """Run Phase 4 extractor + passive tsconfig parser over a local fixture tree."""
    entries: list[dict] = []
    paths: set[str] = set()
    bodies: dict[str, bytes] = {}
    aliases: PathAliasConfig | None = None

    for file in sorted(root.rglob("*")):
        if not file.is_file():
            continue
        rel = file.relative_to(root).as_posix()
        raw = file.read_bytes()
        if rel == "tsconfig.json":
            aliases, _ = parse_tsconfig_aliases(raw, rel)
            continue
        lang, status = discover(rel, True)
        if lang is None or status != "parsed":
            continue
        paths.add(rel)
        bodies[rel] = raw
        rows, _ = extract(rel, lang, raw, 500)
        for ordinal, row in enumerate(rows):
            row["path"] = rel
            row["ordinal"] = ordinal
            entries.append(row)

    return entries, frozenset(paths), bodies, aliases


# ════════════════════════════════════════════════════════════════════════════
# 1. Dependency resolution unit tests (no database)
# ════════════════════════════════════════════════════════════════════════════


class TestResolveSpecifier:
    ctx = ResolverContext(file_paths=FILE_SET)

    def test_relative_exact_match_high_confidence(self):
        r = resolve_specifier("./config.ts", "src/service.ts", self.ctx)
        assert r.kind == ResolutionKind.RESOLVED
        assert r.resolved_path == "src/config.ts"
        assert r.confidence == Confidence.HIGH

    def test_relative_extension_probe_medium_confidence(self):
        r = resolve_specifier("./config", "src/service.ts", self.ctx)
        assert r.kind == ResolutionKind.RESOLVED
        assert r.resolved_path == "src/config.ts"
        assert r.confidence == Confidence.MEDIUM
        assert "probe matched" in r.evidence

    def test_relative_index_probe(self):
        r = resolve_specifier("./utils", "src/service.ts", self.ctx)
        assert r.kind == ResolutionKind.RESOLVED
        assert r.resolved_path == "src/utils/index.ts"
        assert r.confidence == Confidence.MEDIUM

    def test_ambiguous_candidates_not_fabricated(self):
        r = resolve_specifier("./ambig", "src/service.ts", self.ctx)
        assert r.kind == ResolutionKind.AMBIGUOUS
        assert r.resolved_path is None
        assert r.confidence == Confidence.LOW
        assert set(r.candidates) == {"src/ambig.ts", "src/ambig.tsx"}

    def test_unresolved_relative(self):
        r = resolve_specifier("./missing", "src/service.ts", self.ctx)
        assert r.kind == ResolutionKind.UNRESOLVED
        assert r.resolved_path is None
        assert r.confidence == Confidence.NONE

    def test_unmatched_alias_prefix_not_classified_as_external(self):
        for spec in ("@/missing", "~/secret", "#internal/mod"):
            r = resolve_specifier(spec, "src/service.ts", self.ctx)
            assert r.kind == ResolutionKind.UNRESOLVED
            assert r.external_package is None

    def test_external_and_scoped_and_builtin_packages(self):
        react = resolve_specifier("react/jsx-runtime", "src/service.ts", self.ctx)
        assert react.kind == ResolutionKind.EXTERNAL
        assert react.external_package == "react"
        assert not react.is_builtin

        scoped = resolve_specifier("@angular/core/testing", "src/service.ts", self.ctx)
        assert scoped.kind == ResolutionKind.EXTERNAL
        assert scoped.external_package == "@angular/core"

        builtin = resolve_specifier("node:path", "src/service.ts", self.ctx)
        assert builtin.kind == ResolutionKind.EXTERNAL
        assert builtin.external_package == "node:path"
        assert builtin.is_builtin

    def test_escape_project_root_rejected(self):
        r = resolve_specifier("../../../etc/passwd", "src/service.ts", self.ctx)
        assert r.kind == ResolutionKind.UNRESOLVED
        assert "escapes" in r.evidence


class TestAliasConfigAndResolution:
    def test_parse_tsconfig_jsonc_safely(self):
        raw = b"""{
          // Leading comment with "https://ignored.url"
          "compilerOptions": {
            "baseUrl": ".",
            /* block comment */
            "paths": {
              "@/*": ["*"],
              "@app/*": ["src/*"],
            },
          }
        }"""
        cfg, diag = parse_tsconfig_aliases(raw, "tsconfig.json")
        assert diag is None
        assert cfg is not None
        assert cfg.base_url == ""
        assert cfg.paths["@app/*"] == ["src/*"]

    def test_parse_tsconfig_size_cap_and_bad_json(self):
        cfg, diag = parse_tsconfig_aliases(b"{not valid json", "tsconfig.json")
        assert cfg is None and diag is not None

        big_cfg, big_diag = parse_tsconfig_aliases(b"{}" * 500, "tsconfig.json", max_bytes=16)
        assert big_cfg is None and "limit" in (big_diag or "")

    def test_wildcard_star_and_base_url_aliases(self):
        aliases = PathAliasConfig(base_url="src", paths={"@/*": ["*"]})
        ctx = ResolverContext(file_paths=FILE_SET, path_aliases=aliases)
        r = resolve_specifier("@/config", "src/view.tsx", ctx)
        assert r.kind == ResolutionKind.RESOLVED
        assert r.resolved_path == "src/config.ts"
        assert r.confidence == Confidence.LOW

    def test_alias_missing_target_stays_unresolved(self):
        aliases = PathAliasConfig(base_url="", paths={"@app/*": ["src/*"]})
        ctx = ResolverContext(file_paths=FILE_SET, path_aliases=aliases)
        r = resolve_specifier("@app/nonexistent", "src/view.tsx", ctx)
        assert r.kind == ResolutionKind.UNRESOLVED

    def test_alias_expansion_limit(self):
        paths = {"alias/*": [f"dir{i}/*" for i in range(100)]}
        aliases = PathAliasConfig(base_url="src", paths=paths)
        ctx = ResolverContext(file_paths=FILE_SET, path_aliases=aliases, max_alias_expansions=5)
        r = resolve_specifier("alias/file", "src/service.ts", ctx)
        assert r.kind == ResolutionKind.UNRESOLVED
        assert "after 5 expansions" in r.evidence


class TestFixtureExtractionAndResolution:
    def test_full_fixture_resolution_and_graph_topology(self):
        entries, file_paths, bodies, aliases = _extract_fixture_tree(DEP_FIXTURE)
        assert aliases is not None and "@app/*" in aliases.paths

        rels, diags = resolve_structural_entries(
            entries, file_paths, path_aliases=aliases, source_bodies=bodies,
        )
        assert any(d["kind"] == "unresolved_reference" and d["specifier"] == "./missing_module" for d in diags)
        assert any(d["kind"] == "ambiguous_reference" and d["specifier"] == "./ambig" for d in diags)

        alias_rels = [r for r in rels if r.specifier == "@app/config"]
        assert len(alias_rels) == 1
        assert alias_rels[0].target_path == "src/config.ts"
        assert alias_rels[0].is_type_only is True
        assert alias_rels[0].relationship_mode == "type_only"

        re_exports = [r for r in rels if r.relationship_type == RelationshipType.RE_EXPORT]
        assert {(r.source_path, r.target_path, r.imported_name) for r in re_exports} >= {
            ("src/logger.ts", "src/utils/index.ts", "*"),
            ("src/logger.ts", "src/math.ts", "sum"),
            ("src/utils/index.ts", "src/utils/helper.ts", "helpers"),
        }

        result = build_graph(rels, entries, file_paths)
        G = result.graph
        assert validate_graph(G) == []

        # Verify all node kinds present
        kinds_present = {d["kind"] for _, d in G.nodes(data=True)}
        assert kinds_present == {"file", "module", "symbol", "external", "unresolved"}

        # Verify all edge kinds present
        edge_kinds = {d["kind"] for _, _, d in G.edges(data=True)}
        assert edge_kinds == {"import", "export", "re_export", "containment", "dependency"}

        # MultiDiGraph multiplicity: multi_caller.ts imports add & multiply separately from math.ts
        caller_id = next(n for n, d in G.nodes(data=True) if d["kind"] == "file" and d["path"] == "src/multi_caller.ts")
        math_id = next(n for n, d in G.nodes(data=True) if d["kind"] == "file" and d["path"] == "src/math.ts")
        pair_edges = list(G.get_edge_data(caller_id, math_id).values())
        import_names = {e["imported_name"] for e in pair_edges if e["kind"] == "import"}
        assert import_names == {"add", "multiply"}
        assert any(e["kind"] == "dependency" and e["metadata"]["binding_count"] == 2 for e in pair_edges)

        # SCC cycle detection: cycle_a.ts <-> cycle_b.ts
        cycles = result.metrics["circular_dependencies"]
        assert result.metrics["strongly_connected_components"] == 1
        assert cycles[0]["size"] == 2
        assert {n["path"] for n in cycles[0]["nodes"]} == {"src/cycle_a.ts", "src/cycle_b.ts"}
        assert len(cycles[0]["edges"]) == 2

        # Coupling metrics present
        assert result.metrics["coupling"]["internal_module_links"] > 0
        assert result.metrics["coupling"]["external_package_links"] == 3  # react, @angular/core, node:path


class TestGraphInvariantsAndTraversal:
    def test_deterministic_builds_and_containment_dag_validation(self):
        entries, file_paths, bodies, aliases = _extract_fixture_tree(DEP_FIXTURE)
        rels, _ = resolve_structural_entries(entries, file_paths, path_aliases=aliases, source_bodies=bodies)
        r1 = build_graph(rels, entries, file_paths)
        r2 = build_graph(rels, entries, file_paths)
        assert sorted(r1.graph.nodes) == sorted(r2.graph.nodes)
        assert sorted(e[2] for e in r1.graph.edges(keys=True)) == sorted(e[2] for e in r2.graph.edges(keys=True))
        assert r1.metrics == r2.metrics

        bad = nx.MultiDiGraph()
        bad.add_node("a", kind="file", path="a", label="a", stable_id="a")
        bad.add_node("b", kind="file", path="b", label="b", stable_id="b")
        bad.add_edge("a", "b", key="e1", kind="containment", confidence="high", evidence="x", stable_id="e1")
        bad.add_edge("b", "a", key="e2", kind="containment", confidence="high", evidence="x", stable_id="e2")
        issues = validate_graph(bad)
        assert any("cycle detected in lexical containment" in i["issue"] for i in issues)

    def test_bounded_neighborhood_and_limits(self):
        entries, file_paths, bodies, aliases = _extract_fixture_tree(DEP_FIXTURE)
        rels, _ = resolve_structural_entries(entries, file_paths, path_aliases=aliases, source_bodies=bodies)
        res = build_graph(rels, entries, file_paths)
        index_id = next(
            n for n, d in res.graph.nodes(data=True)
            if d["kind"] == "file" and d["path"] == "src/index.ts"
        )

        # Outbound excluding type-only omits @app/config
        out_val = neighborhood(
            res.graph, index_id, depth=1, direction="out",
            edge_kinds=frozenset({"import"}), exclude_type_only=True,
        )
        assert not any(n["path"] == "src/config.ts" for n in out_val.nodes)
        assert out_val.depth_reached == 1

        # Strict node cap triggers truncation deterministically
        capped = neighborhood(res.graph, index_id, depth=5, max_nodes=2)
        assert capped.truncated is True
        assert len(capped.nodes) == 2

        truncated_build = build_graph(rels, entries, file_paths, limits=GraphLimits(max_nodes=3))
        assert truncated_build.truncated is True
        assert truncated_build.node_count == 3

    def test_empty_graph_metrics(self):
        m = compute_metrics(nx.MultiDiGraph())
        assert m["node_count"] == 0 and m["circular_dependencies"] == []


# ════════════════════════════════════════════════════════════════════════════
# 2. End-to-end PostgreSQL, worker & Explorer API integration tests
# ════════════════════════════════════════════════════════════════════════════


@pytest.fixture
def analyzed_run(env):
    """Import dependency_graph fixture ZIP and run structural analysis to completion."""
    item = env.repository()
    entries = [
        (p.relative_to(DEP_FIXTURE).as_posix(), p.read_bytes())
        for p in sorted(DEP_FIXTURE.rglob("*")) if p.is_file()
    ]
    entries.extend([("node_modules/ignored.js", "export const x = 1;"), ("README.md", "docs")])
    imported = env.submit(item, {"upload_id": env.upload(item, archive(entries))})
    assert env.worker().run(drain=True) == 1
    sid = env.job(imported["id"])["snapshot_id"]

    runs_url = env.project + "/analysis-runs"
    sub = env.api.post(
        runs_url,
        json={"snapshot_id": sid},
        headers=env.headers["MEMBER"] | {"Idempotency-Key": f"struct-{uuid4().hex[:8]}"},
    )
    assert sub.status_code == 202, sub.text
    rid = sub.json()["id"]
    assert env.worker().run(drain=True) == 1
    assert env.api.get(f"{runs_url}/{rid}", headers=env.headers["VIEWER"]).json()["status"] == "completed"
    return item, sid, rid


@pytest.mark.postgres
def test_end_to_end_snapshot_to_dependency_graph_and_explorer(env, analyzed_run):
    """Full pipeline via real standalone worker CLI + Explorer API verification."""
    item, _, rid = analyzed_run
    run_url = f"{env.project}/analysis-runs/{rid}"
    graph_url = f"{run_url}/graph"

    # Before generation: summary shows graph_status=not_started; graph endpoints return 404
    pre_summary = env.api.get(f"{run_url}/summary", headers=env.headers["VIEWER"])
    assert pre_summary.status_code == 200
    assert pre_summary.json()["graph_status"] == "not_started"
    assert env.api.get(graph_url, headers=env.headers["VIEWER"]).status_code == 404
    assert env.api.get(f"{graph_url}/status", headers=env.headers["VIEWER"]).status_code == 404

    # Authorization checks on submission
    assert env.api.post(graph_url, headers=env.headers["outside"] | {"Idempotency-Key": "x"}).status_code == 404
    assert env.api.post(graph_url, headers=env.headers["VIEWER"] | {"Idempotency-Key": "x"}).status_code == 403

    # Member submits durable DEPENDENCY_GRAPH job
    sub = env.api.post(graph_url, headers=env.headers["MEMBER"] | {"Idempotency-Key": "dep-1"})
    assert sub.status_code == 202, sub.text
    gjob = sub.json()
    assert gjob["status"] == "queued"
    assert gjob["version"] == "depgraph-2"

    # Idempotent replay returns 200 with same job ID; different key hits 409 in progress
    replay = env.api.post(graph_url, headers=env.headers["MEMBER"] | {"Idempotency-Key": "dep-1"})
    assert replay.status_code == 200 and replay.json()["job_id"] == gjob["job_id"]
    assert env.api.post(graph_url, headers=env.headers["MEMBER"] | {"Idempotency-Key": "dep-2"}).status_code == 409

    # While queued: explorer endpoints return 409 graph_not_complete
    r_wait = env.api.get(graph_url, headers=env.headers["VIEWER"])
    assert r_wait.status_code == 409 and r_wait.json()["code"] == "graph_not_complete"

    # Execute standalone worker CLI scoped to test schema
    with env.sessions() as db:
        schema = db.scalar(text("SELECT current_schema()"))
    subprocess.run(
        [sys.executable, "-m", "app.workers", "--drain"],
        check=True,
        timeout=60,
        cwd=Path(__file__).resolve().parents[1],
        env=os.environ | {
            "DATABASE_URL": os.environ["TEST_DATABASE_URL"],
            "PGOPTIONS": "-csearch_path=" + schema,
            "SNAPSHOT_STORAGE_ROOT": str(env.settings.snapshot_storage_root),
        },
    )

    assert env.status(item) == "READY"
    status_res = env.api.get(f"{graph_url}/status", headers=env.headers["VIEWER"]).json()
    assert status_res["status"] == "completed" and status_res["node_count"] > 0

    # Submitting again after completion reuses completed graph idempotently (200)
    again = env.api.post(graph_url, headers=env.headers["MEMBER"] | {"Idempotency-Key": "dep-3"})
    assert again.status_code == 200 and again.json()["job_id"] == gjob["job_id"]

    # Bounded React Flow projection GET /graph
    proj_res = env.api.get(graph_url, headers=env.headers["VIEWER"])
    assert proj_res.status_code == 200, proj_res.text
    proj = proj_res.json()
    assert proj["version"] == "depgraph-2"
    assert proj["summary"]["has_circular_dependencies"] is True
    assert proj["summary"]["circular_dependency_count"] == 1
    assert proj["limits"]["max_nodes"] == 200
    assert proj["truncated"] is True  # Default projection excludes symbol/module nodes
    # Ensure internal storage paths NEVER appear in response JSON
    raw_text = json.dumps(proj)
    assert str(env.settings.snapshot_storage_root) not in raw_text
    assert ".local" not in raw_text

    # Pagination over nodes and edges
    n1 = env.api.get(f"{graph_url}/nodes?limit=5", headers=env.headers["VIEWER"]).json()
    assert len(n1["items"]) == 5 and n1["next_cursor"]
    n2 = env.api.get(f"{graph_url}/nodes?limit=5&cursor={n1['next_cursor']}", headers=env.headers["VIEWER"]).json()
    assert n2["items"] and n1["items"][-1]["id"] < n2["items"][0]["id"]

    # Edges filtering + evidence detail endpoint
    re_edges = env.api.get(f"{graph_url}/edges?kind=re_export", headers=env.headers["VIEWER"]).json()
    assert re_edges["total"] >= 3
    edge_id = re_edges["items"][0]["id"]
    ev = env.api.get(f"{graph_url}/edges/{edge_id}", headers=env.headers["VIEWER"])
    assert ev.status_code == 200 and ev.json()["edge"]["evidence"]

    # Type-only vs value resolution & tsconfig alias resolution persisted accurately
    type_edges = env.api.get(f"{graph_url}/edges?is_type_only=true&kind=import", headers=env.headers["VIEWER"]).json()
    assert any(e["specifier"] == "@app/config" and e["confidence"] == "low" for e in type_edges["items"])

    # Unresolved & ambiguous edges persisted with evidence & never fabricated resolved target
    ambig_edges = env.api.get(f"{graph_url}/edges?resolution=ambiguous", headers=env.headers["VIEWER"]).json()
    assert len(ambig_edges["items"]) == 1
    assert set(ambig_edges["items"][0]["metadata"]["candidates"]) == {"src/ambig.ts", "src/ambig.tsx"}

    # Traversal neighborhood & depth enforcement
    index_node = env.api.get(f"{graph_url}/search?q=src/index.ts&kind=file", headers=env.headers["VIEWER"]).json()["nodes"][0]
    nbr = env.api.get(f"{graph_url}/nodes/{index_node['id']}/neighbors?depth=2&direction=out", headers=env.headers["VIEWER"])
    assert nbr.status_code == 200
    assert nbr.json()["depth_reached"] == 2
    assert env.api.get(f"{graph_url}/nodes/{index_node['id']}/neighbors?depth=99", headers=env.headers["VIEWER"]).status_code == 422

    # Circular dependency summary endpoint
    circ = env.api.get(f"{graph_url}/circular-dependencies", headers=env.headers["VIEWER"]).json()
    assert circ["count"] == 1
    assert {n["path"] for n in circ["cycles"][0]["nodes"]} == {"src/cycle_a.ts", "src/cycle_b.ts"}

    # Files & symbols endpoints + path traversal defense
    files = env.api.get(f"{run_url}/files?language=typescript", headers=env.headers["VIEWER"]).json()
    assert files["total"] >= 10
    fdet = env.api.get(f"{run_url}/files/src/index.ts", headers=env.headers["VIEWER"]).json()
    assert len(fdet["outgoing_edges"]) >= 7
    assert env.api.get(f"{run_url}/files/../etc/passwd", headers=env.headers["VIEWER"]).status_code in (404, 422)

    syms = env.api.get(f"{run_url}/symbols?search=Logger", headers=env.headers["VIEWER"]).json()
    assert syms["total"] >= 1
    sym_id = syms["items"][0]["stable_id"]
    sdet = env.api.get(f"{run_url}/symbols/{sym_id}", headers=env.headers["VIEWER"]).json()
    assert sdet["stable_id"] == sym_id and len(sdet["children"]) == 1


@pytest.mark.postgres
def test_graph_worker_recovery_fencing_cancellation_retry(env, analyzed_run):
    """Verify worker lease recovery, stale fencing, cancellation and retries."""
    item, sid, rid = analyzed_run
    graph_url = f"{env.project}/analysis-runs/{rid}/graph"

    # 1. Stale worker claim + expired lease recovery + fencing denial
    sub = env.api.post(graph_url, headers=env.headers["MEMBER"] | {"Idempotency-Key": "rec-1"})
    assert sub.status_code == 202
    job_id = sub.json()["job_id"]

    worker = env.worker()
    stale = worker.store.claim()
    assert stale is not None and str(stale.job_id) == job_id
    expire(env.sessions, job_id)
    assert worker.store.recover_expired() == 1

    with env.sessions() as db, pytest.raises(LeaseLost):
        worker.store.finalizer(stale)(db, None, True)

    # Live worker claims recovered job; cancel mid-flight -> rolls back cleanly
    live = worker.store.claim()
    assert live is not None
    c_res = env.api.post(f"{graph_url}/cancel", headers=env.headers["MEMBER"])
    assert c_res.status_code == 202
    assert asyncio.run(worker.execute(live)) == "CANCELLED"
    assert env.status(item) == "READY"
    with env.sessions() as db:
        assert db.scalar(select(GraphNode)) is None

    # 2. Retry cancelled graph job -> succeeds cleanly
    retried = env.api.post(f"{graph_url}/retry", headers=env.headers["MEMBER"] | {"Idempotency-Key": "ret-1"})
    assert retried.status_code == 202
    retry_id = retried.json()["job_id"]
    assert retry_id != job_id
    assert worker.run(drain=True) == 1
    assert env.api.get(f"{graph_url}/status", headers=env.headers["VIEWER"]).json()["status"] == "completed"

    # 3. Queued cancellation on another structural run
    sub_run = env.api.post(
        f"{env.project}/analysis-runs",
        json={"snapshot_id": sid},
        headers=env.headers["MEMBER"] | {"Idempotency-Key": "run-2"},
    ).json()["id"]
    assert worker.run(drain=True) == 1
    g_url2 = f"{env.project}/analysis-runs/{sub_run}/graph"
    assert env.api.post(g_url2, headers=env.headers["MEMBER"] | {"Idempotency-Key": "q-cancel"}).status_code == 202
    q_cancelled = env.api.post(f"{g_url2}/cancel", headers=env.headers["MEMBER"])
    assert q_cancelled.status_code == 200 and q_cancelled.json()["status"] == "cancelled"
    assert worker.run(drain=True) == 0


@pytest.mark.postgres
def test_graph_immutability_cascade_and_cross_project_isolation(env, analyzed_run):
    """Verify PostgreSQL immutability triggers, cascade delete, incomplete run 409 and cross-project 404."""
    item, sid, rid = analyzed_run
    graph_url = f"{env.project}/analysis-runs/{rid}/graph"

    # Submit and run graph worker
    gjob = env.api.post(graph_url, headers=env.headers["MEMBER"] | {"Idempotency-Key": "immut"}).json()
    gid = gjob["job_id"]
    assert env.worker().run(drain=True) == 1

    # Verify DB immutability triggers
    with env.sessions() as db:
        graph = db.get(DependencyGraph, UUID(gid))
        assert graph is not None and graph.metrics is not None
        for sql in (
            f"UPDATE dependency_graphs SET node_count = 999 WHERE id = '{gid}'",
            f"DELETE FROM dependency_graphs WHERE id = '{gid}'",
            f"DELETE FROM graph_nodes WHERE graph_id = '{gid}'",
            f"UPDATE graph_edges SET confidence = 'none' WHERE graph_id = '{gid}'",
        ):
            with pytest.raises(DBAPIError):
                db.execute(text(sql))
            db.rollback()

    # Cross-project isolation
    other = env.api.post("/api/v1/projects", headers=env.headers["OWNER"], json={"name": "Foreign"}).json()["id"]
    foreign_graph = f"/api/v1/projects/{other}/analysis-runs/{rid}/graph"
    for method, suffix in (("GET", ""), ("GET", "/summary"), ("GET", "/nodes"), ("POST", "")):
        resp = env.api.request(
            method,
            foreign_graph + suffix,
            headers=env.headers["OWNER"] | {"Idempotency-Key": "f"},
        )
        assert resp.status_code == 404

    # Incomplete structural run returns 409 analysis_not_complete
    queued_run = env.api.post(
        f"{env.project}/analysis-runs",
        json={"snapshot_id": sid},
        headers=env.headers["MEMBER"] | {"Idempotency-Key": "queued-run"},
    ).json()["id"]
    assert env.api.post(
        f"{env.project}/analysis-runs/{queued_run}/graph",
        headers=env.headers["MEMBER"] | {"Idempotency-Key": "bad"},
    ).status_code == 409
    assert env.api.get(f"{env.project}/analysis-runs/{queued_run}/graph", headers=env.headers["VIEWER"]).status_code == 409

    # Parent repository deletion cleanly cascades through sealed immutable graphs
    assert env.api.delete(item, headers=env.headers["OWNER"]).status_code == 204
    with env.sessions() as db:
        assert db.scalar(select(DependencyGraph)) is None
        assert db.scalar(select(GraphNode)) is None
        assert db.scalar(select(GraphEdge)) is None


@pytest.mark.postgres
def test_migration_0008_round_trip_preserves_phase_4_data(env, analyzed_run, migration_config, pg_engine):
    """Downgrading 0008->0007 (when no graph jobs exist) preserves Phase 4 structural analysis."""
    with pg_engine.begin() as conn:
        migration_config.attributes["connection"] = conn
        command.downgrade(migration_config, "20261201_0007")
        assert conn.scalar(text("SELECT count(*) FROM analysis_runs")) == 1
        assert conn.scalar(text("SELECT count(*) FROM structural_entries")) > 0
        command.upgrade(migration_config, "head")
        command.check(migration_config)
