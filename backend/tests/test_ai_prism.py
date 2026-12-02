"""Project PRISM: Gemini and Groq adapters beside OpenAI and Ollama.

All HTTP here is mocked with httpx.MockTransport. Live probes use `python -m app.ai.smoke`.
"""
import asyncio
import json

import httpx
import pytest
from pydantic import SecretStr, ValidationError

from app.ai.grounding import ANSWER_SCHEMA
from app.ai.provider import JSONProvider, ProviderError
from app.core.config import Settings

GROQ_URL = "https://api.groq.com/openai/v1/chat/completions"
GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent"


def openai(**kw):
    return Settings(_env_file=None, ai_provider="openai", openai_api_key="sk-test-key", **kw)


def groq(**kw):
    return Settings(_env_file=None, ai_provider="groq", groq_api_key="gsk-test-key", **kw)


def gemini(**kw):
    return Settings(_env_file=None, ai_provider="gemini", gemini_api_key="AIza-test-key", **kw)


def chat_response(**kw):
    return {"choices": [{"message": {"content": '{"status":"ok"}'}, "finish_reason": "stop"}],
            "usage": {"prompt_tokens": 12, "completion_tokens": 8}, **kw}


def gemini_response(text='{"status":"ok"}', finish="STOP", parts=None, **kw):
    return {"candidates": [{"content": {"role": "model", "parts": parts or [{"text": text}]},
                            "finishReason": finish}],
            "usageMetadata": {"promptTokenCount": 21, "candidatesTokenCount": 7, "totalTokenCount": 28},
            **kw}


def call(provider):
    return asyncio.run(provider.complete(instruction="Return JSON.", context="test"))


def test_provider_default_models_and_explicit_override():
    assert groq().ai_model == "openai/gpt-oss-120b"
    assert gemini().ai_model == "gemini-3.8-flash"
    assert openai().ai_model == "gpt-4o-mini"
    assert gemini(ai_model="gemini-3.1-pro-preview").ai_model == "gemini-3.1-pro-preview"
    assert groq(ai_model="openai/gpt-oss-20b").ai_model == "openai/gpt-oss-20b"


@pytest.mark.parametrize("kw", [{"ai_model": "../../v1/files"}, {"ai_model": "gemini:x"},
    {"ai_model": "models/a/b"}, {"ai_response_format": "text"}, {"AI_PROVIDERS": "gemini,anthropic"},
    {"AI_MODELS": "gemini"}, {"AI_MODELS": "mistral:large"}, {"ai_default_model": "gemini"},
    {"ai_default_model": "Gemini:x"}])
def test_gemini_settings_validation(kw):
    with pytest.raises(ValidationError):
        gemini(**kw)


@pytest.mark.parametrize("provider,key", [("gemini", "GEMINI_API_KEY"), ("groq", "GROQ_API_KEY")])
def test_production_requires_active_provider_key(provider, key):
    base = dict(_env_file=None, app_env="production", jwt_signing_secret="x" * 48,
                cors_origins="https://devtrace.example", database_url="postgresql+psycopg://u:p@db/devtrace")
    with pytest.raises(ValidationError, match=key):
        Settings(**base, ai_provider=provider)
    Settings(**base, ai_provider=provider, **{key.lower(): "configured"})


def test_groq_contract():
    def handler(request):
        assert str(request.url) == GROQ_URL
        assert request.headers["Authorization"] == "Bearer gsk-test-key"
        body = json.loads(request.content)
        assert body["model"] == "openai/gpt-oss-120b"
        assert body["response_format"] == {"type": "json_object"}
        assert body["max_completion_tokens"] == 1500
        # GPT-OSS is a reasoning model: bounded effort, and reasoning text is never returned.
        assert body["reasoning_effort"] == "low" and body["include_reasoning"] is False
        assert "tools" not in body and "store" not in body  # Groq documents store as unsupported
        assert [m["role"] for m in body["messages"]] == ["system", "user"]
        return httpx.Response(200, json=chat_response(x_groq={"id": "req"}))
    result = call(JSONProvider(groq(), transport=httpx.MockTransport(handler)))
    assert (result.provider, result.model, result.input_tokens, result.output_tokens) == (
        "groq", "openai/gpt-oss-120b", 12, 8)


