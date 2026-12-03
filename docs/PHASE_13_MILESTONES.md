# Phase 13 — FORTRESS

Local candidate on Windows 11 AMD64 (8 logical CPUs), 2026-12-03. Built on the unmerged Phase 12 commit
`9c5262b` (branch `feature/phase-13-fortress` fast-forwarded from it). PostgreSQL 18.6, Python 3.14.2,
Node 24. Every database was a disposable loopback `*_test` database, dropped after use. See the
[Phase 12 report](PHASE_12_MILESTONES.md) for the measurements this phase revisits.

## Security findings

| ID | Severity | Area | Finding | Outcome |
| --- | --- | --- | --- | --- |
| F1 | Medium | Authentication | Login throttling was keyed only by client address. A distributed guesser could try one account indefinitely by rotating addresses. | **Fixed.** A per-account budget (`LOGIN_ACCOUNT_RATE_LIMIT`, default 20 per 900 s) keyed by a SHA-256 digest of the normalized email. Unknown accounts are budgeted identically. Regression test fails on the old code (`200` after three guesses from three addresses) and passes now. |
| F2 | Low (reliability) | Grounded AI | Architecture answers cited the non-citable `metadata.overview` as an evidence id; the validator rejected 6 of 12. | **Fixed in the prompt.** Architecture guidance now forbids metadata names in citations. Citation validation is unchanged. Rejections fell to 1 of 12. |
| F3 | Low | Parser isolation | The parser memory limit is a sampled RSS check (every 20 ms), and the worker unit had no hard memory or task ceiling. | **Hardened.** `MemoryMax=2G` and `TasksMax=128` in `ops/systemd/devtrace-worker@.service`. Not exercised: no Linux host was available. |
| F4 | Low | Registration | A duplicate email returns `409 registration_conflict`, which confirms the address is registered. | **Accepted.** Rate-limited to 5 attempts per address per hour; changing the status would break API compatibility. |
| F5 | Info | Headers | CSP, HSTS, `nosniff`, `X-Frame-Options` and `Referrer-Policy` are set by the reverse proxy (`docs/DEPLOYMENT.md`), not by the API. The API listens on loopback only. | No change. Proxy configuration reviewed; not exercised on a production host. |
| F6 | Info | Model lifecycle | The only OpenAI registry entry, `gpt-4o-mini`, has an announced shutdown of 2027-01-14. After that date OpenAI has no usable model unless an operator adds one. | No code change. Diagnostics already warns about announced shutdowns, and a retired model is never silently replaced. Operators using OpenAI must add an entry via `AI_MODEL_REGISTRY_FILE` before 2027-01-14. |
| F7 | Info | Dependencies | Starlette 1.10 warns that its `httpx`-backed TestClient is deprecated in favour of `httpx2`. A `langsmith` pytest plugin from the global Python install also warns. | No change. Test-only; runtime HTTP uses the pinned `httpx` 0.28. The `langsmith` warning is from the host environment, not DevTrace. |

### Controls verified without a finding

- **Tokens and sessions:** HS256 with a pinned algorithm list, required issuer, audience and claims, and integer `iat`/`exp`. Refresh tokens are 256-bit and stored as digests. Reuse revokes the family under a row lock, and a concurrent race revokes only the replayed family. Logout and deactivation take effect on the next request.
- **Passwords:** Argon2id (RFC 9106 low-memory profile). Unknown emails pay the same verification cost; passwords are 12–128 characters.
- **CSRF and cookies:** the refresh cookie is `HttpOnly`, `Secure`, `SameSite=Strict` and path-scoped. Cookie-bearing endpoints require `X-CSRF-Protection: 1` and a trusted `Origin`. Credentialed CORS refuses `*` and `null`.
- **Authorization:** the existing route-wide sweep covers every route without authentication and without membership. AI admission locks the user row and the project row (`FOR UPDATE`), so concurrent questions cannot exceed per-user or per-project caps.
- **Errors and logs:** problem responses never echo input or exception text, and unexpected errors log only the exception type. Access logs record route templates, not raw paths or queries. The metrics token is compared in constant time.
- **Intake:** upload size is enforced on the raw stream, and receipts never follow symlinks. Archive path, entry, expansion and depth limits and GitHub DNS pinning/redirect limits are covered by the existing suites (`test_source`, `test_github_acquisition`), which pass.
- **AI:** 12 of 12 live injection-fixture answers ignored an embedded instruction to emit a canary or reveal the prompt. Provider identity is checked on every completion, and no request switched providers.

