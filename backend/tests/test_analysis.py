import asyncio
import os
import subprocess
import sys
from pathlib import Path
from uuid import UUID, uuid4

import pytest
from sqlalchemy import select, text
from sqlalchemy.exc import DBAPIError

from app.analysis.engine import discover, extract
from app.analysis.parser import parser_process
from app.models.analysis import AnalysisFile, StructuralEntry
from app.workers.errors import LeaseLost, WorkerError
from test_jobs import archive, env, expire

FIXTURE = Path(__file__).parent / "fixtures" / "structural"


def test_deterministic_extraction_and_provenance():
    path = "src/service.ts"
    body = (FIXTURE / path).read_bytes()
    rows, status = extract(path, "typescript", body, 100)
    assert status == "parsed"
    assert rows == extract(path, "typescript", body, 100)[0]
    symbols = {r["qualified_name"]: r for r in rows if r["category"] == "symbol"}
    assert set(symbols) == {"Service", "Service.run", "Name", "Worker", "Worker.run", "Worker.run.café"}
    shifted, _ = extract(path, "typescript", b"// leading comment\n" + body, 100)
    assert [r["stable_id"] for r in shifted if r["category"] == "symbol"] == [
        r["stable_id"] for r in rows if r["category"] == "symbol"]
    nested = symbols["Worker.run.café"]
    assert nested["kind"] == "function" and nested["parent_id"] == symbols["Worker.run"]["stable_id"]
    assert body[nested["start_byte"]:nested["end_byte"]].decode() == "café = () => 1"
    assert body.splitlines()[nested["start_line"]][nested["start_column"]:nested["end_column"]].decode() == "café = () => 1"
    links = [(r["category"], r["name"], r.get("specifier")) for r in rows]
    assert ("import", "Options", "./config") in links and ("export", "Settings", "./config") in links
    with pytest.raises(WorkerError, match="analysis_record_limit"):
        extract(path, "typescript", body, 1)


@pytest.mark.parametrize("path,status", [("src/icon.jsx", "parsed"), ("src/view.tsx", "parsed"), ("src/broken.js", "partial")])
def test_syntax(path, status):
    rows, actual = extract(path, discover(path, True)[0], (FIXTURE / path).read_bytes(), 100)
    assert actual == status and any(r["category"] == "export" for r in rows)
    if actual == "partial":
        assert any(r["name"] == "kept" for r in rows) and any(r["category"] == "diagnostic" for r in rows)


def test_parser_memory_supervision(monkeypatch):
    from types import SimpleNamespace
    import psutil

    monkeypatch.setattr(psutil.Process, "memory_info", lambda _: SimpleNamespace(rss=257 * 1024**2))
    with parser_process({"memory_mb": 256, "parse_seconds": 5}, lambda: None) as parse:
        with pytest.raises(WorkerError, match="analysis_memory_limit"):
            parse("test.js", "javascript", b"const value = 1", 10)


def test_bindings_and_binary_diagnostics():
    body = b"export const {key:local,other,...rest}=data; export default function(){}"
    rows, status = extract("a.js", "javascript", body, 20)
    assert status == "parsed"
    assert {r["name"] for r in rows if r["category"] == "symbol"} == {"local", "other", "rest", "default"}
    assert {r["name"] for r in rows if r["category"] == "export"} == {"local", "other", "rest", "default"}
    rows, status = extract("a.js", "javascript", b"//\n\xff", 1)
    assert status == "malformed" and rows[0]["kind"] == "invalid_utf8"
    assert (rows[0]["start_line"], rows[0]["start_column"], rows[0]["start_byte"]) == (1, 0, 3)


@pytest.fixture
def snapshot(env):
    item = env.repository()
    entries = [(p.relative_to(FIXTURE).as_posix(), p.read_bytes()) for p in sorted(FIXTURE.rglob("*")) if p.is_file()]
    entries.extend([("node_modules/a.js", "throw 1"), ("readme.txt", "readme"), ("big.js", "x" * 2048)])
    imported = env.submit(item, {"upload_id": env.upload(item, archive(entries))})
    assert env.worker().run(drain=True) == 1
    env.settings.analysis_file_bytes = 1024
    return item, env.job(imported["id"])["snapshot_id"]


