import asyncio
import json
from uuid import UUID, uuid4

import pytest

from app.ai.grounding import generate, validate_answer
from app.ai.provider import Completion, ProviderError
from app.ai.retrieval import Context, retrieve
from app.ai.security import redact, sensitive_path
from app.core.errors import ApplicationError
from app.services.projects import Projects
from test_jobs import env
from test_graph import analyzed_run
from app.ai.worker import AIWorker
from app.models.ai import AIMessage
from sqlalchemy import select, text
from alembic import command
from sqlalchemy.exc import DBAPIError


class TestProvider:
    __test__ = False
    async def complete(self, *, instruction, context, schema=None, model=None):
        data = json.loads(context)
        refs = data["repository_data"]["evidence"]
        return Completion(json.dumps(dict(abstained=False, claims=[dict(kind="inference",
            text="The supplied source declares this structure.", citations=[refs[0]["id"]])],
            uncertainty=["Static evidence cannot prove runtime behavior."])), *((model.provider, model.id) if model else ("test", "fixture")), 100, 30, "stop")


@pytest.mark.parametrize("value", ['password="hunter2"', "sk-abcdefghijklmnop", "ghp_abcdefghijklmnopqrst",
    "-----BEGIN PRIVATE KEY-----\nsecret\n-----END PRIVATE KEY-----", "https://me:password@example.com"])
def test_redaction(value):
    assert "[REDACTED]" in redact(value)
    assert sensitive_path("config/.env.local")
    assert not sensitive_path("src/app.ts")


def context():
    return Context([dict(id="E1", path="src/a.ts", start_line=1, end_line=2,
                         relationship=None, excerpt="export const a = 1")], [], {})


@pytest.mark.parametrize("citations", [["E999"], [], ["../secret"], ["E1", "E2"]])
def test_fabricated_citations_rejected(citations):
    with pytest.raises(ProviderError, match="ai_invalid_citations"):
        validate_answer(json.dumps(dict(abstained=False, claims=[dict(kind="fact", text="x",
                        citations=citations)], uncertainty=["static"])), context())


def test_abstention_and_impact_require_evidence():
    answer, usage = asyncio.run(generate(TestProvider(), Context([], ["missing"], {}), "explain", "explain"))
    assert answer["abstained"] and usage is None
    payload = dict(abstained=False, claims=[dict(kind="fact", text="affected", citations=["E1"])], uncertainty=["static"])
    with pytest.raises(ProviderError):
        validate_answer(json.dumps(payload), context(), "impact")
    ctx = context()
    ctx.evidence[0]["relationship"] = {"kind": "call"}
    assert validate_answer(json.dumps(payload), ctx)["claims"][0]["kind"] == "inference"


@pytest.mark.postgres
def test_retrieval_scope_graph_source_and_generation(env, analyzed_run):
    item, _, run_id = analyzed_run
    base = env.project + "/analysis-runs/" + str(run_id)
    assert env.api.post(base + "/graph", headers=env.headers["MEMBER"]).status_code == 202
    env.worker().run(drain=True)
    project = UUID(env.project.split("/")[-1])
    with env.sessions() as db:
        svc = Projects(db, UUID(env.ids["VIEWER"]), "ai-test")
        ctx = retrieve(svc, env.settings, project, UUID(str(run_id)), "Explain math.ts", {"path": "src/math.ts"})
        assert ctx.evidence and ctx.metadata["repository_id"] == item.split("/")[-1]
        assert len(ctx.evidence) <= 24 and len(ctx.serialize()) < 24000
        assert any(e["kind"] == "dependency" for e in ctx.evidence)
        assert all(e["start_line"] >= 1 and e["end_line"] >= e["start_line"] for e in ctx.evidence)
        result, usage = asyncio.run(generate(TestProvider(), ctx, "Explain math.ts", "explain"))
        assert result["claims"][0]["citations"][0] in ctx.evidence
        assert usage.input_tokens == 100
    with env.sessions() as db, pytest.raises(ApplicationError) as exc:
        retrieve(Projects(db, UUID(env.ids["outside"]), "ai-test"), env.settings, project,
                 UUID(str(run_id)), "explain", {})
    assert exc.value.status_code == 404


