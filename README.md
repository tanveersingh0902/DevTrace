# DevTrace

[![CI on main](https://github.com/tanveersingh0902/DevTrace/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/tanveersingh0902/DevTrace/actions/workflows/ci.yml)
[![License MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

DevTrace is an open-source project for understanding how a codebase fits together. Its vision is a navigable map of files, symbols, and dependencies, with AI explanations that cite a specific repository revision.

Phase 10 is preparing **0.2.0-rc.1**, not a production release. See the
[measured acceptance gates](docs/PHASE_10_MILESTONES.md), [draft release notes](docs/RELEASE_NOTES.md),
and [Windows/Linux native setup](docs/LOCAL_SETUP.md).

## The problem

Tracing a request through an unfamiliar repository often means following imports by hand and checking whether an architecture diagram still matches the code. DevTrace aims to let a developer follow those relationships back to the source lines that support them.

## What works today

- A premium, keyboard-first workspace ("Obsidian Aurora", Project AURA 3–9): a public landing page, branded sign-in, a collapsible navigation rail with breadcrumbs, a `Ctrl/⌘ K` command palette, and an IDE-style explorer. The explorer has resizable and collapsible panels, editor-style tabs, focus mode, context menus, dependency-free analytics charts, expandable findings and Shiki-highlighted evidence. Dark, light and system themes; WCAG 2.2 AA checked with axe. [AURA 3–9 report](docs/ui-ux/AURA_3_9.md) · [Design system](design-system/MASTER.md)

![DevTrace architecture explorer, dark theme](docs/ui-ux/aura9/desktop-dark-10-explorer-dependencies.png)

- Open a completed run, switch to **Execution flow**, and generate the flow as a member. Follow a route to its handler, inspect incoming or outgoing calls, and review the source evidence for unresolved calls. Viewers can explore published results. [Phase 7 milestones](docs/PHASE_7_MILESTONES.md)
- An interactive architecture explorer in the browser. From a repository page, members analyze a snapshot, generate its dependency graph and follow both jobs live; everyone in the project can then pan, zoom and search a React Flow canvas of files, modules, symbols, packages and unresolved references, filter by node and relationship kind or hide type-only imports, explore bounded incoming/outgoing neighborhoods, inspect source lines and evidence for any relationship, and highlight circular dependencies. Every view is a shareable deep link and states when it is bounded by server limits. [Phase 6 explorer](docs/PHASE_6_MILESTONES.md)
- Members can build versioned dependency graphs (`depgraph-1`) asynchronously from completed structural analysis runs using durable worker jobs, then inspect graph summaries, coupling metrics, circular dependencies, bounded BFS neighborhoods, paginated nodes/edges/files/symbols, and relationship source evidence through the explorer API. [Phase 5 specification and Phase 6 handoff](docs/PHASE_5_MILESTONES.md)
- Members can start structural analysis of a published snapshot through the API. Viewers can poll its status and see extraction counts and diagnostics. The worker indexes JavaScript, JSX, TypeScript, TSX and (Phase 9) Python, including FastAPI, Flask and Django route entry points. [Language matrix](docs/PHASE_9_MILESTONES.md#supported-language-capability-matrix) [Phase 4 contracts and smoke test](docs/PHASE_4_MILESTONES.md)

- Repository intake in the browser. Owners and admins register public GitHub repositories or ZIP archives, import a branch, tag or commit, upload ZIPs with progress, and cancel or retry imports. All members see status, import history and immutable snapshot metadata. [Intake UI](docs/PHASE_3_MILESTONES.md#m5-repository-intake-ui)
- Durable PostgreSQL import jobs processed by independent worker processes, with leases, fencing, bounded retries, cancellation and crash recovery. Imported code is never executed. [Jobs API](API_DESIGN.md#durable-import-jobs) · [Guarantees](docs/PHASE_3_MILESTONES.md#m4-durable-jobs-and-workers)
- Public GitHub acquisition pinned to a verified commit, secure ZIP validation and content-addressed snapshots. Optional fixture smoke test: `.\backend\.venv\Scripts\python.exe -m app.acquisition.smoke`. [Acquisition limits](docs/PHASE_3_MILESTONES.md#github-acquisition)
- A browser workspace with registration, sign-in, a paginated project dashboard, project settings, membership controls and ownership transfer.
- A FastAPI service with liveness (`/health`), PostgreSQL readiness (`/ready`), version metadata (`/api/v1`), request IDs, and structured errors.
- Account registration at `POST /api/v1/auth/register`. It normalizes email addresses, enforces uniqueness in PostgreSQL, hashes passwords with Argon2id, and commits the account and audit event together. PostgreSQL also stores the per-client registration limit.
- Authenticated API sessions with JWT access, refresh rotation, logout, and current-user lookup. [Session API and walkthrough](API_DESIGN.md#authentication-sessions)
- Alembic migrations and PostgreSQL integration tests for registration, concurrency, audit rollback, rate limiting, and migration round trips.

- Authenticated project creation, membership management and ownership transfer. [Project API and walkthrough](API_DESIGN.md#project-management)

## Planned features and roadmap

Phase 9 (Project ATLAS) adds Python analysis, large-repository performance work, restore verification,
metrics and diagnostics, a security sweep, CI/CD and a native production guide:
[Phase 9 report](docs/PHASE_9_MILESTONES.md) · [Deployment](docs/DEPLOYMENT.md). Operator checks:
`python -m app.diagnostics`, `python -m app.workers.reconcile --verify`, `python -m app.bench`.

Phase 8 adds a grounded AI assistant (Explorer → **AI assistant**). It explains files,
symbols, architecture, execution flows and potential change impact, and every claim cites
verified lines of the pinned snapshot. It is disabled by default (`AI_PROVIDER=disabled`)
and runs on the existing worker. Supported providers are OpenAI, Google Gemini, Groq and
loopback Ollama, through a server-configured model registry with a per-question model selector.
Gemini Flash is the preferred default, and a question is never silently moved to another model
([provider guide](docs/AI_PROVIDERS.md)). Live-provider acceptance is **pending**: no provider
has passed a live smoke test on this workstation. See [Phase 8 milestones](docs/PHASE_8_MILESTONES.md)
for settings, the Windows smoke command, limits and the live acceptance steps. Provider keys belong only in
the backend environment, never browser `VITE_` variables or committed files.

Phase 4 merged through PR #21 (`e2be06d`) and Phase 5 through PR #23 (`a0791f0`), both with passing hosted CI. Phase 6 merged in PR #25 at `9968c94` with successful hosted CI (272 backend tests and 55 frontend tests). Phase 7 adds static execution-flow exploration. [Phase 7 milestones](docs/PHASE_7_MILESTONES.md) [Public roadmap](ROADMAP.md) · [Verification history](DEVELOPMENT_STATUS.md)

## Stack and architecture

| Layer | Current implementation |
| --- | --- |
| Browser | React, TypeScript, React Router, Vite, Tailwind CSS (Obsidian Aurora tokens), shadcn/ui on Radix, Axios, React Flow (`@xyflow/react`), dagre layout, React Resizable Panels, cmdk, dependency-free analytics, Shiki, Motion, Sonner, Lucide |
| API & Worker | Python, FastAPI, Pydantic Settings, Argon2id, Tree-sitter, NetworkX |
| Persistence | PostgreSQL, SQLAlchemy 2, psycopg 3, Alembic |
| Verification | pytest, Vitest, React Testing Library, Playwright, axe-core, Lighthouse, ESLint, TypeScript compiler |

The backend is a modular monolith. PostgreSQL coordinates durable jobs; the worker handles import, analysis and AI generation.

```mermaid
flowchart LR
    Browser[Browser] -->|HTTPS| Proxy[Reverse proxy]
    Proxy --> UI[Static React app]
    Proxy --> API[FastAPI]
    API --> DB[(PostgreSQL)]
    Worker[Durable worker] --> DB
    Worker --> Storage[Immutable snapshots]
    API --> Storage
    Worker --> Provider[OpenAI / Gemini / Groq or loopback Ollama]
```

The design documents describe the worker, graph, and AI boundaries as well as the current API and schema. [Architecture](ARCHITECTURE.md) · [API design](API_DESIGN.md) · [Database design](DATABASE_DESIGN.md)

## Repository structure

```text
.github/             Issue forms, pull request template, and CI
backend/
  app/               API routes, services, repositories, models, analysis, dependencies, workers, and settings
  alembic/           Migration environment and versioned revisions
  tests/             Unit, API, PostgreSQL, and migration tests
  pyproject.toml     Python runtime and development dependencies
frontend/
  src/               React app, dashboard, components, API client, and tests
  package-lock.json  npm dependency lockfile
docs/                Phase reports, native setup, deployment and release gates
```

## Local development on Windows

Install Git, a standalone Python 3.11+ with the Windows launcher, Node.js 22+ with npm, and a local PostgreSQL 16+ server with its command-line tools on `PATH`. Run the examples in PowerShell. Start in the repository root unless a command changes directory.

```powershell
git clone https://github.com/tanveersingh0902/DevTrace.git
Set-Location DevTrace
py -3 -m venv backend/.venv
.\backend\.venv\Scripts\python.exe -m pip install -e "./backend[dev]"
```

### PostgreSQL and environment variables

Start your installed PostgreSQL service using Windows Services. For a new setup, run the commands below as the PostgreSQL administrator and choose a local password for the `devtrace` login. Reuse the role and databases if you already created them.

```powershell
createuser -h localhost -U postgres --pwprompt devtrace
createdb -h localhost -U postgres --owner=devtrace devtrace
createdb -h localhost -U postgres --owner=devtrace devtrace_test
if (!(Test-Path .env)) { Copy-Item .env.example .env }
```

Edit the root `.env` before starting the API. Use a URL-encoded password in the database URL. [Configuration example](.env.example)

| Setting | Purpose |
| --- | --- |
| `DATABASE_URL` | API and Alembic connection, e.g. `postgresql+psycopg://devtrace:YOUR_ENCODED_PASSWORD@localhost:5432/devtrace` |
| `TEST_DATABASE_URL` | Shell variable used by pytest. Use a separate local database ending in `_test` whose owner can create schemas. |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `POSTGRES_PORT` | Describe local database settings. Set up the server and login using PostgreSQL tools and keep `DATABASE_URL` in sync. |
| `APP_ENV`, `APP_NAME`, `API_V1_PREFIX`, `LOG_LEVEL` | Application environment, title, versioned route prefix, and log level |
| `CORS_ORIGINS` | Comma-separated browser origins, default `http://localhost:5173` |
| `DATABASE_POOL_SIZE`, `DATABASE_MAX_OVERFLOW` | SQLAlchemy pool capacity and additional connections, default 5 and 10 |
| `REGISTRATION_RATE_LIMIT`, `REGISTRATION_RATE_WINDOW_SECONDS` | Registration attempts per client and window, default 5 per 3,600 seconds |
| `SNAPSHOT_STORAGE_ROOT` | Private absolute directory for snapshots and staged uploads, shared by the API and workers. Defaults to `.local/snapshots` under the current directory |
| `JOB_*`, `WORKER_POLL_SECONDS`, `UPLOAD_RETENTION_HOURS`, `STORAGE_GRACE_HOURS` | Worker leases, retries, limits and storage retention. [Defaults](docs/PHASE_3_MILESTONES.md#m4-durable-jobs-and-workers) |
| `VITE_API_BASE_URL` | Optional public HTTPS API origin compiled into the frontend. The default uses the browser origin. The local Vite server forwards `/api` to FastAPI on loopback. |

### Migrate and start the backend

```powershell
$python = '.\backend\.venv\Scripts\python.exe'
& $python -m alembic -c backend/alembic.ini upgrade head
& $python -m alembic -c backend/alembic.ini current
$env:CORS_ORIGINS = 'https://localhost:5173'
$env:JWT_SIGNING_SECRET = & $python -c "import secrets; print(secrets.token_urlsafe(48))"
& $python -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000 --reload --no-proxy-headers
```

Alembic creates the account, session, project, audit, repository and job tables. The local startup command uses the peer address for rate limiting. In a second PowerShell window, open `http://localhost:8000/docs` or check the running API.

```powershell
Invoke-RestMethod http://localhost:8000/health
Invoke-RestMethod http://localhost:8000/ready
```

The local startup command generates a signing key for that server run. Keep a stable private signing key in your deployment secret store across restarts and workers.

To try registration, submit an example account to the local API.

```powershell
$body = @{
  email = 'person@example.com'
  password = 'example passphrase for local testing'
  display_name = 'Person'
} | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri http://localhost:8000/api/v1/auth/register -ContentType 'application/json' -Body $body
```

A successful request returns HTTP 201 with public user fields. Duplicate emails return 409, invalid fields return 422, and exhausted rate limits return 429 with `Retry-After`.

### Start the browser workspace over HTTPS

Use a recent Chrome, Edge, Firefox or Safari with Web Locks and first-party storage
available. The frontend and API share one public origin. Vite terminates TLS and
proxies `/api` to the loopback-only FastAPI process from the preceding section.
Keep `VITE_API_BASE_URL` unset for this setup. Open the site consistently as
`https://localhost:5173` so the cookie, Web Lock and trusted origin match.

From the repository root in a second PowerShell window, use an installed `mkcert`
to create a trusted localhost certificate. On a new workstation with WinGet, install
the tool with `winget install --id FiloSottile.mkcert -e` and reopen PowerShell.
The first-time `mkcert -install` step adds the local development CA to your trust store.
Keep its private key on the workstation. [mkcert documentation](https://github.com/FiloSottile/mkcert) · [WinGet package](https://github.com/microsoft/winget-pkgs/tree/master/manifests/f/FiloSottile/mkcert)

```powershell
New-Item -ItemType Directory -Force .local/tls | Out-Null
mkcert -install
mkcert -cert-file .local/tls/localhost.pem -key-file .local/tls/localhost-key.pem localhost
Set-Location frontend
npm.cmd ci
npm.cmd run dev
```

Vite uses `.local/tls/localhost.pem` and `localhost-key.pem` automatically. Set
`DEVTRACE_TLS_CERT` and `DEVTRACE_TLS_KEY` only to use certificates stored elsewhere.
Vite prints the origin it serves at startup, and `CORS_ORIGINS` in the root `.env` must
list exactly that origin. For subsequent starts, run the dev server. Visit
`https://localhost:5173/register`. The account menu shows the signed-in user's UUID
for direct membership assignment. [Manual browser checklist](docs/PHASE_2_MILESTONES.md#manual-browser-acceptance)

### Start the import worker

Imports stay QUEUED until a worker runs. In a third PowerShell window at the repository root:

```powershell
$python = '.\backend\.venv\Scripts\python.exe'
& $python -m app.workers
```

Open more windows for more concurrency. Ctrl+C stops a worker after its current job.
Add `--drain` to exit once nothing is claimable. Start the API and every worker from the
repository root, or set one absolute `SNAPSHOT_STORAGE_ROOT` for all of them. To review
storage, run `& $python -m app.workers.reconcile`. It is a dry run. Add `--apply` to
delete eligible entries.

### Daily startup on Windows

Run each block in its own PowerShell window from the repository root.

```powershell
# 1. PostgreSQL (Administrator window). Service names include the version, e.g. postgresql-x64-18.
Get-Service postgresql* | Start-Service

# 2. API
$python = '.\backend\.venv\Scripts\python.exe'
& $python -m alembic -c backend/alembic.ini upgrade head
Remove-Item Env:CORS_ORIGINS -ErrorAction SilentlyContinue   # use CORS_ORIGINS from the root .env
$env:JWT_SIGNING_SECRET = & $python -c "import secrets; print(secrets.token_urlsafe(48))"
& $python -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000 --no-proxy-headers

# 3. Worker
& '.\backend\.venv\Scripts\python.exe' -m app.workers

# 4. Frontend (serves HTTPS automatically when the mkcert files exist in .local/tls)
Set-Location frontend
npm.cmd run dev
```

If sign-in reports that the API does not trust this page's address, the origin Vite printed
(`DevTrace frontend origin: …`) is missing from the API's trusted origins (`trusted browser origins: …`
in the API log). Keep `CORS_ORIGINS` in the root `.env` only. A value set in the shell overrides `.env`;
clear it with `Remove-Item Env:CORS_ORIGINS` before starting the API. When Vite serves `http://` because
`.local/tls` has no certificate, create one with mkcert (above).

Open `https://localhost:5173`, then select a project and its **Repositories** tab. After an import, choose a snapshot under **Structural analysis and architecture explorer**, select **Analyze snapshot**, then **Generate graph** to open the explorer.

## Verification

From the root, set the test URL **in the shell** and replace the password placeholder. Each PostgreSQL test migrates a randomly named schema and removes it after the test. Use a dedicated test database.

```powershell
$python = '.\backend\.venv\Scripts\python.exe'
$env:TEST_DATABASE_URL = 'postgresql+psycopg://devtrace:YOUR_ENCODED_PASSWORD@localhost:5432/devtrace_test'
& $python -m pytest backend/tests -ra
& $python -m alembic -c backend/alembic.ini check
```

The drift check uses `DATABASE_URL` and requires the development database to be at the migration head. For a quick run without PostgreSQL, use `& $python -m pytest backend/tests -m "not postgres"`. The full suite skips database cases if the test URL is absent.

After installing the frontend dependencies, run the checks from `frontend`.

```powershell
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run test -- --run
npm.cmd run build
```

Browser regression tests (Playwright) run the production build against a fixture-backed mock API in `scripts/mock-api.mjs`, so they need no backend, database or credentials. They use the installed Google Chrome, so no browser download is needed. Each test also runs axe (WCAG 2.2 AA) and fails on application console errors. Reports go to `.local/playwright/`.

```powershell
npm.cmd run build
npm.cmd run test:e2e           # desktop and mobile regression suite
npm.cmd run mock               # optional: browse the build with fixtures at http://localhost:4173
```

`npm.cmd run test:visual` captures the screenshot set used in [docs/ui-ux](docs/ui-ux/AURA_3_9.md). Build with `VITE_ENABLE_SHOWCASE=true` to include the design-system showcase checks (focus visibility, reduced motion, theme flash and live contrast).

CI runs backend, frontend and Playwright jobs on pushes and pull requests targeting `main`, with separate CodeQL and Dependabot workflows. The Phase 9 baseline passed hosted CI; Phase 10 requires a new run after owner-approved publication. [CI workflow](.github/workflows/ci.yml)

## Contributing

Use the issue forms for bugs and proposals. The contributor guide covers branch setup, tests, and pull request review. [Contributing](CONTRIBUTING.md) · [Code of conduct](CODE_OF_CONDUCT.md) · [Changelog](CHANGELOG.md)

## Security

Report suspected vulnerabilities privately and redact sensitive data from examples. [Security policy](SECURITY.md)

## License

Copyright (c) 2026 Tanveer Singh. DevTrace is distributed under the [MIT License](LICENSE).
