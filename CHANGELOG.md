# Changelog

This project records notable changes using [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## Unreleased

### Added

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

### Changed

- Repository status now follows the import lifecycle: REGISTERED, PENDING, FETCHING, READY, FAILED.
- `SnapshotProcessor` accepts ref override, stage, checkpoint and in-transaction finalize hooks.
- Reworked the README around the implemented milestone and the Windows PowerShell development workflow.
- Documented database pool settings and Vite environment loading, consolidated ignore rules, and added editor defaults.
