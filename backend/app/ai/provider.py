"""Provider-neutral, bounded JSON completion transport; no tools or repository access.

Create one adapter per application process. The process guard is defense in depth;
durable per-user/project quota admission belongs in the authorized API service.

Exactly one provider is active (AI_PROVIDER). A failure is reported, never retried on a
different provider: repository excerpts only ever go to the provider an operator chose.
"""
from __future__ import annotations

import asyncio
import json
import time
from collections import deque
from dataclasses import dataclass
from typing import Protocol

import httpx

from app.core.config import AI_CREDENTIALS, Settings

RETRYABLE = frozenset({429, 500, 502, 503, 504})
ERROR_BODY_LIMIT = 16384
# A provider asking us to wait longer than this cannot be served within one request deadline.
MAX_RETRY_AFTER_SECONDS = 5.0


class ProviderError(Exception):
    """Safe codes only: never expose provider bodies, headers, keys or prompts."""

    def __init__(self, code: str):
        self.code = code
        super().__init__(code)


@dataclass(frozen=True)
class Completion:
    content: str
    provider: str
    model: str
    input_tokens: int
    output_tokens: int
    finish_reason: str


class LLMProvider(Protocol):
    async def complete(self, *, instruction: str, context: str,
                       schema: dict | None = None) -> Completion: ...


def credential(settings: Settings) -> str | None:
    """The active provider's server-side key, or None when it is missing or blank."""
    field = AI_CREDENTIALS.get(settings.ai_provider)
    secret = getattr(settings, field) if field else None
    value = secret.get_secret_value().strip() if secret else ""
    return value or None


def configured(settings: Settings, provider: str) -> bool:
    """Whether a provider could be activated with the current credentials (never the key)."""
    if provider == "ollama":
        return True
    secret = getattr(settings, AI_CREDENTIALS[provider])
    return bool(secret and secret.get_secret_value().strip())


@dataclass(frozen=True)
class Parsed:
    content: object
    finish_ok: bool
    input_tokens: object
    output_tokens: object


class Adapter:
    """One provider's wire format. Adapters build requests and classify bounded error bodies only."""
    retryable = RETRYABLE

    def request(self, s: Settings, instruction: str, context: str, schema: dict | None):
        raise NotImplementedError

    def parse(self, data: dict) -> Parsed:
        raise NotImplementedError

    def classify(self, status: int, error: dict) -> str | None:
        return None


class OpenAICompatible(Adapter):
    url = ""

    def headers(self, s: Settings):
        return {"Content-Type": "application/json", "Authorization": "Bearer " + credential(s)}

    def payload(self, s: Settings, messages, schema):
        payload = {"model": s.ai_model, "messages": messages,
                   "max_completion_tokens": s.ai_max_output_tokens,
                   "response_format": {"type": "json_object"}}
        if schema is not None:
            payload["response_format"] = {"type": "json_schema", "json_schema": {
                "name": "devtrace_answer", "strict": True, "schema": schema}}
        return payload

    def request(self, s, instruction, context, schema):
        messages = [{"role": "system", "content": instruction},
                    {"role": "user", "content": context}]
        return self.url, self.headers(s), self.payload(s, messages, schema)

    def parse(self, data):
        choice = data["choices"][0]
        message = choice["message"]
        if message.get("tool_calls") or message.get("function_call") or message.get("refusal"):
            raise ValueError("unsupported response")
        usage = data["usage"]
        return Parsed(message["content"], choice["finish_reason"] == "stop",
                      usage["prompt_tokens"], usage["completion_tokens"])


class OpenAI(OpenAICompatible):
    url = "https://api.openai.com/v1/chat/completions"

    def payload(self, s, messages, schema):
        return {**super().payload(s, messages, schema), "store": False}

    def classify(self, status, error):
        # OpenAI reports exhaustion as code "insufficient_quota" or as type
        # "insufficient_quota" with a narrower code such as "credit_balance_exhausted".
        if status == 429 and "insufficient_quota" in (error.get("code"), error.get("type")):
            return "ai_provider_quota_exhausted"
        return None


class Groq(OpenAICompatible):
    """Groq's OpenAI-compatible Chat Completions API. Groq stores no prompts by default."""
    url = "https://api.groq.com/openai/v1/chat/completions"
    retryable = RETRYABLE | {498}  # 498: flex-tier capacity temporarily exceeded.

    def classify(self, status, error):
        message = str(error.get("message", "")).lower()
        if status == 429 and "per day" in message:
            return "ai_provider_quota_exhausted"  # TPD/RPD limits do not clear within a request.
        if status == 400 and error.get("code") == "json_validate_failed":
            return "ai_invalid_output"
        if status == 413:
            return "ai_input_limit"
        return None


