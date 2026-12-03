# DevTrace

[![CI on main](https://github.com/tanveersingh0902/DevTrace/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/tanveersingh0902/DevTrace/actions/workflows/ci.yml)
[![License MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

DevTrace turns a source repository into a navigable architecture map. It imports a repository as an immutable
snapshot, parses it without executing it, and lets you explore files, modules, symbols, dependencies and execution
flows in the browser. An optional AI assistant answers questions about the code, and every claim it makes cites
verified source lines from that exact snapshot.

**Status:** release candidate **0.9.0-rc.1**, which follows the published
[v0.8.0](https://github.com/tanveersingh0902/DevTrace/releases/tag/v0.8.0). The software is feature-complete for
this release and verified on native Windows with PostgreSQL. Production hosting (Linux, systemd, TLS) has not been
verified yet. See [release finalization](docs/RELEASE_FINALIZATION.md) for the exact gates and the
[release notes](docs/RELEASE_NOTES.md) for upgrading from v0.8.0.

![Architecture explorer, dark theme](docs/ui-ux/aura9/desktop-dark-10-explorer-dependencies.png)

## Why DevTrace

- **Evidence, not guesses.** Every relationship in the graph links to the import, call or route declaration that
  produced it, and AI answers are rejected unless each claim cites real lines from the pinned snapshot.
- **Immutable, reproducible results.** Snapshots are content-addressed, and analysis, graph and flow results are
  sealed at the database level and versioned (`structural-2`, `depgraph-2`, `flow-2`), so a shared link always
  shows the same thing.
- **Imported code is never executed.** Tree-sitter parsing runs in a supervised, memory-limited child process. ZIP
  and GitHub intake are hardened against path traversal, archive bombs and SSRF.
- **Bounded by design.** Every graph view, neighbourhood and AI request has explicit server limits, and the UI says
  when a view is truncated.
- **Native, simple to operate.** One FastAPI service, worker processes and PostgreSQL. No Docker, message broker,
  cache cluster or graph database.
- **Accessible, keyboard-first workspace.** A command palette (`Ctrl/⌘ K`), an IDE-style explorer with resizable
  panels and focus mode, dark, light and system themes, and WCAG 2.2 AA checks with axe in every browser test.

## Features

| Area | What you can do |
| --- | --- |
| Projects | Register, sign in, create projects, invite members as owner, admin, member or viewer, and transfer ownership |
| Intake | Import public GitHub repositories (branch, tag or commit, pinned to a verified commit) or upload ZIP archives with progress, cancel and retry |
| Analysis | Index JavaScript, JSX, TypeScript, TSX and Python, including FastAPI, Flask, Django and Express-style route entry points |
| Dependency explorer | Pan, zoom and search a graph of files, modules, symbols, packages and unresolved references. Filter by kind, explore incoming and outgoing neighbourhoods, inspect evidence, highlight circular dependencies, and share deep links |
| Execution flow | Follow a route to its handler, walk static call chains and review unresolved calls with their source evidence |
| AI assistant (optional) | Ask about a file, symbol, architecture, flow or change impact. Answers stream live, cite verified lines, persist per snapshot and never silently switch models |
| Operations | Health and readiness probes, token-guarded Prometheus metrics, structured JSON logs, preflight diagnostics, scheduled backups and restore verification |

<table><tr>
<td><img src="docs/ui-ux/aura9/desktop-dark-12-explorer-execution-flow.png" alt="Execution flow view" width="420"></td>
<td><img src="docs/ui-ux/aura9/desktop-light-11-explorer-node-inspector.png" alt="Node inspector, light theme" width="420"></td>
</tr><tr>
<td><img src="docs/ui-ux/aura9/desktop-dark-09-repository-detail.png" alt="Repository intake and snapshots" width="420"></td>
<td><img src="docs/ui-ux/aura9/desktop-dark-03-dashboard.png" alt="Project dashboard" width="420"></td>
</tr></table>

## Architecture

```mermaid
flowchart LR
    Browser[Browser] -->|HTTPS| Proxy[Reverse proxy]
    Proxy --> UI[Static React app]
    Proxy -->|/api| API[FastAPI]
    API --> DB[(PostgreSQL)]
    Worker[Worker processes] --> DB
    Worker --> Storage[Immutable snapshot storage]
    API --> Storage
    Worker -.optional.-> Provider[AI provider]
```

The backend is a modular monolith. PostgreSQL is both the system of record and the job queue. Workers claim jobs
with fenced leases, so a crashed worker's job is recovered without running twice. Import, analysis, graph, flow and
AI generation all run on the same workers. Details: [architecture](ARCHITECTURE.md), [API](API_DESIGN.md) and
[database](DATABASE_DESIGN.md).

| Layer | Technology |
| --- | --- |
| Browser | React 18, TypeScript, React Router, Vite, Tailwind CSS with the "Obsidian Aurora" design tokens, Radix/shadcn, React Flow, dagre, cmdk, Shiki, Motion |
| API and workers | Python 3.11+, FastAPI, Pydantic, SQLAlchemy 2, psycopg 3, Alembic, Tree-sitter, NetworkX, Argon2id |
| Data | PostgreSQL 16+ (verified on 18), content-addressed snapshot storage on the local filesystem |
| AI providers | Groq (verified), with OpenAI, Google Gemini and loopback Ollama integrations available but disabled by default |
| Quality | pytest, Vitest, Testing Library, Playwright with axe-core, Lighthouse, Ruff, ESLint, pip-audit, npm audit, CodeQL |

## Quick start (native, Windows or Linux)

Prerequisites: Git, Python 3.11+, Node.js 22+, PostgreSQL 16+ with its command-line tools on `PATH`, and
[mkcert](https://github.com/FiloSottile/mkcert) for local HTTPS.

```powershell
git clone https://github.com/tanveersingh0902/DevTrace.git
cd DevTrace
./scripts/dev.ps1 setup          # Linux: bash scripts/dev.sh setup
```

`setup` creates `backend/.venv`, installs Python packages from the hashed lock and npm packages from
`package-lock.json`, and copies `.env.example` to `.env` if you don't have one. Then:

1. Create a PostgreSQL role and the `devtrace` and `devtrace_test` databases, and set `DATABASE_URL` in `.env`
   ([PostgreSQL steps](docs/LOCAL_SETUP.md#postgresql)).
2. Create a local certificate once:
   `mkcert -install` and then
   `mkcert -cert-file .local/tls/localhost.pem -key-file .local/tls/localhost-key.pem localhost`.
3. Run each of these in its own terminal (`bash scripts/dev.sh …` on Linux):

```powershell
./scripts/dev.ps1 migrate        # apply database migrations
./scripts/dev.ps1 doctor         # check configuration, database and storage
./scripts/dev.ps1 api            # FastAPI on 127.0.0.1:8000
./scripts/dev.ps1 worker         # processes imports, analysis, graphs and AI questions
./scripts/dev.ps1 frontend       # https://localhost:5173
```

Open `https://localhost:5173`, create an account, then create a project.

The full guide is [docs/LOCAL_SETUP.md](docs/LOCAL_SETUP.md). It covers a private PostgreSQL cluster, Linux
specifics and every command.

## Configuration

Settings come from environment variables or the root `.env` (see [.env.example](.env.example)). The essentials:

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | `postgresql+psycopg://user:ENCODED_PASSWORD@127.0.0.1:5432/devtrace` |
| `JWT_SIGNING_SECRET` | Random secret of 32 or more characters. Required in production |
| `CORS_ORIGINS` | The exact browser origin(s), e.g. `https://localhost:5173` |
| `SNAPSHOT_STORAGE_ROOT`, `ACQUISITION_TEMP_DIR` | Private directories shared by the API and workers |
| `AI_PROVIDERS` | Empty (AI off, the default) or e.g. `groq`. See below |
| `METRICS_TOKEN` | Enables `GET /metrics` for your monitoring system |

**AI is off by default.** To enable the verified configuration:

```ini
AI_PROVIDERS=groq
GROQ_API_KEY=...
AI_MODELS=groq:openai/gpt-oss-20b,groq:openai/gpt-oss-120b
AI_DEFAULT_MODEL=groq:openai/gpt-oss-20b
AI_RESPONSE_FORMAT=json_schema
```

`json_schema` has Groq enforce the answer shape. Without it, GPT-OSS 20B sometimes omits a required field and the
answer is rejected ([Phase 15 measurements](docs/PHASE_15_MILESTONES.md#ai-verification)).

Keys belong only in the backend environment, never in `VITE_*` variables. Providers, models, budgets and limits
are covered in the [AI provider guide](docs/AI_PROVIDERS.md).

## Using DevTrace

1. **Create a project** on the dashboard and invite collaborators from **Members**.
2. **Add a repository** under **Repositories**: a public GitHub URL, or a ZIP upload.
3. **Import a snapshot.** The worker downloads or extracts it, validates it and seals it.
4. **Analyze** the snapshot, then **Generate graph** to open the architecture explorer.
5. **Explore.** Use search (`Ctrl/⌘ F` in the explorer), filters, node neighbourhoods, the inspector, focus mode
   (`Z`) and the command palette (`Ctrl/⌘ K`). Press `?` for every shortcut.
6. **Switch views:** **Execution flow** for routes and call chains, or **AI assistant** to ask a question. Select a
   citation to see the verified source lines.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| Sign-in says the API does not trust this page's address | The origin Vite prints (`DevTrace frontend origin: …`) must be listed exactly in `CORS_ORIGINS` in `.env`. A shell variable overrides `.env`, so clear it |
| The frontend serves `http://` and sign-in fails | Create the mkcert certificate in `.local/tls`. The refresh cookie is `Secure` and needs HTTPS |
| Imports stay **Queued** | Start a worker (`dev.ps1 worker`). Each worker runs one job at a time |
| `doctor` reports `migrations: fail` | Run `dev.ps1 migrate` |
| Sign-in returns 429 | The per-address or per-account login budget is spent. Wait for the window (15 minutes by default) |
| "AI answers are unavailable" | AI is disabled, or the provider key is missing or rejected. Run `doctor` and check `AI_PROVIDERS` |

Operators: [deployment](docs/DEPLOYMENT.md) and the [operations runbook](docs/OPERATIONS.md) (install, upgrade,
rollback, backup and restore, monitoring).

## Verification

```powershell
# Backend (needs a dedicated *_test database)
$env:TEST_DATABASE_URL = 'postgresql+psycopg://devtrace:ENCODED_PASSWORD@127.0.0.1:5432/devtrace_test'
.\backend\.venv\Scripts\python.exe -m pytest backend/tests -ra
# Frontend (from frontend/)
npm run lint; npm run typecheck; npm run test -- --run; npm run build
npm run test:e2e        # Playwright against a fixture API: no backend or credentials needed
```

CI runs the same checks on Linux for every pull request, plus migration round trips, dependency audits and CodeQL.

## Project status and roadmap

The [roadmap](ROADMAP.md) lists what each phase delivered, and [development status](DEVELOPMENT_STATUS.md) records
measured results. Known limitations for this release:
- Mobile Lighthouse performance on the explorer is below target (LCP about 4.3 s on the simulated mid-range phone,
  target 2.5 s). Meeting it needs an architectural change.
- Production hosting gates (Linux, systemd, TLS) are unverified.
- OpenAI and Gemini are not verified for this release, so they stay disabled. With the recommended Groq strict-schema
  configuration, 3 of 20 GPT-OSS 20B requests in testing still ended in a visible error (`ai_invalid_output`)
  that the reader can retry. Uncited answers are never shown.

## Contributing, security and license

Contributions are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md) and the
[code of conduct](CODE_OF_CONDUCT.md). Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md).
Changes are listed in the [changelog](CHANGELOG.md).

Copyright (c) 2026 Tanveer Singh. DevTrace is released under the [MIT License](LICENSE).