def test_gemini_contract_keeps_key_out_of_url():
    def handler(request):
        assert str(request.url) == GEMINI_URL  # no ?key= query parameter
        assert request.headers["x-goog-api-key"] == "AIza-test-key"
        assert "Authorization" not in request.headers
        body = json.loads(request.content)
        assert body["systemInstruction"] == {"parts": [{"text": "Return JSON."}]}
        assert body["contents"] == [{"role": "user", "parts": [{"text": "test"}]}]
        config = body["generationConfig"]
        assert config["maxOutputTokens"] == 1500 and config["responseMimeType"] == "application/json"
        assert config["thinkingConfig"] == {"thinkingLevel": "low"}  # Gemini 3: level, never budget
        assert "responseJsonSchema" not in config and "responseSchema" not in config
        assert "tools" not in body
        return httpx.Response(200, json=gemini_response())
    result = call(JSONProvider(gemini(), transport=httpx.MockTransport(handler)))
    assert (result.provider, result.model, result.input_tokens, result.output_tokens) == (
        "gemini", "gemini-3.8-flash", 21, 7)


def test_gemini_thought_parts_excluded_and_thinking_tokens_billed():
    body = gemini_response(parts=[{"text": "private reasoning", "thought": True}, {"text": '{"a":'},
                                  {"text": "1}"}])
    body["usageMetadata"]["thoughtsTokenCount"] = 40

    def handler(request):
        assert request.url.path == "/v1beta/models/gemini-3.1-pro-preview:generateContent"
        assert json.loads(request.content)["generationConfig"]["thinkingConfig"] == {"thinkingLevel": "low"}
        return httpx.Response(200, json=body)
    config = gemini(ai_model="gemini-3.1-pro-preview")
    result = call(JSONProvider(config, transport=httpx.MockTransport(handler)))
    assert result.content == '{"a":1}' and result.output_tokens == 47


@pytest.mark.parametrize("payload", [
    gemini_response(finish="MAX_TOKENS"), gemini_response(finish="SAFETY"),
    gemini_response(finish="RECITATION"),
    {"promptFeedback": {"blockReason": "SAFETY"}, "usageMetadata": {"promptTokenCount": 3}},
    gemini_response(parts=[{"functionCall": {"name": "shell", "args": {}}}]),
    gemini_response(parts=[{"text": "{}"}, {"executableCode": {"code": "print(1)"}}]),
    gemini_response(text="[]"), gemini_response(text="  "), [gemini_response()],
    {**gemini_response(), "candidates": gemini_response()["candidates"] * 2},
    {**gemini_response(), "usageMetadata": {"promptTokenCount": 3}},
    {**gemini_response(), "usageMetadata": {"promptTokenCount": 3, "candidatesTokenCount": 5000}},
])
def test_gemini_invalid_output(payload):
    provider = JSONProvider(gemini(), transport=httpx.MockTransport(lambda _: httpx.Response(200, json=payload)))
    with pytest.raises(ProviderError, match="^ai_invalid_output$"):
        call(provider)


def google_error(code, status, details):
    return {"error": {"code": code, "message": "private: AIza-test-key project 12345", "status": status,
                      "details": details}}


QUOTA = "type.googleapis.com/google.rpc.QuotaFailure"
KEY_INVALID = [{"@type": "type.googleapis.com/google.rpc.ErrorInfo", "reason": "API_KEY_INVALID",
                "domain": "googleapis.com"}]