GEMINI_TYPES = {"object": "OBJECT", "array": "ARRAY", "string": "STRING", "boolean": "BOOLEAN",
                "integer": "INTEGER", "number": "NUMBER"}


def gemini_schema(schema: dict) -> dict:
    """Translate the JSON Schema subset we use into Gemini's OpenAPI-style Schema object."""
    out = {"type": GEMINI_TYPES[schema["type"]]}
    if "enum" in schema:
        out.update(format="enum", enum=list(schema["enum"]))
    if "properties" in schema:
        out["properties"] = {k: gemini_schema(v) for k, v in schema["properties"].items()}
        out["required"] = list(schema.get("required", []))
        out["propertyOrdering"] = list(schema["properties"])
    if "items" in schema:
        out["items"] = gemini_schema(schema["items"])
    return out


class Gemini(Adapter):
    """Gemini API generateContent. The key travels in a header, never in the URL."""

    def request(self, s, instruction, context, schema):
        model = s.ai_model.removeprefix("models/")
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
        config = {"maxOutputTokens": s.ai_max_output_tokens, "responseMimeType": "application/json",
                  "candidateCount": 1}
        if s.ai_gemini_thinking_budget >= 0:
            config["thinkingConfig"] = {"thinkingBudget": s.ai_gemini_thinking_budget}
        if schema is not None:
            config["responseSchema"] = gemini_schema(schema)
        payload = {"systemInstruction": {"parts": [{"text": instruction}]},
                   "contents": [{"role": "user", "parts": [{"text": context}]}],
                   "generationConfig": config}
        return url, {"Content-Type": "application/json", "x-goog-api-key": credential(s)}, payload

    def parse(self, data):
        if data.get("promptFeedback", {}).get("blockReason"):
            raise ValueError("blocked prompt")
        candidates = data["candidates"]
        if len(candidates) != 1:
            raise ValueError("one candidate required")
        candidate = candidates[0]
        parts = candidate["content"]["parts"]
        if any(not isinstance(p, dict) or set(p) - {"text", "thought", "thoughtSignature"} for p in parts):
            raise ValueError("unsupported part")  # function calls, code execution, inline data
        content = "".join(p["text"] for p in parts if not p.get("thought"))
        usage = data["usageMetadata"]
        thoughts = usage.get("thoughtsTokenCount", 0)
        candidates_tokens = usage["candidatesTokenCount"]
        outputs = candidates_tokens + thoughts if all(
            type(n) is int for n in (candidates_tokens, thoughts)) else None
        return Parsed(content, candidate["finishReason"] == "STOP", usage["promptTokenCount"], outputs)

    def classify(self, status, error):
        details = [d for d in error.get("details", []) if isinstance(d, dict)]
        # Gemini reports an invalid key as HTTP 400 INVALID_ARGUMENT with ErrorInfo API_KEY_INVALID.
        if status == 400 and any(d.get("reason") in ("API_KEY_INVALID", "API_KEY_SERVICE_BLOCKED")
                                 for d in details):
            return "ai_credentials_rejected"
        if status == 429:
            quota_ids = [str(v.get("quotaId", "")) for d in details
                         for v in d.get("violations", []) if isinstance(v, dict)]
            if any("PerDay" in q for q in quota_ids):
                return "ai_provider_quota_exhausted"
        return None


class Ollama(Adapter):
    def request(self, s, instruction, context, schema):
        # Deliberately loopback-only; never accepts a URL supplied by repository content.
        url = f"http://127.0.0.1:{s.ai_ollama_port}/api/chat"
        messages = [{"role": "system", "content": instruction},
                    {"role": "user", "content": context}]
        payload = {"model": s.ai_model, "messages": messages, "stream": False,
                   "format": schema if schema is not None else "json",
                   "options": {"num_predict": s.ai_max_output_tokens, "num_ctx": 32768}}
        return url, {"Content-Type": "application/json"}, payload

    def parse(self, data):
        if data.get("done") is not True or data["message"].get("tool_calls"):
            raise ValueError("incomplete response")
        return Parsed(data["message"]["content"], data["done_reason"] == "stop",
                      data["prompt_eval_count"], data["eval_count"])


ADAPTERS: dict[str, Adapter] = {"openai": OpenAI(), "groq": Groq(), "gemini": Gemini(),
                                "ollama": Ollama()}


def _error_object(body: bytes) -> dict:
    try:
        error = json.loads(body)
        error = error[0] if isinstance(error, list) and error else error  # Gemini may wrap in a list
        error = error.get("error", {}) if isinstance(error, dict) else {}
        return error if isinstance(error, dict) else {}
    except (ValueError, RecursionError):
        return {}


def _retry_after(response: httpx.Response) -> float | None:
    try:
        return float(response.headers.get("retry-after", ""))
    except ValueError:
        return None


