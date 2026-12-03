# Native development on Windows and Linux

No Docker is required. Use Python 3.11+, Node.js 22+, PostgreSQL 16+ and Git.
Install PostgreSQL command-line tools (`psql`, `pg_ctl`, `pg_dump`, `pg_restore`,
`pg_isready`, `initdb`, `createdb`) on PATH. Linux also needs the distribution's
Python venv package. Reopen the terminal after installing prerequisites.

From a checkout, run `./scripts/dev.ps1 setup` in PowerShell, or
`bash scripts/dev.sh setup` on Linux. Setup checks tools, creates `backend/.venv`,
installs backend development dependencies from the hashed lock (`backend/requirements-dev.lock`) and locked frontend dependencies, and
copies `.env.example` only when `.env` does not exist. It never overwrites settings.

## PostgreSQL

Use an installed local PostgreSQL service, or initialize a separate cluster as your
ordinary user. Do not run initdb as root or point these commands at production data.

```powershell
# Windows, repository root
initdb -D .local/dev-postgres -U devtrace --auth-host=scram-sha-256 --pwprompt
$env:DEVTRACE_PGDATA = (Resolve-Path .local/dev-postgres).Path
$env:DEVTRACE_PGPORT = '55432'
./scripts/dev.ps1 db-start
createdb -h 127.0.0.1 -p 55432 -U devtrace -W devtrace
createdb -h 127.0.0.1 -p 55432 -U devtrace -W devtrace_test
```

```bash
# Linux, repository root
initdb -D .local/dev-postgres -U devtrace --auth-host=scram-sha-256 --pwprompt
export DEVTRACE_PGDATA="$PWD/.local/dev-postgres" DEVTRACE_PGPORT=55432
bash scripts/dev.sh db-start
createdb -h 127.0.0.1 -p 55432 -U devtrace -W devtrace
createdb -h 127.0.0.1 -p 55432 -U devtrace -W devtrace_test
```

Set `DATABASE_URL=postgresql+psycopg://devtrace:ENCODED_PASSWORD@127.0.0.1:55432/devtrace`
in `.env`. URL-encode the password. The development cluster owner is suitable only
for development; use separate owner/runtime roles in [production](DEPLOYMENT.md).
To stop this cluster use `dev.ps1 db-stop` or `bash scripts/dev.sh db-stop` with the
same `DEVTRACE_PGDATA`. This disconnects local clients; stop the API and worker first.

## Settings and HTTPS

Generate a stable signing secret with the virtual environment's Python:
`python -c "import secrets; print(secrets.token_urlsafe(48))"` and store it as
`JWT_SIGNING_SECRET` in the private root `.env`. API and worker must share that value.
Set `CORS_ORIGINS=https://localhost:5173`. Keep `VITE_API_BASE_URL` unset.
Use absolute, private `SNAPSHOT_STORAGE_ROOT` and `ACQUISITION_TEMP_DIR` directories.
Leave `AI_PROVIDER=disabled` until you have a working OpenAI, Gemini or Groq key, or a local Ollama model.
See [AI providers](AI_PROVIDERS.md) for each provider's settings and data handling.

Install mkcert, then explicitly trust its local CA with `mkcert -install`.
Create `.local/tls` (`New-Item -ItemType Directory -Force .local/tls` on Windows,
`mkdir -p .local/tls` on Linux) and run:

```text
mkcert -cert-file .local/tls/localhost.pem -key-file .local/tls/localhost-key.pem localhost
```

Do not share the CA private key. Alternatively set both `DEVTRACE_TLS_CERT` and
`DEVTRACE_TLS_KEY` to existing trusted localhost certificate files.

## Daily commands

Use `./scripts/dev.ps1 ACTION` on Windows or `bash scripts/dev.sh ACTION` on Linux.
Commands work from any directory. API and worker use the repository root consistently.

| Action | Purpose |
| --- | --- |
| `migrate` | Upgrade the configured database to Alembic head; run after setup or upgrades |
| `doctor` | Check prerequisites, database, schema, storage, queue, provider configuration, TLS files and frontend installation |
| `api` | Run diagnostics then FastAPI on loopback port 8000 |
| `worker` | Run diagnostics then the durable analysis/import/AI worker |
| `frontend` | Run Vite on localhost:5173 with the API proxy |
| `db-start` / `db-stop` | Control only the development cluster selected by `DEVTRACE_PGDATA` |

Run `api`, `worker` and `frontend` in three terminals. Open
`https://localhost:5173`. Ctrl+C stops each foreground process. These are developer
commands, not production service supervision.

## Troubleshooting

- Missing command: install the named tool and add its bin directory to PATH.
- Database unreachable: start the selected cluster/service, check the port and credentials.
- Schema behind head: run `migrate` with the owner role, then `doctor`.
- Sign-in disabled: set a stable 32+ character `JWT_SIGNING_SECRET` for both processes.
- Origin rejected: clear stale shell overrides and match `CORS_ORIGINS` to the exact HTTPS origin.
- Jobs queued: start the worker with the same database and absolute storage paths as the API.
- Port already used: stop the old development process; the frontend refuses silent port changes.
- AI unavailable: run `python -m app.ai.smoke` using the backend virtual environment. It probes only
  the configured `AI_PROVIDER` and prints a safe failure code.
  A configured provider is not proof that live requests work.

For QA, set `TEST_DATABASE_URL` in the shell to the separate `_test` database,
then run the [verification commands](../README.md#verification). Never run tests on production.