@pytest.mark.parametrize("config,status,body,code,attempts", [
    # Gemini rejects a bad key with HTTP 400 rather than 401.
    (gemini, 400, google_error(400, "INVALID_ARGUMENT", KEY_INVALID), "ai_credentials_rejected", 1),
    (gemini, 400, [google_error(400, "INVALID_ARGUMENT", KEY_INVALID)], "ai_credentials_rejected", 1),
    (gemini, 403, google_error(403, "PERMISSION_DENIED", []), "ai_credentials_rejected", 1),
    (gemini, 400, google_error(400, "FAILED_PRECONDITION", []), "ai_provider_rejected", 1),
    (gemini, 404, google_error(404, "NOT_FOUND", []), "ai_model_unavailable", 1),
    (groq, 404, {"error": {"message": "model not found", "code": "model_not_found"}}, "ai_model_unavailable", 1),
    (groq, 400, {"error": {"message": "decommissioned", "code": "model_decommissioned"}}, "ai_model_unavailable", 1),
    (gemini, 429, google_error(429, "RESOURCE_EXHAUSTED", [{"@type": QUOTA, "violations": [
        {"quotaId": "GenerateRequestsPerDayPerProjectPerModel-FreeTier"}]}]), "ai_provider_quota_exhausted", 1),
    (gemini, 429, google_error(429, "RESOURCE_EXHAUSTED", [{"@type": QUOTA, "violations": [
        {"quotaId": "GenerateRequestsPerMinutePerProjectPerModel-FreeTier"}]}]), "ai_provider_rate_limited", 2),
    (gemini, 503, google_error(503, "UNAVAILABLE", []), "ai_provider_unavailable", 2),
    (gemini, 500, b"<html>internal AIza-test-key</html>", "ai_provider_unavailable", 2),
    (groq, 401, {"error": {"message": "Invalid API Key", "type": "invalid_request_error",
                           "code": "invalid_api_key"}}, "ai_credentials_rejected", 1),
    (groq, 429, {"error": {"message": "Rate limit reached on tokens per day (TPD): Limit 100000",
                           "type": "tokens", "code": "rate_limit_exceeded"}}, "ai_provider_quota_exhausted", 1),
    (groq, 429, {"error": {"message": "Rate limit reached on requests per minute (RPM)",
                           "type": "requests", "code": "rate_limit_exceeded"}}, "ai_provider_rate_limited", 2),
    (groq, 400, {"error": {"message": "Failed to generate JSON", "type": "invalid_request_error",
                           "code": "json_validate_failed"}}, "ai_invalid_output", 1),
    (groq, 413, {"error": {"message": "Request too large", "code": "rate_limit_exceeded"}}, "ai_input_limit", 1),
    (groq, 498, {"error": {"message": "Capacity exceeded"}}, "ai_provider_unavailable", 2),
    (groq, 503, b"Service Unavailable", "ai_provider_unavailable", 2),
    (openai, 429, {"error": {"type": "insufficient_quota", "code": "credit_balance_exhausted"}},
     "ai_provider_quota_exhausted", 1),
])
def test_provider_failures_are_classified_without_leaking(config, status, body, code, attempts):
    calls = []

    def handler(request):
        calls.append(request)
        if isinstance(body, bytes):
            return httpx.Response(status, content=body, headers={"retry-after": "0"})
        return httpx.Response(status, json=body, headers={"retry-after": "0"})
    with pytest.raises(ProviderError) as exc:
        call(JSONProvider(config(ai_max_retries=1), transport=httpx.MockTransport(handler)))
    assert exc.value.code == code and str(exc.value) == code
    assert "test-key" not in repr(exc.value) and exc.value.__cause__ is None
    assert len(calls) == attempts


def test_long_retry_after_is_not_waited_for():
    calls = []

    def handler(request):
        calls.append(request)
        return httpx.Response(429, headers={"retry-after": "60"}, json={"error": {"message": "slow down"}})
    with pytest.raises(ProviderError, match="^ai_provider_rate_limited$"):
        call(JSONProvider(groq(ai_max_retries=2), transport=httpx.MockTransport(handler)))
    assert len(calls) == 1


@pytest.mark.parametrize("config,field", [(gemini, "gemini_api_key"), (groq, "groq_api_key")])
def test_missing_or_blank_hosted_key_fails_closed(config, field):
    def forbidden(_):
        raise AssertionError("no request may be sent without a credential")
    for value in (None, SecretStr("   ")):
        current = config()
        setattr(current, field, value)
        with pytest.raises(ProviderError, match="^ai_credentials_missing$"):
            call(JSONProvider(current, transport=httpx.MockTransport(forbidden)))
    assert "test-key" not in repr(config()) and "test-key" not in config().model_dump_json()


@pytest.mark.parametrize("provider", ["openai", "gemini", "groq"])
def test_failure_never_falls_back_to_another_provider(provider):
    """Private repository text goes only to the operator-selected provider, even during an outage."""
    hosts = []

    def handler(request):
        hosts.append(request.url.host)
        return httpx.Response(503, headers={"retry-after": "0"})
    every_key = Settings(_env_file=None, ai_provider=provider, ai_max_retries=2,
                         openai_api_key="o-test-key", gemini_api_key="g-test-key", groq_api_key="q-test-key")
    with pytest.raises(ProviderError, match="^ai_provider_unavailable$"):
        call(JSONProvider(every_key, transport=httpx.MockTransport(handler)))
    assert len(hosts) == 3 and len(set(hosts)) == 1


