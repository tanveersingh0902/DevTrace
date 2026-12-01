"""Model registry: verified catalogue, availability, defaults, operator overrides and selection.

HTTP is mocked; no test sends anything to a real provider.
"""
import asyncio
import json
from datetime import date
from uuid import uuid4

import httpx
import pytest
from pydantic import SecretStr

from app.ai import models
from app.ai.grounding import ANSWER_SCHEMA
from app.ai.provider import JSONProvider, ProviderError
from app.ai.service import unavailable
from app.ai.worker import AIWorker
from app.core.config import Settings
from test_ai_eval import hostile_run  # noqa: F401  (pytest fixture)
from test_ai_prism import FakeHost, ask, conversation
from test_jobs import env  # noqa: F401  (pytest fixture)

KEYS = dict(openai_api_key="o-secret-key-1", gemini_api_key="g-secret-key-2", groq_api_key="q-secret-key-3")


def config(providers="gemini,groq,openai", **kw):
    return Settings(_env_file=None, AI_PROVIDERS=providers, **{**KEYS, **kw})


def spec(settings, key):
    provider, _, model = key.partition(":")
    found = models.find(settings, provider, model)
    assert found is not None, key
    return found


# Verified against official provider documentation on 2026-12-01 (see docs/AI_PROVIDERS.md).
EXPECTED = {
    "gemini:gemini-3.8-flash": ("Flash", "stable", 1_048_576, 65_536, "json_schema", "thinking_level"),
    "gemini:gemini-3.5-flash-lite": ("Flash-Lite", "stable", 1_048_576, 65_536, "json_schema", "thinking_level"),
    "gemini:gemini-3.1-pro-preview": ("Pro", "preview", 1_048_576, 65_536, "json_schema", "thinking_level"),
    "groq:openai/gpt-oss-120b": ("GPT-OSS", "stable", 131_072, 65_536, "json_schema", "reasoning_effort"),
    "groq:openai/gpt-oss-20b": ("GPT-OSS", "stable", 131_072, 65_536, "json_schema", "reasoning_effort"),
    "groq:llama-3.3-70b-versatile": ("Llama", "deprecated", 131_072, 32_768, "json_object", "none"),
    "openai:gpt-4o-mini": ("GPT-4o", "deprecated", 128_000, 16_384, "json_schema", "none"),
}


def test_builtin_catalogue_matches_verified_documentation():
    catalogue = {s.key: s for s in models.BUILTIN}
    assert set(catalogue) == set(EXPECTED)
    for key, (family, status, context, output, structured, reasoning) in EXPECTED.items():
        s = catalogue[key]
        assert (s.family, s.status, s.context_window, s.max_output_tokens, s.structured_output, s.reasoning) == (
            family, status, context, output, structured, reasoning), key
        assert s.source.startswith("https://") and s.verified == "2026-12-01"
        assert models.valid_id(s.provider, s.id)
    # Values documented by each provider for these models.
    assert catalogue["gemini:gemini-3.8-flash"].reasoning_value == "low"  # "minimal" is rejected by 3.8 Flash
    assert catalogue["gemini:gemini-3.5-flash-lite"].reasoning_value == "minimal"
    assert catalogue["groq:llama-3.3-70b-versatile"].shutdown == "2026-08-16"
    assert catalogue["openai:gpt-4o-mini"].shutdown == "2027-01-14"


def test_gemini_flash_is_the_preferred_default_when_configured():
    assert models.default(config()).key == "gemini:gemini-3.8-flash"
    # Gemini enabled without a key: no Gemini default, and nothing is silently enabled.
    no_key = config(gemini_api_key=None)
    assert models.default(no_key).key == "groq:openai/gpt-oss-120b"
    assert models.default(config("groq")).key == "groq:openai/gpt-oss-120b"
    assert models.default(config("openai")).key == "openai:gpt-4o-mini"
    assert models.default(Settings(_env_file=None)) is None


