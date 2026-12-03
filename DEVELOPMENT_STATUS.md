# Development Status

## Release finalization — 0.9.0-rc.1

The candidate was renumbered from the unpublished `0.2.0-rc.1` to `0.9.0-rc.1` (Python `0.9.0rc1`), because
`v0.8.0` was already published on 2026-11-30. A test now enforces that the version follows the published history.
The release notes now cover upgrade and rollback from v0.8.0 (migrations `0010` and `0011`). Production gates stay
**BLOCKED**. Verified locally:
- Backend: 471 passed as owner (Python 3.11) and 472 as the runtime role (Python 3.14).
- Frontend: 116/116 unit tests. Browser suite: 29/29.
- Locks: reproducible and audited.
- Artifacts: reproducible, verified with `sha256sum -c` after a CRLF fix in `SHA256SUMS`.
- Clean install: the AI-disabled workflow and the backup/restore drill pass.
- Groq 20B with strict schema: 17/20 answers cited and 0 validator rejections. 3 returned `ai_invalid_output`, cause still open.

[Verification, cleanup report and checklist](docs/RELEASE_FINALIZATION.md).

## Phase 15 — GENESIS (candidate first numbered 0.2.0-rc.1)

The software is ready as a release candidate. Public production deployment is still **BLOCKED**: there is no Linux host or domain.

Verified locally:
- Backend: 469 passed as owner (Python 3.11) and 470 as the least-privilege runtime role (Python 3.14), both installed from the new hash-pinned universal locks.
- Frontend: 116/116 unit tests, plus lint, typecheck, tokens and build. Fixture browser suite: 29/29.
- Audits clean. Release artifacts are reproducible with `SHA256SUMS`.
- A clean install from those artifacts passed: migrate, diagnostics, browser workflow, backup and restore.

Fixes:
- Two intermittent tests: an explorer e2e click race, and a Windows Python 3.11 clock-resolution miss in the parser deadline.
- GPT-OSS 20B: real-question rejections traced to a missing `uncertainty` field. `AI_RESPONSE_FORMAT=json_schema` removed every validator rejection (12/14 cited, 2 `ai_invalid_output`).

Mobile explorer LCP stays FAIL (4.28 s). It is CPU-bound and needs an architectural change.

[Matrix, release checklist and owner actions](docs/PHASE_15_MILESTONES.md).

## Phase 14 — ORBIT, local candidate

Operations tooling is in place: a scheduled, checksummed backup with a verified restore (23 tables / 299 rows identical, `reconcile --verify` clean), storage and database size metrics, and a runbook for install, upgrade, rollback and recovery. Session restore makes one request fewer, and the explorer prefetches its run data. Lighthouse LCP is unchanged (4.16 s) because the entry bundle is CPU-bound, so that target remains FAIL. Groq GPT-OSS 20B (10/10 cited) and 120B passed real-browser acceptance. OpenAI and Gemini are disabled. Every Linux, systemd, domain and TLS item is **BLOCKED**: no Linux host or domain was available. [Matrix, checklist and priorities](docs/PHASE_14_MILESTONES.md).

## Phase 13 — FORTRESS, local candidate

The security audit found one medium-severity weakness: login throttling was per client address only. It now also has a per-account budget, with a regression test. Architecture answers no longer cite non-citable metadata (6 → 11 of 12 cited). The explorer avoids a duplicate request and warms its code during session restore (LCP −332 ms). The backend suite passed as the owner (466) and as the documented least-privilege runtime role (467). The restore drill, migration round trip, 29 fixture browser tests, real browser workflow and audits passed. Three interleaved 5,000-file pairs showed the Phase 12 graph and flow slowdown was a measurement artefact. Mobile explorer performance (62) and LCP (4.03 s), host-level proxy and systemd checks, and the OpenAI model retirement on 2027-01-14 remain open. [Findings, benchmarks and readiness checklist](docs/PHASE_13_MILESTONES.md).

## Phase 12 — VELOCITY, local candidate

