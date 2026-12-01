# Phase 10 — Project LAUNCH

Date: 2026-12-01. Baseline: `3812a78ec0233244dbbac3bc780849e66304c944` (Phase 9, PR #34).
Status: **Local release gates pass; NOT production ready.** Live AI, real-host supervision,
Linux execution, public TLS and hosted CI on the candidate remain open (see the end of this report).
Candidate metadata: frontend `0.2.0-rc.1`, Python `0.2.0rc1`. No public deployment,
push, merge, tag or release is authorized or performed by this phase.

## 10.1 Audit and hosted evidence

Reviewed repository inventory, Phase 8–9 reports, AURA reports and MASTER, deployment,
configuration, diagnostics, workspace, test harnesses and contributor documentation.
Historical reports describe their original verification dates; this report supersedes
their current readiness claims. A line-by-line security review of every source file is
not represented by the automated gates below.

- Exact baseline [CI run 46488919680](https://github.com/tanveersingh0902/DevTrace/actions/runs/46488919680): **success**.
- Exact baseline [CodeQL run 46488920169](https://github.com/tanveersingh0902/DevTrace/actions/runs/46488920169): **success**.
- Dependabot pip, npm and Actions update runs on that baseline: **success**. This proves
  automation ran, not that every proposed dependency upgrade is compatible.
- Latest repository-wide CI at audit, [46489259312](https://github.com/tanveersingh0902/DevTrace/actions/runs/46489259312),
  failed on Dependabot PR #46 (`2178fe7`): Lucide no longer exports `Github`.
  Backend passed; browser job was skipped. The current checkout retains compatible
  Lucide 0.468 and passes TypeScript. No unrelated major upgrade was incorporated.
- **Phase 10 hosted CI remains pending** because these edits have not been pushed.
  Hosted runs were not re-queried in the closing session (GitHub CLI not installed on
  this workstation); the results above are from the audit.

## 10.2 Real AI

Real `python -m app.ai.smoke`, with `AI_PROVIDER=openai`, returned
`{"status":"failed","code":"ai_provider_rate_limited"}` on two attempts. The configured
default provider returns `ai_disabled`. Ollama was not installed and no local model was
available. No synthetic response is presented as live acceptance.

**Root cause and fix.** A one-token direct request (no repository data) returned HTTP 429
with `type: insufficient_quota`, `code: credit_balance_exhausted`. The account has no
credit; retrying cannot help. The provider recognised quota exhaustion only when
`code == "insufficient_quota"`, so this response was retried and misreported as a rate
limit. The check now also matches the error `type`; the smoke probe reports
`ai_provider_quota_exhausted`, which the UI already explains as an administrator action.
A parametrized regression test covers both payload shapes and asserts a single attempt.

| Required live gate | Result |
| --- | --- |
| Provider connectivity/generation | **Blocked**: OpenAI account credit exhausted |
| explain / architecture / flow / impact | Pending live provider |
| Citation navigation and correct source spans | Pending live provider; fixture tests are separate |
| Cancellation of an in-flight real request | Pending live provider |
| Actual usage and budget display | Pending live provider |

Retry the provider smoke, then the [Phase 8 live checklist](PHASE_8_MILESTONES.md#live-provider-gate-pending)
with API and worker sharing provider settings. Do not change the status to passed from
deterministic tests alone.

### PRISM addendum (2026-12-01)

Added Gemini and Groq, a verified model registry and a model selector
([AI providers](AI_PROVIDERS.md),
[Phase 8 PRISM section](PHASE_8_MILESTONES.md#project-prism--multi-provider-models-and-registry-2026-12-01)).
Live results this session:

| Probe | Result |
| --- | --- |
| `smoke --all` (`AI_PROVIDERS=gemini,groq,openai`) | Only `openai:gpt-4o-mini` was available. Real request → `ai_provider_quota_exhausted` |
| `smoke --model` for each of the six Gemini/Groq models | `ai_credentials_missing`; no keys on this workstation, no request sent |

The live gate is still **blocked**. Any one working model can close it: OpenAI credit, a Gemini
or Groq key, or a local Ollama model. The current OpenAI model, `gpt-4o-mini`, has an announced
shutdown on **2027-01-14**. A verified replacement entry is needed before then.

## 10.3 AURA F4 and frontend

- Below 1024 px, controls, inspector/evidence and analysis use existing Radix bottom
  sheets. Canvas remains visible behind the modal. Sheets provide focus trapping,
  Escape dismissal, focus restoration, safe-area padding and bounded scrolling.
- Inspector tabs persist at most six opaque IDs under project/run-scoped preferences.
  Labels are reconstructed from authorized API data; no source, names or credentials
  are persisted. The URL remains the active selection.
- Sheet close targets are 44 px. Existing Aurora tokens and reduced-motion rules remain.
- Moved the no-flash theme bootstrap to `/theme.js`: the documented self-only script
  CSP previously blocked the inline script. No `unsafe-inline` script exception was added.
- Regression coverage checks tab reload persistence and mobile sheet axe/focus/overflow.
  Workspace unit tests now explicitly select a desktop viewport; mobile behavior is
  verified separately rather than relying on jsdom's all-false media queries.
- Route and stagger entry animations no longer fade opacity, so text keeps full contrast
  during entry; a Playwright assertion checks the effective opacity of the page heading.
- **Explorer layout shift fixed.** Lighthouse (mobile, 412 px) measured CLS 0.122–0.142
  on the explorer: when JetBrains Mono replaced the fallback font, the monospace header
  lines rewrapped and pushed the canvas down. `index.html` now preloads that Latin face
  (Vite resolves it to the same hashed same-origin asset; CSP unchanged). Explorer CLS is
  0.034 in all three subsequent runs.

### Lighthouse rerun

Lighthouse 12, default mobile emulation and throttling, on this shared laptop. Fixture
pages use the gzip mock server on the current build; *proxy* is the production build
behind Caddy over HTTPS with the enforced CSP and a real API. Three runs each.

| Page | Performance | A11y | Best practices | SEO | LCP | CLS |
| --- | --- | --- | --- | --- | --- | --- |
| Landing (after preload) | 67, 93, 93 | 100 | 96 | 100 | 2.7–2.8 s | 0 |
| Login (after preload) | 94, 94, 95 | 100 | 96 | 100 | 2.3–2.4 s | 0 |
| Register | 95, 92, 80 | 100 | 96 | 100 | 2.4–2.5 s | 0 |
| Dashboard | 86, 83, 68 | 100 | 100 | 63 | 3.6 s | 0 |
| Explorer, before fix | 61, 59, 65 | 100 | 100 | 63 | 4.3–4.7 s | 0.122–0.142 |
| Explorer, after preload | 55, 62, 53 | 100 | 100 | 63 | 4.6–4.7 s | 0.034 |
| Login via HTTPS proxy | 98, 96, 97 | 100 | 96 | 100 | 2.0–2.1 s | 0 |

Accessibility is 100 everywhere. Run-to-run performance spread is dominated by total
blocking time on this loaded workstation (landing 90 ms–1.7 s), matching the historical
AURA 9 variance. The SEO 63 on authenticated pages comes solely from the `is-crawlable` audit,
which attributes the block to the fixture server's `/robots.txt` response; signed-out
pages pass. Production crawl policy is a deployment decision and was not measured here. **Open:** explorer LCP (~4.6 s) and blocking time from graph
layout on a throttled mobile CPU remain below target; this predates Phase 10 and needs a
focused explorer performance pass, not a release-time patch. Raw reports are under the
ignored `.local/p10b/lighthouse*` directories.

## 10.4 Native developer experience

Added `scripts/dev.ps1`, `scripts/dev.sh` and a shared standard-library Python driver.
Actions: setup, doctor, migrate, api, worker, frontend, db-start and db-stop.
Setup preserves existing `.env`; commands normalize the working directory and report
missing tools and failed subprocesses. PostgreSQL control requires an explicitly selected
initialized development cluster, binds loopback and never creates a public listener.
[Installation and troubleshooting](LOCAL_SETUP.md).

Measured on this workstation:

- `dev.ps1 doctor` against the existing development database **failed correctly** with an
  actionable message: schema at `20261203_0009`, head `20261205_0011`, run migrations.
  `dev.sh migrate` upgraded it; `doctor` then exited 0 through both `dev.ps1` and
  `dev.sh` (only expected development warnings: `APP_ENV`, unset `METRICS_TOKEN`).
- `dev.sh` under Git Bash previously fell through to the Windows Store `python3` stub
  (exit 49). It now uses `backend/.venv/Scripts/python.exe` when present.
- `bash -n scripts/dev.sh` passes. **Linux execution not performed:** the installed
  WSL distribution cannot start (`HCS_E_SERVICE_NOT_AVAILABLE`, Virtual Machine Platform
  not enabled) and no other Linux host is available. A script existing is not an
  installation test.

## 10.5 Deployment

Local isolated acceptance database: `launch_accept`, PostgreSQL 18 on loopback 55432.
Separate `launch_owner` and `launch_app` roles; API/worker configured with `APP_ENV=production`,
HTTPS-only CORS, shared random signing secret and absolute private storage paths.

- Alembic upgrade → check → downgrade base → upgrade → check: **passed**, no drift,
  head `20261205_0011`.
- Runtime-role attempt to disable analysis immutability triggers: **denied as expected**.
- Runtime-role diagnostics: database, head revision, storage and queue checks passed.
- **Local reverse proxy (Caddy, loopback, mkcert certificate):** serves the production
  build and proxies `/api/*` to an `APP_ENV=production` API and worker. Measured on the
  final build: enforced CSP `script-src 'self'` with no inline exception; the light theme
  initializes under it; 0 browser console errors; HSTS, `nosniff`, `no-referrer`,
  `X-Frame-Options: DENY` and a restrictive Permissions-Policy present; hashed assets
  `max-age=31536000, immutable`; plain HTTP on the TLS port rejected (400). `/health` and
  `/ready` pass on the API's loopback port and are intentionally not routed publicly.
  Real-backend Playwright acceptance passes through this proxy. This is production-like,
  **not** a public host: ACME issuance/renewal and a public firewall were not exercised.
- **Backup and restore drill (fresh, this phase):** `pg_dump -Fc` of `launch_accept` as the
  owner plus a copy of snapshot storage; restore into a new database
  (`launch_restore_1796112418`) with `--exit-on-error`; runtime-role diagnostics passed at
  head; `reconcile --verify` verified 1 snapshot, 12 files hashed, 0 failures;
  reconciliation dry run found 0 orphans.
- **Service supervision, partial.** Templates were not installed as scheduled tasks or
  systemd units on this personal workstation. The Windows wrapper was executed directly:
  with valid production settings its preflight passed and it started the API; with an
  unreachable database it refused to start and exited 1 (`Database check failed
  (OperationalError)`), as a supervisor requires. That run took over two minutes because
  diagnostics had no connect timeout; diagnostics now set `connect_timeout=10` (runtime
  engine unchanged) and fail in about 15 s on Windows. A regression test asserts prompt
  failure without credential leakage. **Restart-on-failure, boot start and killed-process
  recovery under a real supervisor remain unverified.**

## 10.6 Open-source readiness

Native onboarding guide added; contributor checks include ESLint, browser testing and
accessibility; security policy distinguishes a release candidate from supported production.
PR template requires measured release evidence. Existing MIT license and Code of Conduct
remain applicable and were reviewed; no license terms or enforcement contacts invented.
README architecture and stale dependency/setup claims are reconciled in this phase.
Screenshots must identify fixture data, and no screenshot proves backend or live AI acceptance.

## 10.7 Measured QA

Evidence is from this Windows checkout (Windows 11, Python 3.14.2, Node 24.19,
PostgreSQL 18.6) on the **final working tree**, after every code change in this phase,
unless marked otherwise. Private logs live under ignored `.local/p10b/`; they are not
release artifacts.

| Gate | Result |
| --- | --- |
| Full PostgreSQL pytest (JUnit) | **389 tests: 388 passed, 1 skipped** (opt-in benchmark), 0 failures, 0 errors; 275 s |
| Ruff `check app tests alembic` (CI scope) | Passed. `ruff format --check` would reformat 109 files; formatting is not a CI gate and was not mass-applied |
| Migrations | Round trip passed on `launch_accept` (§10.5); no migration in this phase; dev database upgraded to head via `dev.sh migrate` |
| ESLint, `tsc -b`, design tokens check | Passed |
| Vitest | 13 files, **101/101 passed** |
| Production build | Passed; main 99.13 kB gzip, Explorer 123.36 kB gzip, Analytics 2.63 kB gzip |
| Playwright (desktop + Pixel 7 mobile, axe) | **27/27 passed** |
| Real-backend acceptance via HTTPS proxy | **1/1 passed** (register, import Python + TypeScript, analyse, graph, flows, AI states) |
| CSP / header probe via proxy | Passed (§10.5) |
| npm audit (`--omit=dev --audit-level=low`; all deps `high`) | 0 vulnerabilities |
| pip-audit `--skip-editable` | No known vulnerabilities; local editable package excluded |
| Lighthouse | Rerun complete (§10.3); explorer CLS fixed; explorer performance below target |
| Backup/restore + snapshot hash verification | Passed (§10.5) |
| Live AI acceptance | **Blocked** (§10.2) |
| PRISM + model registry regression (2026-12-01) | pytest 465 (464 passed, 1 skipped); Vitest 112/112; Playwright 27/27; Ruff, ESLint, tsc, tokens and build passed |

The initial Vitest run had 90 passes and 11 failures: mobile panels were now modal while
tests assumed inline access; viewport setup was corrected. Do not count that run as a pass.
An interrupted test run reached 100% progress but printed no final summary/exit status;
it is not accepted as a completed QA gate.

## 10.8 Release acceptance

- [x] Draft candidate version metadata; API route version remains `v1`.
- [x] Native installation instructions and troubleshooting.
- [x] All local automated QA gates green on the final tree (§10.7).
- [x] Fresh backup/restore with snapshot hashes verified (local acceptance cluster).
- [x] Reverse proxy with enforced CSP and HTTPS on a local production-like host.
- [ ] Live AI in all four modes, citations, cancellation and usage.
- [ ] Public host: trusted certificate issuance and renewal.
- [ ] Production service supervision and recovery from a killed process.
- [ ] Linux native setup execution on a clean host.
- [ ] Final candidate hosted CI and CodeQL, findings reviewed.
- [ ] Owner acceptance and release approval.

## Remaining release blockers

DevTrace is **not production ready**. Each blocker needs an owner action or a host this
workstation does not provide:

1. **Live AI.** Configure any one working provider: OpenAI credit, a `GEMINI_API_KEY`,
   a `GROQ_API_KEY`, or Ollama with a local model ([AI providers](AI_PROVIDERS.md)).
   Confirm `python -m app.ai.smoke` passes, then run the
   [Phase 8 live checklist](PHASE_8_MILESTONES.md#live-provider-gate-pending): all four
   modes, citation navigation, in-flight cancellation and recorded usage/budget.
2. **Supervision.** On the target host, install the systemd units or Task Scheduler
   templates and verify boot start, crash restart, graceful stop and lease recovery
   after killing a worker mid-job ([ops/README.md](../ops/README.md)).
3. **Linux.** Run `bash scripts/dev.sh setup`, `doctor`, `migrate`, and start the
   API/worker/frontend on a clean Linux host (or enable WSL's Virtual Machine Platform).
4. **Public TLS.** Exercise ACME issuance and renewal on the real proxy host.
5. **Hosted CI.** Push the branch and confirm CI and CodeQL pass on the candidate commit.
   Dependabot PR #46 (Lucide `Github` export removal) needs a deliberate migration
   before merging.
6. **Owner approval** of the release, tag and any public deployment.

Non-blocking follow-ups: explorer mobile LCP/blocking time; `ruff format` adoption as a
separate, formatting-only change.

Known functional limitations remain those in the Phase 9 language matrix: Java/Go are
unsupported; dynamic dispatch and framework prefix composition remain unresolved rather
than guessed; HTTP metrics are per API process. Conservative AI budget reservations are
not refunded. See [draft release notes](RELEASE_NOTES.md).