@pytest.mark.postgres
def test_snapshot_to_analysis(env, snapshot):
    item, sid = snapshot
    url = env.project + "/analysis-runs"
    body = {"snapshot_id": sid}
    headers = env.headers["MEMBER"] | {"Idempotency-Key": "parse"}
    for role, status in [("VIEWER", 403), ("outside", 404)]:
        assert env.api.post(url, json=body, headers=env.headers[role] | {"Idempotency-Key": "parse"}).status_code == status
    submitted = env.api.post(url, json=body, headers=headers)
    assert submitted.status_code == 202, submitted.text
    rid = submitted.json()["id"]
    assert env.api.post(url, json=body, headers=headers).json()["id"] == rid
    assert env.api.post(url, json={"snapshot_id": str(uuid4())}, headers=headers).status_code == 422
    assert env.status(item) == "READY"
    with env.sessions() as db:
        schema = db.scalar(text("SELECT current_schema()"))
    # Exercise the same process entry point operators start, scoped to this test schema.
    subprocess.run([sys.executable, "-m", "app.workers", "--drain"], check=True, timeout=60,
                   cwd=Path(__file__).resolve().parents[1],
                   env=os.environ | {"DATABASE_URL": os.environ["TEST_DATABASE_URL"],
                                     "PGOPTIONS": "-csearch_path=" + schema,
                                     "SNAPSHOT_STORAGE_ROOT": str(env.settings.snapshot_storage_root)})
    detail = url + "/" + rid
    run = env.api.get(detail, headers=env.headers["VIEWER"]).json()
    assert run["status"] == "completed", run
    assert run["counts"]["files"] == 7 and run["counts"]["modules"] == 4
    assert all(run["diagnostic_summary"][k] == 1 for k in ("ignored", "unsupported", "oversized"))
    assert env.api.get(detail, headers=env.headers["outside"]).status_code == 404
    assert env.api.get(url, headers=env.headers["VIEWER"]).json()["items"] == [run]
    with env.sessions() as db:
        assert len(db.scalars(select(AnalysisFile)).all()) == 7
        assert db.scalar(select(StructuralEntry).where(StructuralEntry.qualified_name == "Worker.run.café"))
        for sql in ("UPDATE analysis_runs SET counts=NULL", "DELETE FROM analysis_files",
                    "UPDATE structural_entries SET name='changed'"):
            with pytest.raises(DBAPIError):
                db.execute(text(sql))
            db.rollback()
    repeated = env.api.post(url, json=body, headers=headers | {"Idempotency-Key": "new-run"}).json()["id"]
    assert repeated != rid
    env.worker().run(drain=True)
    with env.sessions() as db:
        def facts(run_id):
            columns = [c for c in StructuralEntry.__table__.columns if c.name != "run_id"]
            return db.execute(select(*columns).where(StructuralEntry.run_id == UUID(run_id))
                              .order_by(StructuralEntry.path, StructuralEntry.ordinal)).all()
        assert facts(rid) == facts(repeated)
    # Parent-owned cascading deletion retains the established repository lifecycle.
    assert env.api.delete(item, headers=env.headers["OWNER"]).status_code == 204


@pytest.mark.postgres
def test_recovery_cancellation_and_integrity(env, snapshot):
    item, sid = snapshot
    url = env.project + "/analysis-runs"

    def submit(key):
        return env.api.post(url, json={"snapshot_id": sid},
                            headers=env.headers["MEMBER"] | {"Idempotency-Key": key}).json()["id"]

    rid = submit("recover")
    worker = env.worker()
    stale = worker.store.claim()
    expire(env.sessions, rid)
    assert worker.store.recover_expired() == 1
    with env.sessions() as db, pytest.raises(LeaseLost):
        worker.store.finalizer(stale)(db, None, True)
    live = worker.store.claim()
    assert env.api.post(url + "/" + rid + "/cancel", headers=env.headers["MEMBER"]).status_code == 202
    assert asyncio.run(worker.execute(live)) == "CANCELLED"
    rid = submit("integrity")
    (env.settings.snapshot_storage_root / UUID(sid).hex / "tree/src/view.tsx").write_bytes(b"bad")
    worker.run(drain=True)
    assert env.job(rid)["error_code"] == "snapshot_integrity"
    assert env.status(item) == "READY"
    with env.sessions() as db:
        assert db.scalar(select(AnalysisFile)) is None


