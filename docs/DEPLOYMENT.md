# Production deployment (native, no Docker)

Current acceptance evidence and unresolved host gates: [Phase 10](PHASE_10_MILESTONES.md).
Developer installation: [Windows/Linux native setup](LOCAL_SETUP.md).
Install, upgrade, rollback, backup/restore and troubleshooting procedures: [operations runbook](OPERATIONS.md) (Phase 14).

Audience: operators deploying DevTrace on one Linux or Windows host. Phase 9.7.
Verified on this repository's Windows development machine: environment validation
(`python -m app.diagnostics`), `alembic upgrade head`, API + worker + built frontend behind the
`/api` proxy (the real-backend browser acceptance in `docs/PHASE_9_MILESTONES.md`), and the
PostgreSQL backup/restore drill. **Not executed here:** Caddy, systemd units and the Windows
service wrapper below. They are reference configurations to adapt and test on your host.

## Topology

```
browser ──HTTPS──▶ reverse proxy (Caddy / nginx / IIS)
                     ├─ /            → frontend/dist (static files, SPA fallback to index.html)
                     └─ /api/*       → 127.0.0.1:8000 (uvicorn, FastAPI)
worker process(es) ─▶ PostgreSQL ◀── API          (both share DATABASE_URL and SNAPSHOT_STORAGE_ROOT)
```

The API and workers never need inbound internet access. Workers make outbound HTTPS requests only to
`api.github.com`/`codeload.github.com` (GitHub imports) and, if configured, the enabled AI providers
(`api.openai.com`, `generativelanguage.googleapis.com`, `api.groq.com`). Ollama is
loopback-only. Imported repository code is parsed, never executed, by any process.

## 1. Prerequisites

| Component | Version | Notes |
| --- | --- | --- |
| Python | 3.11+ (CI uses 3.11; verified locally on 3.14) | One virtual environment for API and workers |
| PostgreSQL | 16+ (verified on 18) | Dedicated database and role |
| Node.js | 22 (Vite 8 needs ≥ 20.19) | Build machine only; production serves static files |
| Reverse proxy | Caddy 2, nginx, or IIS + URL Rewrite/ARR | Terminates HTTPS |

## 2. Build

```bash
# Backend
# Run from a checkout at /opt/devtrace (Windows: C:\DevTrace); migrations live in backend/alembic.
python -m venv backend/.venv                       # the path the systemd units use
backend/.venv/bin/pip install -e ./backend          # editable: app code and alembic.ini stay together
# Frontend (same origin: leave VITE_API_BASE_URL unset)
cd frontend && npm ci && npm run build               # output: frontend/dist
```

## 3. Configuration

Configuration comes from environment variables (or a `.env` file readable only by the service account).
Set `APP_ENV=production`: the API, workers and diagnostics then **refuse to start** if
`JWT_SIGNING_SECRET` is missing, any `CORS_ORIGINS` entry is not `https://`, `DATABASE_URL` uses the
development credentials, `LOG_LEVEL=DEBUG`, or an enabled hosted AI provider has no key (`OPENAI_API_KEY`, `GEMINI_API_KEY` or `GROQ_API_KEY`).

| Variable | Production value |
| --- | --- |
| `APP_ENV` | `production` |
| `DATABASE_URL` | `postgresql+psycopg://devtrace_app:<secret>@127.0.0.1:5432/devtrace` |
| `JWT_SIGNING_SECRET` | ≥ 32 random characters (`python -c "import secrets;print(secrets.token_urlsafe(48))"`) |
| `CORS_ORIGINS` | the public origin, e.g. `https://devtrace.example.com` |
| `SNAPSHOT_STORAGE_ROOT` | absolute, private directory on persistent storage (e.g. `/var/lib/devtrace/snapshots`) |
| `ACQUISITION_TEMP_DIR` | absolute private temp directory (e.g. `/var/lib/devtrace/tmp`) |
| `METRICS_TOKEN` | optional, ≥ 32 characters; enables `GET /metrics` for your scraper |
| `AI_PROVIDERS` | empty (AI disabled, default) or a comma list of `openai`, `gemini`, `groq`, `ollama`; models, defaults and the registry file are in `docs/AI_PROVIDERS.md`. Legacy `AI_PROVIDER` still works |
| `LOG_LEVEL` | `INFO` |

Never put secrets in `VITE_*` variables: they are compiled into public JavaScript.

### Preflight (run after every configuration change)

```bash
python -m app.diagnostics          # JSON report; exit code 1 on any failed check
```