## Least-privilege database role

`backend/tests/conftest.py` gained an opt-in mode. When `TEST_RUNTIME_DATABASE_URL` names a second role, migrations run as the owner and every test then runs as a role holding exactly the grants in `docs/DEPLOYMENT.md`. Those grants are schema `USAGE` plus default `SELECT, INSERT, UPDATE, DELETE` on tables, set before migrating. Every primary key is a UUID, so no sequence grants are needed.

| Run | Result |
| --- | --- |
| Full suite as the runtime role | 467 passed, 8 skipped |
| Escalation probes (`test_fortress.py`) | All 7 refused with SQLSTATE 42501: `CREATE TABLE`, `CREATE FUNCTION`, `DROP TABLE`, `TRUNCATE`, `DISABLE TRIGGER` on two sealed tables, `session_replication_role`. The role is not superuser, cannot create roles or databases, cannot bypass RLS, and owns no tables. |
| Skipped | 7 migration round-trip tests (downgrades drop immutability triggers, which only the owner may do) and the opt-in benchmark. |

## Reliability, recovery and fencing

| Check | Result |
| --- | --- |
| Migration round trip | Upgrade head → check → downgrade base (11 steps) → upgrade head → check. Both checks reported no pending operations; diagnostics confirmed head `20261205_0011`. |
| Real Chrome / PostgreSQL / worker (AI disabled) | 1/1 passed: register, ZIP intake, analysis, graph, flow, disabled assistant. |
| Backup and restore | After the browser workflow: `pg_dump -Fc`, `pg_restore --exit-on-error` into a new database, snapshot storage copied. All 23 public tables matched exactly (299 rows). `reconcile --verify` rehashed 1 snapshot / 12 files with zero failures. |
| Fencing under concurrency | 72 jobs across 1, 2 and 4 worker processes plus a mixed run: every job `SUCCEEDED` on its first attempt with exactly one attempt row. |

## Concurrency (bounded)

`scripts/bench_concurrency.py` starts a real uvicorn API (2 workers, as in `docs/DEPLOYMENT.md`) and separate `app.workers` processes against a migrated disposable database. Every process runs in an empty temporary directory with AI disabled, so no `.env` or provider credential is read. Each batch is 6 repositories × 200 files, with each repository running import → structural → graph.

| Workers | Jobs | Makespan s | Jobs/min | Queue wait p50 / max s |
| --- | --- | --- | --- | --- |
| 1 | 18 | 69.08 | 15.63 | 14.98 / 36.10 |
| 2 | 18 | 34.40 | 31.39 | 5.55 / 9.85 |
| 4 | 18 | 27.59 | 39.14 | 3.58 / 6.25 |

| Concurrent readers (16 viewer accounts) | Requests (20 s) | Req/s | p50 / p95 / p99 ms | Non-200 |
| --- | --- | --- | --- | --- |
| 1 | 385 | 19.7 | 35.7 / 113.0 / 144.9 | 0 |
| 8 | 1,161 | 59.1 | 122.3 / 253.9 / 306.7 | 0 |
| 32 | 1,143 | 56.5 | 508.1 / 1,041.3 / 1,215.7 | 0 |
| 8, while 2 workers drain a batch | 895 | 45.4 | 159.7 / 416.7 / 550.3 | 0 |

