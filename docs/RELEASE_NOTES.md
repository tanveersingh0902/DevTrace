# DevTrace 0.9.0-rc.1 — release candidate (unreleased)

Package versions: frontend `0.9.0-rc.1`, Python `0.9.0rc1` (the same release in npm and PEP 440 notation).
API: `v1`. Database migration head: `20261205_0011`.

This is the release candidate that follows the published **v0.8.0** (2026-11-30, "Project AURA"). It has not been
tagged or published.

The software checks are recorded in [release finalization](RELEASE_FINALIZATION.md) and
[Phase 15](PHASE_15_MILESTONES.md). Production-hosting gates (Linux, systemd, TLS) are kept separate from software
readiness and are still unverified.

Since v0.8.0:
- grounded AI (Phase 8, PRISM)
- Python analysis and operations hardening (Phase 9)
- release tooling (Phase 10)
- verification, performance and security work (Phases 11–13)
- backup and operations (Phase 14)
- hashed locks and reproducible artifacts (Phase 15)

Full list: [CHANGELOG](../CHANGELOG.md).

## Highlights

- **Repository intake:** public GitHub (pinned to a verified commit) and ZIP upload, into immutable,
  content-addressed snapshots. Imported code is never executed.
- **Analysis:** JavaScript, JSX, TypeScript, TSX and Python (`structural-2`), dependency graphs (`depgraph-2`) and
  static execution flows (`flow-2`). FastAPI, Flask, Django and Express-style routes are detected.
- **Explorer:** the "Obsidian Aurora" IDE-style workspace with search, filters, neighbourhoods, a source-evidence
  inspector, cycle highlighting, analytics, focus mode, a command palette, deep links, and dark, light and system
  themes. WCAG 2.2 AA is checked in every browser test.
- **Grounded AI (optional, off by default):** questions about files, symbols, architecture, flows and change impact.
  Every claim must cite verified lines of the snapshot, and uncited answers are rejected. Verified models: Groq
  GPT-OSS 20B (recommended default) and 120B.
- **Security:** Argon2id, rotating refresh tokens with reuse revocation, CSRF and origin checks, per-address and
  per-account login budgets, role-based project access, a least-privilege database runtime role, and
  database-enforced immutability of results.
- **Operations:** health and readiness probes, Prometheus metrics (including storage and database size),
  structured logs, preflight diagnostics, scheduled checksummed backups, restore verification, systemd units and an
  [operations runbook](OPERATIONS.md).

## Release artifacts

| File | Contents |
| --- | --- |
| `devtrace-0.9.0-rc.1-source.tar.gz` | Source tree, including the hashed Python locks and `package-lock.json` |
| `devtrace-0.9.0-rc.1-frontend-dist.tar.gz` | Prebuilt production frontend (serve as static files) |
| `SHA256SUMS` | SHA-256 of both archives |

Verify before installing: `sha256sum -c SHA256SUMS` on Linux, or `python scripts/release.py verify <dir>` on any
platform. The archives are reproducible: `python scripts/release.py build` on the same tree yields identical
checksums.

## Requirements

Python 3.11+ (verified on 3.11.9 and 3.14.2), PostgreSQL 16+ (verified on 18.6), and Node.js 22+ (only to
build the frontend yourself). No Docker is needed.

## Install

```bash
tar -xzf devtrace-0.9.0-rc.1-source.tar.gz && cd devtrace-0.9.0-rc.1
python3 -m venv backend/.venv
backend/.venv/bin/python -m pip install --require-hashes --no-deps -r backend/requirements.lock
backend/.venv/bin/python -m pip install --no-deps --no-build-isolation -e ./backend
mkdir -p frontend/dist && tar -xzf ../devtrace-0.9.0-rc.1-frontend-dist.tar.gz -C frontend/dist --strip-components=1
```

Then configure, migrate as the owner role and start the services. Development setup is in
[LOCAL_SETUP.md](LOCAL_SETUP.md), and production is in [DEPLOYMENT.md](DEPLOYMENT.md) and
[OPERATIONS.md](OPERATIONS.md).

## Upgrading from v0.8.0 or an earlier checkout

1. Back up PostgreSQL and snapshot storage together, using `scripts/backup.py`.
2. Stop workers. They finish their current job.
3. Install the new release beside the old one.
4. Run `alembic upgrade head` as the owner role. From v0.8.0 (head `20261203_0009`) this applies `20261204_0010`
   (AI conversations) and `20261205_0011` (statement-level seal guards).
5. Start the API and workers.
6. Run `python -m app.diagnostics`.

Existing analysis results keep their recorded analyzer versions and stay readable. API `v1` changes since earlier
checkouts are additive: for example, login and refresh now also return `user`.

Configuration changes to review:
- `AI_PROVIDERS` replaces the legacy single `AI_PROVIDER`, which still works.
- `LOGIN_ACCOUNT_RATE_LIMIT` defaults to 20.
- `METRICS_TOKEN` is optional.
- With Groq, set `AI_RESPONSE_FORMAT=json_schema`. It is the verified configuration.

## Rollback

Follow [OPERATIONS.md section 5](OPERATIONS.md#5-rollback).

- **To an earlier 0.9.0 candidate or checkout at `20261205_0011`:** there is no schema change, so rollback is a code
  switch. Stop the services, point the install at the previous code and start them again.
- **To v0.8.0:** that release ends at `20261203_0009`. The preferred path is to restore the backup taken before the
  upgrade (database and snapshot storage together). `alembic downgrade 20261203_0009` also works: CI runs every
  downgrade, but only on test data. It **permanently drops all AI conversations and messages** (`ai_conversations`,
  `ai_messages`) and removes the statement-level seal guards. Take a backup first.

## Known limitations

- **Mobile explorer performance:** Lighthouse mobile performance is about 60–72 and LCP about 4.0–4.3 s on the
  simulated mid-range phone (targets ≥ 90 and ≤ 2.5 s). Desktop and observed (unthrottled) loads are about 1 s.
  Profiling shows the cost is main-thread rendering in a signed-in, client-rendered app, not download size.
  Meeting the target needs an architectural change.
- **Hosting not verified:** the systemd units, Caddy/TLS, firewall, certificate renewal and the backup timer have
  not been run on Linux. The procedures are written and marked unexecuted.
- **AI providers:** OpenAI (quota exhausted on the test account; `gpt-4o-mini` retires 2027-01-14) and Gemini (no
  key available) are integrated but disabled in the recommended configuration until verified. GPT-OSS models
  occasionally produce an answer that cannot be shown: 120B in 2 of 20 evaluation requests, and 20B in 3 of 20
  real-question requests with `json_schema` (`ai_invalid_output`, cause not yet identified). The reader sees an error and can ask again. Uncited
  answers are never shown.
- **Language coverage:** Java and Go are not supported. Python dynamic calls and framework prefix composition may
  stay unresolved. Flows are static inferences, not runtime traces.
- **Metrics:** HTTP metrics are per API process.
- **Optional Docker files** (`docker-compose.yml`, `*/Dockerfile`) are not part of the supported, verified path.