class JSONProvider:
    def __init__(self, settings: Settings, *, transport: httpx.AsyncBaseTransport | None = None):
        self.settings = settings
        self.transport = transport
        self._admissions: deque[float] = deque()
        self._active = 0

    def _admit(self, *, retry: bool = False) -> None:
        now = time.monotonic()
        while self._admissions and self._admissions[0] <= now - 60:
            self._admissions.popleft()
        if (len(self._admissions) >= self.settings.ai_requests_per_minute
                or (not retry and self._active >= self.settings.ai_max_concurrent)):
            raise ProviderError("ai_rate_limited")
        self._admissions.append(now)

    async def complete(self, *, instruction: str, context: str,
                       schema: dict | None = None) -> Completion:
        s = self.settings
        if s.ai_provider == "disabled" or s.ai_provider not in ADAPTERS:
            raise ProviderError("ai_disabled")
        if s.ai_provider in AI_CREDENTIALS and credential(s) is None:
            raise ProviderError("ai_credentials_missing")
        # UTF-8 byte count is a conservative token upper bound, not a tokenizer estimate.
        if len((instruction + context).encode("utf-8")) > s.ai_max_input_bytes:
            raise ProviderError("ai_input_limit")
        self._admit()
        self._active += 1
        try:
            async with asyncio.timeout(s.ai_timeout_seconds):
                return await self._complete(instruction, context,
                                            schema if s.ai_response_format == "json_schema" else None)
        except (TimeoutError, httpx.TimeoutException):
            raise ProviderError("ai_timeout") from None
        except httpx.HTTPError:
            raise ProviderError("ai_transport_error") from None
        finally:
            self._active -= 1

    async def _complete(self, instruction: str, context: str, schema: dict | None) -> Completion:
        s = self.settings
        adapter = ADAPTERS[s.ai_provider]
        url, headers, payload = adapter.request(s, instruction, context, schema)
        async with httpx.AsyncClient(transport=self.transport, follow_redirects=False,
                                     trust_env=False, timeout=s.ai_timeout_seconds) as client:
            for attempt in range(s.ai_max_retries + 1):
                async with client.stream("POST", url, headers=headers, json=payload) as response:
                    status = response.status_code
                    if status == 200:
                        raw = bytearray()
                        async for chunk in response.aiter_bytes():
                            raw.extend(chunk)
                            if len(raw) > 128 * 1024:
                                raise ProviderError("ai_output_limit")
                        return self._parse(adapter, bytes(raw))
                    # Inspect only a bounded body and expose a fixed code, never provider text.
                    body = bytearray()
                    async for chunk in response.aiter_bytes():
                        body.extend(chunk)
                        if len(body) > ERROR_BODY_LIMIT:
                            break
                    error = _error_object(bytes(body)) if len(body) <= ERROR_BODY_LIMIT else {}
                    code = adapter.classify(status, error)
                    if code:
                        raise ProviderError(code)
                    if status in (401, 403):
                        raise ProviderError("ai_credentials_rejected")
                    if status not in adapter.retryable:
                        raise ProviderError("ai_provider_rejected")
                    failure = "ai_provider_rate_limited" if status == 429 else "ai_provider_unavailable"
                    wait = _retry_after(response)
                    if attempt == s.ai_max_retries or (wait is not None and wait > MAX_RETRY_AFTER_SECONDS):
                        raise ProviderError(failure)
                # Every retry consumes admission; never retry ambiguous network timeouts.
                await asyncio.sleep(wait if wait is not None and wait >= 0 else 0.5 * (2 ** attempt))
                self._admit(retry=True)
        raise ProviderError("ai_provider_unavailable")

    def _parse(self, adapter: Adapter, raw: bytes) -> Completion:
        try:
            data = json.loads(raw)
            if not isinstance(data, dict):
                raise ValueError("object required")
            parsed = adapter.parse(data)
            content, inputs, outputs = parsed.content, parsed.input_tokens, parsed.output_tokens
            if not parsed.finish_ok or not isinstance(content, str) or not content.strip():
                raise ValueError("incomplete response")
            if any(type(n) is not int or n < 0 or n > 1000000 for n in (inputs, outputs)):
                raise ValueError("invalid usage")
            if outputs > self.settings.ai_max_output_tokens or len(content.encode()) > 64000:
                raise ValueError("output budget exceeded")
            if not isinstance(json.loads(content), dict):
                raise ValueError("JSON object required")
            return Completion(content, self.settings.ai_provider, self.settings.ai_model,
                              inputs, outputs, "stop")
        except (ValueError, TypeError, KeyError, IndexError, AttributeError, RecursionError):
            raise ProviderError("ai_invalid_output") from None