The explorer loads the canvas separately and uses a worker for large dependency layouts. Neighborhood queries now scale with traversal depth. The candidate passed 466 native backend tests, 113 frontend tests, 29 fixture browser tests and the real browser workflow, including live Groq 20B acceptance in both response formats (json_object passed 1 of 2 attempts, json_schema 1 of 1). Mobile explorer performance and LCP remain open, as does an unconfirmed graph and flow stage slowdown in the single 5,000-file persisted run. [Benchmark results and acceptance matrix](docs/PHASE_12_MILESTONES.md).

## Phase 11 — SENTINEL, release blocked

Through 2026-12-03, the native Windows stack passed 465 backend tests, 113 frontend unit tests and 28 mocked browser tests. After two mobile layout fixes, all 52 route, viewport and theme checks passed. Real ZIP and GitHub imports reached execution flows. The Groq browser test opened a verified citation and restored the conversation after reload. All four question modes produced source-checked answers across the live runs. Both Groq models passed the closing smoke. Gemini rejected credentials and OpenAI returned quota exhaustion. The candidate corrects usage accounting and display for rejected completions. [Current verification, commands and open gates](docs/PHASE_11_MILESTONES.md).

## Phase 10 — Project LAUNCH, release gates open

Candidate versions: frontend `0.2.0-rc.1`, Python `0.2.0rc1`. Mobile bottom sheets, persistent inspector IDs, CSP-compatible theme initialization and native Windows/Linux tooling are implemented. Production readiness is **not claimed**. [Current measured results and blockers](docs/PHASE_10_MILESTONES.md) · [Draft release notes](docs/RELEASE_NOTES.md).

Historical sections below retain results at their original dates. Phase 9 baseline CI and CodeQL subsequently passed.

## Phase 9 — Project ATLAS implemented locally; release blockers open

Python language support, relationship confidence, performance (linear graph build, `COPY`
publication, statement-level seal guards), reliability (AI fairness, restore verification and a
backup/restore drill), observability (`/metrics`, diagnostics, structured logs), a security sweep,
toolchain upgrades with clean dependency audits, a deployment guide and CI/CD workflows. Real-backend
browser acceptance passed. Open: live AI provider, first hosted CI/CodeQL run, production host
verification and owner review. [Phase 9 report](docs/PHASE_9_MILESTONES.md)

## Phase 8 — 8.1–8.7 implemented; live-provider acceptance pending

Grounded AI is implemented end to end: snapshot-scoped graph/flow retrieval, validated
citations, private persisted conversations with SSE/cancel/usage and rolling budgets,
the Aurora AI workspace, architecture/file/symbol/flow/impact question types, and
injection/redaction/isolation safeguards (migration `20261204_0010`). Automated tests use
deterministic test providers only. Live acceptance is **pending**: OpenAI smoke still
returns HTTP 429 and Ollama is not installed. Phase 8 is not released until that gate passes.
[Design, acceptance table and live steps](docs/PHASE_8_MILESTONES.md).

Verification (2026-11-30): backend 342 passed with PostgreSQL, no skips; lint and
TypeScript/Vite build passed; Vitest 99 passed; Playwright 23 passed (1.2 min);
`git diff --check` passed.

## Phase 7 · Static execution flows

Implemented locally on `feature/execution-flow` from `a420f2c`. Not yet committed, pushed or reviewed, and hosted CI has not run. Revision `20261203_0009` adds independent flow jobs and immutable call-site results. [Phase 7 milestones](docs/PHASE_7_MILESTONES.md)

| Local Windows check | Observed result |
| --- | --- |
| Full backend suite with PostgreSQL (`pytest tests -ra`) | **277 passed**, zero skipped (272 baseline + 5 flow cases). The two existing warnings remain |
| Alembic CLI in a disposable `_test` database | `upgrade head` (0001 → `20261203_0009`), `check`, `downgrade 20261202_0008`, `upgrade head`, `check`: zero drift |
| Frontend (`tsc -b`, `vitest --run`, `vite build`) | `tsc -b` passed. **59 passed** on three consecutive runs. Production build passed (explorer chunk 293 kB, 94 kB gzip) |
| Browser acceptance (headless Chrome over CDP, production bundle over HTTPS, real sessions, PostgreSQL, durable worker) | Passed: ZIP import → structural run → dependency graph → execution flow. Viewer sees no generation control. Member's first flow attempt fails deliberately (`snapshot_integrity`) and retry succeeds. Route navigation, route evidence, two recursive nodes highlighted, unresolved-call inspector without a target. 4 screenshots in `docs/screenshots/phase7` |
| `git diff --check` | Passed |

