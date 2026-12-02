# Phase 11 — SENTINEL verification

Native Windows verification on 2026-12-02 and 2026-12-03, based on `cd4a61cc7373b5d82ad8d034153159ccc01614eb` (PRISM, PR #48). On resumption GitHub main still matched this SHA and had zero open issues. Candidate versions remain frontend `0.2.0-rc.1` and backend `0.2.0rc1`. Release decision **BLOCKED**.

## Repository and CI

The checkout matched the GitHub main SHA. Baseline [CI 46658647744](https://github.com/tanveersingh0902/DevTrace/actions/runs/46658647744) and [CodeQL 46658647676](https://github.com/tanveersingh0902/DevTrace/actions/runs/46658647676) succeeded. These runs predate the changes below. The GitHub REST issues listing returned zero open issues and ten closed issues after excluding pull requests. The closed issues describe identity, RBAC, repository intake, graph and explorer milestones (#2, #9, #11, #13, #15, #17, #20, #22, #24, #27).

CI exercises a native Ubuntu PostgreSQL upgrade/check/downgrade cycle, pytest, Ruff, pip-audit, frontend lint, types, tokens, Vitest, a production build and fixture-backed Chrome tests. Real provider, real-backend browser and backup drills run separately. CodeQL covers Python, JavaScript/TypeScript and Actions. The historical [Phase 10 gates](PHASE_10_MILESTONES.md) still apply to production-host supervision, TLS renewal and release approval.

The verified path crosses the React Aurora workspace, FastAPI v1, PostgreSQL-backed jobs, the native worker and snapshot storage. PRISM selects a model per question. Verified source IDs resolve within the pinned run before claims are published. The fixes below reuse the same worker fence, quota reservation and authorization checks. Alembic head remains `20261205_0011`.

## Runs and fixes

| Check | Measured result |
| --- | --- |
| PostgreSQL migrations | Upgrade all 11 revisions, drift check, downgrade to base, re-upgrade and second drift check passed on an empty disposable database. PostgreSQL 18.6. |
| Backend regression | Initially 463 passed, 1 failed, 1 skipped. The test for a missing signing secret inherited a valid operator environment variable. With the benchmark enabled the pre-fix rerun had 464 passed and the same failure. The test now explicitly clears that variable. Post-fix full suite 465/465 including the opt-in 100-file PostgreSQL benchmark. Final full rerun after the accounting change also passed 465/465, 0 skipped, 18 warnings, 700.29 s. Focused accounting and production-configuration checks passed 6/6. |
| Identity, database and workers | Full pytest suite includes registration, password verification, refresh rotation/revocation, CSRF, role/outsider access, project isolation, concurrent claims, lease expiry and fencing, retry exhaustion, cancellation, snapshot hash tampering, sealed outputs and reconciliation. |
| Operator diagnostics | Schema at head, queue healthy and storage writable. Development-mode warning on the disposable stack. |
| Static checks | Ruff, ESLint, TypeScript, production build and generated tokens passed. Contrast 168/168 and design-system consistency 10/10 passed. The refreshed consistency report clears four stale missing-link findings. |
| Vitest | Initial unrestricted parallel run 111 passed, 1 failed waiting for “Structural analysis queued”. Isolated test passed (21 other tests filtered out). Full rerun with two workers 112/112 in 13 files. Final run with the rejected-usage display regression passed 113/113, 0 skipped. No product change attributed to the initial timeout. |
| Mocked Chrome | 27/27 across desktop and Pixel 7 profiles, retries off. Includes WCAG A/AA axe checks, both themes, navigation and keyboard shortcuts, responsive sheets, focus restoration, overflow and error states. |
| Real Chrome, AI disabled | 1/1 on each of two fresh stacks. Register and log in via UI, create project and ZIP import via API, complete structural analysis, generate graph and flow via UI, inspect Python relationships and routes, open disabled AI view. Axe passed at graph and assistant checkpoints. |
| December 2 Chrome reruns | Updated build passed 27/27 fixture tests (1.8 min) and 1/1 live Groq tests (37.8 s), including opening a citation, viewing verified evidence, reloading the conversation, retained model choice and axe. Disabled-mode regression also passed again during the API drill. |
| GitHub import | Native acquisition probe fetched octocat/Hello-World at `7fd1a60b01f91b314f59955a4e4d4e80d8edf11d`. A separate real worker imported sindresorhus/is-stream, completed analysis, graph and flow, then accepted creation of an AI conversation on that run. Hosted question tests used the synthetic ZIP fixture. |
| Backup and restore | Stopped the test services, dumped the database in custom format, copied snapshot storage, restored into a new database and rehashed. First drill verified 2 snapshots / 24 files. Expanded drill verified 3 / 37 including GitHub. Both reported zero failures. An initial orchestration name collision prevented the second dump from starting. Retried the drill against the same source data. |
| Database integrity | Independently restored the expanded dump again. Exact row counts matched across all 23 public tables (1,050 rows). Native `pg_amcheck --install-missing --database <restored-test-db>` passed on the disposable restore. |
| Dependency audits | Python audit found zero known vulnerabilities, skipping the local editable project. npm production audit found zero. Full npm audit initially found one high advisory, [GHSA-37g9-w4hg-h9qr](https://github.com/advisories/GHSA-37g9-w4hg-h9qr). Updated only the transitive development dependency `ws` from 8.22.1 to 8.23.1. Both npm audits then reported zero. |

The real Playwright configuration now disables trace capture, and assertions use method, path and status without copying auth or API response bodies into reports. The opt-in `ACCEPT_AI_MODEL` path exercises real citation selection, evidence display, reload persistence and model selection. Omitting it retains the disabled-provider check.

### December 3 mobile regression and route review

The 390 px repository list exceeded the viewport by 85 px. The implicit grid column sized itself to a repository row's content. A single bounded grid column allows the URL to truncate and keeps the trailing status visible. On the same phone the dependency, flow and AI headers overflowed by 2 px. The shared view navigation now wraps within the available width. A dedicated mobile Playwright case checks the repository rows and explorer controls after fonts load.

After rebuilding, all 28 mocked browser tests and all 113 unit tests passed. ESLint and TypeScript passed. The independent Chrome sweep visited 13 routes at 390 px light, 768 px dark, and 1440 px light and dark. All **52/52** reached the requested route, had zero document-width overflow and had zero automated axe violations under the selected WCAG rules. These are route-level accessibility and layout results. Button behavior is covered by the individual interaction tests. The first exploratory sweep reused browser state and redirected protected pages to login. Only results collected with a fresh browser context per route count.

During real-backend retesting Chrome signed in, but Node's separate Playwright API request context rejected the local TLS chain. With the workstation's public development CA supplied through `NODE_EXTRA_CA_CERTS`, the disabled-provider run passed 1/1. The live JSON-object run reached the assistant, then failed its citation assertion. The page displayed the evidence-validation error and withheld the answer. Certificate verification stayed enabled. Both npm audits and pip-audit were also repeated on December 3 and found zero known vulnerabilities in the audited distributions.

With the same local CA, model, fixture and final build, the explicit `AI_RESPONSE_FORMAT=json_schema` live browser run passed **1/1 in 36.4 s**. It opened a verified source citation, reloaded the persisted conversation, retained the selected model and passed the assistant axe check. This run used `$env:AI_RESPONSE_FORMAT='json_schema'; backend/.venv/Scripts/python .local/sentinel/run.py ui`.

## Live model results

Three rounds of one probe per available model with `AI_PROVIDERS=gemini,groq,openai`, JSON-object mode. Probes send only a fixed connectivity question. Counts below are provider-reported input/output tokens. On the second round Groq reported 127/29 and 127/25 for 120B and 20B respectively. Gemini rejected credentials and OpenAI reported quota exhaustion in both closing rounds.

| Model | Initial smoke | Final smoke |
| --- | --- | --- |
| Gemini 3.8 Flash | Unavailable twice | Credentials rejected |
| Gemini 3.5 Flash-Lite | PASS, 26/11 | Credentials rejected |
| Gemini 3.1 Pro preview | Quota exhausted | Credentials rejected |
| Groq GPT-OSS 120B | PASS, 127/26 | PASS, 127/29 |
| Groq GPT-OSS 20B | PASS, 127/29 | PASS, 127/30 |
| OpenAI gpt-4o-mini | Quota exhausted | Quota exhausted |

**Grounded runs.** API and worker shared provider configuration and a 14,000-byte input budget. Groq 20B explain returned seven verified citations, 4,660 input and 301 output tokens. All cited paths, line ranges and excerpts matched the test fixture. Six SSE claim events preceded the terminal event, which matched the stored message. Architecture and flow hit provider rate limits. Impact failed citation validation, then hit a rate limit on resubmission. All five attempts persisted. Thread, message and project AI status returned 404 to a second user outside the project. A separate running question was cancelled after 0.56 seconds and remained cancelled without publishing an answer.

**Switching and budgets.** In one conversation, four persisted messages retained the selected Gemini Lite, Groq 120B, Gemini Lite and Gemini Lite model IDs. The Gemini flow answer contained six verified citations (5,936/374 tokens). The other three answers failed validation. Four 31,000-token reservations exhausted a test user's 124,000-token limit. Remaining requests reached zero and the next submission returned HTTP 429 `ai_budget_exceeded`.

**Accounting defect.** A completion rejected during evidence validation lost its reported token counts before the worker recorded the failure. The worker now records those counts on the failed message and includes them in rolling usage. Rejected prose stays unpublished. The existing failure integration test now checks the persisted counts and totals and distinguishes provider errors without completion usage. The provider instructions also state the exact citation ID source and the required uncertainty count. Reservations and the validator retain their existing behavior.

After the fix, a live Groq 120B architecture request failed citation validation and retained 4,633 input and 660 output tokens. The assistant now displays reported usage for rejected completions too. In that same rerun all three Gemini Lite submissions returned `ai_credentials_rejected`. The four stored model selections, budget refusal and GitHub workflow were verified again. No key material or raw provider response was logged.

The first live Groq browser test failed when evidence validation withheld the answer. A subsequent run passed with the revised grounding instructions, including citation navigation, persisted model choice and axe. A successful attempt does not establish reliable output across questions.

**Paced retry.** With Groq 20B, `AI_RESPONSE_FORMAT=json_schema` and 65 seconds between questions, architecture completed on its first attempt with 13 validated citations (4,640/480 tokens). Impact completed on its first attempt with four validated citations (4,649/205 tokens). Across the runs, all four question modes produced an answer with checked source spans. Earlier rate limits and validation failures remain relevant to default JSON-object operation.

The 18 backend warnings cover deprecated Starlette TestClient/httpx and SQLAlchemy PostgreSQL DISTINCT ON APIs and an intentionally duplicated ZIP entry. The UI suite covers the public landing and auth forms, protected redirects, dashboard and empty projects, project overview/members/settings, repository intake and detail, dependency and execution-flow workspaces, inspector, AI and unknown-project errors. The mocked browser matrix checks 393 px and 1440 px landing states and mobile and desktop workspace controls.

## Commands

PowerShell on Windows. `python` below denotes the repository's `backend/.venv/Scripts/python.exe`. Set connection URLs through the environment. The local driver generated fresh loopback database names matching `sentinel_<uuid>_test`, random test signing material and a storage directory per run. It assigned both database URLs to a disposable database before tests or migrations. The pytest fixture created a random schema per database test. No credential values are included here.

Exact workstation driver invocations from the repository root follow. These ignored local harnesses and their artifacts stay on the workstation. The underlying commands below describe the portable operations. The extended HTTP driver used the public project, repository, job, analysis, graph, flow, conversation, message, SSE, cancel and status endpoints and the checked-in Python fixture.

```powershell
backend/.venv/Scripts/python .local/sentinel/run.py tests
$env:DEVTRACE_BENCHMARK='100'
backend/.venv/Scripts/python .local/sentinel/run.py tests
backend/.venv/Scripts/python .local/sentinel/run.py focus
backend/.venv/Scripts/python .local/sentinel/run.py acceptance
backend/.venv/Scripts/python .local/sentinel/run.py extra
backend/.venv/Scripts/python .local/sentinel/run.py ui
backend/.venv/Scripts/python .local/sentinel/run.py disabled
node .local/sentinel/routes.cjs
$env:AI_RESPONSE_FORMAT='json_schema'
$env:PRISM_PACE='65'
backend/.venv/Scripts/python .local/sentinel/run.py paced
backend/.venv/Scripts/python .local/sentinel/run.py restore
backend/.venv/Scripts/python .local/sentinel/integrity.py
```

```powershell
# Backend, from a clean working directory with backend on PYTHONPATH
python -m pytest <absolute-backend-tests-directory> -q -ra
$env:DEVTRACE_BENCHMARK='100'
python -m pytest <absolute-backend-tests-directory> -o addopts= -q -ra
python -m alembic -c <absolute-backend-alembic.ini> upgrade head
python -m alembic -c <absolute-backend-alembic.ini> check
python -m alembic -c <absolute-backend-alembic.ini> downgrade base
python -m alembic -c <absolute-backend-alembic.ini> upgrade head
python -m alembic -c <absolute-backend-alembic.ini> check
python -m app.diagnostics
python -m uvicorn app.main:app --host 127.0.0.1 --port 18220
python -m app.workers
pg_dump -Fc -f <test-dir>/backup.dump <source-test-db>
pg_restore --exit-on-error -d <fresh-restore-db> <test-dir>/backup.dump
# With DATABASE_URL and SNAPSHOT_STORAGE_ROOT pointed at the restored copies
python -m app.workers.reconcile --verify

# Repository root
python -m ruff check backend/app backend/tests backend/alembic
python -m pip_audit --skip-editable --progress-spinner off

# backend/
python -m app.acquisition.smoke
$env:AI_PROVIDERS='gemini,groq,openai'
python -m app.ai.smoke --all
python -m app.ai.smoke --model gemini:gemini-3.8-flash

# frontend/
npm.cmd audit --omit=dev --audit-level=low
npm.cmd audit --audit-level=high
npm.cmd update ws --depth=8 --ignore-scripts
npm.cmd run lint
npm.cmd run typecheck
npm.cmd run tokens:check
node ../design-system/scripts/validate-contrast.mjs
node ../design-system/scripts/check-consistency.mjs
npm.cmd run test -- --run
npm.cmd run test -- --run src/features/explorer/Explorer.test.tsx -t 'lists repository runs'
npm.cmd run test -- --run --maxWorkers=2
npm.cmd run build
npm.cmd run test:e2e -- --trace off
node node_modules/vite/bin/vite.js preview --port 14174 --strictPort
node node_modules/@playwright/test/cli.js test -c playwright.real.config.ts --trace off
```

For the real browser set `DEVTRACE_API_PROXY=http://127.0.0.1:18220`, `CORS_ORIGINS` and `ACCEPT_BASE_URL` to `https://localhost:14174`, and `ACCEPT_ZIP` to a ZIP containing the contents of `backend/tests/fixtures/python_project`. The preview used the existing local TLS certificate. For live UI also set `ACCEPT_AI_MODEL=groq:openai/gpt-oss-20b` and enable that model on both backend processes. Keep the signing secret and provider keys server-side.

The exact Windows TLS retry used `$env:NODE_EXTRA_CA_CERTS=Join-Path $env:LOCALAPPDATA 'mkcert/rootCA.pem'` before the `disabled` and `ui` driver commands.

## Open gates

| Release gate | Decision | Evidence |
| --- | --- | --- |
| Local regression, native PostgreSQL, recovery and dependency audits | PASS | 465 backend, 113 frontend, 28 mocked browser tests, migration round trip, restore checks and clean dependency audits |
| Intake and exploration | PASS | ZIP and public GitHub worker jobs reached graph and flow. Real-browser ZIP acceptance passed with AI disabled. |
| Tested responsive routes and automated accessibility checks | PASS | 52 route/viewport/theme cases, zero detected violations or horizontal overflow |
| Groq connectivity and grounded assistant controls | PASS for observed successes | Both models answered smoke probes. Verified citations, streaming, cancellation, persistence, selected models, usage and budget refusal were observed. |
| Default-mode grounded answer reliability | FAIL | Some real completions were rejected, including the December 3 browser run. |
| Gemini and OpenAI acceptance | BLOCKED | Current Gemini credential rejection and OpenAI quota exhaustion |
| Exhaustive control coverage, hosted candidate and production-host verification | BLOCKED | Remaining evidence listed below |

1. Resolve the Gemini credential rejection and OpenAI quota exhaustion. Repeat each affected probe and a grounded request against that exact model. Gemini Flash availability and Pro quota need rechecking after authentication succeeds.
2. Characterize how often default JSON-object requests fail grounding or hit rate limits on representative repositories. The paced strict-schema retry passed for architecture and impact. Preserve failed attempts and source validation when comparing modes.
3. Complete the manual control-by-control accessibility and responsive review. Automated checks cover named routes, controls and states. They do not establish exhaustive button, screen-reader or device coverage.
4. Verify the edited candidate in hosted CI and CodeQL when authorized. Clean Linux setup, service restart on boot and public TLS renewal remain production-host gates. Release approval remains with the owner.
