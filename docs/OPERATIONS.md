# Operations runbook (Phase 14)

Audience: the operator who installs, upgrades, rolls back and recovers one native (no Docker) DevTrace host.
Component reference (roles, configuration, Caddy, metrics): [DEPLOYMENT.md](DEPLOYMENT.md). Evidence and open
gates: [Phase 14](PHASE_14_MILESTONES.md).

> **Status.** The commands below were assembled from the shipped templates and the steps verified on the Windows
> development host (migrations, least-privilege runtime role, backup script, restore + `reconcile --verify`, real
> browser acceptance). **No Linux host, domain or certificate was available in Phase 14**, so the systemd, Caddy,
> firewall and certificate steps have not been executed. Run them first on a staging host and record the results
> before production traffic.

## 1. Host layout

| Path | Owner / mode | Contents |
| --- | --- | --- |
| `/opt/devtrace-releases/<git-sha>/` | root, 0755 | One checkout per release, each with its own `backend/.venv` (virtualenvs are not relocatable) and `frontend/dist` |
| `/opt/devtrace` | symlink | Points at the live release. systemd units and Caddy use this path, so rollback is a symlink switch |
| `/etc/devtrace/devtrace.env` | root:devtrace, 0640 | Runtime configuration: `DATABASE_URL` uses the **runtime** role |
| `/etc/devtrace/backup.env` | root:devtrace, 0640 | `PG_BACKUP_URL` only (libpq URI, **owner** role) |
| `/var/lib/devtrace/{snapshots,tmp}` | devtrace, 0700 | `SNAPSHOT_STORAGE_ROOT`, `ACQUISITION_TEMP_DIR` |
| `/var/backups/devtrace/` | devtrace, 0700 | Scheduled backups; copy off-host as well |

Units: `ops/systemd/devtrace-api.service`, `devtrace-worker@.service`, `devtrace-backup.{service,timer}`.

## 2. First installation

```bash
# 0. Account and directories
sudo useradd --system --home /var/lib/devtrace --shell /usr/sbin/nologin devtrace
sudo install -d -o devtrace -g devtrace -m 0700 /var/lib/devtrace/snapshots /var/lib/devtrace/tmp /var/backups/devtrace
sudo install -d -m 0750 -g devtrace /etc/devtrace

# 1. Release (locked dependencies)
SHA=$(git rev-parse --short HEAD)
sudo git worktree add /opt/devtrace-releases/$SHA $SHA        # or extract a release archive
cd /opt/devtrace-releases/$SHA
sudo python3 -m venv backend/.venv
sudo backend/.venv/bin/pip install --require-hashes --no-deps -r backend/requirements.lock   # hashed, universal lock
sudo backend/.venv/bin/pip install --no-deps --no-build-isolation -e ./backend
(cd frontend && npm ci && npm run build)                                           # npm ci honours package-lock.json
sudo ln -sfn /opt/devtrace-releases/$SHA /opt/devtrace

# 2. PostgreSQL roles and database: DEPLOYMENT.md section 4 (owner role migrates, runtime role serves)
# 3. Configuration: write /etc/devtrace/devtrace.env (DEPLOYMENT.md section 3, AI below), then validate
sudo systemd-run --pipe --wait -p User=devtrace -p EnvironmentFile=/etc/devtrace/devtrace.env   -p WorkingDirectory=/opt/devtrace /opt/devtrace/backend/.venv/bin/python -m app.diagnostics --skip-database
# 4. Migrate as the owner
sudo -u devtrace DATABASE_URL='postgresql+psycopg://devtrace_owner:...@127.0.0.1/devtrace' \
  /opt/devtrace/backend/.venv/bin/python -m alembic -c /opt/devtrace/backend/alembic.ini upgrade head
# 5. Services (ExecStartPre runs diagnostics, so a bad configuration fails the start rather than serving)
sudo systemd-analyze verify /opt/devtrace/ops/systemd/*.service /opt/devtrace/ops/systemd/*.timer
sudo cp /opt/devtrace/ops/systemd/devtrace-* /etc/systemd/system/ && sudo systemctl daemon-reload
sudo systemctl enable --now devtrace-api devtrace-worker@1 devtrace-worker@2 devtrace-backup.timer
```

