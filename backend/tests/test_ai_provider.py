import asyncio
import json

import httpx
import pytest
from pydantic import ValidationError

from app.ai.provider import JSONProvider, ProviderError
from app.core.config import Settings


def settings(**kw):
    return Settings(_env_file=None, ai_provider="openai", openai_api_key="test-key", **kw)


def response(**kw):
    return {"choices": [{"message": {"content": '{"status":"ok"}'},
                         "finish_reason": "stop"}],
            "usage": {"prompt_tokens": 12, "completion_tokens": 8}, **kw}


def call(provider):
    return asyncio.run(provider.complete(instruction="Return JSON.", context="test"))


def test_openai_contract():
    def handler(request):
        assert str(request.url) == "https://api.openai.com/v1/chat/completions"
        assert request.headers["Authorization"] == "Bearer test-key"
        body = json.loads(request.content)
        assert body["store"] is False
        assert body["max_completion_tokens"] == 1500
        assert "tools" not in body
        assert [m["role"] for m in body["messages"]] == ["system", "user"]
        return httpx.Response(200, json=response())
    result = call(JSONProvider(settings(), transport=httpx.MockTransport(handler)))
    assert result.input_tokens == 12 and result.output_tokens == 8
    assert result.provider == "openai"


@pytest.mark.parametrize("status,code", [(401, "ai_credentials_rejected"),
    (403, "ai_credentials_rejected"), (400, "ai_provider_rejected"),
    (302, "ai_provider_rejected"), (429, "ai_provider_rate_limited"),
    (503, "ai_provider_unavailable")])
def test_errors_do_not_leak(status, code):
    provider = JSONProvider(settings(ai_max_retries=0), transport=httpx.MockTransport(
        lambda _: httpx.Response(status, text="secret provider body test-key")))
    with pytest.raises(ProviderError, match=f"^{code}$"):
        call(provider)


def test_http_date_rate_limit_beyond_deadline_is_not_retried():
    calls = []
    def handler(request):
        calls.append(request)
        return httpx.Response(429, headers={"Retry-After": "Wed, 31 Dec 2098 23:59:59 GMT"})
    with pytest.raises(ProviderError, match="^ai_provider_rate_limited$"):
        call(JSONProvider(settings(), transport=httpx.MockTransport(handler)))
    assert len(calls) == 1


def test_retry_budget():
    calls = []
    def handler(request):
        calls.append(request)
        return httpx.Response(503) if len(calls) == 1 else httpx.Response(200, json=response())
    provider = JSONProvider(settings(ai_max_concurrent=1), transport=httpx.MockTransport(handler))
    assert call(provider).finish_reason == "stop"
    assert len(calls) == 2
    assert len(provider._admissions) == 2


@pytest.mark.parametrize("error", [
    {"code": "insufficient_quota"},
    # Observed live in Phase 10: the type carries the class, the code a narrower reason.
    {"type": "insufficient_quota", "code": "credit_balance_exhausted"},
])
def test_exhausted_quota_is_not_retried(error):
    calls = []
    def handler(request):
        calls.append(request)
        return httpx.Response(429, json={"error": {**error, "message": "private account details"}})
    with pytest.raises(ProviderError, match="^ai_provider_quota_exhausted$"):
        call(JSONProvider(settings(), transport=httpx.MockTransport(handler)))
    assert len(calls) == 1


@pytest.mark.parametrize("payload", [b"not JSON", b"[]", b"{}",
    json.dumps(response(choices=[{"message": [], "finish_reason": "stop"}])).encode(),
    json.dumps(response(usage={"prompt_tokens": -1, "completion_tokens": 8})).encode(),
    json.dumps(response(choices=[{"message": {"content": "{}", "tool_calls": [{}]},
                                  "finish_reason": "stop"}])).encode(),
    json.dumps(response(choices=[{"message": {"content": "{}"},
                                  "finish_reason": "length"}])).encode(),
    json.dumps(response(choices=[{"message": {"content": "[]"},
                                  "finish_reason": "stop"}])).encode()])
