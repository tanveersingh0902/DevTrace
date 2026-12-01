"""Provider-neutral, bounded JSON completion transport; no tools or repository access.

Create one adapter per application process. The process guard is defense in depth;
durable per-user/project quota admission belongs in the authorized API service.
"""
from __future__ import annotations

import asyncio
import json
import time
from collections import deque
from dataclasses import dataclass
from typing import Protocol

import httpx

from app.core.config import Settings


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
    async def complete(self, *, instruction: str, context: str) -> Completion: ...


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

    async def complete(self, *, instruction: str, context: str) -> Completion:
        s = self.settings
        if s.ai_provider == "disabled":
            raise ProviderError("ai_disabled")
        if s.ai_provider == "openai" and not (
            s.openai_api_key and s.openai_api_key.get_secret_value().strip()
        ):
            raise ProviderError("ai_credentials_missing")
        # UTF-8 byte count is a conservative token upper bound, not a tokenizer estimate.
        if len((instruction + context).encode("utf-8")) > s.ai_max_input_bytes:
            raise ProviderError("ai_input_limit")
        self._admit()
        self._active += 1
        try:
            async with asyncio.timeout(s.ai_timeout_seconds):
                return await self._complete(instruction, context)
        except (TimeoutError, httpx.TimeoutException):
            raise ProviderError("ai_timeout") from None
        except httpx.HTTPError:
            raise ProviderError("ai_transport_error") from None
        finally:
            self._active -= 1

    async def _complete(self, instruction: str, context: str) -> Completion:
        s = self.settings
        messages = [{"role": "system", "content": instruction},
                    {"role": "user", "content": context}]
        headers = {"Content-Type": "application/json"}
        if s.ai_provider == "openai":
            url = "https://api.openai.com/v1/chat/completions"
            headers["Authorization"] = "Bearer " + s.openai_api_key.get_secret_value()
            payload = {"model": s.ai_model, "messages": messages,
                       "max_completion_tokens": s.ai_max_output_tokens,
                       "response_format": {"type": "json_object"}, "store": False}
        else:
            url = f"http://127.0.0.1:{s.ai_ollama_port}/api/chat"
            payload = {"model": s.ai_model, "messages": messages, "stream": False,
                       "format": "json", "options": {"num_predict": s.ai_max_output_tokens,
                                                       "num_ctx": 32768}}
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
                        return self._parse(bytes(raw))
                    if status in (401, 403):
                        raise ProviderError("ai_credentials_rejected")
                    if status == 429 and s.ai_provider == "openai":
                        # Quota exhaustion cannot be repaired by retrying. Inspect only
                        # a bounded body and expose a fixed code, never provider text.
                        error_body = bytearray()
                        async for chunk in response.aiter_bytes():
                            error_body.extend(chunk)
                            if len(error_body) > 16384:
                                break
                        if len(error_body) <= 16384:
                            try:
                                error = json.loads(error_body).get("error", {})
                                # OpenAI reports exhaustion as code "insufficient_quota" or as type
                                # "insufficient_quota" with a narrower code such as "credit_balance_exhausted".
                                if "insufficient_quota" in (error.get("code"), error.get("type")):
                                    raise ProviderError("ai_provider_quota_exhausted")
                            except (ValueError, AttributeError, TypeError):
                                pass
                    if status not in (429, 500, 502, 503, 504):
                        raise ProviderError("ai_provider_rejected")
                    if attempt == s.ai_max_retries:
                        raise ProviderError("ai_provider_rate_limited" if status == 429
                                            else "ai_provider_unavailable")
                # Every retry consumes admission; never retry ambiguous network timeouts.
                await asyncio.sleep(0.5 * (2 ** attempt))
                self._admit(retry=True)
        raise ProviderError("ai_provider_unavailable")

    def _parse(self, raw: bytes) -> Completion:
        try:
            data = json.loads(raw)
            if self.settings.ai_provider == "openai":
                choice = data["choices"][0]
                message = choice["message"]
                if message.get("tool_calls") or message.get("function_call") or message.get("refusal"):
                    raise ValueError("unsupported response")
                content, finish = message["content"], choice["finish_reason"]
                usage = data["usage"]
                inputs, outputs = usage["prompt_tokens"], usage["completion_tokens"]
            else:
                if data.get("done") is not True or data["message"].get("tool_calls"):
                    raise ValueError("incomplete response")
                content, finish = data["message"]["content"], data["done_reason"]
                inputs, outputs = data["prompt_eval_count"], data["eval_count"]
            if finish != "stop" or not isinstance(content, str) or not content.strip():
                raise ValueError("incomplete response")
            if any(type(n) is not int or n < 0 or n > 1000000 for n in (inputs, outputs)):
                raise ValueError("invalid usage")
            if outputs > self.settings.ai_max_output_tokens or len(content.encode()) > 64000:
                raise ValueError("output budget exceeded")
            if not isinstance(json.loads(content), dict):
                raise ValueError("JSON object required")
            return Completion(content, self.settings.ai_provider, self.settings.ai_model,
                              inputs, outputs, finish)
        except (ValueError, TypeError, KeyError, IndexError, AttributeError, RecursionError):
            raise ProviderError("ai_invalid_output") from None