@pytest.mark.postgres
def test_ai_lifecycle_isolation_budget_sse_and_migration(env, analyzed_run, pg_engine, migration_config):
    _, _, run_id = analyzed_run
    with pg_engine.begin() as connection:
        migration_config.attributes["connection"] = connection
        command.check(migration_config)
        command.downgrade(migration_config, "20261203_0009")
        command.upgrade(migration_config, "head")
        command.check(migration_config)
    api, viewer = env.api, env.headers["VIEWER"]
    threads = env.project + "/analysis-runs/" + run_id + "/ai/conversations"
    assert api.post(threads, headers=env.headers["outside"], json={}).status_code == 404
    created = api.post(threads, headers=viewer, json={"title": "Explain architecture"})
    assert created.status_code == 201, created.text
    cid = created.json()["id"]
    thread = env.project + "/ai/conversations/" + cid
    assert api.get(thread, headers=env.headers["OWNER"]).status_code == 404  # private to creator
    body = dict(content="Explain math.ts", selection={"path": "src/math.ts"}, request_key=str(uuid4()))
    assert api.post(thread + "/messages", headers=viewer, json=body).status_code == 503
    env.settings.ai_provider = "ollama"  # deterministic test-only adapter injected into worker
    queued = api.post(thread + "/messages", headers=viewer, json=body)
    assert queued.status_code == 202, queued.text
    mid = queued.json()["id"]
    item = thread + "/messages/" + mid
    assert api.post(thread + "/messages", headers=viewer, json=body).json()["id"] == mid
    assert api.post(thread + "/messages", headers=viewer, json=body | {"content": "different"}).status_code == 409
    assert api.post(thread + "/messages", headers=viewer, json=body | {"request_key": str(uuid4())}).status_code == 429
    worker = AIWorker(env.settings, env.sessions, TestProvider())
    assert worker.run_one()
    result = api.get(item, headers=viewer).json()
    assert result["status"] == "completed", result
    assert result["answer"]["claims"] and result["usage"]["input_tokens"] == 100
    streamed = api.get(item + "/events", headers=viewer)
    assert streamed.headers["content-type"].startswith("text/event-stream")
    assert "event: claim" in streamed.text and "event: done" in streamed.text
    assert api.get(item + "/events", headers=env.headers["outside"]).status_code == 404
    assert api.get(thread, headers=viewer).json()["messages"][0]["id"] == mid
    with pg_engine.begin() as connection, pytest.raises(DBAPIError):
        connection.execute(text("UPDATE ai_messages SET question='tampered'"))
    queued = api.post(thread + "/messages", headers=viewer, json=body | {"request_key": str(uuid4())}).json()
    claim = worker.claim()
    assert api.post(thread + "/messages/" + queued["id"] + "/cancel", headers=viewer).json()["status"] == "cancelled"
    worker.finish(*claim, answer={"claims": []})
    assert api.get(thread + "/messages/" + queued["id"], headers=viewer).json()["status"] == "cancelled"
    env.settings.ai_user_daily_tokens = 1000
    assert api.post(thread + "/messages", headers=viewer, json=body | {"request_key": str(uuid4())}).status_code == 429


@pytest.mark.postgres
def test_provider_failure_and_revocation(env, analyzed_run):
    _, _, run_id = analyzed_run
    api, viewer = env.api, env.headers["VIEWER"]
    env.settings.ai_provider = "ollama"
    cid = api.post(env.project + "/analysis-runs/" + run_id + "/ai/conversations", headers=viewer, json={}).json()["id"]
    thread = env.project + "/ai/conversations/" + cid
    def submit():
        return api.post(thread + "/messages", headers=viewer,
            json={"content": "Explain math", "request_key": str(uuid4())}).json()["id"]
    class Limited:
        async def complete(self, **kwargs):
            raise ProviderError("ai_provider_rate_limited")
    mid = submit()
    worker = AIWorker(env.settings, env.sessions, Limited())
    assert worker.run_one()
    assert api.get(thread + "/messages/" + mid, headers=viewer).json()["error_code"] == "ai_provider_rate_limited"
    mid = submit()
    claim = worker.claim()
    api.delete(env.project + "/members/" + env.ids["VIEWER"], headers=env.headers["OWNER"])
    asyncio.run(worker.execute(claim))
    with env.sessions() as db:
        row = db.get(AIMessage, UUID(mid))
        assert row.status == "failed" and row.answer is None
    assert api.get(thread, headers=viewer).status_code == 404