def test_only_the_active_providers_credential_is_sent():
    sent = []

    def handler(request):
        sent.append(json.dumps(dict(request.headers)) + request.url.query.decode())
        return httpx.Response(200, json=gemini_response())
    config = Settings(_env_file=None, ai_provider="gemini", openai_api_key="o-secret-1",
                      gemini_api_key="g-secret-2", groq_api_key="q-secret-3")
    call(JSONProvider(config, transport=httpx.MockTransport(handler)))
    assert "g-secret-2" in sent[0] and "o-secret-1" not in sent[0] and "q-secret-3" not in sent[0]
    assert "g-secret-2" not in config.model_dump_json()


def test_json_schema_mode_sends_answer_schema_per_provider():
    seen = {}

    def handler(request):
        seen[request.url.host] = json.loads(request.content)
        if "googleapis" in request.url.host:
            return httpx.Response(200, json=gemini_response())
        if request.url.host == "127.0.0.1":
            return httpx.Response(200, json={"message": {"content": "{}"}, "done": True, "done_reason": "stop",
                                             "prompt_eval_count": 1, "eval_count": 1})
        return httpx.Response(200, json=chat_response())
    transport = httpx.MockTransport(handler)
    configs = [openai(ai_response_format="json_schema"), groq(ai_response_format="json_schema"),
               gemini(ai_response_format="json_schema"),
               Settings(_env_file=None, ai_provider="ollama", ai_model="m", ai_response_format="json_schema")]
    for config in configs:
        asyncio.run(JSONProvider(config, transport=transport).complete(
            instruction="x", context="y", schema=ANSWER_SCHEMA))
    for host in ("api.openai.com", "api.groq.com"):
        assert seen[host]["response_format"] == {"type": "json_schema", "json_schema": {
            "name": "devtrace_answer", "strict": True, "schema": ANSWER_SCHEMA}}
    assert seen["api.openai.com"]["store"] is False
    gemini_config = seen["generativelanguage.googleapis.com"]["generationConfig"]
    # responseSchema is documented as an internal detail; responseJsonSchema takes standard JSON Schema.
    assert gemini_config["responseJsonSchema"] == ANSWER_SCHEMA and "responseSchema" not in gemini_config
    assert seen["127.0.0.1"]["format"] == ANSWER_SCHEMA
    # Default json_object mode ignores the schema and keeps plain JSON mode.
    asyncio.run(JSONProvider(groq(), transport=transport).complete(instruction="x", context="y",
                                                                   schema=ANSWER_SCHEMA))
    assert seen["api.groq.com"]["response_format"] == {"type": "json_object"}


# --- End to end on PostgreSQL: API -> durable queue -> worker -> real JSONProvider -> mocked HTTP ---

from uuid import uuid4  # noqa: E402

from app.ai.worker import AIWorker  # noqa: E402
from test_ai_eval import hostile_run  # noqa: E402,F401  (pytest fixture)
from test_jobs import env  # noqa: E402,F401  (pytest fixture)

MODES = [("explain", {"path": "src/app.ts"}, "Explain this file"),
         ("architecture", {}, "Explain the architecture"),
         ("flow", {}, "What could run from main?"),
         ("impact", {"path": "src/util.ts"}, "What could break if helper changes?")]


class FakeHost:
    """Impersonates one provider's HTTP API and records exactly what DevTrace sent to it."""

    def __init__(self, provider):
        self.provider, self.requests, self.chosen, self.reply = provider, [], [], None

    def user_text(self, body):
        if self.provider == "gemini":
            return body["contents"][0]["parts"][0]["text"]
        return body["messages"][1]["content"]

    def wrap(self, answer):
        text = json.dumps(answer)
        if self.provider == "gemini":
            return {"candidates": [{"content": {"role": "model", "parts": [{"text": text}]}, "finishReason": "STOP"}],
                    "usageMetadata": {"promptTokenCount": 901, "candidatesTokenCount": 61}}
        return {"choices": [{"message": {"role": "assistant", "content": text}, "finish_reason": "stop"}],
                "usage": {"prompt_tokens": 901, "completion_tokens": 61}}

    def __call__(self, request):
        self.requests.append(request)
        if self.reply:
            return self.reply(request)
        data = json.loads(self.user_text(json.loads(request.content)))
        evidence = data["repository_data"]["evidence"]
        # Impact claims must cite a relationship witness; other modes cite the first item.
        pick = next(e for e in evidence if e["relationship"]) if data["mode"] == "impact" else evidence[0]
        self.chosen.append(pick)
        return httpx.Response(200, json=self.wrap(dict(abstained=False, uncertainty=["Static evidence only."],
            claims=[dict(kind="fact", text=f"{data['mode']} answer grounded in `{pick['path']}`.",
                         citations=[pick["id"]])])))


