# Phase 8 — Grounded AI intelligence

Status: **8.1–8.7 implemented and verified locally with deterministic test providers.
Live-provider acceptance is PENDING**: OpenAI quota is exhausted, Ollama is not installed, and
there are no Gemini or Groq credentials (Project PRISM, see below).
Date: 2026-11-30. This is not a released AI feature until the live gate below passes.

## Architecture

The baseline is the Phase 4 structural inventory, Phase 5 dependency multigraph,
Phase 6 explorer, Phase 7 static flow contracts and Obsidian Aurora MASTER.
FastAPI, PostgreSQL, immutable snapshots, Tree-sitter, NetworkX and the existing
authorization and worker services are kept. No vector database or embedding service
is used: bounded lexical + graph retrieval is sufficient for the evaluated questions.

```
browser ──POST question──▶ API: authorize, validate selection, reserve budget, persist "queued"
                              │ (no provider I/O inside a request)
worker ◀──claim (fence)──────┘
  1. re-authorize creator session + project membership
  2. retrieve: hash-verified snapshot source + graph/flow witnesses (bounded)
  3. provider.complete(fixed instruction, JSON data)   ← the one configured provider: OpenAI,
                                                          Gemini, Groq or loopback Ollama
  4. validate JSON, resolve citation IDs to retrieved evidence, sanitize, redact
  5. re-authorize, check fence/deadline/cancel, publish "completed"
browser ◀──SSE status/claim/done── API polls the persisted row, re-authorizing between events
```

| Milestone | Acceptance criteria | Actual state |
| --- | --- | --- |
| 8.1 Foundation | Provider-neutral transport, settings, server secrets, timeouts, bounded retries/rates, validated output, real-provider smoke | Implemented and tested. **Real smoke pending**: OpenAI HTTP 429 (three runs, latest 2026-11-30); Ollama absent |
| 8.2 Retrieval | Authorize project/completed run; hash-verify snapshot source; bounded ranked files/symbols/dependencies/flows; token budget and truncation | Implemented and tested |
| 8.3 Grounding | Facts/inferences/abstention; citation allow-list; reject invented citations; evaluation fixtures | Implemented; 21-case evaluation set passes |
| 8.4 API | Private conversations/history, persisted lifecycle, SSE/cancel/usage, durable cost admission, Alembic round trips | Implemented and tested on PostgreSQL |
| 8.5 Workspace | Aurora tokens, history, streamed Markdown, Shiki, clickable verified citations, contextual questions, resizable/accessible panels | Implemented; Vitest covered. No live-provider browser run |
| 8.6 Intelligence | Repository/file/symbol/architecture/dependency/flow explanations; bounded reverse-graph impact witnesses with uncertainty | Implemented as four question types |
| 8.7 Production readiness | Isolation/revocation, injection evaluations, redaction, no tools/execution, durable cost bounds, PostgreSQL/frontend gates | Implemented and tested locally. Live-provider gate pending |

## 8.2 Retrieval (`backend/app/ai/retrieval.py`)

- Requires project membership and a `SUCCEEDED` structural run in that project; selections
  (file path, symbol stable ID) must exist in that run or return 404 `ai_context_not_found`.
- Source text is read only through `LocalStorage.verified_files`, which re-checks the
  snapshot manifest and SHA-256 digests. Nothing from the repository is executed.
- Bounds: 8 files, 24 evidence records, 2 graph hops, 40 relationships, 40 lines and
  1,800 bytes per excerpt, 10 s source verification. The evidence byte budget is computed
  from what remains of `AI_MAX_INPUT_BYTES` after the instruction, escaped question and
  metadata, so long non-ASCII questions cannot overflow the provider limit.
- Sensitive paths (`.env*`, `*credential*`, `*secret*`, keys/certificates) are never read.
  Every excerpt passes secret redaction before leaving the server.
- Mode-specific seeding:
  - `explain` — selected symbol/file first, then lexical path and symbol-name matches
    (common English words are ignored).
  - `architecture` — files ranked by dependency fan-in plus a non-citable overview
    (top directories, languages, most depended-upon files).
  - `flow` — flow entry points when nothing is selected; flow witnesses ranked before
    dependency witnesses.
  - `impact` — reverse traversal only (edges *into* the focus), labelled `potential_impact`.
- Truncated graphs, missing graph/flow and budget exhaustion are reported as limitations
  that always reach the reader.

## 8.3 Grounding (`backend/app/ai/grounding.py`)