The baseline explorer tests failed on this machine on cold runs: the first test loads the lazy React Flow chunk, which took 1.6 s against Testing Library's 1 s default, and under CPU load some tests exceeded Vitest's 5 s limit. The same failure reproduces at `a420f2c`. The shared test setup now allows 3 s for async queries and 15 s per test. Browser acceptance also showed that the flow canvas rendered light-mode zoom controls on the dark page. It now uses the Phase 6 canvas settings.

## Phase 6 · Interactive architecture explorer

Phase 6 merged in PR #25 at `9968c94` with successful hosted CI (272 backend tests and 55 frontend tests). [Explorer contract, acceptance and Phase 7 handoff](docs/PHASE_6_MILESTONES.md)

| Local Windows check | Observed result |
| --- | --- |
| Full backend suite with PostgreSQL (`pytest backend/tests -ra`) | **272 passed**, zero skipped (baseline 270 + run-list filter test + upload lock regression test). The two existing warnings (Starlette `TestClient` deprecation, deliberate duplicate ZIP name) |
| Upload lock regression | Fails against the original route (the API stops answering while an upload waits for the project lock) and passes with the fix |
| Alembic CLI in an isolated schema | `upgrade head`, `check`, `downgrade 20261201_0007`, `upgrade head`, `check`: zero drift. Phase 6 adds no migration; head stays `20261202_0008` |
| Frontend (`tsc -b`, `vitest --run`, `vite build`) | `tsc -b` passed. **55 passed** (29 baseline + 26 explorer). Production build passed; the explorer is a lazy chunk (285 kB, 93 kB gzip) and the main bundle dropped to 304 kB |
| Browser acceptance (headless Chrome over CDP, real API, worker, PostgreSQL and Vite HTTPS) | **21 of 21 checks passed**, zero browser console errors. Import → structural analysis → graph generation → exploration on the Phase 5 fixture (48 nodes, 78 edges, 1 cycle). 13 screenshots in `docs/screenshots/phase6` |
| `git diff --check` | Passed |

Browser acceptance found four defects, all fixed with tests: the ZIP upload route blocked the event loop on the project write lock (pre-existing, froze the whole API), sign-in during session restoration dropped explorer query strings, zero-based Phase 4 lines were shown as-is, and the run selector kept a stale status.

## Phase 5 · Dependency graph engine and explorer API

Merged through PR #23 (`a0791f0`) with passing hosted CI. Originally implemented on `feature/dependency-graph` from Phase 4 PR #21 (`e2be06d`). Revision `20261202_0008` extends `jobs` (`DEPENDENCY_GRAPH` kind and `source_run_id`) and adds `dependency_graphs`, `graph_nodes`, and `graph_edges` with PostgreSQL immutability triggers, deterministic JS/TS resolution (`depgraph-1`), NetworkX `MultiDiGraph` construction with coupling metrics and SCC circular dependency detection, durable worker processing, bounded explorer APIs and typed frontend contracts prepared for Phase 6. [Specification and Phase 6 handoff](docs/PHASE_5_MILESTONES.md)

| Local Windows check | Observed result |
| --- | --- |
| Full backend suite with PostgreSQL (`pytest tests/ -ra`) | **270 passed**, zero skipped (`21` new Phase 5 cases across resolution, graph engine and PostgreSQL/worker/API integration). Two pre-existing warnings (`StarletteDeprecationWarning`, duplicate ZIP fixture) |
| Alembic CLI in isolated schema | `upgrade head` (`20261202_0008`), `check`, `downgrade 20261201_0007`, `upgrade head`, and `check` passed with zero schema drift |
| Migration round trip preserving Phase 4 data | Downgrading `0008 -> 0007` and back to `head` preserved existing `analysis_runs` and `structural_entries` rows |
| End-to-end snapshot → structural → dependency graph smoke | Standalone worker CLI (`python -m app.workers --drain`) converted the `dependency_graph` fixture (`13` files, `13` modules, `17` symbols, `3` externals, `2` unresolved/ambiguous, `48` nodes, `78` edges, `1` SCC cycle) into queryable, immutable explorer routes |
| Frontend (`tsc -b`, `vitest --run`, `vite build`) | `tsc -b` passed (including Phase 6 explorer contracts in `contracts.ts`), **29 passed**, Vite production build passed |

