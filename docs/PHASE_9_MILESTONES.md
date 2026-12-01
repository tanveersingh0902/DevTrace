> Current status correction (2026-12-01): baseline `3812a78` passed hosted CI, CodeQL and Dependabot. This report preserves the original local verification record; use [Phase 10](PHASE_10_MILESTONES.md) for current blockers.

# Phase 9 — Project ATLAS: languages, operations, hardening and production readiness

Status: **9.1–9.9 implemented and verified locally. Not released.** Release blockers are listed in
the last section. Live AI acceptance (Phase 8) is still pending. Nothing was committed, pushed, merged,
tagged or published.
Date: 2026-11-30. Branch: `feature/atlas-production-hardening` (on top of `09d52f8`, Phase 8 merge).

## Summary

| Milestone | Result |
| --- | --- |
| 9.1 Languages | Extensible, version-pinned language profiles. **Python** structure, imports, dependency graph, static calls and FastAPI/Flask/Django route detection. JS/TS behaviour preserved byte-for-byte for existing analyzer versions. **Java and Go not added** (see matrix) |
| 9.2 Intelligence | Python module resolution with explicit confidence; bounded re-export following; `TYPE_CHECKING`/`.pyi` type-only imports; per-language resolution-quality and cross-language boundary metrics. Unresolved stays unresolved |
| 9.3 Performance | Quadratic graph construction fixed; batched/`COPY` publication; statement-level seal guards; Recharts removed. Benchmarks below |
| 9.4 Reliability | AI questions no longer starve behind analysis jobs; read-only `reconcile --verify` restore check; real backup/restore drill passed |
| 9.5 Observability | JSON logs with `request_id`/`job_id`/`worker_id`, route-template access logs, token-protected Prometheus `/metrics`, `python -m app.diagnostics` |
| 9.6 Security | Route-wide authentication/isolation sweep; production configuration refusal; dependency audits clean (0 known vulnerabilities after upgrades); SSRF, AI isolation and secret handling reviewed |
| 9.7 Deployment | `docs/DEPLOYMENT.md`: native Linux/Windows, HTTPS proxy, PostgreSQL roles, environment validation, backup/restore, upgrades |
| 9.8 CI/CD | CI adds Ruff, pip-audit, npm audit, ESLint, token check, full Alembic round trip, diagnostics, benchmark and a Playwright job; CodeQL and Dependabot added. **Not yet run on GitHub** |
| 9.9 Release readiness | Phase 8 and AURA follow-ups resolved or carried forward explicitly; documentation, changelog and this report updated |

## 9.1 Language adapters

### Design

`app/analysis/engine.py` maps each **analyzer version** to a language profile (extensions and ignore
rules). A run records its version, and retries reuse it, so an existing `structural-1` run still analyses
only JS/TS after Python was added. New runs use `structural-2`. Graph and flow versions follow the same
pattern: `depgraph-1` and `flow-1` remain accepted and reproduce their original output. The test
`test_flow_versions_are_identical_for_javascript` asserts byte-identical JS/TS flow output across versions.

| Concern | ECMAScript adapter (existing) | Python adapter (new) |
| --- | --- | --- |
| Structure | `engine.extract` | `analysis/python_adapter.py` |
| Module resolution | `resolver.resolve_specifier` | `resolver.resolve_python_module` / `resolve_python_import` (dispatched by source path) |
| Static calls and routes | `flows/engine.extract_file` | `flows/python_flow.py` |
| Grammar | tree-sitter-javascript/typescript | tree-sitter-python 0.25.0 (new runtime dependency) |

Adding a language means adding a grammar, an extractor and a resolver, then registering them in a new
profile version. Existing records, graph builder, API, UI and AI retrieval are language-neutral and
needed no changes (the frontend only gained Python syntax highlighting).

### Supported-language capability matrix

