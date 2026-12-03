"""Opt-in PostgreSQL benchmark (Phase 9.3). Real worker jobs and explorer API on a synthetic repository.

    $env:DEVTRACE_BENCHMARK = '2000'          # file count; unset = skipped
    $env:DEVTRACE_BENCHMARK_OUT = 'bench.json'
    pytest tests/test_benchmark.py -s
"""
import json
import os
import time
from uuid import UUID

import psutil
import pytest
from sqlalchemy import event, select

from app.models import Job

from app.bench import synthetic
from test_jobs import archive, env  # noqa: F401  (pytest fixture)

FILES = int(os.getenv("DEVTRACE_BENCHMARK", "0") or 0)


@pytest.mark.postgres
@pytest.mark.skipif(not FILES, reason="set DEVTRACE_BENCHMARK=<files> to run the PostgreSQL benchmark")
def test_postgres_pipeline_benchmark(env, pg_engine):  # noqa: F811
    s = env.settings
    # Benchmark capacity, not the conservative defaults (which fail closed above them).
    s.analysis_max_records, s.graph_max_edges, s.graph_max_nodes = 500_000, 1_000_000, 200_000
    s.job_timeout_seconds = 3600
    report = dict(files=FILES, jobs={}, api={})
    sources = synthetic(FILES)
    item = env.repository()
    started = time.perf_counter()
    imported = env.submit(item, {"upload_id": env.upload(item, archive(sorted(sources.items())))})
    worker = env.worker()
    assert worker.run(drain=True) == 1
    report["jobs"]["import_seconds"] = round(time.perf_counter() - started, 2)
    member, viewer = env.headers["MEMBER"], env.headers["VIEWER"]
    runs = env.project + "/analysis-runs"

    def job(name, submit):
        start = time.perf_counter()
        response = submit()
        assert response.status_code == 202, response.text
        assert worker.run(drain=True) == 1
        report["jobs"][name + "_seconds"] = round(time.perf_counter() - start, 2)
        return response.json()

    run = job("structural", lambda: env.api.post(runs, json={"snapshot_id": env.job(imported["id"])["snapshot_id"]},
                                                  headers=member | {"Idempotency-Key": "bench"}))
    base = f"{runs}/{run['id']}"
    assert env.api.get(base, headers=viewer).json()["status"] == "completed"
    job("graph", lambda: env.api.post(base + "/graph", headers=member))
    job("flow", lambda: env.api.post(base + "/flow", headers=member | {"Idempotency-Key": "bench-flow"}))
    with env.sessions() as session:
        jobs = session.scalars(select(Job).where(Job.project_id == UUID(env.project.split("/")[-1]))).all()
        report["queue"] = {j.kind: dict(attempts=j.attempt_count, status=j.status,
                                        wait_ms=round((j.started_at - j.created_at).total_seconds() * 1000, 1))
                           for j in jobs}
        assert len(jobs) == 4 and all(j.status == "SUCCEEDED" and j.attempt_count == 1 for j in jobs)
    memory = psutil.Process().memory_info()
    report["parent_rss_mb"] = round(memory.rss / 2**20, 1)
    if hasattr(memory, "peak_wset"):
        report["parent_peak_mb"] = round(memory.peak_wset / 2**20, 1)
    report["actual_files"] = len(sources)
    summary = env.api.get(base + "/graph/summary", headers=viewer).json()
    report["graph"] = {k: summary[k] for k in ("node_count", "edge_count", "file_count", "symbol_count", "truncated")}
    hub = env.api.get(base + "/graph/nodes", headers=viewer, params={"kind": "file", "limit": 1}).json()["items"][0]["id"]

    endpoints = {
        "run_summary": (base + "/summary", {}),
        "files_page": (base + "/files", {"limit": 100}),
        "symbols_page": (base + "/symbols", {"limit": 100}),
        "graph_projection": (base + "/graph", {}),
        "graph_nodes_page": (base + "/graph/nodes", {"limit": 100}),
        "graph_edges_page": (base + "/graph/edges", {"limit": 100}),
        "graph_search": (base + "/graph/search", {"q": "f19"}),
        "graph_neighbors": (base + f"/graph/nodes/{hub}/neighbors", {"depth": 2}),
        "graph_cycles": (base + "/graph/circular-dependencies", {}),
        "flow_summary": (base + "/flow/summary", {}),
        "flow_default": (base + "/flow", {}),
    }
    statements = []

    @event.listens_for(pg_engine, "before_cursor_execute")
    def before(conn, cursor, statement, parameters, context, executemany):
        conn.info.setdefault("t", []).append(time.perf_counter())

    @event.listens_for(pg_engine, "after_cursor_execute")
    def after(conn, cursor, statement, parameters, context, executemany):
        statements.append((time.perf_counter() - conn.info["t"].pop(), " ".join(statement.split())[:160]))

    for name, (url, params) in endpoints.items():
        timings = []
        for _ in range(3):
            statements.clear()
            start = time.perf_counter()
            response = env.api.get(url, headers=viewer, params=params)
            timings.append(time.perf_counter() - start)
            assert response.status_code == 200, (name, response.text[:300])
        slowest = max(statements, default=(0, ""))
        report["api"][name] = dict(median_ms=round(sorted(timings)[1] * 1000, 1), bytes=len(response.content),
                                   queries=len(statements), slowest_query_ms=round(slowest[0] * 1000, 1),
                                   slowest_query=slowest[1])
    # Includes authentication, authorization and materialization; traversal adds one query per layer.
    assert report["api"]["graph_neighbors"]["queries"] <= 10
    # Record actual graph access plans separately so EXPLAIN does not affect timed samples.
    plans = []
    def explain(conn, cursor, statement, parameters, context, executemany):
        if statement.startswith("SELECT") and "FROM graph_edges" in statement and len(plans) < 4:
            with conn.connection.cursor() as probe:
                probe.execute("EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) " + statement, parameters)
                plans.append(probe.fetchone()[0][0])

    event.listen(pg_engine, "before_cursor_execute", explain)
    try:
        url, params = endpoints["graph_neighbors"]
        assert env.api.get(url, headers=viewer, params=params).status_code == 200
    finally:
        event.remove(pg_engine, "before_cursor_execute", explain)
    report["neighborhood_plans"] = plans
    # Deep keyset pagination must cost the same as the first page.
    cursor, pages, start = None, 0, time.perf_counter()
    while pages < 20:
        page = env.api.get(base + "/graph/nodes", headers=viewer,
                           params={"limit": 100} | ({"cursor": cursor} if cursor else {})).json()
        pages += 1
        cursor = page.get("next_cursor")
        if not cursor:
            break
    report["api"]["graph_nodes_deep_pages_ms_per_page"] = round((time.perf_counter() - start) * 1000 / pages, 1)
    event.remove(pg_engine, "before_cursor_execute", before)
    event.remove(pg_engine, "after_cursor_execute", after)
    print(json.dumps(report, indent=2))
    if os.getenv("DEVTRACE_BENCHMARK_OUT"):
        with open(os.environ["DEVTRACE_BENCHMARK_OUT"], "w", encoding="utf-8") as handle:
            json.dump(report, handle, indent=2)