def test_invalid_output(payload):
    provider = JSONProvider(settings(), transport=httpx.MockTransport(
        lambda _: httpx.Response(200, content=payload)))
    with pytest.raises(ProviderError, match="ai_invalid_output"):
        call(provider)


def test_input_and_response_limits():
    provider = JSONProvider(settings(ai_max_input_bytes=256))
    with pytest.raises(ProviderError, match="ai_input_limit"):
        asyncio.run(provider.complete(instruction="JSON", context="あ" * 100))
    provider = JSONProvider(settings(), transport=httpx.MockTransport(
        lambda _: httpx.Response(200, content=b" " * (128 * 1024 + 1))))
    with pytest.raises(ProviderError, match="ai_output_limit"):
        call(provider)


def test_admission_limits():
    provider = JSONProvider(settings(ai_requests_per_minute=1), transport=httpx.MockTransport(
        lambda _: httpx.Response(200, json=response())))
    call(provider)
    with pytest.raises(ProviderError, match="ai_rate_limited"):
        call(provider)


def test_concurrent_request_rejected_without_waiting():
    async def scenario():
        started, release = asyncio.Event(), asyncio.Event()
        async def handler(_):
            started.set()
            await release.wait()
            return httpx.Response(200, json=response())
        provider = JSONProvider(settings(ai_max_concurrent=1),
                                transport=httpx.MockTransport(handler))
        task = asyncio.create_task(provider.complete(instruction="JSON", context="one"))
        await started.wait()
        try:
            with pytest.raises(ProviderError, match="ai_rate_limited"):
                await provider.complete(instruction="JSON", context="two")
        finally:
            release.set()
            await task
        assert provider._active == 0
    asyncio.run(scenario())


def test_ambiguous_transport_failure_is_not_retried_or_exposed():
    calls = []
    def handler(request):
        calls.append(request)
        raise httpx.ReadError("private body test-key", request=request)
    with pytest.raises(ProviderError, match="^ai_transport_error$"):
        call(JSONProvider(settings(), transport=httpx.MockTransport(handler)))
    assert len(calls) == 1


def test_deadline_and_cancellation_release_capacity():
    async def handler(_):
        await asyncio.sleep(1)
        return httpx.Response(200, json=response())
    provider = JSONProvider(settings(ai_timeout_seconds=0.01), transport=httpx.MockTransport(handler))
    with pytest.raises(ProviderError, match="ai_timeout"):
        call(provider)
    assert provider._active == 0
    async def cancel():
        task = asyncio.create_task(provider.complete(instruction="JSON", context="test"))
        await asyncio.sleep(0)
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task
    asyncio.run(cancel())
    assert provider._active == 0


def test_disabled_and_missing_key_fail_closed():
    with pytest.raises(ProviderError, match="ai_disabled"):
        call(JSONProvider(Settings(_env_file=None)))
    config = settings()
    config.openai_api_key = None
    with pytest.raises(ProviderError, match="ai_credentials_missing"):
        call(JSONProvider(config))
    assert "test-key" not in repr(settings())


def test_local_ollama_contract():
    def handler(request):
        assert str(request.url) == "http://127.0.0.1:11434/api/chat"
        assert "Authorization" not in request.headers
        assert json.loads(request.content)["options"]["num_predict"] == 1500
        return httpx.Response(200, json={"message": {"content": "{}"}, "done": True,
            "done_reason": "stop", "prompt_eval_count": 10, "eval_count": 2})
    config = Settings(_env_file=None, ai_provider="ollama", ai_model="qwen2.5-coder:7b")
    assert call(JSONProvider(config, transport=httpx.MockTransport(handler))).provider == "ollama"


@pytest.mark.parametrize("kw", [{"ai_provider": "unknown"}, {"ai_max_retries": 3},
    {"ai_max_output_tokens": 100000}, {"ai_model": "model\nheader"}])
def test_settings_validation(kw):
    with pytest.raises(ValidationError):
        Settings(_env_file=None, **kw)
