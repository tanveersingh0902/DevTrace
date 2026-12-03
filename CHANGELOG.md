# Changelog

This project records notable changes using [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [0.9.0-rc.1] — Unreleased

Release candidate. Python package `0.9.0rc1`. API `v1`. Migrations added since 0.8.0: `20261204_0010` (AI) and
`20261205_0011` (statement-level seal guards). [Release notes](docs/RELEASE_NOTES.md).

### Release finalization

- Renumber the release candidate from the unpublished `0.2.0-rc.1` to `0.9.0-rc.1`, so it follows the published
  `v0.8.0`. A test now fails if the version is not newer than the latest published release.
- Release notes document upgrading from and rolling back to `v0.8.0`, including the two new migrations.
- `scripts/release.py` writes `SHA256SUMS` with LF line endings on every platform. A Windows build wrote CRLF, so `sha256sum -c` failed.

### Phase 15 — GENESIS

- Add universal, hash-pinned Python locks (`backend/requirements.lock` for runtime, `backend/requirements-dev.lock` for development). CI, `dev setup` and the operations install now use them with `--require-hashes`. They were verified on Python 3.11 and 3.14.
- Add `scripts/release.py`: reproducible source and frontend archives with `SHA256SUMS`, plus a version-consistency check (`test_release.py`).
- Fix the parser timeout on Windows with Python 3.11. Its monotonic clock ticks every 15.6 ms, so a parse that finished within one tick could overrun a short deadline. Parser supervision now uses `perf_counter`.
- Recommend `AI_RESPONSE_FORMAT=json_schema` for Groq. It removed every validator rejection of GPT-OSS 20B real-question answers. Validation is unchanged.
- Fix an intermittent explorer browser test. The test now focuses the canvas instead of clicking it, because a click could select a moving node that then claimed the first Escape.
- The AI bench now tells apart a model that obeys an injected canary, one that only quotes it, and one that leaks the prompt.
- README, SECURITY, CONTRIBUTING, the documentation index, the PR template and the release notes are rewritten for the release candidate. The API design now documents the additive `user` field on login and refresh. [Release readiness](docs/PHASE_15_MILESTONES.md).

### Phase 14 — ORBIT

- `POST /auth/login` and `/auth/refresh` also return the signed-in `user` (additive). Session restore no longer needs a separate `/auth/me` request, and falls back to it against older servers.
- The project page prefetches the explorer's run and graph summary while the explorer code loads. Each prefetch is used once, expires after 5 s and is cleared on sign-out.
- Add `devtrace_storage_free_bytes`, `devtrace_storage_total_bytes` and `devtrace_database_size_bytes` metrics.
- Add a scheduled backup (`scripts/backup.py`, `ops/systemd/devtrace-backup.timer`) with a checksummed manifest, incremental snapshot mirror and retention, and an [operations runbook](docs/OPERATIONS.md) for install, upgrade, rollback, restore and troubleshooting.
- Production AI is limited to the verified Groq GPT-OSS models. OpenAI (quota exhausted) and Gemini (no key) are disabled in the recommended configuration. [Matrix and evidence](docs/PHASE_14_MILESTONES.md).

### Phase 13 — FORTRESS

- Add a per-account login budget (`LOGIN_ACCOUNT_RATE_LIMIT`, default 20 per window) so rotating client addresses cannot extend password guessing.
- Forbid metadata names as citations in architecture guidance, reducing rejected architecture answers from 6 to 1 of 12. Citation validation is unchanged.
- Warm explorer code during session restore on deep links, and stop requesting the runs list twice.
- Add a worker `MemoryMax`/`TasksMax` backstop, an opt-in least-privilege test mode, a bounded concurrency benchmark and a multi-case AI format evaluation. [Findings and verification](docs/PHASE_13_MILESTONES.md).

### Phase 12 — VELOCITY

- Split explorer canvas and execution-flow downloads, and move large dependency layouts to a Web Worker.
- Batch graph neighborhood and AI evidence lookups, reduce prompt bytes and honor dated provider retry hints. [Measurements and gates](docs/PHASE_12_MILESTONES.md).

### Project PRISM — Multi-provider AI and model registry

- Added Google Gemini (`generateContent`; key sent in a header) and Groq
  (OpenAI-compatible) providers beside OpenAI and Ollama. No new dependencies or migrations.
- Added a model registry with identifiers checked against provider documentation on
  2026-12-01:
  - Gemini 3.8 Flash (preferred default), 3.5 Flash-Lite and 3.1 Pro (preview).
  - Groq GPT-OSS 120B and 20B; Llama 3.3 70B is deprecated and off by default.
  - OpenAI `gpt-4o-mini` (deprecated; shutdown 2027-01-14) and Ollama local models.
- Each registry entry carries its context window, output limit, structured-output and
  reasoning capabilities, lifecycle status and source.
- Operators configure models on the server with `AI_PROVIDERS`, `AI_DEFAULT_MODEL`,
  `AI_MODELS`, `AI_OLLAMA_MODELS` and `AI_MODEL_REGISTRY_FILE` (validated JSON), with no
  code changes. Legacy `AI_PROVIDER`/`AI_MODEL` still work.
- Gemini 3 requests use `thinkingLevel` and `responseJsonSchema`. GPT-OSS requests use low
  `reasoning_effort` and never return reasoning text.
- Each question records its exact model, and the worker uses only that model. A model that
  becomes unavailable fails the question; no other model or provider is substituted.
- Added an accessible model selector (native grouped select) to the assistant. It shows
  capability badges, context and output limits, lifecycle warnings, per-model availability
  and connection state, and where excerpts are sent. Conversations keep their last model.
- Classified provider-specific failures: Gemini HTTP 400 `API_KEY_INVALID`; Gemini/Groq
  daily-quota 429s; model 404/decommissioned; Groq `json_validate_failed`/413/498; long
  `Retry-After`.
- Added `python -m app.ai.smoke --model/--all`, per-model diagnostics and
  [AI providers](docs/AI_PROVIDERS.md) documentation.

### Phase 10 — Project LAUNCH

- Added native Windows/Linux setup, startup, database control and diagnostic commands.
- Completed AURA F4 mobile modal bottom sheets and run-scoped persistent inspector IDs.
- Fixed the theme bootstrap being blocked by the documented self-only script CSP.
- Fixed OpenAI quota exhaustion reported as `type: insufficient_quota` (with a narrower
  `code`) being retried and shown as a rate limit; it now fails once as
  `ai_provider_quota_exhausted`.
- Diagnostics now bound the database connect time, so a supervisor preflight against an
  unreachable database fails in seconds instead of stalling for minutes.
- `scripts/dev.sh` also finds the Windows virtual-environment interpreter under Git Bash.
- Preloaded the Latin JetBrains Mono face, removing the explorer's font-swap layout shift
  (Lighthouse mobile CLS 0.12–0.14 → 0.034).
- Updated onboarding, architecture and release acceptance documentation.
- No API contract or migration change; API `v1` and immutable analyzer versions remain.
- **Not production ready:** see [measured gates and limitations](docs/PHASE_10_MILESTONES.md).

### Added

- **Phase 9 (Project ATLAS).** Python analysis (structure, imports, dependency graph, static calls,
  FastAPI/Flask/Django routes) behind version-pinned language profiles (`structural-2`, `depgraph-2`,
  `flow-2`; earlier versions stay reproducible); Python resolution confidence, re-export following and
  per-language resolution-quality metrics; `python -m app.bench` and an opt-in PostgreSQL benchmark;
  `reconcile --verify` restore check; structured access/job logs, token-protected `/metrics`,
  `python -m app.diagnostics`; production configuration refusal (`APP_ENV=production`); route-wide
  security sweep; CI adds Ruff, pip-audit, npm audit, ESLint, Alembic round trip and Playwright; CodeQL
  and Dependabot; `docs/DEPLOYMENT.md`. Migration `20261205_0011` (statement-level seal guards).
  [Results, benchmarks and release blockers](docs/PHASE_9_MILESTONES.md).

### Changed

- Graph construction is linear (was O(E²): 78 s → 0.5 s at 200 files); structural, graph and flow
  output is published with batched `COPY` (2,000-file jobs: 144/134/39 s → 59/24/18 s).
- Recharts replaced by dependency-free bars (Analytics chunk 118 kB → 2.6 kB gzip).
- Toolchain: Vite 5 → 8, Vitest 2 → 5, `@vitejs/plugin-react` 4 → 6, pytest 9 (clears all npm and
  pip-audit advisories); CI uses Node 22. New runtime dependency `tree-sitter-python==0.25.0`.
- AI questions are interleaved with analysis jobs instead of waiting for an empty queue.

### Added (Phase 8)

- Phase 8.1 internal AI foundation: provider-neutral OpenAI/local Ollama JSON adapters,
  server-only settings, bounded I/O/retries/rates, response validation, cancellation
  cleanup, automated transport tests and a real-provider smoke CLI. Disabled by default.
  [Actual results and remaining gates](docs/PHASE_8_MILESTONES.md).
- Phase 8.2–8.7 grounded assistant: snapshot-scoped graph/flow-aware retrieval; validated
  citations with fact/inference/abstention; private persisted conversations with SSE,
  cancellation, usage and rolling 24-hour budgets (`/ai/status`); Aurora AI workspace with
  contextual questions and clickable citations; architecture, file/symbol, flow and impact
  question types; prompt-injection, redaction and isolation regression tests (migration
  `20261204_0010`). Live-provider acceptance pending: OpenAI HTTP 429, Ollama not installed.

## [0.8.0] — 2026-11-30

Published as the GitHub release and annotated tag `v0.8.0` ("DevTrace — Project AURA"), with no attached artifacts.
The tag points to `0eee93d` on the `aura/03-09-complete-transformation` branch. Its tree is identical to `main`
commit `573f5d3` (#32). The package metadata in that tag still read `0.1.0`. Migration head: `20261203_0009`.
This section lists everything up to and including that release.

### Added

- **Project AURA 3–9 (Obsidian Aurora UI).** Full report, test results and limitations: [docs/ui-ux/AURA_3_9.md](docs/ui-ux/AURA_3_9.md).
  - App shell: collapsible navigation rail (`Ctrl/⌘ B`, persisted), route-derived breadcrumbs and page titles, skip link, focus moved to the page heading after navigation, mobile navigation sheet, account menu with copyable account ID.
  - `Ctrl/⌘ K` command palette (cmdk): pages, the first page of projects, the current project's repositories, explorer graph-node search through the existing search endpoint, theme, shortcuts and contextual explorer commands. Keyboard shortcuts dialog.
  - Redesigned dashboard, project overview, members table, settings danger zone, repository list and detail (summary header with an "Open explorer" call to action), import dropzone, unified job stepper, relative times with absolute tooltips, copyable IDs, skeleton loading, empty and error states, Sonner success notifications.
  - Accessible confirmation dialog (`lib/confirm.ts`) replacing every `window.confirm`.
  - IDE explorer workspace (React Resizable Panels): resizable and collapsible controls, canvas, analysis and inspector panels with layouts persisted under `devtrace.ui.explorer.*`, editor-style tabs for inspected items, split analysis panel, focus mode, canvas context menus, scoped canvas shortcuts, stacked layout below 1024 px.
  - Execution flow now uses the same workspace, node cards, legend, minimap and fullscreen as the dependency view, with an accessible relationship list instead of a long select; switching views restores the dependency view state.
  - Recharts analytics with table equivalents, expandable findings and per-node insights derived deterministically from graph metrics (labelled "Not AI-generated"), Shiki syntax highlighting of relationship evidence and call expressions (rendered as React text, never HTML).
  - Motion (`motion/react`, LazyMotion): section page transitions, sliding tab indicators, staggered lists, panel entry; everything honours `prefers-reduced-motion`.
  - Public landing page (tagline "Understand your code. Trace every connection."), interactive product preview, feature bento grid and open-source section; branded split-screen sign-in and registration. Brand effects adapted from Magic UI (DotPattern, BorderBeam, Bento Grid) and Aceternity UI (Spotlight) as CSS-only copy-ins.
  - Playwright browser suite (`npm run test:e2e`, 23 tests, desktop and mobile, axe WCAG 2.2 AA checks, console-error guard) against a fixture mock API (`scripts/mock-api.mjs`), `robots.txt`.

### Changed

- `/` shows the public landing page to signed-out visitors (signed-in visitors still go to `/dashboard`; protected routes still redirect to `/login`). All other routes, URL query keys, API calls and auth flows are unchanged.
- "Sign out" moved into the account menu. Destructive and cancel actions confirm in a dialog instead of the browser prompt.
- The signed-in application, landing page, command palette, charts and Shiki load as separate chunks; the first-paint bundle is 100.7 kB gzip (AURA 2: 143.4 kB).
- New frontend dependencies: `cmdk`, `react-resizable-panels`, `recharts`, `shiki`, `motion`, `@radix-ui/react-context-menu`; dev: `@playwright/test`, `@axe-core/playwright`.

- A separate `EXECUTION_FLOW` job builds immutable `flow-1` results from verified snapshots. The explorer shows inferred call sites, route handlers, recursive components, bounded paths and evidence. Migration `20261203_0009` adds flow storage. [Phase 7 milestones](docs/PHASE_7_MILESTONES.md)

- Phase 6 adds the interactive architecture explorer: repository-scoped analysis runs and submission, structural and graph job polling with cancel/retry by role, a lazy-loaded React Flow canvas with dagre layout, custom file/module/symbol/external/unresolved nodes, parallel-preserving directed edges with multiplicity, confidence, resolution and type-only styling, minimap, controls, fit view and fullscreen, debounced search, file tree, node/relationship/type-only filters, bounded neighborhood focus and expansion, node and relationship inspectors with one-based source lines and evidence, metrics, coupling and circular dependency highlighting, deep links and truncation notices. [Explorer contract](docs/PHASE_6_MILESTONES.md)
- `GET /analysis-runs` accepts optional `repository_source_id` and `snapshot_id` filters for repository-scoped run navigation.

- Phase 5 adds the deterministic JS/TS dependency resolver (relative/extension/index probing, named/default/namespace/side-effect/`import = require`, aliases, re-exports, type-only vs value semantics, external packages, ambiguous and unresolved references, and passive JSONC `tsconfig.json`/`jsconfig.json` path aliases), NetworkX `MultiDiGraph` builder with coupling metrics and SCC circular dependency detection, durable `DEPENDENCY_GRAPH` worker processing with immutable PostgreSQL storage (`20261202_0008`), bounded explorer APIs and typed frontend contracts for Phase 6. [Dependency graph contract](docs/PHASE_5_MILESTONES.md)
- Phase 4 adds snapshot-scoped JavaScript and TypeScript structural records, parser diagnostics, isolated parsing and project-scoped analysis runs (`structural-1`). Revision `20261201_0007` extends the durable job queue. [Analyzer contract](docs/PHASE_4_MILESTONES.md)

- Browser repository intake: project-scoped repository list and CRUD, GitHub imports with an optional branch, tag or commit, ZIP upload with measured progress, bounded job polling, cancellation, retry, import history and snapshot metadata.
- Durable PostgreSQL import jobs and an independent worker (`python -m app.workers`) with SKIP LOCKED claims, heartbeated leases, fencing, bounded retries with backoff, cancellation, crash recovery and idempotent submission. Revision `20261130_0006` adds `jobs` and `job_attempts`.
- Storage reconciliation (`python -m app.workers.reconcile`) with a default dry run, upload retention and orphan cleanup.
- Staged ZIP uploads, shared source archive validation and inventory, internal snapshot publication and project-scoped snapshot metadata reads.

- Internal acquisition of commit-pinned public GitHub ZIPs with bounded streaming, verified HTTPS destinations, scoped temporary files and an opt-in operator smoke test.
- Project-scoped GitHub and ZIP repository registration, audited metadata management and a PostgreSQL schema for immutable snapshot metadata in revision `20261129_0005`.
- Browser registration, sign-in, protected project dashboard, project settings and membership management. HTTPS session restoration serializes refresh across tabs, and logout clears the workspace across tabs.

- Project and membership APIs with four project roles, atomic ownership transfer and audited authorization failures. Revision `20261128_0004` enforces one owner per project.

- Login, current-user lookup, rotating refresh cookies, session revocation and replay detection backed by PostgreSQL. Migration `20261128_0003` adds refresh families and token history.

- React dashboard shell and FastAPI foundation with liveness, database readiness, and API metadata endpoints.
- PostgreSQL account registration with Argon2id passwords, registration audit events, shared rate limits, and reversible Alembic migrations.
- MIT license, community policies, contributor guide, public roadmap, issue forms, and a pull request template.
- Separate backend and frontend CI jobs covering migrations, PostgreSQL integration tests, TypeScript, frontend tests, and the production build.

### Fixed

- ZIP uploads no longer block the API event loop while waiting for the project write lock. A concurrent read holding the project share lock could previously freeze every request.
- Sign-in after session restoration keeps explorer deep-link query strings.

### Changed

- Repository status now follows the import lifecycle: REGISTERED, PENDING, FETCHING, READY, FAILED.
- `SnapshotProcessor` accepts ref override, stage, checkpoint and in-transaction finalize hooks.
- Reworked the README around the implemented milestone and the Windows PowerShell development workflow.
- Documented database pool settings and Vite environment loading, consolidated ignore rules, and added editor defaults.

[0.9.0-rc.1]: https://github.com/tanveersingh0902/DevTrace/compare/v0.8.0...HEAD
[0.8.0]: https://github.com/tanveersingh0902/DevTrace/releases/tag/v0.8.0