The provider must return strict JSON `{abstained, claims[{kind, text, citations}], uncertainty}`.
Extra fields (including smuggled `tool_calls`), wrong types, >8 claims, empty citations,
inconsistent abstention and unknown citation IDs fail closed as `ai_invalid_citations`.
Citation IDs are replaced by the server's own evidence records (repository, snapshot,
run, revision, path, symbol, line span, excerpt), so a model cannot invent a path.
Architecture, flow, impact and relationship-backed claims are forced to `inference`;
impact claims require a relationship witness. Claim text is sanitized (Markdown links
and images reduced to text, HTML tags and URLs removed) and redacted. Output that echoes
the system instruction is rejected. Empty evidence short-circuits to an abstention
without calling the provider.

Evaluation set: `backend/tests/fixtures/ai_eval.json` (21 cases) run by
`backend/tests/test_ai_eval.py`.

## 8.4 API (`backend/app/api/v1/ai.py`, migration `20261204_0010`)

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/projects/{p}/ai/status` | Provider availability, reason code, remaining rolling budget. Never returns credentials |
| POST/GET | `/projects/{p}/analysis-runs/{run}/ai/conversations` | Create (201) / list with cursor. Private to the creator |
| GET | `/projects/{p}/ai/conversations/{c}` | History (≤100 messages) |
| POST | `/projects/{p}/ai/conversations/{c}/messages` | 202 queued. Idempotent by `request_key`; `mode` ∈ explain/architecture/flow/impact |
| GET | `…/messages/{m}` | Persisted state and usage |
| POST | `…/messages/{m}/cancel` | Stops durable work; a cancelled row can never become completed |
| GET | `…/messages/{m}/events` | SSE: `status`, `claim`, `done`, `error`. Only validated, persisted claims are streamed |

Admission (in one transaction, serialized per user): provider configured, ≤1 active
request per user and ≤4 per project, `AI_REQUESTS_PER_MINUTE`, ≤100 questions per
conversation, ≤200 conversations per user/project, and rolling 24-hour token budgets
(`AI_USER_DAILY_TOKENS`, `AI_PROJECT_DAILY_TOKENS`). Each request reserves its worst
case, `(input bytes + output tokens) × (retries + 1)`, before any provider I/O.
Reservations are not refunded, which is conservative by design. Reported provider usage is
stored per message and summarised by `/ai/status`.

Database triggers keep conversation scope (project/run/creator) and question fields
immutable, refuse changes to finished messages, and check that the session belongs to
the creator. A partial unique index allows one active message per conversation.

Worker: the existing worker polls AI messages when no analysis job is claimable. A random
fence and deadline stop a stale or expired worker from publishing. Membership and
session are re-checked before retrieval, during generation (every 0.3 s) and before
publishing. Lost work is failed, not replayed, because the provider may already have billed it.

## 8.5 Workspace (`frontend/src/features/ai/`)

The Explorer tab "AI assistant" (`?view=ai`) is lazy-loaded inside the existing
`IdeLayout` resizable panels: conversations | assistant | source evidence. It shows a
banner when the provider is unavailable (the explorers keep working), the question type,
contextual file/symbol selection from the graph and flow inspectors ("Ask about this code"),
streamed claims with Fact/Inference badges, uncertainty, usage and remaining budget, stop
generation and reconnect. Citations open the cited excerpt in the Shiki `CodeBlock` with
revision and snapshot, and can jump back to the relationship in the graph or flow view.
Generated Markdown is rendered by an inert subset that never creates links, images or HTML.

## 8.6 Intelligence

| Question | Mode | Evidence |
| --- | --- | --- |
| What does this file/symbol do? | `explain` + selection | Declaration span, file head, one-hop dependency and flow witnesses |
| How is the repository organised? | `architecture` | Fan-in-ranked central files and overview metadata |
| What could run from here? | `flow` | Entry points and flow edges, including unresolved calls |
| What could a change affect? | `impact` | Two-hop reverse dependency/flow witnesses with confidence and resolution |

All relationship, architecture, flow and impact conclusions are inferences. Dynamic
dispatch, reflection and runtime wiring are explicitly unknown.

## 8.7 Production readiness

- **Isolation**: conversations are private to their creator; non-members and other members
  get 404. Membership removal or session revocation fails in-flight work as `ai_access_revoked`.
- **Prompt injection**: a fixed instruction carries no user or repository text. Questions,
  paths and excerpts are sent as JSON data. A hostile-repository test confirms injected
  comments stay data and that output disclosing the instruction is rejected.
- **Secrets**: keys are `SecretStr`, server-only, never returned or logged. Source excerpts,
  questions and model prose are redacted. Sensitive files are skipped.
- **No execution/tools**: no tool definitions are sent, tool calls fail closed, and repository
  code is never run.
- **Mock isolation**: `AI_PROVIDER` accepts only `disabled|openai|gemini|groq|ollama`. The worker
  constructs `JSONProvider` unless a test injects a double. No canned answer exists in
  production code.
- **Failure handling**: 429 is retried within bounds, then shown as `ai_provider_rate_limited`.
  Quota, credential, timeout, transport and invalid-output failures each have a user message.
  Provider-specific shapes are mapped in [AI providers](AI_PROVIDERS.md#failure-handling).
- **No provider fallback (PRISM)**: one provider is active. Failures are reported, never retried
  elsewhere. A queued question whose provider or model changed fails with `ai_configuration_changed`
  without sending any request.

## Live-provider gate (PENDING)

On 2026-11-30, three OpenAI smoke runs (two during 8.1, one after 8.7) returned
`ai_provider_rate_limited` (HTTP 429) after bounded retries. Quota exhaustion is **not**
confirmed. No service listens on `127.0.0.1:11434` and the `ollama` command is not installed.
Live acceptance requires all of the following:

```powershell
# 1. Provider probe (no repository data is sent)
$env:AI_PROVIDER = 'openai'; $env:AI_MODEL = 'gpt-4o-mini'   # or: ollama + an installed model
& '.\backend\.venv\Scripts\python.exe' -m app.ai.smoke       # must print "status": "passed"
```

2. Start the API and worker with the same settings, open a completed run's
   **AI assistant** tab, and ask one question per type. Confirm that every citation opens
   the right lines, that Stop cancels, and that usage appears.
3. Record the results here and change the status line above.

## Project PRISM — multi-provider models and registry (2026-12-01)

Branch `feature/prism-multi-provider-ai`. Google Gemini and Groq were added beside OpenAI and
Ollama inside the existing `JSONProvider`. A model registry (`app/ai/models.py`) and a model
selector were also added. There is no SDK or other new dependency, no migration and no change to
retrieval or grounding semantics. See [AI providers](AI_PROVIDERS.md).

### Model ID verification

Each identifier was checked against the provider's official documentation on 2026-12-01.
That check changed the first PRISM draft, which had used `gemini-2.5-flash` and
`llama-3.3-70b-versatile` as defaults:

| Requested | Registry entry | Documentation finding |
| --- | --- | --- |
| Gemini Flash | `gemini-3.8-flash` (preferred default) | Stable; 1,048,576 / 65,536 tokens; `thinkingLevel` low/medium/high, `minimal` rejected |
| Gemini Flash-Lite | `gemini-3.5-flash-lite` | Stable; `thinkingLevel` minimal–high |
| Gemini Pro | `gemini-3.1-pro-preview` | **Preview only**; no stable Pro text model is listed |
| — | `gemini-2.5-flash` / `-pro` not offered | Deprecated; requests "automatically route" to other models from 2026-12-01 |
| Groq GPT-OSS 120B / 20B | `openai/gpt-oss-120b` (Groq default), `openai/gpt-oss-20b` | Production; 131,072 / 65,536; strict JSON schema; `reasoning_effort` |
| Groq Llama 3.3 70B | `llama-3.3-70b-versatile`, off by default | Deprecations page: shutdown 2026-08-16 for free/developer tiers (enterprise unaffected). The models page still lists it as Production; this **conflict is unresolved** |
| OpenAI (existing) | `gpt-4o-mini` | **Deprecated**, shutdown announced for 2027-01-14; the replacement was not verified or added |

### Requirements

| Requirement | Actual state |
| --- | --- |
| Gemini / Groq adapters | Gemini: `generateContent` with the key in `x-goog-api-key`, `thinkingLevel` and `responseJsonSchema`. Groq: OpenAI-compatible, low `reasoning_effort`, `include_reasoning: false`, no `store` (documented as unsupported) |
| Registry and server configuration | `AI_PROVIDERS`, `AI_DEFAULT_MODEL`, `AI_MODELS` allow-list, `AI_OLLAMA_MODELS`, and `AI_MODEL_REGISTRY_FILE` (strict JSON: add, override or disable entries without code changes; an invalid file fails closed). Legacy `AI_PROVIDER`/`AI_MODEL` are honoured |
| Default | `AI_DEFAULT_MODEL`, then a pinned legacy `AI_MODEL`, then Gemini 3.8 Flash when Gemini has a key, then the first usable model. A configured but unusable default is reported, never replaced |
| No silent switching | The message records its model, and the worker uses only that model. A model that became unavailable fails the question (`ai_configuration_changed`) with nothing sent. Answers from a different model are rejected (`ai_model_mismatch`). The UI keeps the conversation's model, blocks sending when it is unavailable, and announces provider changes |
| Selector and indicators | Native grouped `<select>` labelled "Model", with disabled unavailable options and their reasons. Badges show status, structured output, reasoning/thinking, hosted/local and connection. Also shown: context and output limits, shutdown warnings, and where excerpts are sent |
| Availability | Per model: `provider_not_enabled`, `credentials_missing`, `not_allowed`, `disabled`, `retired`, `context_too_small`. Connection state comes from each model's latest outcome in the project |
| Keys | Never in `/ai/status`, the registry or logs. Only the chosen provider's key is sent. Production startup requires a key for every enabled hosted provider |
| Budgets, authorization, isolation, citations | Unchanged reservation and limits; output is `min(AI_MAX_OUTPUT_TOKENS, model limit)`. End-to-end tests cover all four modes, exact citation spans, SSE, outsider/owner 404 and per-project connection state |

### Live provider results

- **Live Gemini and Groq: blocked.** No `GEMINI_API_KEY` or `GROQ_API_KEY` exists on this
  workstation. `python -m app.ai.smoke --model <each of the six Gemini/Groq models>` printed
  `ai_credentials_missing` and sent no request.
- **Live OpenAI: real request failed on quota.** `smoke --all` with
  `AI_PROVIDERS=gemini,groq,openai` targeted only the available `openai:gpt-4o-mini`, which
  returned `ai_provider_quota_exhausted` (the same account state as Phase 10).
- **Diagnostics** reported a warning for the announced `gpt-4o-mini` shutdown.

### Verification on 2026-12-01

Windows, local PostgreSQL 18, `devtrace_test`:

| Check | Observed result |
| --- | --- |
| Full backend suite (clean rerun) | **465 tests: 464 passed, 1 skipped** (opt-in benchmark), 0 failed, 421 s |
| AI test files | `test_ai_models.py` (18: verified catalogue, defaults, availability, registry file, exact-model requests, refusal without substitution, four PostgreSQL end-to-end tests), `test_ai_prism.py`, `test_ai_provider.py`, `test_ai.py`, `test_ai_eval.py`: 142 AI tests, all pass |
| Earlier run | 1 failure: `test_observability` expected the AI diagnostic to `pass`. It now `warn`s about the `gpt-4o-mini` shutdown, which still exits 0. The assertion was updated to require that warning |
| Ruff, ESLint, `tsc -b`, design tokens, production build | Passed. Main bundle 99.13 kB gzip; the AI workspace chunk is 9.13 kB gzip |
| Vitest | 13 files, **112/112 passed** (11 new provider/model tests). One test was first written assuming US number formatting; the workstation locale is `en-IN`, so it is now locale-independent |
| Playwright (desktop + mobile) | **27/27 passed**. No browser scenario opens the AI tab, so the selector is covered by Vitest/jsdom only |

## Verification (local, deterministic providers)

Final run on 2026-11-30, Windows, with the disposable PostgreSQL 18 cluster on `127.0.0.1:55432`.

| Check | Observed result |
| --- | --- |
| Full backend suite (`pytest backend/tests -ra`, `TEST_DATABASE_URL` set) | **342 passed**, 0 skipped, 0 failed (2 min 53 s). Includes Alembic downgrade/upgrade round trips to head `20261204_0010` |
| AI backend tests | `test_ai_provider.py` (28), `test_ai.py` (13: redaction, fabricated citations, retrieval/graph scope, lifecycle, privacy, idempotency, SSE, cancel fence, budget, provider 429, membership revocation), `test_ai_eval.py` (24: 21 grounding evaluations, mock-provider isolation, hostile repository across all four modes, status/budget without secrets) |
| Frontend lint | Passed |
| TypeScript + Vite production build | Passed; the AI workspace is a separate lazy chunk |
| Vitest | **99 passed** (8 new AI tests: SSE chunk/UTF-8 reassembly and limits, inert Markdown, unavailable-provider banner, history/usage/citation panel, contextual selection + mode submission, rate-limit failure) |
| Playwright | **23 passed** (1.2 min). Existing desktop/mobile regression suite. No live-AI browser scenario |
| `git diff --check` | Passed |
| Real OpenAI smoke | **Pending**: `ai_provider_rate_limited` (HTTP 429) |
| Real Ollama smoke | **Pending**: no service on port 11434; `ollama` not installed |

During the first full run, `test_registration.py::test_migration_round_trip_and_metadata_agree` failed
only because it hard-coded the previous head (`20261203_0009`). It now expects `20261204_0010`.
One Explorer Vitest case timed out once while the backend suite was running at the same time.
It passed alone and in the clean full rerun above. Existing warnings remain: Starlette/httpx test client
deprecation, the deliberate duplicate-ZIP-entry fixture, and React `act(...)` notices.
Nothing was committed, pushed, merged, tagged or published.
