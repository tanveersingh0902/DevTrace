# AI providers and model registry

DevTrace's grounded assistant can use models from four providers: OpenAI, Google Gemini, Groq
and Ollama. A **model registry** (`backend/app/ai/models.py`) lists each model's context
window, output limit, capabilities and lifecycle status. Users choose a model in the assistant.
The server decides which models are offered.

Retrieval, grounding, citation validation, SSE, cancellation, token budgets, authorization and
repository isolation work the same way for every model.

## Verified catalogue

Each entry below was checked against the provider's official model documentation on
**2026-12-01**. Model catalogues change often. Re-check these pages before relying on an entry,
and use the registry file (below) to update entries without a code change.

| Provider | Model ID | Family | Status | Context | Max output | Structured output | Reasoning | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Gemini | `gemini-3.8-flash` | Flash | Stable | 1,048,576 | 65,536 | JSON schema | `thinkingLevel` = `low` | **Preferred default.** `minimal` is not supported on this model |
| Gemini | `gemini-3.5-flash-lite` | Flash-Lite | Stable | 1,048,576 | 65,536 | JSON schema | `thinkingLevel` = `minimal` | |
| Gemini | `gemini-3.1-pro-preview` | Pro | **Preview** | 1,048,576 | 65,536 | JSON schema | `thinkingLevel` = `low` | No stable Pro model is listed |
| Groq | `openai/gpt-oss-120b` | GPT-OSS | Production | 131,072 | 65,536 | JSON schema (strict) | `reasoning_effort` = `low` | Groq default |
| Groq | `openai/gpt-oss-20b` | GPT-OSS | Production | 131,072 | 65,536 | JSON schema (strict) | `reasoning_effort` = `low` | |
| Groq | `llama-3.3-70b-versatile` | Llama | **Deprecated** | 131,072 | 32,768 | JSON object only | — | Free/developer-tier shutdown 2026-08-16. **Off by default** |
| OpenAI | `gpt-4o-mini` | GPT-4o | **Deprecated** | 128,000 | 16,384 | Structured outputs | — | Shutdown announced for **2027-01-14** |
| Ollama | from `AI_OLLAMA_MODELS` | Local | — | 32,768 (`num_ctx`) | 4,096 | JSON schema (`format`) | — | Loopback only |