Since Phase 15 `backend/requirements.lock` is a hashed, universal lock (Linux, macOS and Windows; CPython 3.11+)
that also covers the build backend, so the install above fetches nothing unhashed. It was verified by a clean
install on Windows (Python 3.11 and 3.14); CI installs from the dev lock on Ubuntu. The frontend is locked by
`package-lock.json`. From a release, prefer the prebuilt `frontend-dist` archive over building on the server.

### Edge: Caddy, HTTPS, firewall

Use the Caddyfile in DEPLOYMENT.md section 6 with the real domain. Caddy obtains and renews certificates
automatically once DNS points at the host and ports 80/443 are reachable. Check renewal with
`journalctl -u caddy | grep -i "certificate obtained\|renew"`.

```bash
sudo ufw default deny incoming && sudo ufw allow OpenSSH && sudo ufw allow 80,443/tcp && sudo ufw enable
# PostgreSQL (5432) and uvicorn (8000) listen on 127.0.0.1 only. Confirm:
ss -ltnp | grep -E ':(5432|8000)\b'        # both must show 127.0.0.1, never 0.0.0.0
```

The API trusts `X-Forwarded-For` only from `127.0.0.1` (`--forwarded-allow-ips 127.0.0.1`), so the login and
registration rate limits key on the real client address behind Caddy and cannot be spoofed from outside.

### AI configuration (Phase 15 verified)

```ini
AI_PROVIDERS=groq
AI_MODELS=groq:openai/gpt-oss-20b,groq:openai/gpt-oss-120b
AI_DEFAULT_MODEL=groq:openai/gpt-oss-20b
AI_RESPONSE_FORMAT=json_schema
GROQ_API_KEY=...
```

`AI_RESPONSE_FORMAT=json_schema` has Groq enforce the answer schema (strict). In Phase 15 it removed every
validator rejection of GPT-OSS 20B answers to a real question. Citations are still validated in full.

OpenAI is **off**: the Phase 14 key returned `ai_provider_quota_exhausted` on every request, and `gpt-4o-mini`
retires on 2027-01-14. Gemini is **off**: no key was available, so it is unverified. Enable either only after it
passes `python -m app.ai.bench --eval` and the real-browser acceptance with its own key. `AI_PROVIDERS=` (empty)
disables AI completely; the UI then shows "AI answers are unavailable" and nothing is sent to any provider.

## 3. Post-deploy smoke test

```bash
# /health, /ready and /metrics are served at the API root and are deliberately not proxied by Caddy (/api/* only).
curl -fsS http://127.0.0.1:8000/health                         # {"status":"ok"}
curl -fsS http://127.0.0.1:8000/ready                          # {"status":"ready"}
curl -fsS -o /dev/null -w '%{http_code}
' https://<domain>/    # 200: static frontend over HTTPS
curl -fsSI https://<domain>/ | grep -iE 'strict-transport|content-security|x-frame'
curl -fsS -H "Authorization: Bearer $METRICS_TOKEN" http://127.0.0.1:8000/metrics \
  | grep -E '^devtrace_(job_oldest_ready_seconds|job_expired_leases|storage_free_bytes|database_size_bytes)'
sudo -u devtrace /opt/devtrace/backend/.venv/bin/python -m app.diagnostics   # exit 0
```

Then sign in through the browser, import a small repository, analyse it and generate its graph.

## 4. Upgrade