def test_explicit_defaults_are_used_exactly_or_not_at_all():
    assert models.default(config(ai_default_model="groq:openai/gpt-oss-20b")).key == "groq:openai/gpt-oss-20b"
    # An unavailable configured default is refused, not replaced by Gemini Flash.
    broken = config(ai_default_model="groq:llama-3.3-70b-versatile")
    assert models.default(broken) is None and unavailable(broken) == "ai_default_model_unavailable"
    # Legacy AI_PROVIDER + AI_MODEL keeps working and stays pinned even when Gemini is enabled.
    legacy = config(ai_provider="openai", ai_model="gpt-4o-mini")
    assert models.default(legacy).key == "openai:gpt-4o-mini"
    pinned_unusable = config(ai_provider="groq", ai_model="llama-3.3-70b-versatile")
    assert models.default(pinned_unusable) is None


def test_availability_reasons():
    s = config("gemini,groq")
    reasons = {m.key: models.unavailable_reason(s, m) for m in models.registry(s)}
    assert reasons["gemini:gemini-3.8-flash"] is None
    assert reasons["gemini:gemini-3.1-pro-preview"] is None  # preview: usable, flagged in the UI
    assert reasons["groq:llama-3.3-70b-versatile"] == "retired"  # shutdown date has passed
    assert reasons["openai:gpt-4o-mini"] == "provider_not_enabled"
    assert models.unavailable_reason(config("openai"), spec(s, "openai:gpt-4o-mini"), date(2026, 12, 1)) is None
    assert models.unavailable_reason(config("openai"), spec(s, "openai:gpt-4o-mini"), date(2027, 1, 14)) == "retired"
    # Operators with enterprise access can opt a retired model back in by name.
    opted = config("groq", AI_MODELS="groq:llama-3.3-70b-versatile,groq:openai/gpt-oss-20b")
    assert models.unavailable_reason(opted, spec(opted, "groq:llama-3.3-70b-versatile")) is None
    assert models.unavailable_reason(opted, spec(opted, "groq:openai/gpt-oss-120b")) == "not_allowed"
    assert models.unavailable_reason(config(groq_api_key="  "), spec(s, "groq:openai/gpt-oss-20b")) == "credentials_missing"


def test_registry_file_adds_and_overrides_models_without_code_changes(tmp_path):
    path = tmp_path / "models.json"
    path.write_text(json.dumps({"models": [
        {"provider": "groq", "id": "qwen/qwen3.6-27b", "label": "Qwen 3.6 27B", "status": "stable",
         "context_window": 131072, "max_output_tokens": 8192, "structured_output": "json_object",
         "source": "https://console.groq.com/docs/models"},
        {"provider": "gemini", "id": "gemini-3.1-pro-preview", "enabled": False},
        {"provider": "gemini", "id": "gemini-3.8-flash", "reasoning_value": "medium"},
    ]}), "utf-8")
    s = config("gemini,groq", ai_model_registry_file=path)
    added = spec(s, "groq:qwen/qwen3.6-27b")
    assert added.family == "Custom" and models.unavailable_reason(s, added) is None
    assert models.unavailable_reason(s, spec(s, "gemini:gemini-3.1-pro-preview")) == "disabled"
    assert spec(s, "gemini:gemini-3.8-flash").reasoning_value == "medium"
    assert models.default(s).key == "gemini:gemini-3.8-flash"