| Capability | JavaScript / TypeScript | Python | Java | Go |
| --- | --- | --- | --- | --- |
| Files | `.js .mjs .cjs .jsx .ts .mts .cts .tsx` | `.py .pyi` | — | — |
| Symbols | functions, classes, methods, interfaces, types, variables | functions, classes, methods, module/class attributes | — | — |
| Imports | ES modules, `require`, re-exports, type-only | `import`, `from … import`, aliases, relative, star; `TYPE_CHECKING` and `.pyi` imports are type-only | — | — |
| Resolution | relative probing, tsconfig/jsconfig aliases, Node built-ins, packages | relative, repository root, `src/` layout, inferred source roots, stdlib, third-party, submodule-vs-attribute | — | — |
| Dependency graph and metrics | yes | yes | — | — |
| Static calls | lexical bindings, imports, static class methods | LEGB scopes (class bodies excluded), imports and module attributes, `self`/`cls` methods (medium), constructors → `__init__` (medium), decorated targets (medium), re-export following | — | — |
| Framework entry points | Express `app.get/post/…` | FastAPI and Flask decorators (`get/post/…`, `route`, `api_route`, `websocket`, `methods=[…]`), Django `path`/`re_path`/`url`, `if __name__ == "__main__"` | — | — |
| Ignored directories | `.git node_modules dist build coverage` | plus `__pycache__ .venv venv .tox .nox .mypy_cache .pytest_cache site-packages .eggs` | — | — |

**Java and Go were not added.** Their grammars exist, but credible acceptance needs language-specific
resolution: Java packages and classpath with Maven/Gradle source sets, Go modules (`go.mod`) and
package-level identifiers. It also needs call semantics (overloads, interfaces, receivers) and route
conventions (Spring, `net/http`/Gin), each with its own fixtures. Those acceptance tests could not be completed
in this phase alongside 9.2–9.9, so by the phase rule they are deferred, not shipped partially.

### Python limitations (by design: never guessed)

Calls on instances of unknown type (`obj.method()`), `getattr`/`importlib`, monkey-patching, inheritance
and MRO, metaclasses, Django class-based `as_view()`, `include()` prefixes, FastAPI `include_router`
prefix composition, Flask `add_url_rule`, f-string or computed route paths, conditional definitions and
namespace packages without `__init__.py` are reported as `dynamic`, `unresolved` or `ambiguous`. Star
imports make every free name in that module unknown. Names bound more than once in a scope are ambiguous.

## 9.2 Relationship intelligence

* **Confidence:** Python resolution reports `high` for exact relative, repository-root or `src/` matches,
  `medium` for an inferred source root or a script-directory fallback, `low` + `ambiguous` with up to 10
  candidates when several roots provide a module, and `none` + `unresolved` with a reason otherwise.
  Third-party modules not in the repository are `external` with `medium` confidence (they could be
  vendored elsewhere). Stdlib modules are `external`/`high`/builtin.
* **Flow edges** carry adapter qualifications: `self.x()` dispatch, constructor → `__init__`, and
  decorator-wrapped targets resolve with `medium` confidence and an explanation; route handlers with one
  route decorator are `high`.
* **Re-export following (flow-2):** `from shop import checkout` resolves through `shop/__init__.py`'s
  `from .services import checkout`, up to 4 hops. Confidence is the minimum along the chain, and each hop is
  recorded in the evidence.
* **Resolution quality (depgraph-2):** `metrics.resolution_quality.by_language` counts resolution and
  confidence per source language with resolved and uncertain ratios. `cross_language_boundaries` lists
  resolved imports whose target is another language family (none are inferred: only actual resolved
  edges count).

## 9.3 Performance

All numbers come from this Windows laptop (Python 3.14.2, PostgreSQL 18 on loopback). Synthetic repositories are
deterministic (`app/bench.py`: half TypeScript, half Python, three imports and calls per module).

### Graph construction (root cause of large-repository timeouts)