Checks: settings validity (field names only, never values), storage writability and free space,
PostgreSQL reachability, migration revision equals head, queue health (oldest claimable job, expired
leases) and AI provider configuration. `--skip-database` validates configuration only.

## 4. PostgreSQL

```sql
CREATE ROLE devtrace_owner LOGIN PASSWORD '...';     -- runs migrations, owns objects and triggers
CREATE ROLE devtrace_app LOGIN PASSWORD '...';       -- API and workers
CREATE DATABASE devtrace OWNER devtrace_owner;
\c devtrace
GRANT USAGE ON SCHEMA public TO devtrace_app;
ALTER DEFAULT PRIVILEGES FOR ROLE devtrace_owner IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO devtrace_app;
```

Run migrations as the owner, then start services as the app role. The immutability triggers
(sealed analysis/graph/flow output, completed snapshots, AI scope) are owned by `devtrace_owner`
and cannot be disabled by `devtrace_app`.

```bash
DATABASE_URL=postgresql+psycopg://devtrace_owner:...@127.0.0.1/devtrace \
  python -m alembic -c backend/alembic.ini upgrade head
```

The Phase 10 local acceptance stack exercises a separate runtime role and verifies it cannot disable immutability triggers. Since Phase 13 the full backend suite also runs as a least-privilege runtime role (`TEST_RUNTIME_DATABASE_URL`). For an existing installation, also grant SELECT, INSERT, UPDATE, DELETE on existing tables and USAGE, SELECT on existing sequences; default privileges apply only to future objects.

## 5. Processes

| Process | Command | Count |
| --- | --- | --- |
| API | `uvicorn app.main:app --host 127.0.0.1 --port 8000 --proxy-headers --forwarded-allow-ips 127.0.0.1 --workers 2` | 1 service |
| Worker | `python -m app.workers --worker-id <host>-<n>` | 1+ (each holds one job at a time; parsing runs in a supervised child process) |
| Reconcile | `python -m app.workers.reconcile` (dry run) / `--apply` | daily timer |

Workers stop gracefully on SIGTERM/Ctrl+C after the current job. A crashed worker's lease expires
(`JOB_LEASE_SECONDS`) and the job is re-queued with bounded attempts. Nothing is replayed for AI
requests (a provider may already have billed them).

### Linux (systemd; reference, not executed here)

```ini
# /etc/systemd/system/devtrace-api.service
[Unit]
After=network-online.target postgresql.service
[Service]
User=devtrace
WorkingDirectory=/opt/devtrace/backend
EnvironmentFile=/etc/devtrace/devtrace.env
ExecStartPre=/opt/devtrace/venv/bin/python -m app.diagnostics
ExecStart=/opt/devtrace/venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000 --proxy-headers --forwarded-allow-ips 127.0.0.1 --workers 2
Restart=on-failure
NoNewPrivileges=true
ProtectSystem=strict
ReadWritePaths=/var/lib/devtrace
PrivateTmp=true
[Install]
WantedBy=multi-user.target

# /etc/systemd/system/devtrace-worker@.service  (systemctl enable --now devtrace-worker@1 devtrace-worker@2)
[Service]
User=devtrace
WorkingDirectory=/opt/devtrace/backend
EnvironmentFile=/etc/devtrace/devtrace.env
ExecStart=/opt/devtrace/venv/bin/python -m app.workers --worker-id %H-%i
KillSignal=SIGTERM
TimeoutStopSec=330
Restart=on-failure
NoNewPrivileges=true
ProtectSystem=strict
ReadWritePaths=/var/lib/devtrace
```

### Windows (reference)

Run each process under a dedicated low-privilege account. Without third-party tools, use Task Scheduler
(trigger: *At startup*; settings: *restart every 1 minute on failure*, *do not stop if running long*)
with a PowerShell wrapper that sets the environment and runs the same commands:

```powershell
# C:\DevTrace\run-worker.ps1
$env:APP_ENV = 'production'   # plus the other variables, or a protected .env next to backend\
Set-Location C:\DevTrace\backend
& C:\DevTrace\venv\Scripts\python.exe -m app.workers --worker-id "$env:COMPUTERNAME-1"
```

Service wrappers such as WinSW or NSSM give Windows-service semantics (stop signals, logs) but are
third-party and were not evaluated here.

## 6. HTTPS and static serving

### Caddy (Linux or Windows; reference, not executed here)