def activate(env, provider):  # noqa: F811
    s = env.settings
    s.ai_provider, s.ai_model = provider, {"gemini": "gemini-3.8-flash", "groq": "openai/gpt-oss-120b"}[provider]
    s.gemini_api_key, s.groq_api_key = SecretStr("AIza-never-returned-1"), SecretStr("gsk-never-returned-2")
    host = FakeHost(provider)
    return host, AIWorker(s, env.sessions, JSONProvider(s, transport=httpx.MockTransport(host)))


def conversation(env, run, headers):  # noqa: F811
    created = env.api.post(f"{env.project}/analysis-runs/{run}/ai/conversations", headers=headers, json={})
    assert created.status_code == 201, created.text
    return f"{env.project}/ai/conversations/{created.json()['id']}"


def ask(env, thread, headers, content, selection, mode):  # noqa: F811
    queued = env.api.post(thread + "/messages", headers=headers, json=dict(
        content=content, selection=selection, mode=mode, request_key=str(uuid4())))
    assert queued.status_code == 202, queued.text
    return thread + "/messages/" + queued.json()["id"]


@pytest.mark.postgres
@pytest.mark.parametrize("provider", ["gemini", "groq"])
def test_four_modes_citations_sse_and_status(env, hostile_run, provider):  # noqa: F811
    _, run = hostile_run
    host, worker = activate(env, provider)
    viewer = env.headers["VIEWER"]
    thread = conversation(env, run, viewer)
    status_url = env.project + "/ai/status"
    before = env.api.get(status_url, headers=viewer).json()
    assert before["connection"]["state"] == "unverified"
    for index, (mode, selection, content) in enumerate(MODES):
        item = ask(env, thread, viewer, content, selection, mode)
        assert worker.run_one()
        message = env.api.get(item, headers=viewer).json()
        assert message["status"] == "completed", message
        assert (message["provider"], message["model"]) == (provider, env.settings.ai_model)
        assert message["usage"]["input_tokens"] == 901 and message["usage"]["output_tokens"] == 61
        claim = message["answer"]["claims"][0]
        cited, chosen = claim["citations"][0], host.chosen[index]
        # Citation accuracy: the server resolves the ID to the exact evidence span it sent.
        assert (cited["id"], cited["path"], cited["start_line"], cited["end_line"]) == (
            chosen["id"], chosen["path"], chosen["start_line"], chosen["end_line"])
        assert cited["excerpt"] == chosen["excerpt"] and cited["run_id"] == str(run)
        if mode == "impact":
            assert cited["relationship"] and claim["kind"] == "inference"
        if mode in ("architecture", "flow"):
            assert claim["kind"] == "inference"  # relational modes never publish bare facts
        events = env.api.get(item + "/events", headers=viewer)
        assert "event: claim" in events.text and "event: done" in events.text
        assert env.api.get(item, headers=env.headers["outside"]).status_code == 404
        assert env.api.get(item + "/events", headers=env.headers["outside"]).status_code == 404
        assert env.api.get(item, headers=env.headers["OWNER"]).status_code == 404  # conversations are private
    # Everything went to the one configured provider, with only its own credential.
    assert len(host.requests) == 4 and len({r.url.host for r in host.requests}) == 1
    other = "gsk-never-returned-2" if provider == "gemini" else "AIza-never-returned-1"
    for request in host.requests:
        sent = request.content.decode() + json.dumps(dict(request.headers))
        assert "ghp_" not in sent and "sk-live" not in sent and "credentials.ts" not in sent
        assert other not in sent
    status = env.api.get(status_url, headers=viewer)
    data = status.json()
    assert data["enabled"] and (data["provider"], data["model"]) == (provider, env.settings.ai_model)
    assert data["connection"]["state"] == "connected" and data["connection"]["checked_at"]
    assert {p["id"]: (p["configured"], p["active"]) for p in data["providers"]}[provider] == (True, True)
    assert sum(p["active"] for p in data["providers"]) == 1
    assert "never-returned" not in status.text
    assert env.api.get(status_url, headers=env.headers["outside"]).status_code == 404