`MultiDiGraph.number_of_edges()` is O(E) in NetworkX and was called for every inserted edge, making
graph builds O(E²). It is now a running counter (identical nodes and edges, verified against the original
module):

| Synthetic files | Edges | Before | After |
| --- | --- | --- | --- |
| 100 | 4,417 | 21.03 s | 0.18 s |
| 200 | 8,885 | 78.17 s | 0.53 s |

Extrapolated, a 2,000-file graph previously far exceeded the 300 s job timeout.

### In-process pipeline (`python -m app.bench`)

| Files | Graph edges | Structural | Resolve | Graph build | Metrics | Flow extract | Flow resolve | Total | Peak working set* |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 500 | 22,232 | 0.59 s | 0.15 s | 0.90 s | 0.26 s | 0.67 s | 0.11 s | 2.67 s | 138 MB |
| 2,000 | 88,994 | 2.58 s | 0.68 s | 4.23 s | 1.18 s | 2.45 s | 0.27 s | 11.39 s | 312 MB |
| 5,000 | 222,522 | 6.19 s | 1.90 s | 12.17 s | 3.15 s | 6.46 s | 0.68 s | 30.55 s | 654 MB |

\* Peak process working set, cumulative across the sizes run in one process.

Scaling is near-linear (165–190 files/s). The 5,000-file graph exceeds the default `GRAPH_MAX_EDGES`
(200,000), so production truncates and reports it. Limits were raised only for the benchmark.

### PostgreSQL: real worker jobs and API (2,000 files, `DEVTRACE_BENCHMARK=2000 pytest tests/test_benchmark.py`)

| Job | Baseline (start of 9.3) | Final |
| --- | --- | --- |
| Structural analysis | 143.6 s | **59.1 s** |
| Dependency graph (55,036 nodes / 88,994 edges) | 133.6 s | **24.4 s** |
| Execution flow | 38.8 s | **17.7 s** |

Changes, each measured:
1. **Structural inserts:** 20,491 rows had gone out as 13,256 statements, because records with different key sets
   split SQLAlchemy batches. Rows are now normalized, buffered across files and published with `COPY`.
2. **Seal guards** (migration `20261205_0011`): the per-row `FOR SHARE` + `EXISTS` INSERT triggers on six output
   tables became one statement-level `AFTER INSERT` guard over the transition table. Same guarantee, and
   still enforced for `COPY`. UPDATE/DELETE triggers are unchanged. The server-side insert of 20,491 entries
   now takes 1.6 s.
3. **Graph and flow publication:** ORM objects were replaced by `COPY` (`app/core/bulk.py`).

| Endpoint (median of 3, quiet run) | Final | Queries | Slowest SQL |
| --- | --- | --- | --- |
| run summary | 22.8 ms | 6 | 2.0 ms |
| files page (100) | 28.5 ms | 6 | 1.4 ms |
| symbols page (100) | 34.4 ms | 6 | 5.3 ms |
| graph projection (595 kB) | 89.0 ms | 7 | 8.8 ms |
| graph nodes page / edges page (100) | 43.4 / 45.4 ms | 7 | ≤ 10.2 ms |
| graph search | 109.5 ms | 7 | 52.5 ms |
| neighbourhood (depth 2) | 126.2 ms | 22 | 9.0 ms |
| circular dependencies | 40.6 ms | 5 | 4.6 ms |
| flow summary / default projection | 33.6 / 128.1 ms | 6 / 9 | ≤ 17.0 ms |
| deep keyset pagination (20 pages) | 61.8 ms per page | — | — |

No endpoint needed new indexes: keyset pages cost the same at depth, and no statement exceeded 53 ms.
The remaining structural time is per-file parser IPC and SHA-256 verification in the supervised child
process. It was not optimized further.

### Frontend bundles (gzip)