## Phase 4 · Structural code analysis

Merged through PR #21 (`e2be06d`) with passing hosted CI (from `7e9c11d`). Revision `20261201_0007` adds structural job inputs, analysis runs, files and entries. Verification passed 249 backend tests with PostgreSQL and 29 frontend tests, plus TypeScript, the production build, Alembic round trips and a standalone-worker smoke test. [Acceptance and Phase 5 handoff](docs/PHASE_4_MILESTONES.md)

## Phase 3 Milestones 4–5 · Phase 3 implementation complete

Implemented on `feature/phase-3-completion` from e1a35ff (PR #18). The audited baseline
passed 208 backend and 18 frontend tests. M4 adds revision `20261130_0006`, durable jobs,
the worker and reconciliation. M5 adds the browser intake UI. Hosted CI passed on PR #19, merged at `7e9c11d`. Manual browser acceptance is pending.

| Local Windows check | Observed result |
| --- | --- |
| Backend pytest with PostgreSQL (`backend/tests -ra`) | 237 passed, 0 skipped. 29 new job, worker, reconciliation and migration cases. Two warnings existed before this work: the Starlette TestClient deprecation and a deliberate duplicate ZIP name |
| PostgreSQL-marked subset (`-m postgres`) | 84 passed |
| Backend without `TEST_DATABASE_URL` | 163 passed, 74 skipped as designed |
| Concurrency, fencing, retry, cancellation and recovery | SKIP LOCKED disjoint claims, 4-way concurrent submission with and without a shared idempotency key, stale-worker fencing at stage and publication, lease expiry, timeout and revoked access, all passing |
| Frontend | `tsc -b` passed. Vitest 29 passed, 11 of them new. Production build passed |
| Alembic CLI in a disposable schema | upgrade head, check, downgrade 20261129_0005, upgrade head and check passed. Pytest also round-trips to 0001, 0004 and 0005 |
| End-to-end smoke | 23 of 23 checks passed with a real uvicorn API, separate `python -m app.workers` processes and a disposable schema. Covered ZIP upload and import, idempotent replay, outsider concealment, live GitHub octocat/Hello-World at commit 7fd1a60b01f91b314f59955a4e4d4e80d8edf11d, snapshot reuse for the pinned commit, a claiming process killed mid-job and recovered, two concurrent worker processes, cancellation, viewer denial and a reconcile dry run |
| `git diff --check` | Passed |

The E2E smoke found one defect, now fixed: recovered leases were requeued with failure
backoff, which delayed recovery. Tightened tests found two more. A NULL-permissive
idempotency CHECK constraint is fixed in revision 0006. A stale history read could
restart polling of a settled job in the UI. That is fixed and has a regression test.

Manual browser acceptance remains pending. Hosted CI subsequently passed on PR #19. The repository defines no
lint or format command. [Acceptance checklist](docs/PHASE_3_MILESTONES.md#phase-3-acceptance-checklist) ·
[Phase 4 handoff](docs/PHASE_3_MILESTONES.md#phase-4-handoff)

## Phase 3 Milestone 3

Implemented on feature/repository-snapshots from M2 merge a15b59e. PR #16 passed
hosted CI according to the milestone brief. M3 subsequently merged through PR #18.

The audited baseline passed 175 backend and 18 frontend tests. M3 verification
passed 208 backend tests with PostgreSQL enabled, including 33 new source tests.
The suite includes migration round trips and Alembic metadata drift checks.
All 18 frontend tests, TypeScript and production build passed. No migration was
required. Git diff whitespace validation passed.

The ZIP integration smoke exercised authenticated multipart staging, internal
publication, duplicate reuse, stored contents and scoped metadata retrieval.
A separate live GitHub smoke published octocat/Hello-World commit
7fd1a60b01f91b314f59955a4e4d4e80d8edf11d with one file and 13 source bytes.
Its normalized digest was
7074bddc43bb92497a0e917d736208e093c59f68c848c149aa798abea9cfa149.
Both used isolated PostgreSQL schemas and temporary storage.

Warnings were the existing Starlette TestClient deprecation and the deliberately
duplicated ZIP name in a defensive fixture. The repository defines no dedicated
lint or formatter command. [M3 policy and operator commands](docs/PHASE_3_MILESTONES.md#m3-source-snapshots)

## Phase 3 Milestone 2 · November 29, 2026

The clean feature/github-integration baseline was merge 598cbb2. Phase 2 M4
merged through PR #12 and Phase 3 M1 through PR #14, both with passing hosted
CI according to the milestone brief. Local history confirms both merges. Manual
acceptance of every browser scenario is a separate gate.

The audit found M1 source validation, fixed source identity, project RBAC and audit
logging, snapshot tables and a REGISTERED-only database constraint. HTTPX was
installed as a test dependency and is now a runtime dependency. M2 has no schema,
route or frontend changes. CI already discovers the new deterministic tests.

| Local check | Observed result |
| --- | --- |
| Baseline | 113 backend tests and 18 frontend tests passed |
| M2 backend suite | 175 passed with PostgreSQL enabled, including 62 new acquisition cases and 51 PostgreSQL cases. One existing Starlette TestClient deprecation warning. |
| Frontend | 18 tests passed, TypeScript and production build passed |
| Alembic | Disposable schema upgraded to 0005, no new upgrade operations detected |
| Live smoke | octocat/Hello-World, master, commit 7fd1a60b01f91b314f59955a4e4d4e80d8edf11d, 387 bytes, archive SHA-256 1d00ca0c50603bfc454289be251e2f1d53437d3f2ac463ac3cf01a6a0db93ce2 |

M2 subsequently merged through PR #16 with successful hosted CI. [Contract, limits and smoke command](docs/PHASE_3_MILESTONES.md#github-acquisition)

## Phase 3 Milestone 1 · November 29, 2026

Repository registration is implemented on `feature/repository-management`. The
audit found a clean branch, migrations through 0004, working bearer sessions,
project-scoped RBAC, atomic audit writes and a role-aware frontend. The baseline
passed 64 backend and 18 frontend tests. Phase 2 M4 manual acceptance and hosted CI
were still pending in the recorded history. Existing Docker files predate this work.

The completed local suite passed 113 backend tests, including 51 PostgreSQL tests,
and all 18 frontend tests. TypeScript and the production build passed. Alembic CLI
upgrade, downgrade to 0004, re-upgrade and check passed in a random schema in
the disposable test database. The database-specific regressions also verified
project membership and session access after the migration round trip.
Pytest emitted one existing Starlette TestClient deprecation warning. The repository
defines no dedicated lint or format command. Hosted CI subsequently passed on PR #14.
[Milestone gates and manual verification](docs/PHASE_3_MILESTONES.md)

## Phase 2 history

Updated November 28, 2026. M2 merged in PR #3 and M3 in PR #10. Phase 2
Milestone 4 subsequently merged through PR #12 after hosted CI passed.

## Phase 2 Milestone 4 verification

The clean baseline was 64 backend and two frontend tests. The audit found all
required endpoints in the existing API. The browser shell previously served a
public static dashboard and Axios supplied only request IDs. M4 reuses the shell,
router and installed dependencies. The browser uses the actual register, login,
refresh, logout, current-user, project, membership and transfer contracts.

| Local Windows check | Observed result |
| --- | --- |
| Complete backend pytest suite with PostgreSQL | 64 passed, zero skipped. One existing Starlette/HTTPX deprecation warning. |
| Vitest and React Testing Library | 18 passed, covering routes, forms, sessions, retry handling, project mutations and role-aware controls. |
| TypeScript and Vite production build | Passed. |
| Alembic | Upgraded a fresh disposable schema to `20261128_0004` and reported no new upgrade operations. Existing round-trip tests passed. |
| Actual Chrome over HTTPS | Two registered users signed in, created and listed a project, exercised nonmember denial and viewer access, and added a member. Simultaneous two-tab restoration succeeded. Logout cleared both tabs and the refresh cookie. A subsequent protected navigation returned to login. |
| Cookie inspection | Verified HttpOnly, Secure, SameSite=Strict and Path=/api/v1/auth. The cookie was inaccessible to page JavaScript. |
| Responsive layout | Member view fit a 390px viewport. Desktop screenshots captured at 1280 × 850. |

The Chrome run used an isolated profile that trusted the key of a temporary localhost
certificate. The test API used a disposable PostgreSQL schema. This exercised TLS
without installing a development CA into the workstation trust store. The README's
interactive mkcert setup and other browser engines still need manual verification.
Ownership transfer, role mutation, deletion confirmation and network-failure paths
were exercised in automated component or API tests.

[Registration](docs/screenshots/m4/registration.png) · [Login](docs/screenshots/m4/login.png) ·
[Dashboard](docs/screenshots/m4/dashboard.png) · [Project](docs/screenshots/m4/project.png) ·
[Members](docs/screenshots/m4/members.png) · [Manual acceptance](docs/PHASE_2_MILESTONES.md#manual-browser-acceptance)

## Phase 2 Milestone 3 verification

The initial working tree was clean. The audit found existing bearer/session validation,
request-scoped SQLAlchemy sessions, structured problem responses, transactional audit
events and a native PostgreSQL CI job. Authentication already starts a transaction
when looking up the session. Project writes use that transaction. The earlier design
sketched an owner column and a slug. The implemented API uses project UUIDs and keeps
ownership exclusively in memberships.

| Local Windows check | Result |
| --- | --- |
| Baseline backend suite with PostgreSQL | 47 passed |
| Final backend suite with PostgreSQL | 64 passed, zero skipped, one existing Starlette/HTTPX deprecation warning |
| Migration round trips and drift | Upgraded to `20261128_0004`, downgraded and upgraded in disposable schemas, and passed Alembic metadata checks. Existing users and session access survived the M3 round trip. |
| TypeScript, Vitest, Vite production build | Type check passed, 2 tests passed, production build passed |

The repository defines no dedicated lint or formatting command. Hosted CI and manual
acceptance are pending. [Reproduce local checks](README.md#verification) ·
[Manual API walkthrough](API_DESIGN.md#manual-walkthrough) ·
[Permission matrix](ARCHITECTURE.md#project-permissions) ·
[Schema and ER diagram](DATABASE_DESIGN.md#milestone-3-schema)

## Phase 2 Milestone 2 verification

The clean-branch baseline passed all 28 backend tests. After implementation, 47 backend
tests passed with PostgreSQL enabled, including concurrent rotation, earlier-token reuse,
rollback on audit failure, session revocation and registration regressions. One existing
Starlette/HTTPX deprecation warning remains. Alembic upgraded to `20261128_0003` and
reported no drift. TypeScript, both frontend tests and the Vite production build passed.
The repository defines no separate linter. These checks ran locally on Windows using
the retained PostgreSQL cluster and Python setup described below. Hosted CI is pending.

Run the [verification commands](README.md#verification) and follow the
[session API walkthrough](API_DESIGN.md#authentication-sessions). Clients must serialize
refresh requests. Each protected call checks PostgreSQL, so logout takes effect on the
next request. Expired sessions and token history currently require operational cleanup.

## Phase OS-1 — Repository foundation

The audit found a React dashboard shell, a FastAPI modular monolith, two Alembic revisions,
and PostgreSQL registration integration tests. The backend declares Python 3.11+ and uses
pip with the `dev` extra. The frontend uses npm with a committed cross-platform lockfile.
The project documents Node.js 20+ and PostgreSQL 15+. Neither stack defines a lint or
format command. Package versions in the manifests describe the software under development.
The changelog tracks this work under Unreleased.

| Files | OS-1 change |
| --- | --- |
| `LICENSE`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md` | Added the MIT license, contribution workflow, Contributor Covenant adoption, and private reporting instructions. |
| `ROADMAP.md`, `CHANGELOG.md` | Added a public milestone overview linked to the existing detailed engineering roadmap and an Unreleased change history. |
| `.github/ISSUE_TEMPLATE/bug_report.yml`, `.github/ISSUE_TEMPLATE/feature_request.yml`, `.github/ISSUE_TEMPLATE/config.yml`, `.github/PULL_REQUEST_TEMPLATE.md` | Added issue forms, a security-policy link in the issue chooser, and review prompts. |
| `.github/workflows/ci.yml` | Added independent Backend and Frontend checks on main pushes and PRs into main. CI starts the runner's native PostgreSQL service, creates job-local databases and credentials, and uses read-only repository permissions. |
| `.editorconfig` | Added encoding, line ending, indentation, and final newline defaults. |
| `README.md`, `.env.example`, `.gitignore`, `DEVELOPMENT_STATUS.md` | Updated the contributor entry point, database pool and Vite environment guidance, ignore rules, and verification record. |

### OS-1 verification

Local verification used Python 3.13.14, PostgreSQL 18, Node.js 24.19.0, and npm 11.17.0.
The Python launcher found no standalone installation, so the checks used pgAdmin's bundled
Python and the existing ignored development packages. The Alembic and pytest commands below
identify the module entry points invoked with that interpreter. Both database URLs targeted
the disposable cluster on loopback port 55432. Its startup and shutdown procedure appears
in the historical environment notes below. Frontend checks used the existing installed
dependencies in `frontend`.

| Check | Local result |
| --- | --- |
| `alembic -c backend/alembic.ini upgrade head`, `current`, `check` | Head `20261117_0002`. No new upgrade operations detected. |
| `pytest backend/tests -ra` with `TEST_DATABASE_URL` | 28 passed, zero skipped. Includes migration downgrade/upgrade, drift, concurrency, and audit rollback. One upstream Starlette/HTTPX test-client deprecation warning. |
| `npm.cmd exec -- tsc -b` | Passed. |
| `npm.cmd run test -- --run` | 2 tests passed. |
| `npm.cmd run build` | TypeScript and Vite production build passed. |
| PyYAML parsing and structural checks | Parsed the workflow, both issue forms, and the chooser. Checked triggers, jobs, permissions, cache inputs, form fields and contact-link structure. |
| Markdown link and heading check | Resolved 24 local links across 14 Markdown files. Hosted workflow, badge, and security-policy presentation require verification on GitHub after adoption. |
| `git diff --check` and working-tree review | Passed. Checked whitespace and common credential signatures across all 16 changed and new files. Reviewed credential examples and CI password handling. |
| `git check-ignore` and `git ls-files` | Local environment files, virtual environments, dependencies, build output, temporary database files, and sample private-key paths are ignored. The root example environment file is tracked. |

### GitHub configuration and remaining verification

1. Review the branch and submit the changes for review. Confirm Actions is enabled and
   inspect the first hosted Backend and Frontend job results. Local checks used Windows.
2. Once the checks have run, configure the desired `main` ruleset and select **Backend**
   and **Frontend** as required checks if enforcing CI before merge.
3. Enable or confirm private vulnerability reporting in repository settings. After adoption
   on the default branch, check that the security policy, reporting button, issue chooser,
   pull request template, and CI badge render as intended.
4. The maintainer subsequently requested Phase 2 Milestone 2 on its feature branch.

## Phase 2 Milestone 1 — November 18, 2026

### Completed functionality

Phase 0 architecture and Phase 1 application foundations are preserved. This milestone adds:

- PostgreSQL users with UUID identity, normalized unique email, Argon2id password hashes,
  display names, active status and timezone-aware timestamps.
- `POST /api/v1/auth/register` with strict inputs, public user responses, race-safe duplicate
  handling and explicit UTC response timestamps.
- Atomic registration and `user.registered` audit insertion. Failure to persist the audit
  rolls back user creation.
- PostgreSQL-backed registration rate limits shared across workers and restarts, with
  expiration, independent attempt commits and `Retry-After` responses.
- Secret-safe validation errors and unexpected-error handling; bounded request IDs and
  hidden SQL bound parameters.
- Reversible Alembic migration `20261117_0002` and repository-root migration commands.
- PostgreSQL integration tests using individually migrated disposable test schemas.
- Updated API/database designs, role design, roadmap, local development instructions and
  milestone/file guide.

No Docker command was used. Existing container files were left in place. The frontend
source remains unchanged for this backend milestone.

### Milestone 1 verification

| Check | Result |
| --- | --- |
| Complete backend Pytest suite with `TEST_DATABASE_URL` set | **28 passed**, no skipped tests |
| PostgreSQL migration upgrade/downgrade/upgrade and Alembic metadata comparison | Passed as part of backend tests |
| Repository-root Alembic `upgrade head` | Passed against isolated local PostgreSQL |
| Repository-root Alembic `check` | Passed: no new upgrade operations detected |
| Actual `/health` and `/ready`, without database dependency overrides | HTTP 200 for both |
| `npm.cmd run test -- --run` in `frontend` | **2 passed** |
| `npm.cmd run build` in `frontend` | Passed: TypeScript and Vite production build |
| `git diff --check` | Passed |

Backend coverage includes password profile/salting/verification, registration, case-insensitive
email conflicts, concurrent duplicate registration, invalid fields, public response fields,
UTC timestamps, audit insertion/rollback, error/log secrecy, request ID bounds, database
constraints, rate-limit expiry/restarts/concurrency/client separation, migration drift and
round trips. Existing system tests also pass.

One upstream deprecation warning remains: the installed Starlette version deprecates its
HTTPX-backed test client. It does not affect the passing tests; migrating the test transport
can be handled separately when updating dependencies.

### Milestone 1 local verification environment

The machine has PostgreSQL 18 and pgAdmin's bundled Python 3.13.14, but `py -0p` reports no
standalone Python installation. Verification therefore used the bundled interpreter with
backend development dependencies installed into ignored `.local/python-deps`. No global
Python installation or pgAdmin packages were modified.

A separate temporary PostgreSQL cluster was initialized under ignored `.local/postgres-data`,
listening only on `127.0.0.1:55432`, using database/login `devtrace_test`. It uses local trust
authentication for disposable testing only. The installed PostgreSQL Windows service and
existing development database were not changed. The temporary server is stopped after
verification; its ignored data and downloaded dependencies remain available for review.

Sandbox restrictions required elevated tool execution for dependency downloads, PostgreSQL
startup and test/build execution. All required verification completed successfully.

For normal development, install standalone Python 3.11+, start your local PostgreSQL service,
and follow the complete setup and run/test commands in `README.md`.

To reproduce the backend verification on this machine using the retained temporary setup,
run the following from the repository root in a normal PowerShell terminal:

```powershell
$pgBin = 'C:\Program Files\PostgreSQL\18\bin'
$testPython = 'C:\Program Files\PostgreSQL\18\pgAdmin 4\python\python.exe'
& "$pgBin\pg_ctl.exe" -D '.local/postgres-data' -l '.local/postgres.log' -o '-h 127.0.0.1 -p 55432' -w start
$env:TEST_DATABASE_URL = 'postgresql+psycopg://devtrace_test@127.0.0.1:55432/devtrace_test'
& $testPython -c "import sys; sys.path[:0] = ['backend', '.local/python-deps']; import pytest; sys.exit(pytest.main(['backend/tests', '-ra']))"
& "$pgBin\pg_ctl.exe" -D '.local/postgres-data' -m fast -w stop
```

## Remaining milestones and verification gate

1. **Milestone 1: registration foundation** - implemented, tests passed, awaiting user verification.
2. **Milestone 2: authentication sessions** - merged in PR #3.
3. **Milestone 3: project access** - merged in PR #10.
4. **Milestone 4: browser flows and Phase 2 verification** - locally verified and merged through PR #12.

Implementation decisions and each important file are explained in
[docs/PHASE_2_MILESTONES.md](docs/PHASE_2_MILESTONES.md). Registration's duplicate response
uses generic wording but remains distinguishable by status; mailbox verification is not
implemented. No session is created by registration.

Phase 2 manual acceptance was pending at this checkpoint.
