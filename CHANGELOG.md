# Changelog

This project records notable changes using [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## Unreleased

### Added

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

- Reworked the README around the implemented milestone and the Windows PowerShell development workflow.
- Documented database pool settings and Vite environment loading, consolidated ignore rules, and added editor defaults.