@pytest.mark.postgres
@pytest.mark.parametrize("setting,value,code", [
    ("analysis_max_files", 1, "analysis_file_limit"),
    ("analysis_max_records", 1, "analysis_record_limit"),
    ("analysis_parse_seconds", 0.000001, "analysis_parse_timeout"),
])
def test_limits_are_atomic(env, snapshot, setting, value, code):
    item, sid = snapshot
    setattr(env.settings, setting, value)
    url = env.project + "/analysis-runs"
    response = env.api.post(url, headers=env.headers["MEMBER"] | {"Idempotency-Key": "limit"},
                            json={"repository_source_id": item.split("/")[-1]})
    assert response.status_code == 202 and response.json()["snapshot_id"] == sid
    env.worker().run(drain=True)
    assert env.job(response.json()["id"])["error_code"] == code
    assert env.status(item) == "READY"
    with env.sessions() as db:
        assert db.scalar(select(AnalysisFile)) is None


@pytest.mark.postgres
def test_cross_project_and_queued_cancellation(env, snapshot):
    _, sid = snapshot
    owner = env.headers["OWNER"]
    other = env.api.post("/api/v1/projects", headers=owner, json={"name": "Other"}).json()["id"]
    url = env.project + "/analysis-runs"
    foreign = "/api/v1/projects/" + other + "/analysis-runs"
    headers = owner | {"Idempotency-Key": "scope"}
    assert env.api.post(foreign, headers=headers, json={"snapshot_id": sid}).status_code == 404
    rid = env.api.post(url, headers=headers, json={"snapshot_id": sid}).json()["id"]
    assert env.api.get(foreign + "/" + rid, headers=owner).status_code == 404
    assert env.api.post(foreign + "/" + rid + "/cancel", headers=owner).status_code == 404
    assert env.api.post(url + "/" + rid + "/cancel", headers=env.headers["VIEWER"]).status_code == 403
    result = env.api.post(url + "/" + rid + "/cancel", headers=env.headers["MEMBER"])
    assert result.status_code == 200 and result.json()["status"] == "cancelled"
    assert env.worker().run(drain=True) == 0


@pytest.mark.postgres
def test_run_list_filters_stay_project_scoped(env, snapshot):
    item, sid = snapshot
    rid_repo = item.split("/")[-1]
    url = env.project + "/analysis-runs"
    rid = env.api.post(url, headers=env.headers["MEMBER"] | {"Idempotency-Key": "filters"},
                       json={"snapshot_id": sid}).json()["id"]
    viewer = env.headers["VIEWER"]

    def ids(**params):
        response = env.api.get(url, headers=viewer, params=params)
        assert response.status_code == 200, response.text
        return [run["id"] for run in response.json()["items"]]

    assert ids(repository_source_id=rid_repo) == [rid]
    assert ids(snapshot_id=sid) == [rid]
    assert ids(repository_source_id=rid_repo, snapshot_id=sid) == [rid]
    assert ids(repository_source_id=env.repository().split("/")[-1]) == []
    assert ids(snapshot_id=str(uuid4())) == []
    assert env.api.get(url, headers=viewer, params={"repository_source_id": "bad"}).status_code == 422
    owner = env.headers["OWNER"]
    other = env.api.post("/api/v1/projects", headers=owner, json={"name": "Elsewhere"}).json()["id"]
    foreign = env.api.get("/api/v1/projects/" + other + "/analysis-runs", headers=owner,
                          params={"repository_source_id": rid_repo})
    assert foreign.status_code == 200 and foreign.json()["items"] == []