1. Read the release notes for migrations and configuration changes.
2. Build the new release in `/opt/devtrace-releases/<new-sha>` (section 2, step 1), **without** switching the symlink.
3. Back up: `sudo systemctl start devtrace-backup.service` and confirm it succeeded (`systemctl status`, new
   directory under `/var/backups/devtrace`). Note the current Alembic revision: `alembic current`.
4. Stop workers (`systemctl stop 'devtrace-worker@*'`). They finish the current job. `TimeoutStopSec=330` covers the
   default five-minute job deadline. Then stop the API, unless the release notes state the migration is safe to
   run under a live API.
5. Migrate as the owner, from the **new** release: `alembic upgrade head`.
6. `ln -sfn /opt/devtrace-releases/<new-sha> /opt/devtrace`, then start the API and workers. `ExecStartPre` runs diagnostics.
7. Run the section 3 smoke test. Keep the previous release directory until the next upgrade.

## 5. Rollback

Decide by whether the failed release ran a migration.

**No schema change** (`alembic current` is the same before and after; true of Phase 14, head `20261205_0011`):

```bash
sudo systemctl stop 'devtrace-worker@*' devtrace-api
sudo ln -sfn /opt/devtrace-releases/<previous-sha> /opt/devtrace
sudo systemctl start devtrace-api devtrace-worker@1 devtrace-worker@2
# smoke test (section 3)
```

API changes are additive within a major version. For example, Phase 14 adds `user` to the login and refresh
responses, and the previous frontend ignores the field. A rolled-back frontend therefore works against either backend.

**With a schema change:**

1. Stop the API and workers.
2. If the release notes mark the migration as reversible and its downgrade was tested, run
   `alembic downgrade <previous revision>` as the owner. Otherwise, or if the downgrade fails, restore the
   pre-upgrade backup (section 6). That loses writes made since the backup, so announce it.
3. Switch the symlink back, start the services, and run the smoke test.

Never run an older release against a newer schema. Diagnostics reports `migrations: fail` and `ExecStartPre`
refuses to start it.

## 6. Backup and disaster recovery

`devtrace-backup.timer` runs `scripts/backup.py` daily at 02:30 (±15 min, and at next boot if missed). Each run
writes `<UTC stamp>/devtrace.dump` (pg_dump custom format) and `manifest.json` (SHA-256, table-of-contents count).
It mirrors finished snapshot directories into the shared `snapshots/` mirror, takes the dump before copying
storage so every referenced snapshot is included, and keeps 14 runs. A non-zero exit fails the unit, so wire
`OnFailure=` to your alerting. Copy `/var/backups/devtrace` off the host (object storage, a second machine): a
backup on the same disk is not disaster recovery.

**Restore** (verified on Windows in Phase 14 through `backup.py`: 23 tables / 299 rows matched, `reconcile --verify` passed):

```bash
sudo systemctl stop 'devtrace-worker@*' devtrace-api
B=/var/backups/devtrace/<stamp>
sha256sum $B/devtrace.dump      # must equal manifest.json dump_sha256
sudo -u postgres createdb -O devtrace_owner devtrace_restored
pg_restore --exit-on-error --no-owner --role=devtrace_owner -d devtrace_restored $B/devtrace.dump
# Re-grant the runtime role on the restored database (DEPLOYMENT.md section 4, existing-installation grants)
sudo rsync -a /var/backups/devtrace/snapshots/ /var/lib/devtrace/snapshots/
# Point DATABASE_URL at devtrace_restored (or rename databases), then:
python -m alembic -c backend/alembic.ini upgrade head    # no-op at head
python -m app.diagnostics
python -m app.workers.reconcile --verify                 # re-hashes every referenced snapshot; must exit 0
python -m app.workers.reconcile                          # dry run: review findings before any --apply
sudo systemctl start devtrace-api devtrace-worker@1 devtrace-worker@2
```

Uploads that were staged but not yet imported are not backed up. Users upload those again.