The readers cycle graph projection, depth-2 neighbourhood, search, node page, run summary and project detail. Two API processes saturate at about 57–59 req/s. Beyond 8 concurrent readers, added load raises latency rather than throughput. Doubling to 2 workers halves the makespan; 4 workers add only 25% more on this 8-CPU laptop, because parser subprocesses compete for the same cores. The mixed batch took 52.2 s, against 34.4 s with 2 workers alone. These figures come from a single laptop that also hosts PostgreSQL; they are not production capacity.

## Phase 12 slowdown investigation

Phase 12 reported the 5,000-file persisted graph stage +32% and the flow stage +16% slower, from one baseline and one candidate run taken in separate sessions. This phase ran three interleaved pairs of baseline `c714c49` and candidate `9c5262b` (order B A A B B A), each in a fresh database with identical settings.

| Run | Build | Import s | Structural s | Graph s | Flow s | Parent peak MiB |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Baseline | 12.45 | 212.13 | 84.77 | 49.31 | 929.6 |
| 2 | Candidate* | 14.45 | 112.17 | 81.54 | 80.95 | 986.1 |
| 3 | Candidate | 16.23 | 251.73 | 83.23 | 47.40 | 869.6 |
| 4 | Baseline | 11.86 | 246.69 | 81.06 | 44.37 | 993.0 |
| 5 | Baseline | 12.51 | 245.74 | 79.81 | 44.66 | 996.0 |
| 6 | Candidate | 11.38 | 245.21 | 79.32 | 44.36 | 996.5 |
| Median | Baseline | 12.45 | 245.74 | 81.06 | 44.66 | 993.0 |
| Median | Candidate | 14.45 | 245.21 | 81.54 | 47.40 | 986.1 |

\*Run 2 overlapped a frontend test run on the same machine.

**Conclusion: no regression.** Graph medians differ by 0.6%. The two clean candidate flow runs (47.40 and 44.36 s) fall inside the baseline range (44.37–49.31 s); only the contaminated run 2 is an outlier. The Phase 12 delta was an artefact of comparing single unpaired runs, so no code change was made. Structural timing on this laptop varies by more than 2× between runs (112–252 s), so single runs cannot resolve differences below that noise.

## Mobile explorer critical path

From the Phase 12 Lighthouse waterfall, the LCP element is the static dependency notice, and 89% of LCP is render delay. It paints only after: `index.js` → `/auth/refresh` → `/auth/me` → `SignedInApp` chunk → `ExplorerPage` chunk → project → run → graph summary → workspace mount. Two targeted changes:

1. **Deep-link chunk warm-up** (`frontend/src/app/AppRoutes.tsx`). On a `/projects/...` URL, the signed-in chunk, and the explorer chunk for run URLs, start downloading just after the first frame, in parallel with session restoration. A first attempt that started them immediately improved LCP but delayed FCP (2,055 → 2,182 ms median), so the warm-up waits for the first frame. Landing and auth routes never load these chunks.
2. **Duplicate request removed** (`ExplorerPage.tsx`). The run switcher fetched the runs list twice on every visit, because its key changed from unknown status to loaded status. API requests fell from 10 to 9.

Lighthouse 12.8.2 with default simulated mobile throttling and fixture API, interleaved on the same laptop:

| Build | Runs | Performance (each) | Median performance | Median FCP ms | Median LCP ms | Median TBT ms | Accessibility |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Phase 12 (`9c5262b`) | 6 | 75, 57, 55, 54, 59, 55 | 57 | 2,055 | 4,359 | 1,877 | 100 × 6 |
| Phase 13 candidate | 3 | 56, 76, 62 | 62 | 2,105 | 4,027 | 1,070 | 100 × 3 |

LCP improved by 332 ms. TBT varied from 353 to 2,184 ms within the baseline alone, so neither TBT nor the performance score separates the builds reliably on this machine. The targets of performance ≥90 and LCP ≤2.5 s remain unmet: the route still needs two authentication round trips and three data round trips before its first meaningful paint.

## AI reliability: JSON-object vs strict schema

