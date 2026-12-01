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

## Project PRISM — multi-provider extension (2026-12-01)

Branch `feature/prism-multi-provider-ai`. Google Gemini and Groq were added beside OpenAI and
Ollama inside the existing `JSONProvider`, with no SDK or other new dependency, no migration and
no change to retrieval or grounding semantics. See [AI providers](AI_PROVIDERS.md).

| Requirement | Actual state |
| --- | --- |
| Gemini adapter | `generateContent` over httpx. Key in `x-goog-api-key`, never in the URL. System instruction, JSON MIME type, `thinkingConfig`, optional `responseSchema`. Thought parts are excluded from the answer, and thinking tokens are billed as output |
| Groq adapter | OpenAI-compatible Chat Completions. `json_object` by default, `json_schema` opt-in |
| Configuration | `AI_PROVIDER` ∈ `disabled/openai/gemini/groq/ollama`; per-provider default model; `GEMINI_API_KEY`, `GROQ_API_KEY`; `AI_RESPONSE_FORMAT`; `AI_GEMINI_THINKING_BUDGET`. Existing timeout, retry, input/output and daily budgets apply unchanged. Production startup refuses a hosted provider without a key |
| Failure handling | Gemini 400 `API_KEY_INVALID` → `ai_credentials_rejected`; Gemini `…PerDay…` and Groq "per day" 429 → `ai_provider_quota_exhausted` (single attempt); Groq `json_validate_failed` → `ai_invalid_output`, 413 → `ai_input_limit`, 498 → retried outage; a `Retry-After` over 5 s is not waited for |
| Status and UI | `/ai/status` adds `providers` (configured/active flags only), `connection` (project-scoped last provider outcome) and `response_format`. The assistant header shows the provider, model, connection badge, and where excerpts are sent |
| Data boundaries | One active provider. No fallback after a failure. A provider or model switch fails queued questions with `ai_configuration_changed`, and nothing is sent. Only the active provider's key is sent |
| Grounding, SSE, cancellation, usage | Unchanged code paths. End-to-end tests run all four modes through the real `JSONProvider` with a mocked Gemini/Groq HTTP host, and compare every citation with the exact span that was sent |
| Live Gemini/Groq smoke | **Blocked**: no `GEMINI_API_KEY` or `GROQ_API_KEY` exists on this workstation. The smoke prints `ai_credentials_missing` and sends no request |
| Live OpenAI smoke (regression) | Real request on 2026-12-01: `ai_provider_quota_exhausted`, the same account state as Phase 10. The refactored adapter still classifies OpenAI's real error correctly |

PRISM verification on 2026-12-01 (Windows, local PostgreSQL 18, `devtrace_test`):

| Check | Observed result |
| --- | --- |
| Full backend suite (`pytest`, `TEST_DATABASE_URL` set) | **442 tests: 441 passed, 1 skipped** (opt-in benchmark), 0 failed, 198 s |
| New `test_ai_prism.py` | 53 tests: 49 adapter/config contract tests (mocked HTTP) and 4 PostgreSQL end-to-end tests (Gemini and Groq: four modes, citations, SSE, outsider/owner 404, status; failure-to-connection mapping; no rerouting after a provider switch) |
| Existing AI tests | `test_ai_provider.py` 29, `test_ai.py`, `test_ai_eval.py` pass unchanged, apart from test doubles accepting the new `schema` keyword |
| Ruff (`check app tests alembic`) | Passed |
| ESLint, `tsc -b`, design-token check | Passed |
| Vitest | 13 files, **108/108 passed** (7 new provider-status tests) |
| Production build | Passed. Main bundle 99.13 kB gzip; the AI workspace remains a lazy chunk |
| Playwright (desktop + mobile) | **27/27 passed**. No browser scenario renders the AI header, so the new header is covered by Vitest only |
| Live Gemini / Groq | **Blocked**: no credentials |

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