| Chunk | Before | After |
| --- | --- | --- |
| Analytics (Recharts) | 118.1 kB | **2.6 kB** (dependency-free HTML bars with hover tooltips, legend and table view; resolves AURA F3) |
| Explorer | 129.5 kB | 123.3 kB |
| Main `index` | 100.7 kB | 99.1 kB |
| Python grammar | — | 9.1 kB, lazy (only on the first Python snippet) |

## 9.4 Reliability

* **AI fairness:** after each analysis job the worker gives one waiting AI question a turn. Previously AI
  ran only when the analysis queue was empty, so a busy queue let questions expire at 15 minutes. AI-loop
  database errors are now contained. Test: `test_ai_questions_are_not_starved_by_analysis_jobs`.
* **Publication ordering:** graph and flow publication now flush the finalizer's `SUCCEEDED` job state before
  sealing. An ORM batch flush had previously guaranteed this implicitly.
* **Restore verification:** `python -m app.workers.reconcile --verify` re-hashes every committed snapshot
  against its manifest digest and exits 1 on any mismatch. It is read-only and mutually exclusive with `--apply`.
* **Backup/restore drill** (real data from the browser acceptance run; documented procedure):

  | Step | Result |
  | --- | --- |
  | `pg_dump -Fc` + storage copy | 0.9 s, 125,295-byte dump |
  | `pg_restore` into a fresh database | 2.8 s |
  | `alembic upgrade head`, `app.diagnostics` | at head; exit 0 |
  | `reconcile --verify` | 3 snapshots, 36 files re-hashed, 0 failures |
  | Row counts (snapshots, entries, graph edges, flow edges, audit events) | `3,159,198,52,74` source = restored |
  | Tamper one restored file, verify again | exit 1 (fails closed) |

* Existing lease fencing, `skip_locked` claims, lease-expiry recovery with bounded attempts, idempotency
  keys, cancellation at publication and storage reconciliation were reviewed and kept. A worker's heartbeat
  waits on the job row while its own publication transaction holds it. That is harmless, because recovery uses
  `skip_locked`.

## 9.5 Observability

* JSON logs: `request_id` (also echoed as `X-Request-ID`), plus `job_id` and `worker_id` inside worker
  jobs. Structured extras are whitelisted (`event, method, route, status, duration_ms, kind, outcome,
  attempt, code, job_id`), so nothing else is ever serialized.
* Access log per request: method, **route template**, status and duration. Raw paths (repository file names),
  query strings, bodies and tokens are never logged (tested). On the live acceptance stack, the API and worker
  logs contained no passwords, access tokens or bearer headers.
* `GET /metrics` (Prometheus text): disabled with a 404 unless `METRICS_TOKEN` is set, constant-time bearer
  check, `no-store`. It exposes HTTP counters and latency histograms per route template (bounded to 2,000 series),
  jobs by kind and status, the oldest claimable job age, expired leases, AI messages by status and snapshots.
* `python -m app.diagnostics`: configuration (field names only), storage, database, migration head, queue
  and AI provider, as JSON. It exits 1 on failure.

## 9.6 Security audit