Recovery objectives with the shipped timer: RPO is up to 24 hours. RTO is roughly the restore time of the dump
plus the storage copy. Measure both on your host with production-sized data. For a smaller RPO, add PostgreSQL
WAL archiving, which is not covered here.

## 7. Monitoring and alerts

| Signal | Source | Alert when |
| --- | --- | --- |
| Liveness / readiness | `GET http://127.0.0.1:8000/health`, `/ready` (on the host) and `https://<domain>/` (external) | non-200 for 2 minutes |
| Queue stalled | `devtrace_job_oldest_ready_seconds` | > 600 (no worker is claiming jobs) |
| Lost workers | `devtrace_job_expired_leases` | > 0 for 10 minutes |
| Storage | `devtrace_storage_free_bytes{area="snapshots"}` / `devtrace_storage_total_bytes` | < 10 % free, or the series is missing |
| Database growth | `devtrace_database_size_bytes` | growth trend crosses volume capacity within 14 days |
| Backup | `devtrace-backup.service` result | any failure, or no new backup for 26 h |
| AI | `devtrace_ai_messages{status="failed"}` rate; logs with `ai_provider_quota_exhausted` / `ai_credentials_rejected` | sustained increase |
| Certificates | Caddy logs / external probe | expiry < 14 days |

Logs are JSON lines on stderr, so under systemd they go to journald. Rotation and retention are journald
settings: set `SystemMaxUse=2G` and `MaxRetentionSec=30day` in `/etc/systemd/journald.conf`. Query them with
`journalctl -u devtrace-api -o cat | jq 'select(.level=="ERROR")'`. Each request carries `request_id`, which is
also returned as `X-Request-ID`. Worker lines carry `job_id` and `worker_id`.

## 8. Troubleshooting

| Symptom | Check | Fix |
| --- | --- | --- |
| Service will not start | `journalctl -u devtrace-api -n 50`; run diagnostics by hand | The failing check is named (configuration field names only, never values) |
| `migrations: fail` | `alembic current` vs `heads` | Migrate as the owner, or you are running an older release against a newer schema (section 5) |
| Sign-in loops / refresh 401 behind proxy | Browser devtools: is the refresh cookie set? | The site must be HTTPS (the cookie is `Secure`). `CORS_ORIGINS` must equal the public origin exactly |
| 429 on sign-in | `auth_rate_limits` table | Per-address (`LOGIN_RATE_LIMIT`) and per-account (`LOGIN_ACCOUNT_RATE_LIMIT`, default 20) budgets. They reset after `LOGIN_RATE_WINDOW_SECONDS` |
| Jobs stay `QUEUED` | `systemctl status 'devtrace-worker@*'`; `oldest_ready_seconds` | Start workers. Check `JOB_MAX_ACTIVE_PER_PROJECT` |
| Job failed with memory / timeout | Job error code in the UI or API | Repository exceeds `ANALYSIS_MEMORY_MB` / deadlines. `MemoryMax=2G` is the hard backstop |
| AI "unavailable" | Diagnostics `ai` check; `GET /api/v1/ai/status` (signed in) | Key missing or rejected, model retired, or not in `AI_MODELS` |
| AI answers rejected | Logs: `ai_invalid_output`, `ai_invalid_citations` | Expected when a model does not ground its answer. Answers are never shown uncited. Set `AI_RESPONSE_FORMAT=json_schema` and use `groq:openai/gpt-oss-20b` as the default (Phase 15) |
| `ai_provider_quota_exhausted` | Provider console | Billing or quota on the provider account. Remove the provider from `AI_PROVIDERS` until fixed |
| Disk filling | `devtrace_storage_free_bytes`; `reconcile` dry run | Review orphans, then `reconcile --apply` (deletes only unreferenced entries older than `STORAGE_GRACE_HOURS`) |
| Snapshot hash mismatch | `reconcile --verify` exit 1 | Storage corruption: restore the affected snapshot directory from the backup mirror, then verify again |
