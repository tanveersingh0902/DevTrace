from pathlib import Path

import pytest
from alembic import command
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

from app.analysis.engine import extract
from app.flows.engine import extract_file, resolve
from app.workers.errors import LeaseLost, WorkerError
from test_jobs import archive, env, expire

FIXTURE = Path(__file__).parent / "fixtures" / "execution_flow"


def infer(sources):
    files = {}
    for path, body in sources.items():
        entries, _ = extract(path, "typescript", body, 1000)
        files[path] = extract_file(path, "typescript", body, entries, 1000)
    return resolve(files, None)


def test_flow_inference():
    sources = {p.name: p.read_bytes() for p in FIXTURE.glob("*.ts")}
    nodes, edges = infer(sources)
    assert (nodes, edges) == infer(dict(reversed(list(sources.items()))))
    resolved = {e["expression"] for e in edges if e["target"]}
    assert {"handle", "service.start", "Server.listen", "second", "start"} <= resolved
    assert {n["label"] for n in nodes.values() if n.get("entry")} >= {"GET /users", "POST /users", "start"}
    assert {n["label"] for n in nodes.values() if n.get("cycle")} == {"start", "second"}
    assert any(e["expression"] == "handle" and e["resolution"] == "unresolved" for e in edges)
    assert any(e["expression"] == "service[key]" and e["resolution"] == "dynamic" for e in edges)
    for edge in edges:
        assert edge["evidence"] and sources[edge["path"]][edge["start_byte"]:edge["end_byte"]]


def test_ambiguous_module_has_no_call_target():
    _, edges = infer({"a.ts": b'import { f } from "./b"; f()', "b.ts": b"export function f() {}",
                      "b.tsx": b"export function f() {}"})
    assert edges[0]["resolution"] == "ambiguous" and edges[0]["target"] is None


@pytest.mark.postgres
def test_flow_pipeline_and_recovery(env, pg_engine, migration_config):
    with pg_engine.begin() as connection:
        migration_config.attributes["connection"] = connection
        command.downgrade(migration_config, "20261202_0008")
        command.upgrade(migration_config, "head")
        command.check(migration_config)
    item = env.repository()
    upload = env.upload(item, archive([(p.name, p.read_bytes()) for p in FIXTURE.glob("*.ts")]))
    imported = env.submit(item, {"upload_id": upload})
    worker = env.worker()
    assert worker.run(drain=True) == 1
    api = env.api
    viewer, member = env.headers["VIEWER"], env.headers["MEMBER"]
    runs = env.project + "/analysis-runs"
    imported = env.job(imported["id"])
    assert imported["status"] == "SUCCEEDED", imported.get("error_code")
    response = api.post(runs, json={"snapshot_id": imported["snapshot_id"]}, headers=member | {"Idempotency-Key": "run"})
    assert response.status_code == 202, response.text
    run = response.json()["id"]
    assert worker.run(drain=True) == 1
    base = f"{runs}/{run}"
    assert api.post(base + "/graph", headers=member).status_code == 202
    assert worker.run(drain=True) == 1
    flow = base + "/flow"
    assert api.get(flow + "/status", headers=viewer).json()["status"] == "not_started"
    assert api.post(flow, headers=viewer).status_code == 403
    assert api.get(flow + "/status", headers=env.headers["outside"]).status_code == 404
    first = api.post(flow, headers=member | {"Idempotency-Key": "first"}).json()
    assert api.post(flow, headers=member | {"Idempotency-Key": "first"}).json() == first
    stale = worker.store.claim()
    expire(env.sessions, first["job_id"])
    assert worker.store.recover_expired() == 1
    with env.sessions() as db, pytest.raises(LeaseLost):
        worker.store.finalizer(stale)(db, None, True)
    assert api.post(flow + "/cancel", headers=member).status_code == 200
    assert api.post(flow + "/retry", headers=viewer).status_code == 403
    retry_headers = member | {"Idempotency-Key": "retry"}
    assert api.post(flow + "/retry", headers=retry_headers).status_code == 202
    assert api.post(flow + "/retry", headers=retry_headers).status_code == 200
    assert worker.run(drain=True) == 1
    status = api.get(flow + "/status", headers=viewer).json()
    assert status["status"] == "completed", status
    report = api.get(flow + "/summary", headers=viewer).json()
    assert report["recursive_components"] == 1
    routes = api.get(flow + "/routes", headers=viewer).json()["items"]
    center = next(n["id"] for n in routes if n["label"] == "GET /users")
    data = api.get(flow + "/traversal", params={"center_node_id": center, "depth": 2}, headers=viewer).json()
    assert sorted(map(len, data["paths"].values())) == [0, 1, 2]
    assert data["truncated"]
    edge = data["edges"][0]
    assert api.get(flow + "/relationships/" + edge["id"], headers=viewer).json() == edge
    limited = api.get(flow, params={"max_nodes": 1, "max_edges": 1}, headers=viewer).json()
    assert limited["truncated"] and len(limited["nodes"]) <= 1
    handler = edge["target"]
    assert api.get(f"{flow}/nodes/{handler}/callers", headers=viewer).json()["edges"]
    assert api.get(f"{flow}/nodes/{handler}/callees", headers=viewer).json()["edges"]
    assert api.get(flow + "/entry-points?limit=1", headers=viewer).json()["next_cursor"]
    outside = env.headers["outside"]
    for suffix in ("", "/summary", "/routes", f"/relationships/{edge['id']}", f"/nodes/{handler}/callees"):
        assert api.get(flow + suffix, headers=outside).status_code == 404
    assert api.post(flow + "/retry", headers=outside).status_code == 404
    assert api.get(flow, params={"depth": 11, "center_node_id": center}, headers=viewer).status_code == 422
    assert api.get(flow + "/traversal", params={"center_node_id": "missing"}, headers=viewer).status_code == 404
    with pg_engine.begin() as conn, pytest.raises(DBAPIError):
        conn.execute(text("UPDATE flow_edges SET detail='{}'"))
    with pg_engine.begin() as conn, pytest.raises(DBAPIError):
        conn.execute(text("UPDATE execution_flows SET summary='{}'"))
    with pg_engine.begin() as conn, pytest.raises(DBAPIError):
        conn.execute(text("DELETE FROM flow_nodes"))
    assert api.get(flow + "/summary", headers=viewer).json() == report