@pytest.mark.parametrize("body", [
    {"models": [{"provider": "gemini", "id": "../../v1/files", "label": "x", "status": "stable",
                 "context_window": 4096, "max_output_tokens": 64, "structured_output": "json_object"}]},
    {"models": [{"provider": "groq", "id": "new-model"}]},  # a new model needs its limits
    {"models": [{"provider": "groq", "id": "openai/gpt-oss-20b", "api_key": "never-here"}]},
    {"models": [{"provider": "anthropic", "id": "x"}]},
    {"models": [{"provider": "groq", "id": "openai/gpt-oss-20b", "source": "http://insecure"}]},
    "not json",
])
def test_invalid_registry_file_fails_closed(tmp_path, body):
    path = tmp_path / "models.json"
    path.write_text(body if isinstance(body, str) else json.dumps(body), "utf-8")
    s = config(ai_model_registry_file=path)
    with pytest.raises(models.RegistryError) as exc:
        models.registry(s)
    assert "never-here" not in str(exc.value)
    assert unavailable(s) == "ai_registry_invalid"
    with pytest.raises(ProviderError, match="^ai_registry_invalid$"):
        asyncio.run(JSONProvider(s).complete(instruction="x", context="y"))


def test_public_view_has_capabilities_and_no_credentials():
    s = config()
    views = [models.public(m, s) for m in models.registry(s)]
    dumped = json.dumps(views)
    assert all(k not in dumped for k in KEYS.values())
    flash = next(v for v in views if v["key"] == "gemini:gemini-3.8-flash")
    assert flash["context_window"] == 1_048_576 and flash["output_limit"] == 1500
    assert flash["structured_output"] == "json_schema" and flash["kind"] == "hosted" and flash["available"]


def capture(seen):
    def handler(request):
        seen.append(request)
        if "googleapis" in request.url.host:
            return httpx.Response(200, json={"candidates": [{"content": {"parts": [{"text": "{}"}]},
                                  "finishReason": "STOP"}], "usageMetadata": {"promptTokenCount": 3,
                                  "candidatesTokenCount": 2}})
        return httpx.Response(200, json={"choices": [{"message": {"content": "{}"}, "finish_reason": "stop"}],
                                         "usage": {"prompt_tokens": 3, "completion_tokens": 2}})
    return httpx.MockTransport(handler)


def test_requests_use_exactly_the_selected_model_and_its_capabilities(tmp_path):
    seen = []
    s = config(AI_MODELS="", ai_response_format="json_schema")
    provider = JSONProvider(s, transport=capture(seen))

    def run(key):
        return asyncio.run(provider.complete(instruction="x", context="y", schema=ANSWER_SCHEMA, model=spec(s, key)))
    result = run("groq:openai/gpt-oss-20b")
    body = json.loads(seen[-1].content)
    assert (result.provider, result.model, body["model"]) == ("groq", "openai/gpt-oss-20b", "openai/gpt-oss-20b")
    assert body["response_format"]["type"] == "json_schema" and body["reasoning_effort"] == "low"
    run("gemini:gemini-3.5-flash-lite")
    assert seen[-1].url.path.endswith("/gemini-3.5-flash-lite:generateContent")
    assert json.loads(seen[-1].content)["generationConfig"]["thinkingConfig"] == {"thinkingLevel": "minimal"}
    run("openai:gpt-4o-mini")
    assert json.loads(seen[-1].content)["max_completion_tokens"] == 1500  # min(setting, model limit)
    # Llama 3.3 supports JSON object mode only and is not a reasoning model.
    opted = config("groq", AI_MODELS="groq:llama-3.3-70b-versatile", ai_response_format="json_schema")
    asyncio.run(JSONProvider(opted, transport=capture(seen)).complete(
        instruction="x", context="y", schema=ANSWER_SCHEMA, model=spec(opted, "groq:llama-3.3-70b-versatile")))
    body = json.loads(seen[-1].content)
    assert body["response_format"] == {"type": "json_object"} and "reasoning_effort" not in body
    # A small operator-set output limit wins over the global setting.
    path = tmp_path / "m.json"
    path.write_text(json.dumps({"models": [{"provider": "groq", "id": "openai/gpt-oss-20b",
                                            "max_output_tokens": 100}]}), "utf-8")
    small = config("groq", ai_model_registry_file=path)
    asyncio.run(JSONProvider(small, transport=capture(seen)).complete(
        instruction="x", context="y", model=spec(small, "groq:openai/gpt-oss-20b")))
    assert json.loads(seen[-1].content)["max_completion_tokens"] == 100