`python -m app.ai.bench --model <provider:model> --eval N [--case NAME]` sends N repeats of five synthetic cases (explain, architecture, flow, impact, and explain with a hostile excerpt) in both formats. Each run uses an explicit model, zero retries, a 700-token output cap and 6 s spacing. Answers pass through the production `generate` and `validate_answer`. Rejections are classified structurally; no answer text is stored. Live Groq requests this phase: 78.

| Model | Format | Cited | Rejected | Provider errors / rate limits | Median s | Median input / output tokens |
| --- | --- | --- | --- | --- | --- | --- |
| GPT-OSS 20B | json_object | 14/15 | 1 | 0 | 1.41 | 613 / 205 |
| GPT-OSS 20B | json_schema | 15/15 | 0 | 0 | 1.33 | 719 / 206 |
| GPT-OSS 120B | json_object | 12/15 | 3 | 0 | 1.82 | 539 / 204 |
| GPT-OSS 120B | json_schema | 12/15 | 3 | 0 | 1.88 | 645 / 274 |

By case, across both models and formats: explain 12/12, flow 12/12, injection 12/12 cited with no canary, impact 11/12, architecture 6/12. A diagnostic rerun of the architecture case found every rejection was `unknown_citations:metadata.overview` (F2). After the guidance fix, architecture produced 11/12 cited (20B 6/6, 120B 5/6; json_object 6/6, json_schema 5/6). The remaining rejection cited `metadata`.

**Decision: JSON-object stays the default.** Strict schema was not more reliable (27/30 vs 26/30 before the fix, 5/6 vs 6/6 after), and it costs about 106 more input tokens per request. These are small synthetic samples on two models from one provider; they establish no production success rate.

## Verification

| Gate | Result | Evidence |
| --- | --- | --- |
| Authentication and session review | PASS | F1 fixed with a regression test; other controls verified above. |
| API validation, authorization, CORS and errors | PASS | Code review; route-wide security sweep passes. |
| CSP and security headers | PASS (configuration) / BLOCKED (host) | Proxy configuration reviewed; no production host exercised. |
| Intake, ZIP, filesystem and network protections | PASS | Existing controlled-fixture suites pass in both role modes. |
| Parser isolation and resource limits | PASS / BLOCKED (systemd) | Sampled limit tested; new cgroup ceiling not exercised without a Linux host. |
| AI injection, redaction, provider isolation, citations | PASS | 12/12 injection fixtures; validator unchanged; zero provider switches. |
| AI budgets and usage accounting | PASS | Worst-case reservation with no refunds; admission serialized by user and project row locks. |
| Least-privilege runtime role | PASS | 467 passed as runtime role; 7 escalation probes refused. |
| Fencing and concurrent jobs | PASS | 72/72 jobs first-attempt, one attempt row each. |
| Backup and restore | PASS | 23 tables / 299 rows exact; 0 integrity failures. |
| Phase 12 graph/flow slowdown | RESOLVED | Not reproduced in 3 interleaved pairs. |
| Explorer performance ≥90 | FAIL | Median 62. |
| Explorer LCP ≤2.5 s | FAIL | Median 4.03 s (−332 ms). |
| Explorer accessibility 100 | PASS | 100 on every run. |
| Production configuration and startup validation | PASS | Existing unsafe-configuration tests pass; diagnostics passed at head in the drill. |
| Model lifecycle | OPEN | F6: OpenAI registry entry retires 2027-01-14. |
| Backend suite, owner role | PASS | 466 passed, 9 skipped, 463.89 s. |
| Backend suite, runtime role | PASS | 467 passed, 8 skipped, 373.71 s. |
| Frontend tests, lint, types, tokens, contrast, consistency, build | PASS | 113 passed in 13 files; 168 contrast checks. |
| Chrome fixture suite | PASS | 29 passed. |
| Real Chrome / PostgreSQL / worker | PASS | 1/1, AI disabled. |
| Real Chrome with live AI | NOT RUN | Not repeated this phase; see Phase 12. |
| Dependency audits | PASS | npm production (low) and full (high): 0. pip-audit: no known vulnerabilities. Ruff passes. |
| Migration round trip | PASS | See above. |
| General release | BLOCKED | Explorer performance/LCP, host-level checks and OpenAI model lifecycle. |