QUOTA_DAY = {"error": {"code": 429, "status": "RESOURCE_EXHAUSTED", "message": "private", "details": [
    {"@type": "type.googleapis.com/google.rpc.QuotaFailure",
     "violations": [{"quotaId": "GenerateRequestsPerDayPerProjectPerModel"}]}]}}
BAD_KEY = {"error": {"code": 400, "status": "INVALID_ARGUMENT", "message": "API key not valid", "details": [
    {"@type": "type.googleapis.com/google.rpc.ErrorInfo", "reason": "API_KEY_INVALID"}]}}


def refuse_connection(request):
    raise httpx.ConnectError("down", request=request)


@pytest.mark.postgres
def test_provider_failures_reach_the_reader_and_connection_status(env, hostile_run):  # noqa: F811
    _, run = hostile_run
    host, worker = activate(env, "gemini")
    env.settings.ai_max_retries = 0
    viewer = env.headers["VIEWER"]
    thread = conversation(env, run, viewer)
    status_url = env.project + "/ai/status"
    fabricated = host.wrap(dict(abstained=False, uncertainty=["x"], claims=[
        dict(kind="fact", text="fabricated", citations=["E999"])]))
    scenarios = [
        (lambda _: httpx.Response(429, json=QUOTA_DAY), "ai_provider_quota_exhausted", "quota_exhausted"),
        (lambda _: httpx.Response(400, json=BAD_KEY), "ai_credentials_rejected", "credentials_rejected"),
        (lambda _: httpx.Response(503, text="overloaded"), "ai_provider_unavailable", "unreachable"),
        (refuse_connection, "ai_transport_error", "unreachable"),
        (lambda _: httpx.Response(200, json=fabricated), "ai_invalid_citations", "connected"),
    ]
    for reply, code, state in scenarios:
        host.reply = reply
        item = ask(env, thread, viewer, "Explain the architecture", {}, "architecture")
        assert worker.run_one()
        message = env.api.get(item, headers=viewer).json()
        assert (message["status"], message["error_code"], message["answer"]) == ("failed", code, None)
        assert "private" not in json.dumps(message)
        status = env.api.get(status_url, headers=viewer).json()
        expected = (901, 61) if code == "ai_invalid_citations" else (None, None)
        assert (message["usage"]["input_tokens"], message["usage"]["output_tokens"]) == expected
        assert status["reported_usage"] == dict(input_tokens=expected[0] or 0, output_tokens=expected[1] or 0)
        connection = status["connection"]
        assert (connection["state"], connection["code"]) == (state, code)
    assert {r.url.host for r in host.requests} == {"generativelanguage.googleapis.com"}


@pytest.mark.postgres
def test_switching_provider_never_reroutes_queued_questions(env, hostile_run):  # noqa: F811
    """A question accepted for Gemini is never sent to Groq after an operator switch."""
    _, run = hostile_run
    gemini_host, _ = activate(env, "gemini")
    viewer = env.headers["VIEWER"]
    thread = conversation(env, run, viewer)
    item = ask(env, thread, viewer, "Explain the architecture", {}, "architecture")
    groq_host, groq_worker = activate(env, "groq")
    assert groq_worker.run_one()
    message = env.api.get(item, headers=viewer).json()
    assert (message["status"], message["error_code"], message["provider"]) == (
        "failed", "ai_configuration_changed", "gemini")
    assert gemini_host.requests == [] and groq_host.requests == []
    # Missing credential: the API refuses before anything is queued or sent.
    env.settings.groq_api_key = env.settings.openai_api_key = None  # independent of a developer .env
    refused = env.api.post(thread + "/messages", headers=viewer, json=dict(
        content="x", mode="explain", request_key=str(uuid4())))
    assert refused.status_code == 503 and "ai_credentials_missing" in refused.text
    status = env.api.get(env.project + "/ai/status", headers=viewer).json()
    assert status["enabled"] is False and status["model"] is None
    assert status["connection"]["state"] == "not_configured"
    assert {p["id"]: p["configured"] for p in status["providers"]} == {
        "openai": False, "gemini": True, "groq": False, "ollama": True}