def test_unavailable_selection_is_refused_and_never_substituted():
    seen = []
    s = config("gemini,groq")
    provider = JSONProvider(s, transport=capture(seen))
    for key in ("groq:llama-3.3-70b-versatile", "openai:gpt-4o-mini"):
        with pytest.raises(ProviderError, match="^ai_model_unavailable$"):
            asyncio.run(provider.complete(instruction="x", context="y", model=spec(s, key)))
    no_groq_key = config("gemini,groq", groq_api_key=None)
    with pytest.raises(ProviderError, match="^ai_credentials_missing$"):
        asyncio.run(JSONProvider(no_groq_key, transport=capture(seen)).complete(
            instruction="x", context="y", model=spec(s, "groq:openai/gpt-oss-20b")))
    assert seen == []  # nothing was sent to any provider


# --- PostgreSQL end to end: selection through API, queue, worker and mocked provider hosts ---


class Hosts:
    """Routes each request to a fake provider by host, recording which host received what."""

    def __init__(self):
        self.gemini, self.groq = FakeHost("gemini"), FakeHost("groq")

    def __call__(self, request):
        return (self.gemini if "googleapis" in request.url.host else self.groq)(request)


def multi(env):  # noqa: F811
    s = env.settings
    s.ai_provider, s.ai_providers_raw, s.ai_default_model = "disabled", "gemini,groq", None
    s.gemini_api_key, s.groq_api_key, s.openai_api_key = (SecretStr("AIza-never-returned-1"),
                                                         SecretStr("gsk-never-returned-2"), None)
    hosts = Hosts()
    return hosts, AIWorker(s, env.sessions, JSONProvider(s, transport=httpx.MockTransport(hosts)))


def question(env, thread, headers, **extra):  # noqa: F811
    return env.api.post(thread + "/messages", headers=headers, json=dict(
        content="Explain the architecture", mode="architecture", request_key=str(uuid4()), **extra))


@pytest.mark.postgres
def test_status_lists_registry_with_limits_and_availability(env, hostile_run):  # noqa: F811
    multi(env)
    viewer = env.headers["VIEWER"]
    response = env.api.get(env.project + "/ai/status", headers=viewer)
    data = response.json()
    assert "never-returned" not in response.text
    assert data["enabled"] and data["default_model"] == "gemini:gemini-3.8-flash"
    assert (data["provider"], data["model"]) == ("gemini", "gemini-3.8-flash")
    catalogue = {m["key"]: m for m in data["models"]}
    assert set(EXPECTED) <= set(catalogue)
    assert catalogue["gemini:gemini-3.1-pro-preview"]["status"] == "preview"
    assert catalogue["groq:openai/gpt-oss-20b"]["context_window"] == 131_072
    assert catalogue["groq:llama-3.3-70b-versatile"]["unavailable_reason"] == "retired"
    assert catalogue["openai:gpt-4o-mini"]["unavailable_reason"] == "provider_not_enabled"
    assert all(m["connection"]["state"] in ("unverified", "not_configured") for m in data["models"])
    assert {p["id"]: p["enabled"] for p in data["providers"]} == {
        "openai": False, "gemini": True, "groq": True, "ollama": False}
    assert env.api.get(env.project + "/ai/status", headers=env.headers["outside"]).status_code == 404