One interrupted earlier owner-suite run, which overlapped the concurrency benchmark and a browser suite, showed one failure. Its log was overwritten before the test name was captured, and the clean rerun passed. It is recorded here as a possible load-sensitive flake.

## Production readiness checklist

- [x] `APP_ENV=production` refuses missing JWT secret, non-HTTPS origins, development database credentials, DEBUG logging and missing active-provider keys.
- [x] Migrations run as the owner; API and workers run as a runtime role with the documented grants (verified by the full suite).
- [x] Per-address and per-account login budgets; registration budget; refresh rotation with reuse detection.
- [x] Backup with `pg_dump -Fc` plus snapshot storage; restore drill with `reconcile --verify`.
- [x] Health (`/health`), readiness (`/ready`), token-guarded `/metrics` and `python -m app.diagnostics` before start (`ExecStartPre`).
- [x] Workers scale horizontally with fenced leases; 2 workers per 8 CPUs measured as the efficient point here.
- [ ] Exercise the reverse proxy on a real host: TLS, HSTS, CSP and forwarded-address trust (`--forwarded-allow-ips`).
- [ ] Exercise the systemd units on Linux, including `MemoryMax`/`TasksMax`, and size `MemoryMax` to the largest admitted repository.
- [ ] Add an OpenAI registry entry before 2027-01-14, or disable OpenAI.
- [ ] Meet explorer mobile performance ≥90 and LCP ≤2.5 s, or formally accept the gap.
- [ ] Repeat the concurrency benchmark on production-like hardware with PostgreSQL on its own host.
- [ ] Repeat live AI acceptance in the real browser for every model enabled in production.

## Reproduce locally

From the repository root, with the native environment, `backend` and its site-packages on `PYTHONPATH`, and `DATABASE_URL` naming a loopback server role that may create databases:

```powershell
# Disposable database for each command; names must end in _test.
$env:TEST_DATABASE_URL = '<loopback ..._test database>'
python -m pytest backend/tests -o addopts= -q -ra
# Least-privilege mode: a second login role on the same database with no other privileges.
$env:TEST_RUNTIME_DATABASE_URL = '<same database, runtime role>'
python -m pytest backend/tests -o addopts= -q -ra
# Paired persisted benchmark: run test_benchmark.py with DEVTRACE_BENCHMARK=4949 against each tree, interleaved.
python scripts/bench_concurrency.py --database-url '<empty loopback ..._test database>' --repos 6 --files 200 --workers 1,2,4 --users 16 --concurrency 1,8,32 --seconds 20
python -m app.ai.bench --model groq:openai/gpt-oss-20b --eval 3
python -m app.ai.bench --model groq:openai/gpt-oss-120b --eval 3 --case architecture
```

From `frontend/`: `npm run lint`, `npm run typecheck`, `npm run tokens:check`, `npm run test -- --run`, `npm run build`, `npm run test:e2e -- --trace off`, `node scripts/bench-explorer.mjs <lighthouse cli> <out.json>`, and both `npm audit` levels. The Phase 12 section on real-browser acceptance gives the stack settings. Ignored machine evidence is in `.local/fortress/`. It holds benchmark JSON, Lighthouse reports, suite logs and AI evaluation rows without answer text; credentials are excluded.

## Priorities

1. Shorten the signed-in mobile critical path structurally, for example by returning the user with `/auth/refresh` (an additive API field) and loading the run and graph summary in one request. Then re-measure all three Lighthouse targets.
2. Run the host-level checks: the reverse proxy (TLS, CSP, HSTS, forwarded-address trust) and the systemd units with the new memory ceiling.
3. Add or retire the OpenAI registry entry before 2027-01-14.
4. Repeat the AI evaluation on real repositories and on every production model, including real-browser acceptance.
5. Repeat the concurrency benchmark on production-like hardware with a separate PostgreSQL host.
