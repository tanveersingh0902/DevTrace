# AI providers (Project PRISM)

DevTrace's grounded assistant can use one of four providers. Every provider sits behind the
same transport (`backend/app/ai/provider.py`), so retrieval, grounding, citation validation,
SSE, cancellation, budgets and usage tracking behave the same way for all of them.

| `AI_PROVIDER` | Where requests go | Credential | Default `AI_MODEL` |
| --- | --- | --- | --- |
| `disabled` (default) | Nowhere. The explorer still works | — | — |
| `openai` | `api.openai.com` Chat Completions (`store: false`) | `OPENAI_API_KEY` | `gpt-4o-mini` |
| `gemini` | `generativelanguage.googleapis.com` `v1beta/models/{model}:generateContent` | `GEMINI_API_KEY` | `gemini-2.5-flash` |
| `groq` | `api.groq.com/openai/v1/chat/completions` (OpenAI-compatible) | `GROQ_API_KEY` | `llama-3.3-70b-versatile` |
| `ollama` | `127.0.0.1:<AI_OLLAMA_PORT>` only | none | set `AI_MODEL` to an installed model |

The defaults apply only when `AI_MODEL` is unset. Model catalogues change, so check
the provider's current model list before you choose a model for production.

No provider SDK is installed. The adapters call each documented HTTP API through the
`httpx` client DevTrace already uses. This keeps one timeout, redirect, proxy and
response-size policy for every provider.

## Data handling

- **One provider at a time.** Repository excerpts and questions go only to the active
  provider. If it fails, DevTrace reports the failure and does not try another provider.
  If an operator changes the provider or model, questions that are already queued fail with
  `ai_configuration_changed` and are not sent anywhere.
- **Server-side credentials.** Keys are read from the server environment as `SecretStr`.
  They are never returned by the API, logged, or exposed through `VITE_*` variables.
  Only the active provider's key is sent, and only to that provider's host.
  The Gemini key is sent in the `x-goog-api-key` header, never in the URL.
- **What is sent.** A fixed instruction, the redacted question and the bounded, redacted
  evidence set (paths, line ranges, excerpts and graph/flow witnesses). Files with sensitive
  names are skipped. No tools are defined, and tool or function-call output is rejected.
- **What the UI shows.** `GET /projects/{id}/ai/status` returns the active provider and model,
  which providers are configured (true or false only), and a connection state. The assistant
  tells users which hosted provider receives their excerpts, or that a local Ollama model
  keeps code on the server.
- **Provider retention.** Each provider's data retention and training policy applies to the
  data it receives. Review the policy for your account tier, for example Gemini's paid and
  free tiers, before you enable a hosted provider for private code.

## Configuration

```dotenv
AI_PROVIDER=gemini              # or groq / openai / ollama
GEMINI_API_KEY=...              # set in the server environment or a secret manager
# AI_MODEL=gemini-2.5-flash     # optional override
AI_RESPONSE_FORMAT=json_object  # json_schema also sends the answer schema
AI_GEMINI_THINKING_BUDGET=0     # Gemini only; see below
AI_TIMEOUT_SECONDS=45
AI_MAX_RETRIES=1
AI_MAX_INPUT_BYTES=24000
AI_MAX_OUTPUT_TOKENS=1500
```

With `APP_ENV=production`, startup fails if the active hosted provider has no key.
A Gemini `AI_MODEL` must be a plain model name, such as `gemini-2.5-flash` or
`models/gemini-2.5-flash`, because the name becomes part of the request path.

**Structured responses.** By default every provider runs in JSON-object mode, and the server
validates the answer against its schema and the retrieved evidence. With
`AI_RESPONSE_FORMAT=json_schema`, DevTrace also sends the answer schema to the provider:
OpenAI and Groq receive `response_format.json_schema` (strict), Gemini receives
`responseSchema`, and Ollama receives `format`. Server-side validation still decides what is
published. On Groq, use a model that supports structured outputs, such as
`openai/gpt-oss-120b`. Not every Groq model supports JSON schema.

**Token budgets.** Each request reserves
`(AI_MAX_INPUT_BYTES + AI_MAX_OUTPUT_TOKENS) × (AI_MAX_RETRIES + 1)` against the rolling
per-user and per-project budgets (`AI_USER_DAILY_TOKENS`, `AI_PROJECT_DAILY_TOKENS`).
Reported usage comes from the provider's own counts. For Gemini, reported output includes
thinking tokens (`thoughtsTokenCount`). Thinking tokens count against `maxOutputTokens`, so
`AI_GEMINI_THINKING_BUDGET` must be below `AI_MAX_OUTPUT_TOKENS`. `0` disables thinking on
Flash models. Models that cannot disable thinking, such as 2.5 Pro, need `-1`, which
omits the setting. Raise `AI_MAX_OUTPUT_TOKENS` with it.

## Failure handling

Users see a fixed, safe code. Provider bodies, headers and keys are never shown to users.

| Situation | Detected by | Code shown | Retried? |
| --- | --- | --- | --- |
| Bad or revoked key | 401/403. Gemini: HTTP 400 with `API_KEY_INVALID` | `ai_credentials_rejected` | No |
| Missing key | Before any request | `ai_credentials_missing` (HTTP 503 at submit) | No request sent |
| Rate limit | 429 | `ai_provider_rate_limited` | Within `AI_MAX_RETRIES`; never when `Retry-After` > 5 s |
| Quota exhausted | OpenAI `insufficient_quota`. Gemini 429 with a `…PerDay…` quota ID. Groq 429 "per day" (TPD/RPD) | `ai_provider_quota_exhausted` | No |
| Outage | 500/502/503/504; Groq 498 | `ai_provider_unavailable` | Within bounds |
| Network failure | Connection or read error | `ai_transport_error` | No (it may already be billed) |
| Timeout | `AI_TIMEOUT_SECONDS` | `ai_timeout` | No |
| Malformed or blocked output | Non-JSON output, a `MAX_TOKENS`/`SAFETY` finish, a blocked prompt, a tool call, Groq `json_validate_failed` | `ai_invalid_output` | No |
| Fabricated citations | Server-side grounding | `ai_invalid_citations` | No |

The assistant header shows a **connection state** for the active provider and model.
It is based on the most recent provider outcome in the current project:
`Connected`, `Not yet verified`, `Rate limited`, `Quota exhausted`, `Credential rejected`,
`Request rejected`, `Unreachable` or `Not configured`. DevTrace does not run a background probe,
because a probe would spend tokens.

## Live smoke test

The smoke test sends one tiny request with no repository data, to the configured provider only:

```powershell
$env:AI_PROVIDER = 'groq'; $env:GROQ_API_KEY = '<key>'      # or gemini + GEMINI_API_KEY
& '.\backend\.venv\Scripts\python.exe' -m app.ai.smoke       # prints {"status": "passed", ...}
```

On failure it prints the provider, the model and a safe code, for example
`{"status":"failed","provider":"gemini","model":"gemini-2.5-flash","code":"ai_credentials_rejected"}`.
To check structured output, run it again with `AI_RESPONSE_FORMAT=json_schema`.
Then run the [Phase 8 live checklist](PHASE_8_MILESTONES.md#live-provider-gate-pending).