| Area | Finding | Action |
| --- | --- | --- |
| Authentication/authorization | Every OpenAPI operation (60+) is swept: anonymous callers and non-members never get 2xx or 5xx | `test_security_sweep.py` (found and allowlisted the intentional public `GET /api/v1` metadata route) |
| Configuration | Insecure production settings could start | `APP_ENV=production` refuses missing JWT secret, non-HTTPS origins, dev DB credentials, DEBUG logging, OpenAI without key |
| Uploads/archives | Existing bounded ZIP limits, path/depth/expansion checks, manifest hashing | Unchanged; covered by existing tests |
| SSRF | Host allowlist, DNS screening to global IPv4, IP pinning with SNI, no redirects/proxies/userinfo/query | Reviewed, unchanged. Ollama is loopback-only on a configured port |
| Immutability | Completed snapshot rows cannot be updated (an SQL `UPDATE` is refused by trigger; asserted in `test_restore_verification_detects_tampering`) | Statement guards keep sealed-output protection |
| Rate limits | Login and registration limits; AI per-minute, concurrency and rolling budgets | Unchanged |
| AI isolation / prompt injection | Phase 8 evaluations (21 cases, hostile repository) pass | Unchanged |
| Secrets | `SecretStr` settings; logs and metrics exclude tokens | Tested |
| Python dependencies | `pip-audit`: dev-only pytest 8.4.2 had PYSEC-2026-1845 | Upgraded to pytest ≥ 9.0.3 (9.2.0). Now **no known vulnerabilities** |
| npm dependencies | Production: 0. Dev: 6 (2 critical, 1 high) in Vite 5 dev server and Vitest 2 | Upgraded Vite 5 → 8, Vitest 2 → 5, plugin-react 4 → 6. Now **0 vulnerabilities** |

## 9.7 Deployment

See [DEPLOYMENT.md](DEPLOYMENT.md). On this machine the verified parts are the `vite preview` HTTPS
static build proxying `/api` to uvicorn, a real worker, PostgreSQL, diagnostics and backup/restore.
Caddy, systemd units and Windows service wrappers are reference configurations that were **not executed**.

## 9.8 CI/CD

`.github/workflows/ci.yml` runs these jobs:
* **Backend:** Ruff, pip-audit, an Alembic upgrade → check → downgrade base → upgrade → check, diagnostics, the PostgreSQL test suite including language fixtures, and the informational benchmark.
* **Frontend** (Node 22): npm audit (production at any level, all deps at high), ESLint, `tsc`, the token check, Vitest and the build.
* **Browser:** Playwright desktop/mobile against the fixture API using the built artifact.

`codeql.yml` covers Python, JavaScript/TypeScript and Actions (fixtures excluded). `dependabot.yml` covers pip, npm and Actions weekly.
**None of these have run on GitHub yet.** Action major versions (`checkout@v6`, `codeql-action@v4`,
`upload/download-artifact@v4`) must be confirmed by the first hosted run.

## 9.9 Release readiness

* Phase 8: implementation complete. Live provider acceptance attempted again on 2026-11-30: OpenAI
  `ai_provider_rate_limited` (HTTP 429). Ollama has no service on `127.0.0.1:11434` and is not installed.
  Still **pending**.
* AURA follow-ups ([AURA_3_9.md §8](ui-ux/AURA_3_9.md)): B1 (AI) done in Phase 8; B2 (PostgreSQL suite)
  and F1 (CI lint + Playwright) done; F2 (production serving) documented; F3 (Recharts budget) done.
  **F4** (mobile bottom sheets, persisted inspector tabs) remains a follow-up. Lighthouse was not re-run.
* Screenshots in `docs/screenshots` were not regenerated: Phase 9 changes no visible layout except
  Analytics, and those charts use the same tokens and table toggle.

## Verification (final runs, 2026-11-30)

Windows 11, Python 3.14.2, PostgreSQL 18 (disposable cluster on `127.0.0.1:55432`), Node 24 locally (CI pins 22).

| Check | Observed result |
| --- | --- |
| Backend suite, PostgreSQL (`pytest backend/tests -ra`, pytest 9.2.0) | **377 passed, 1 skipped** (the opt-in PostgreSQL benchmark), 3 min 12 s. Includes 20 language tests (Python records, 14 resolution cases, calls/routes, JS flow-version identity, worker pipeline), the 21-case grounding evaluation, the security sweep, reliability, observability and Alembic round trips |
| Ruff (`app tests alembic`) | All checks passed |
| `pip-audit --skip-editable` | No known vulnerabilities |
| Alembic, fresh database: upgrade head → check → downgrade base → upgrade head → check | All exit 0; head `20261205_0011` |
| ESLint / `tsc -b` + Vite 8 build / design-token check | Passed / passed / up to date |
| Vitest 5 | **101 passed**, three consecutive full runs |
| `npm audit` (all dependencies) | 0 vulnerabilities |
| Playwright, fixture API (desktop + mobile) | **23 passed** (3.1 min) |
| Real-backend browser acceptance (`playwright.real.config.ts`) | **1 passed** (1.6 min) |
| In-process and PostgreSQL benchmarks | Results in 9.3 |
| Backup/restore drill | Passed (9.4) |
| `git diff --check` | Clean |
| Live OpenAI smoke | **Pending**: `ai_provider_rate_limited` (HTTP 429) |
| Live Ollama smoke | **Pending**: no service on port 11434; not installed |

