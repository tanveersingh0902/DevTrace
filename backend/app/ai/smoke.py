"""Explicit real-provider probe: python -m app.ai.smoke. Sends no repository data."""
import asyncio
import json

from app.ai.provider import JSONProvider, ProviderError
from app.core.config import Settings


async def main() -> int:
    settings = Settings()
    try:
        result = await JSONProvider(settings).complete(
            instruction='Return only a JSON object with the key "status" and value "ok".',
            context="Connectivity probe. No repository content is included.",
        )
        if json.loads(result.content) != {"status": "ok"}:
            raise ProviderError("ai_smoke_content_mismatch")
        print(json.dumps({"status": "passed", "provider": result.provider,
                          "model": result.model, "input_tokens": result.input_tokens,
                          "output_tokens": result.output_tokens}))
        return 0
    except ProviderError as exc:
        print(json.dumps({"status": "failed", "code": exc.code}))
        return 1


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
