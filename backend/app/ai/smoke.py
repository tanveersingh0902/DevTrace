"""Explicit real-provider probe. Sends no repository data.

    python -m app.ai.smoke                       # the configured default model
    python -m app.ai.smoke --model groq:openai/gpt-oss-20b
    python -m app.ai.smoke --all                 # every currently available registry model

Each probe targets exactly the named model; a failure never tries another model or provider.
"""
import argparse
import asyncio
import json

from app.ai import models
from app.ai.provider import JSONProvider, ProviderError
from app.core.config import Settings

SCHEMA = {"type": "object", "additionalProperties": False, "required": ["status"],
          "properties": {"status": {"type": "string", "enum": ["ok"]}}}


async def probe(provider: JSONProvider, settings: Settings, spec) -> bool:
    label = {"provider": spec.provider if spec else None, "model": spec.id if spec else None}
    try:
        result = await provider.complete(
            instruction='Return only a JSON object with the key "status" and value "ok".',
            context="Connectivity probe. No repository content is included.",
            schema=SCHEMA, model=spec)
        if json.loads(result.content) != {"status": "ok"}:
            raise ProviderError("ai_smoke_content_mismatch")
        print(json.dumps({"status": "passed", "provider": result.provider, "model": result.model,
                          "response_format": settings.ai_response_format,
                          "input_tokens": result.input_tokens, "output_tokens": result.output_tokens}))
        return True
    except ProviderError as exc:
        print(json.dumps({"status": "failed", **label, "code": exc.code}))
        return False


async def main(argv=None) -> int:
    parser = argparse.ArgumentParser(prog="python -m app.ai.smoke")
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--model", help="provider:model from the registry")
    group.add_argument("--all", action="store_true", help="probe every available model")
    args = parser.parse_args(argv)
    settings = Settings()
    provider = JSONProvider(settings)
    try:
        if args.all:
            targets = [s for s in models.registry(settings) if models.unavailable_reason(settings, s) is None]
        elif args.model:
            name, _, model = args.model.partition(":")
            spec = models.find(settings, name, model)
            if spec is None:
                print(json.dumps({"status": "failed", "provider": name, "model": model, "code": "ai_model_unknown"}))
                return 1
            targets = [spec]
        else:
            targets = [models.default(settings)]
    except models.RegistryError:
        print(json.dumps({"status": "failed", "code": "ai_registry_invalid"}))
        return 1
    if not targets:
        print(json.dumps({"status": "failed", "code": "ai_no_models"}))
        return 1
    results = []
    for spec in targets:
        results.append(await probe(provider, settings, spec))
        provider._admissions.clear()  # an operator-run sequence, not concurrent user traffic
    return 0 if all(results) else 1


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