Defects found and fixed during verification (not counted as passes):
* The flow and graph seal needed an explicit flush after the bulk-insert change.
* Access logs showed `unmatched` because of FastAPI 0.163 include prefixes.
* `/metrics` used the global engine instead of the request session.
* A shadowed variable broke the profiling harness.
* A Recharts selector remained in an e2e test.
* A command-palette e2e race needed a wait on the closing animation.

Under parallel load, Vitest 5 exceeded Testing Library's 3 s async timeout (now 8 s, with a comment).
The acceptance stack hit the registration rate limit (5/hour) after several runs, so the acceptance
environment sets `REGISTRATION_RATE_LIMIT=100`. Production defaults are unchanged.
Machine load from other applications varied during the session. Playwright took 1.7–4.3 minutes for the same suite.

### Real-backend browser acceptance

```powershell
# Disposable cluster from DEVELOPMENT_STATUS.md, database devtrace_e2e migrated to head, then:
$env:DATABASE_URL='postgresql+psycopg://…/devtrace_e2e'; $env:CORS_ORIGINS='https://localhost:4174'
$env:JWT_SIGNING_SECRET='<random>'; $env:DEVTRACE_API_PROXY='http://127.0.0.1:8010'
$env:REGISTRATION_RATE_LIMIT='100'   # acceptance only: each run registers a new account
python -m uvicorn app.main:app --port 8010     # backend\
python -m app.workers                            # backend\
node node_modules\vite\bin\vite.js preview --port 4174   # frontend\ (HTTPS via the local mkcert files)
$env:ACCEPT_BASE_URL='https://localhost:4174'; $env:ACCEPT_ZIP='<zip of backend/tests/fixtures/python_project>'
npx playwright test -c playwright.real.config.ts
```

The run covers these steps:
1. Register and sign in through the UI.
2. Create a project, a ZIP repository and an upload through the real API.
3. The real worker imports the snapshot and runs a `structural-2` analysis.
4. The UI generates the graph: `depgraph-2` with Python resolution quality, a resolved `__init__ → services`
   import on the canvas, and no axe WCAG 2 A/AA violations.
5. The UI generates the flow: all four FastAPI/Flask/Django routes appear as entry points.
6. The AI view shows the provider-unavailable state with asking disabled, again with no axe violations.

## Release blockers

1. **Live AI provider acceptance** (Phase 8): OpenAI capacity (HTTP 429) or a local Ollama model, then
   `python -m app.ai.smoke` and one question per mode in the browser.
2. **Hosted CI, CodeQL and Dependabot have never run.** The first GitHub run must pass, and any CodeQL findings must be triaged.
3. **Production host verification:** the reverse proxy, TLS certificate, CSP headers, service supervision and
   least-privilege database roles in `DEPLOYMENT.md` have not been exercised on a production-like host.
4. **Owner review and manual acceptance** of Phase 9 on this branch (including the toolchain major upgrades).

Non-blocking follow-ups: Java and Go adapters; Python instance-type inference and framework prefix
composition; structural-job parser IPC cost; HTTP metrics aggregation across multiple API processes;
AURA F4; a Lighthouse re-run on quiet hardware.