```caddyfile
devtrace.example.com {
	encode zstd gzip
	handle /api/* {
		reverse_proxy 127.0.0.1:8000 {
			flush_interval -1          # do not buffer AI server-sent events
		}
	}
	handle {
		root * /opt/devtrace/frontend/dist
		try_files {path} /index.html
		file_server
	}
	@assets path /assets/*
	header @assets Cache-Control "public, max-age=31536000, immutable"
	header {
		Strict-Transport-Security "max-age=31536000; includeSubDomains"
		X-Content-Type-Options nosniff
		Referrer-Policy no-referrer
		X-Frame-Options DENY
		Permissions-Policy "camera=(), microphone=(), geolocation=()"
		Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
	}
}
```

`style-src 'unsafe-inline'` is required because React and React Flow set inline `style` attributes.
The theme bootstrap is an external same-origin `/theme.js` file; serve it with revalidation rather than immutable caching. Scripts stay `'self'`-only: the build emits no inline scripts and Shiki runs without WASM or `eval`.
With nginx, use the same headers, `try_files $uri /index.html;`, and `proxy_buffering off;` on `/api/`.

The refresh cookie is `Secure; HttpOnly; SameSite=Strict` scoped to `/api/v1/auth`. HTTPS is mandatory
outside `localhost`.

## 7. Observability

* Logs: one JSON object per line on stderr with `request_id` (also returned as `X-Request-ID`), and
  `job_id`/`worker_id` inside workers. Access logs record method, **route template**, status and
  duration only: never query strings, raw paths (which can contain repository file names), bodies or tokens.
* Health: `GET /health` (liveness), `GET /ready` (database reachable). Both, like `/metrics`, are served at the
  API root on `127.0.0.1:8000` and are not proxied by the Caddyfile above (it forwards `/api/*` only).
* Metrics: `GET /metrics` with `Authorization: Bearer $METRICS_TOKEN` (404 when unset). It exposes HTTP
  counts and latency per route template, jobs by kind and status, the oldest claimable job age,
  expired leases, AI messages by status and the snapshot count. HTTP series are in-memory **per API
  process**: with `--workers N` each scrape sees one process (use one API worker per port if you need
  exact HTTP totals). Queue gauges come from PostgreSQL and are global. Alert when
  `devtrace_job_oldest_ready_seconds > 600` (no worker running) or `devtrace_job_expired_leases > 0` persists.
  Phase 14 adds `devtrace_storage_free_bytes` / `devtrace_storage_total_bytes` (labelled `area="snapshots"` or
  `"acquisition"`, never by path) and `devtrace_database_size_bytes`; alert below 10 % free.

## 8. Backup and restore

Scheduled: `scripts/backup.py` via `ops/systemd/devtrace-backup.timer` (daily, 14 kept, checksummed manifest,
incremental snapshot mirror). See [OPERATIONS.md](OPERATIONS.md) section 6. The manual equivalent:

State lives in two places that must be backed up **together**: PostgreSQL and `SNAPSHOT_STORAGE_ROOT`.
Snapshots are immutable and content-addressed by manifest digest, so copying storage after the
database dump is safe (extra snapshot directories are harmless and will be reported by reconcile).

```bash
# Use a libpq URI (postgresql://), not the SQLAlchemy postgresql+psycopg:// URL.
pg_dump --format=custom --file devtrace-$(date +%F).dump "$PG_BACKUP_URL"
rsync -a --delete /var/lib/devtrace/snapshots/ /backup/devtrace/snapshots/   # robocopy /MIR on Windows
```

Restore:

```bash
createdb -O devtrace_owner devtrace_restored
pg_restore --no-owner --role=devtrace_owner -d devtrace_restored devtrace-YYYY-MM-DD.dump
# restore the storage directory to SNAPSHOT_STORAGE_ROOT, then:
python -m alembic -c backend/alembic.ini upgrade head     # no-op when already at head
python -m app.diagnostics
python -m app.workers.reconcile --verify                  # re-hashes every snapshot; exit 1 on any mismatch
python -m app.workers.reconcile                           # dry run: orphan/missing storage report
```

Do not run `reconcile --apply` until `--verify` passes and the dry-run findings are understood.
`--apply` deletes only unreferenced storage entries older than `STORAGE_GRACE_HOURS`.

## 9. Upgrades

1. Back up (section 8).
2. Put the site into maintenance and stop API writes and workers (allow current jobs to finish) unless the specific migration has been verified safe for a rolling upgrade.
3. `alembic upgrade head` as the owner role.
4. Deploy the new backend and frontend build, then start the API and workers, then run `python -m app.diagnostics`.

Existing analysis results keep their recorded analyzer versions (`structural-1`, `depgraph-1`,
`flow-1`) and remain readable and retryable. New runs use the current versions.