Sources: [Gemini models](https://aistudio.google.com/docs/models) (the `ai.google.dev` docs now
redirect there), [Gemini thinking](https://aistudio.google.com/docs/thinking),
[Groq models](https://console.groq.com/docs/models),
[Groq deprecations](https://console.groq.com/docs/deprecations),
[Groq structured outputs](https://console.groq.com/docs/structured-outputs),
[OpenAI GPT-4o mini](https://developers.openai.com/api/docs/models/gpt-4o-mini),
[OpenAI deprecations](https://developers.openai.com/api/docs/deprecations).

Documentation notes found during verification:

- **Gemini 2.5 is not offered.** Google states that requests to `gemini-2.5-flash` and
  `gemini-2.5-pro` "automatically route" to other models from 2026-12-01. That is a
  provider-side model substitution, which DevTrace avoids.
- **Groq Llama 3.3 status conflicts.** Groq's deprecations page lists a shutdown on
  2026-08-16 for free and developer tiers, with enterprise committed-spend contracts not
  affected. The models page still lists it as Production. It is off by default. Enterprise
  operators can enable it by name with `AI_MODELS`.
- **OpenAI replacement not added.** OpenAI names a replacement for `gpt-4o-mini`. It is not in
  the built-in registry because it was not verified for this release. Add it with the registry
  file once you have checked it.
- **Gemini API status.** Google calls `generateContent` a "legacy API" that is "still supported";
  the newer Interactions API is recommended. DevTrace uses
  `v1beta/models/{model}:generateContent`, which is still documented.

## Data handling

- **No silent switching.**
  - Every question records the exact provider and model that will answer it.
  - The worker sends it to that model only. If the model is no longer available, the question
    fails (`ai_configuration_changed`) and nothing is sent anywhere.
  - A provider failure is reported. It is never retried on another model or provider.
  - Each answer is checked to come from the model that was asked; otherwise it is not published
    (`ai_model_mismatch`).
- **Explicit choice in the UI.**
  - The selector starts on the conversation's last model, or on the server default for a new
    conversation. It changes only when the user changes it.
  - If the conversation's model becomes unavailable, it stays selected and marked unavailable,
    and sending is blocked until the user picks another model.
  - Switching to a different provider shows which provider will receive the next question.
- **Server-side credentials.**
  - Keys are `SecretStr` environment values. They are never returned by the API, written to the
    registry file (unknown fields are rejected), or logged.
  - Only the chosen provider's key is sent, and only to its host. The Gemini key goes in the
    `x-goog-api-key` header, never in the URL.
- **What is sent.** A fixed instruction, the redacted question and the bounded, redacted evidence
  set. No tools are defined. GPT-OSS reasoning text is not requested (`include_reasoning: false`),
  and Gemini thought parts are discarded.
- **Provider retention.** Each provider's data policy for your account tier applies to the data
  it receives. Review it before you enable a hosted provider for private code.

## Configuration

```dotenv
# Enable providers (comma separated). Each hosted provider needs its key.
AI_PROVIDERS=gemini,groq
GEMINI_API_KEY=...            # server environment / secret manager only
GROQ_API_KEY=...
# Optional: the default for new conversations. Unset = Gemini Flash when Gemini is usable,
# otherwise the first usable model.
# AI_DEFAULT_MODEL=groq:openai/gpt-oss-120b
# Optional allow-list. Unset = every registry model whose provider is enabled.
# Listing a retired or disabled model here opts it back in.
# AI_MODELS=gemini:gemini-3.8-flash,gemini:gemini-3.5-flash-lite,groq:openai/gpt-oss-120b
# Local models offered through loopback Ollama.
# AI_OLLAMA_MODELS=qwen2.5-coder:7b
# Add or override registry entries without a code change.
# AI_MODEL_REGISTRY_FILE=/etc/devtrace/models.json
AI_RESPONSE_FORMAT=json_object  # json_schema also sends the answer schema to capable models
```

For Groq GPT-OSS use `AI_RESPONSE_FORMAT=json_schema`. In JSON-object mode GPT-OSS 20B sometimes omits the required
`uncertainty` array on smaller contexts (2 of 10 real-question replays rejected). With the strict schema, no answer
was rejected by the validator ([Phase 15](PHASE_15_MILESTONES.md#ai-verification)). The code default stays
`json_object` for providers without verified schema support.

**Legacy settings still work.** `AI_PROVIDER=<provider>` enables that provider. If `AI_MODEL`
is also set explicitly, it pins the default. A pinned model that is unusable is reported as
unavailable. It is never replaced.

**Defaults.** The default is chosen in this order:

1. `AI_DEFAULT_MODEL`
2. A legacy pinned `AI_MODEL`
3. `gemini:gemini-3.8-flash`, if Gemini is enabled with a key
4. The first usable model, in `AI_PROVIDERS` order

If step 1 or 2 is configured but unusable, AI reports `ai_default_model_unavailable` rather
than choosing something else.

**Availability.** A model is unavailable, with its reason shown in the selector, when:

| Reason | Meaning |
| --- | --- |
| `provider_not_enabled` | Its provider is not enabled |
| `credentials_missing` | Its provider's key is missing or blank |
| `not_allowed` | `AI_MODELS` excludes it |
| `disabled` | The registry file disables it |
| `retired` | Its shutdown date has passed |
| `context_too_small` | `AI_MAX_INPUT_BYTES` + output limit exceeds its context window |

With `APP_ENV=production`, startup fails if an enabled hosted provider has no key.

### Registry file

`AI_MODEL_REGISTRY_FILE` points to JSON that is validated strictly. Unknown fields, unsafe model
IDs and non-`https` sources are rejected, and an invalid file disables AI (`ai_registry_invalid`)
rather than being partly applied. It is re-read when it changes. API and worker must point at
the same file.

```json
{"models": [
  {"provider": "gemini", "id": "gemini-3.1-pro-preview", "enabled": false},
  {"provider": "gemini", "id": "gemini-3.8-flash", "reasoning_value": "medium"},
  {"provider": "groq", "id": "qwen/qwen3.6-27b", "label": "Qwen 3.6 27B", "status": "stable",
   "context_window": 131072, "max_output_tokens": 8192, "structured_output": "json_object",
   "source": "https://console.groq.com/docs/models", "verified": "2026-12-01"}
]}
```

An override needs only `provider` and `id`. A new model also needs `label`, `status`,
`context_window`, `max_output_tokens` and `structured_output`. Optional fields are `family`,
`reasoning` (`none`, `thinking_level`, `thinking_budget` or `reasoning_effort`),
`reasoning_value`, `shutdown`, `note`, `source`, `verified` and `enabled`.

### Token budgets and limits

- **Reservation.** Each request reserves
  `(AI_MAX_INPUT_BYTES + AI_MAX_OUTPUT_TOKENS) × (AI_MAX_RETRIES + 1)` against the rolling
  per-user and per-project budgets, whichever model is chosen. A model's output limit is
  `min(AI_MAX_OUTPUT_TOKENS, model max_output_tokens)`, so it never exceeds the reservation.
- **Reasoning tokens.** Gemini thinking tokens and GPT-OSS reasoning tokens count against the
  output limit and are reported as output usage. The registry uses low thinking and reasoning
  settings so the answer keeps most of the budget. If a model often stops on output length,
  raise `AI_MAX_OUTPUT_TOKENS`, which also raises the reservation.

### Structured responses

By default every model runs in JSON-object mode. With `AI_RESPONSE_FORMAT=json_schema`, models
whose entry says `json_schema` also receive the answer schema:

- OpenAI and Groq: `response_format.json_schema`, strict
- Gemini: `responseJsonSchema`
- Ollama: `format`

Models that support only JSON-object mode, such as Llama 3.3, keep it. Server-side validation of
the answer and its citations always decides what is published.

## Failure handling

| Situation | Code shown |
| --- | --- |
| Bad or revoked key (Gemini: HTTP 400 `API_KEY_INVALID`) | `ai_credentials_rejected` |
| Missing key | `ai_credentials_missing` (refused before sending) |
| Model unknown to the server | `ai_model_unknown` (HTTP 422) |
| Model not available (see reasons) or provider 404 / decommissioned | `ai_model_unavailable` |
| Model disabled after the question was queued | `ai_configuration_changed` |
| Rate limit (retried within `AI_MAX_RETRIES`; never when `Retry-After` > 5 s) | `ai_provider_rate_limited` |
| Daily or account quota (OpenAI `insufficient_quota`; Gemini `…PerDay…`; Groq "per day") | `ai_provider_quota_exhausted` |
| Outage (5xx; Groq 498) | `ai_provider_unavailable` |
| Network failure / timeout | `ai_transport_error` / `ai_timeout` |
| Malformed, truncated or blocked output; tool calls; Groq `json_validate_failed` | `ai_invalid_output` |
| Fabricated citations | `ai_invalid_citations` |

The selector shows each model's **connection state**. It comes from that model's most recent
outcome in the current project: `Connected`, `Not yet verified`, `Rate limited`, `Quota
exhausted`, `Credential rejected`, `Request rejected`, `Model unavailable` or `Unreachable`.
DevTrace never sends a background probe, because a probe would spend tokens.

## Live smoke test

Each probe sends one tiny request with no repository data to exactly the named model:

```powershell
& '.\backend\.venv\Scripts\python.exe' -m app.ai.smoke                                  # default model
& '.\backend\.venv\Scripts\python.exe' -m app.ai.smoke --model groq:openai/gpt-oss-20b  # one model
& '.\backend\.venv\Scripts\python.exe' -m app.ai.smoke --all                            # every available model
```

Each probe prints `{"status": "passed", ...}` or a safe failure code, and never tries another
model. Run it again with `AI_RESPONSE_FORMAT=json_schema` to check structured output. Then run
the [Phase 8 live checklist](PHASE_8_MILESTONES.md#live-provider-gate-pending).
`python -m app.diagnostics` reports the default model, the available models and any announced
shutdowns.
