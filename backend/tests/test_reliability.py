"""Phase 9.4: restore verification and worker fairness."""
from types import SimpleNamespace
from uuid import UUID, uuid4

import pytest
from sqlalchemy import select, update

from app.models import Job, RepositorySnapshot
from app.models.ai import AIMessage
from app.workers.reconcile import main as reconcile_main, verify
from test_graph import analyzed_run  # noqa: F401  (pytest fixture)
from test_jobs import archive, env  # noqa: F401  (pytest fixture)


@pytest.mark.postgres
def test_restore_verification_detects_tampering(env, monkeypatch):  # noqa: F811
    item = env.repository()
    env.submit(item, {"upload_id": env.upload(item, archive([("src/a.ts", "export const a = 1;"), ("b.py", "x = 1")]))})
    assert env.worker().run(drain=True) == 1
    result = verify(env.settings, env.sessions)
    assert result == {"verified": 1, "failed": [], "files_hashed": 2}
    with env.sessions() as db:
        snapshot = db.scalars(select(RepositorySnapshot)).one()
    tree = env.settings.snapshot_storage_root / snapshot.id.hex / "tree"
    (tree / "b.py").write_bytes(b"x = 2")  # same size, different content
    assert verify(env.settings, env.sessions)["failed"] == [{"snapshot_id": str(snapshot.id), "code": "snapshot_integrity"}]
    (tree / "b.py").write_bytes(b"x = 1")
    assert verify(env.settings, env.sessions)["failed"] == []
    manifest = env.settings.snapshot_storage_root / snapshot.id.hex / "manifest.json"
    manifest.rename(manifest.with_suffix(".bak"))
    assert verify(env.settings, env.sessions)["failed"][0]["code"] == "snapshot_integrity"
    manifest.with_suffix(".bak").rename(manifest)
    # Completed snapshot rows are immutable in PostgreSQL, so model a restore mismatch on the storage side:
    # a manifest from another backup generation whose recorded digest disagrees with the database.
    original = manifest.read_bytes()
    manifest.write_bytes(original.replace(snapshot.content_digest.encode(), b"0" * 64))
    assert len(verify(env.settings, env.sessions)["failed"]) == 1
    with env.sessions() as db, pytest.raises(Exception, match="immutable"), db.begin():
        db.execute(update(RepositorySnapshot).values(content_digest="0" * 64))
    monkeypatch.setattr("app.workers.reconcile.get_settings", lambda: env.settings)
    monkeypatch.setattr("app.core.database.database", SimpleNamespace(session_factory=env.sessions, dispose=lambda: None))
    assert reconcile_main(["--verify"]) == 1  # non-zero exit code fails a restore drill script


@pytest.mark.postgres
def test_ai_questions_are_not_starved_by_analysis_jobs(env, analyzed_run):  # noqa: F811
    _, _, run_id = analyzed_run
    member, viewer = env.headers["MEMBER"], env.headers["VIEWER"]
    base = f"{env.project}/analysis-runs/{run_id}"
    env.settings.ai_provider = "ollama"  # nothing listens; the request fails fast instead of hanging
    env.settings.ai_ollama_port = 1
    env.settings.ai_timeout_seconds = 2
    cid = env.api.post(base + "/ai/conversations", headers=viewer, json={}).json()["id"]
    asked = env.api.post(f"{env.project}/ai/conversations/{cid}/messages", headers=viewer,
                         json={"content": "Explain math.ts", "request_key": str(uuid4())})
    assert asked.status_code == 202, asked.text
    assert env.api.post(base + "/graph", headers=member).status_code == 202
    assert env.api.post(base + "/flow", headers=member | {"Idempotency-Key": "fair"}).status_code == 202
    # Two units of work: the first analysis job, then the waiting AI question, not the second job.
    assert env.worker().run(drain=True, max_jobs=2) == 2
    with env.sessions() as db:
        message = db.get(AIMessage, UUID(asked.json()["id"]))
        # Windows may report a refused loopback connect as a timeout; either way it ran and failed closed.
        assert message.status == "failed" and message.error_code in {"ai_transport_error", "ai_timeout"}
        statuses = sorted(db.scalars(select(Job.status).where(Job.kind.in_(["DEPENDENCY_GRAPH", "EXECUTION_FLOW"]))))
        assert statuses == ["QUEUED", "SUCCEEDED"]