def test_static_aliases_type_only_and_scope():
    nodes, edges = infer({
        "api.ts": b'export function target() {}',
        "main.ts": b"""
            import { Router } from "express";
            import { target } from "./api";
            import type { target as OnlyType } from "./api";
            const alias = target;
            const router = Router();
            router.get("/alias", alias);
            alias(); OnlyType();
            const inner = function named() { named(); };
            named();
        """,
    })
    alias, = [e for e in edges if e["expression"] == "alias"]
    route, = [e for e in edges if e["kind"] == "route"]
    assert alias["target"] == route["target"] and nodes[route["target"]]["label"] == "target"
    named = [e["target"] for e in edges if e["expression"] == "named"]
    assert nodes[named[0]]["label"] == "inner" and named[1] is None
    assert next(e for e in edges if e["expression"] == "OnlyType")["target"] is None


def test_unsupported_syntax_stays_targetless_and_budget_is_enforced():
    nodes, edges = infer({"api.ts": b"export function target() {}", "main.ts": b"""
        const lib = require("./api");
        lib.target();
        class Svc { run() {} }
        new Svc().run();
        const s = new Svc(); s.run();
        const name = "target"; globalThis[name]();
        import express from "express";
        const app = express();
        app.get(`/x/${name}`, () => {});
        app.use("/m", () => {});
        eval("target()");
    """})
    calls = {e["expression"]: e for e in edges if e["path"] == "main.ts"}
    for expression in ("lib.target", "new Svc().run", "s.run", "globalThis[name]", "app.use"):
        assert calls[expression]["resolution"] == "dynamic" and calls[expression]["target"] is None
    for expression in ("require", "eval"):
        assert calls[expression]["resolution"] == "unresolved" and calls[expression]["confidence"] == "none"
    assert not any(n["kind"] == "route" for n in nodes.values())
    assert not any(e["kind"] == "route" for e in edges)
    body = b"function f() {}\n" + b"f();" * 50
    entries, _ = extract("a.ts", "typescript", body, 1000)
    with pytest.raises(WorkerError, match="flow_record_limit"):
        extract_file("a.ts", "typescript", body, entries, 10)
