"""Synthetic grounding-format comparison. --model explicitly enables two paced live requests."""
import argparse
import asyncio
import json
import time

from app.ai import models
from app.ai.grounding import generate
from app.ai.provider import Completion, JSONProvider, ProviderError
from app.ai.retrieval import Context
from app.core.config import Settings


class FixtureProvider:
    def __init__(self):
        self.context_bytes = 0

    async def complete(self, *, instruction, context, schema):
        self.context_bytes = len(context.encode())
        return Completion(json.dumps({"abstained": False, "uncertainty": ["Static source only."],
                                     "claims": [{"kind": "fact", "text": "Declares add.", "citations": ["E1"]}]}),
                          "fixture", "fixture", 0, 0, "stop")


async def run(model):
    context = Context([dict(id="E1", path="math.ts", start_line=1, end_line=1, kind="file",
                            relationship=None, excerpt="export const add = (a, b) => a + b;")], [], {})
    question = "What does math.ts declare?"
    fixture = FixtureProvider()
    await generate(fixture, context, question, "explain")
    print(json.dumps({"fixture_context_bytes": fixture.context_bytes}), flush=True)
    if not model:
        return
    provider, _, identifier = model.partition(":")
    for mode in ("json_object", "json_schema"):
        settings = Settings(ai_response_format=mode, ai_max_retries=0, ai_max_output_tokens=512)
        spec = models.available(settings, provider, identifier)
        if not spec:
            raise SystemExit("Selected model unavailable in configured registry")
        if mode == "json_schema":
            await asyncio.sleep(65)
        started = time.monotonic()
        try:
            answer, result = await generate(JSONProvider(settings), context, question, "explain", spec)
            outcome = {"cited": bool(answer["claims"]), "tokens_in": result.input_tokens,
                       "tokens_out": result.output_tokens}
        except ProviderError as exc:
            outcome = {"cited": False, "code": exc.code}
        print(json.dumps(dict(model=model, mode=mode, seconds=round(time.monotonic()-started, 3), **outcome)), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", help="Enabled provider:model. Sends only the built-in synthetic fixture.")
    asyncio.run(run(parser.parse_args().model))
