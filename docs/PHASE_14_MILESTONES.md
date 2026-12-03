# Phase 14 — ORBIT

Local candidate on Windows 11 AMD64 (8 logical CPUs), 2026-12-03. Built on `3249965` (Phase 13, merged as #51),
branch `feature/phase-14-orbit`. PostgreSQL 18.6, Python 3.14.2, Node 24. Every database was a disposable loopback
`*_test` database, dropped after use. Nothing was deployed, exposed publicly, merged, tagged or released.

**Environment limits.** This machine has no Linux: WSL is installed, but its service is disabled and enabling it
needs administrator rights. There is also no domain, public host or Caddy. Every host-level item is therefore
**BLOCKED**, not simulated. The operations procedures are written in [OPERATIONS.md](OPERATIONS.md) and are marked
there as unexecuted.

## PASS / FAIL / BLOCKED matrix

| # | Item | Result | Evidence |
| --- | --- | --- | --- |
| 1a | Clean native **Linux** install | BLOCKED | No Linux host. Procedure: OPERATIONS.md section 2 |
| 1b | Environment validation (`app.diagnostics`, production refusals) | PASS | Diagnostics passed at head in every acceptance stack. Unsafe-configuration tests pass |
| 1c | PostgreSQL owner/runtime roles, migrations | PASS | Full suite as runtime role (below). Migration round trip. Head unchanged `20261205_0011` |
| 1d | Private snapshot storage | PASS | Storage under the stack's private directory. The new gauges never expose the path (test) |
| 1e | Locked dependencies | PARTIAL | Frontend locked (`package-lock.json`, `npm ci`). **Python has no hashed lock**, only `pyproject.toml` ranges. See priority 3 |
| 2 | systemd services, ceilings, ordering, shutdown, crash/reboot recovery | BLOCKED (host) / PASS (logic) | Units reviewed. No systemd here. Fenced lease recovery passes in the suite (`test_fortress`, worker tests) |
| 3 | Caddy, HTTPS, CSP, HSTS, forwarded-address trust, firewall, certificate renewal | BLOCKED | No domain or host. Configuration in DEPLOYMENT.md section 6 and OPERATIONS.md section 2 |
| 4a | Readiness, metrics, structured logs | PASS | `/health`, `/ready`, token-guarded `/metrics`, JSON logs (existing tests) |
| 4b | Storage monitoring | PASS | **New** `devtrace_storage_free_bytes`, `devtrace_storage_total_bytes`, `devtrace_database_size_bytes`. Tested as owner and runtime role |
| 4c | Backup scheduling | PASS (script) / BLOCKED (timer) | **New** `scripts/backup.py` and `devtrace-backup.{service,timer}`. Script drilled. Timer not run (no systemd) |
| 4d | Verified disaster recovery | PASS | Restore from `backup.py` output: 23 tables / 299 rows identical, dump SHA-256 matched manifest, `reconcile --verify` 0 failures |
| 4e | Log rotation | BLOCKED (host) | journald retention documented (OPERATIONS.md section 7) |
| 5 | Production-like capacity benchmark | PASS (local, bounded) / BLOCKED (production hardware) | See [Capacity](#capacity-bounded-local) |
| 6a | Shorter authenticated explorer critical path | PASS | One fewer request (`/auth/me` removed) and run/summary prefetched in parallel with the explorer chunk |
| 6b | Lighthouse performance ≥ 90 / LCP ≤ 2.5 s | FAIL | Median 70 / 4.16 s. No simulated gain. Cause: main-bundle CPU, below |
| 6c | Authorization and accessibility preserved | PASS | Auth suites pass. Accessibility 100 on every run |
| 7a | Groq GPT-OSS 20B: grounded evaluation and browser acceptance | PASS | 10/10 cited. Real browser: cited answer, verified source, persisted after reload |
| 7b | Groq GPT-OSS 120B: grounded evaluation and browser acceptance | PASS (browser) / PARTIAL (evaluation) | Real browser PASS. Evaluation 8/10 cited, 2 rejected by the validator (never shown) |
| 7c | OpenAI `gpt-4o-mini` | FAIL → **disabled** | `ai_provider_quota_exhausted` in both response formats. Retires 2027-01-14. Recommended production config excludes it |
| 7d | Gemini | BLOCKED → **disabled** | No key available |
| 7e | Strict citations and provider isolation | PASS | Validator unchanged. Zero provider switches. Rejected answers are never shown |
| 8 | Deployment, upgrade, rollback, recovery, troubleshooting procedures | PASS (written) / BLOCKED (executed on Linux) | [OPERATIONS.md](OPERATIONS.md). The restore procedure was executed (4d) |
| 9 | Regression suites, browser tests, migration check, audits, smoke | PASS (local) / BLOCKED (production smoke) | [Verification](#verification). One intermittent fixture-browser failure recorded |

## Changes

| Area | Change | Compatibility |
| --- | --- | --- |
| API | `POST /auth/login` and `/auth/refresh` also return `user` (the same object as `GET /auth/me`) | Additive. The refresh token is never in the body (test). Older clients ignore the field |
| Frontend | Session restore uses the returned `user` and skips `/auth/me`. It falls back to `/auth/me` when the field is absent, e.g. against an older backend | Unit-tested both ways |
| Frontend | The project page prefetches the run and, when completed, its graph summary while the explorer chunk loads (`lib/prefetch.ts`). Each prefetch is used once, expires after 5 s and is cleared on sign-out | Authorization is unchanged: the same requests are sent with the same token. Session `clear()` empties the cache, so a response cannot reach the next session. Expiry, single use and clearing are unit-tested |
| Metrics | Storage and database size gauges | Additive series |
| Operations | `scripts/backup.py`, `ops/systemd/devtrace-backup.{service,timer}`, `docs/OPERATIONS.md` | New files |
| Bench | `scripts/bench_concurrency.py` samples peak RSS per role, queue depth, DB connections, cache hit ratio and commit rate | Tool only |
| AI bench | Rejections with no relationship evidence are classified `claim_without_relationship_witness` | Tool only |
| Test | Real-browser spec waits for the browser's own `POST …/graph` before polling its status | Fixes a race the faster explorer exposed: status is 404 until the build is queued |

## Explorer critical path

Lighthouse 12.8.2, simulated mobile, 4 interleaved runs per tree against the same fixture API.

| Tree | Performance (median) | FCP ms | LCP ms (median) | TBT ms | SI ms | A11y | API requests |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Base `3249965` | 72 (72, 73, 72, 71) | 2,187 | 4,133 | 460 | 2,658 | 100 | 9 (incl. `/auth/me`) |
| Phase 14 | 70 (76, 69, 71, 61) | 2,137 | 4,161 | 530 | 2,573 | 100 | 8 (no `/auth/me`) |

The request reduction is real: one fewer round trip, and the run and summary load in parallel with the explorer
chunk. Unthrottled observed LCP fell from 1,016 to 954 ms. The simulated metrics did not move, though, and the
differences are within run-to-run noise (performance ranged 61–76 on the candidate). Lantern attributes about
2,070 ms of main-thread boot-up to `index.js`: 291 kB raw / 99 kB gzip, dominated by react-router (368 kB of
source), axios (190 kB), react-dom (131 kB) and tailwind-merge (73 kB). Network round trips are therefore not
what bounds LCP on a throttled mobile CPU. Meeting the target needs a smaller entry bundle, which is a
structural change outside this phase. **FAIL, recorded, not hidden.**

## AI model verification

`python -m app.ai.bench --eval 1` (10 grounded cases on the fixture repository) followed by the real-browser
acceptance (`frontend/e2e-real/acceptance.spec.ts`) against a live API, worker and PostgreSQL. AI output was
not stored; only status rows were kept.

| Model | Evaluation (cited / 10) | Real browser | Decision |
| --- | --- | --- | --- |
| `groq:openai/gpt-oss-20b` | 10 | PASS (16.0 s) | **Production default** |
| `groq:openai/gpt-oss-120b` | 8: architecture `ai_invalid_output` (json_schema); one impact answer cited no relationship evidence and was rejected | PASS (15.6 s) | Allowed, not default |
| `openai:gpt-4o-mini` | 0: `ai_provider_quota_exhausted` (json_object and json_schema) | not run | **Disabled** |
| Gemini | no key | not run | **Disabled** |

Production configuration: `AI_PROVIDERS=groq`, `AI_MODELS=groq:openai/gpt-oss-20b,groq:openai/gpt-oss-120b`,
`AI_DEFAULT_MODEL=groq:openai/gpt-oss-20b`. Every rejection was made by the unchanged citation validator, and no
uncited answer reached the UI.

## Capacity (bounded, local)

This is the Phase 13 harness with the same parameters: 2 API processes, 6 repositories × 200 files per batch, and import → structural → graph for each repository. A sampler now records, every 0.5 s, peak RSS for the API and worker process trees, ready and running queue depth, database connections, buffer-cache hit ratio and commit rate. The disposable database was dropped afterwards. Raw JSON: `.local/orbit/bench-concurrency.json` (ignored).

| Workers | Jobs | Makespan s | Jobs/min | Queue wait p50 / max s | Peak RSS API / workers MiB | Peak ready / running | Peak DB conns | Commits/s |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 18 | 37.60 | 28.73 | 9.09 / 17.97 | 283 / 179 | 6 / 1 | 5 | 23.9 |
| 2 | 18 | 22.79 | 47.38 | 2.94 / 7.35 | 283 / 358 | 6 / 2 | 6 | 25.0 |
| 4 | 18 | 19.75 | 54.67 | 2.57 / 3.95 | 284 / 711 | 6 / 4 | 11 | 35.3 |
| 2, with 8 readers | 18 | 37.55 | 28.76 | 6.06 / 12.22 | 335 / 358 | 6 / 2 | 18 | 47.5 |

| Concurrent readers | Requests (20 s) | Req/s | p50 / p95 / p99 ms | Non-200 | Peak API RSS MiB | Peak DB conns | Cache hit |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 749 | 37.8 | 19.6 / 57.4 / 88.1 | 0 | 289 | 4 | 96.8 % |
| 8 | 1,681 | 84.6 | 76.4 / 204.2 / 346.3 | 0 | 315 | 12 | 100 % |
| 32 | 1,742 | 86.7 | 340.2 / 609.4 / 827.0 | 0 | 340 | 32 | 100 % |
| 8, while 2 workers drain a batch | 1,276 | 65.1 | 105.2 / 261.5 / 457.3 | 0 | — | — | — |

All 72 jobs succeeded on the first attempt with one attempt row each. Throughput is about 50 % higher than in
Phase 13 on the same laptop (86.7 vs 56.5 req/s at 32 readers; 47.4 vs 31.4 jobs/min with 2 workers). Phase 14
changed none of these server paths, so this is machine-state variance (Phase 13's run overlapped other suites)
and **not** a gain. The reliable conclusions are relative:

- API throughput saturates at about 8 concurrent readers.
- Each worker costs about 180 MiB at peak on 200-file repositories, well under the 2 GiB `MemoryMax`.
- 4 workers on 8 CPUs give only +15 % over 2.
- Database connections track concurrency 1:1 (32 at 32 readers), so size PostgreSQL `max_connections` (default 100) for API processes × (`DATABASE_POOL_SIZE` 5 + `DATABASE_MAX_OVERFLOW` 10) plus workers and the backup.
- The working set stays in the buffer cache (97–100 %) at 250 MiB of data.

This is a single laptop that also hosts PostgreSQL, so it is not production capacity, and production-like
hardware remains BLOCKED.

## Disaster recovery drill

The real-browser stack's data (one Python + TypeScript project after import, analysis, graph, flows and an AI
status check) was backed up twice with `scripts/backup.py --keep 1`:

- Run 1: 23 table-data entries, 1 snapshot copied.
- Run 2: 0 snapshots copied (the mirror is incremental), and run 1 was pruned.

The latest dump's SHA-256 matched its manifest. It was restored with `pg_restore --exit-on-error` into a second
disposable database, and storage was restored from the mirror. Row counts matched exactly (23 tables / 299 rows),
and `reconcile --verify` re-hashed 12 files with 0 failures. A first version of the script would also have
mirrored the mutable `uploads/` directory once and never refreshed it. It was fixed before the drill to copy only
finished snapshot directories, the layout `reconcile` checks.

## Verification

| Gate | Result | Evidence |
| --- | --- | --- |
| Backend suite, owner role | PASS | 466 passed, 9 skipped, 224.9 s. Includes the migration downgrade/upgrade round trips |
| Backend suite, runtime role | PASS | 467 passed, 8 skipped, 176.4 s |
| Auth API change | PASS | `user` equals `/auth/me`. The body never contains the refresh token. Rotation and reuse revocation unchanged |
| Frontend unit tests (includes contrast and consistency) | PASS | 116 passed in 14 files |
| Lint, typecheck, tokens, build | PASS | Entry chunk 291.15 kB / 99.21 kB gzip (unchanged) |
| Chrome fixture suite | PASS, with one intermittent failure | First full run: 28/29. `canvas shortcuts, focus mode and palette commands` did not restore the Account button after Escape. Then 5/5 in isolation and 29/29 on a full rerun. Recorded as a possible flake |
| Real Chrome, AI disabled, plus restore drill | PASS | 1/1. Drill above |
| Real Chrome, Groq 20B / 120B | PASS | 1/1 each, cited answer opened and persisted |
| Dependency audits | PASS | npm production (low) 0, full (high) 0. pip-audit: no known vulnerabilities. Ruff clean |
| Storage metrics | PASS | Owner and runtime role (the runtime role can read `pg_database_size`) |
| Production smoke on a real host | BLOCKED | No host. Commands in OPERATIONS.md section 3 |

The first two real-browser runs this phase failed with `graph/status: 404`. The page had just been clicked and
was still showing "Queuing…": the spec polled the status before the browser's own `POST …/graph` had returned,
a race that the faster explorer exposed. The spec now waits for that response, and all three modes pass.

## Production readiness checklist

- [x] Production configuration refusals and `ExecStartPre` diagnostics.
- [x] Owner role migrates; runtime role serves; full suite passes as runtime role.
- [x] Health, readiness, metrics including storage and database size; structured logs with request/job ids.
- [x] Scheduled backup script with checksummed manifest and retention; restore verified end to end.
- [x] AI limited to verified models; OpenAI and Gemini disabled; citations strict.
- [x] Install, upgrade, rollback, restore and troubleshooting procedures written (OPERATIONS.md).
- [ ] Provision a Linux staging host and run OPERATIONS.md sections 2–6 verbatim. Record unit start order, crash restart (`kill -9` a worker → lease recovery), reboot recovery, graceful stop within `TimeoutStopSec`, and `MemoryMax`/`TasksMax` enforcement.
- [ ] Point a domain at it and verify Caddy TLS issuance and renewal, HSTS/CSP headers, forwarded-address trust (rate limits keyed on the real client), and firewall exposure (`ss -ltnp`).
- [ ] Run the backup timer for at least two days and copy backups off-host. Measure RTO with production-sized data.
- [ ] Add a hashed Python lock for the release, generated and tested on the target Linux distribution.
- [ ] Repeat the capacity benchmark with PostgreSQL on its own host.
- [ ] Decide on the explorer LCP gap: entry-bundle reduction, or formal acceptance.
- [ ] Before enabling OpenAI or Gemini: a working key, `--eval`, and real-browser acceptance.

## Priorities

1. **Linux staging host** (owner action: needs a machine or VM and administrator rights). It unblocks items 1a, 2, 3, 4c (timer) and 4e in one step.
2. **Domain** for the TLS, HSTS, CSP and renewal checks. Do not purchase without owner approval.
3. **Hashed Python lock** generated on the target distribution.
4. **Entry-bundle reduction** for LCP: split or replace the heavy router/HTTP dependencies, then re-measure. This is the only remaining FAIL that code can fix.
5. Capacity on production-like hardware; AI keys for any further provider.
