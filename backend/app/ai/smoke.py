"""Explicit real-provider probe: python -m app.ai.smoke. Sends no repository data.

Probes only the configured AI_PROVIDER/AI_MODEL; it never tries another provider.
"""
import asyncio
import json

from app.ai.provider import JSONProvider, ProviderError
from app.core.config import Settings

SCHEMA = {"type": "object", "additionalProperties": False, "required": ["status"],
          "properties": {"status": {"type": "string", "enum": ["ok"]}}}


async def main() -> int:
    settings = Settings()
    try:
        result = await JSONProvider(settings).complete(
            instruction='Return only a JSON object with the key "status" and value "ok".',
            context="Connectivity probe. No repository content is included.",
            schema=SCHEMA,
        )
        if json.loads(result.content) != {"status": "ok"}:
            raise ProviderError("ai_smoke_content_mismatch")
        print(json.dumps({"status": "passed", "provider": result.provider,
                          "model": result.model, "response_format": settings.ai_response_format,
                          "input_tokens": result.input_tokens,
                          "output_tokens": result.output_tokens}))
        return 0
    except ProviderError as exc:
        print(json.dumps({"status": "failed", "provider": settings.ai_provider,
                          "model": settings.ai_model, "code": exc.code}))
        return 1


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