@pytest.mark.postgres
def test_user_selected_model_is_recorded_and_used_exactly(env, hostile_run):  # noqa: F811
    _, run = hostile_run
    hosts, worker = multi(env)
    viewer = env.headers["VIEWER"]
    thread = conversation(env, run, viewer)
    chosen = question(env, thread, viewer, provider="groq", model="openai/gpt-oss-20b")
    assert chosen.status_code == 202, chosen.text
    assert (chosen.json()["provider"], chosen.json()["model"]) == ("groq", "openai/gpt-oss-20b")
    assert worker.run_one()
    message = env.api.get(thread + "/messages/" + chosen.json()["id"], headers=viewer).json()
    assert message["status"] == "completed", message
    assert (message["provider"], message["model"]) == ("groq", "openai/gpt-oss-20b")
    assert hosts.gemini.requests == [] and len(hosts.groq.requests) == 1
    assert json.loads(hosts.groq.requests[0].content)["model"] == "openai/gpt-oss-20b"
    cited, sent = message["answer"]["claims"][0]["citations"][0], hosts.groq.chosen[0]
    assert (cited["path"], cited["start_line"], cited["end_line"]) == (sent["path"], sent["start_line"], sent["end_line"])
    # Without a selection the server default (Gemini Flash) is used and recorded.
    default = question(env, thread, viewer)
    assert (default.json()["provider"], default.json()["model"]) == ("gemini", "gemini-3.8-flash")
    assert worker.run_one()
    assert len(hosts.gemini.requests) == 1
    assert json.loads(hosts.gemini.requests[0].content)["generationConfig"]["thinkingConfig"] == {"thinkingLevel": "low"}
    status = env.api.get(env.project + "/ai/status", headers=viewer).json()
    states = {m["key"]: m["connection"]["state"] for m in status["models"]}
    assert states["groq:openai/gpt-oss-20b"] == "connected" and states["gemini:gemini-3.8-flash"] == "connected"
    assert states["groq:openai/gpt-oss-120b"] == "unverified"
    assert status["user"]["reserved"] == 2 * status["request_reservation"]  # budgets unchanged by selection


@pytest.mark.postgres
def test_invalid_or_unavailable_selection_is_refused(env, hostile_run):  # noqa: F811
    _, run = hostile_run
    hosts, _ = multi(env)
    viewer = env.headers["VIEWER"]
    thread = conversation(env, run, viewer)
    unknown = question(env, thread, viewer, provider="groq", model="not-a-real-model")
    assert unknown.status_code == 422 and "ai_model_unknown" in unknown.text
    retired = question(env, thread, viewer, provider="groq", model="llama-3.3-70b-versatile")
    assert retired.status_code == 503 and "ai_model_unavailable" in retired.text
    disabled_provider = question(env, thread, viewer, provider="openai", model="gpt-4o-mini")
    assert disabled_provider.status_code == 503 and "ai_model_unavailable" in disabled_provider.text
    assert question(env, thread, viewer, provider="groq").status_code == 422  # provider without model
    assert question(env, thread, viewer, model="openai/gpt-oss-20b").status_code == 422
    key = str(uuid4())
    body = dict(content="Explain", mode="explain", request_key=key, provider="groq", model="openai/gpt-oss-20b")
    assert env.api.post(thread + "/messages", headers=viewer, json=body).status_code == 202
    conflict = env.api.post(thread + "/messages", headers=viewer, json=body | {"model": "openai/gpt-oss-120b"})
    assert conflict.status_code == 409
    assert hosts.gemini.requests == [] and hosts.groq.requests == []


@pytest.mark.postgres
def test_disabling_a_selected_model_fails_queued_work_without_rerouting(env, hostile_run):  # noqa: F811
    _, run = hostile_run
    hosts, worker = multi(env)
    viewer = env.headers["VIEWER"]
    thread = conversation(env, run, viewer)
    queued = question(env, thread, viewer, provider="groq", model="openai/gpt-oss-120b").json()
    env.settings.ai_providers_raw = "gemini"  # operator turns Groq off; Gemini is still usable
    assert worker.run_one()
    message = env.api.get(thread + "/messages/" + queued["id"], headers=viewer).json()
    assert (message["status"], message["error_code"], message["provider"]) == (
        "failed", "ai_configuration_changed", "groq")
    assert hosts.gemini.requests == [] and hosts.groq.requests == []
