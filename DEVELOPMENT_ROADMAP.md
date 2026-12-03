# DevTrace Development Roadmap

**Status:** Sequential plan. Later phases must not be implemented early.

## Delivery rules

- Complete a phase only when scoped tests pass and documentation/status are updated.
- New behavior requires unit tests; database, API, worker, provider, and UI boundaries
  require integration/component tests as applicable.
- Schema changes require Alembic migrations; API changes update `API_DESIGN.md`.
- Keep scope narrow, avoid unnecessary dependencies, and never use mock production behavior.

## Phase 0 — Architecture and planning (complete)

Create the requested architecture, data, API, roadmap, and status documentation only. No
application code, database schema, dependency manifest, container setup, or test framework
is introduced.

## Phase 1 — Foundation and local development (complete)

Create React/TypeScript/Vite/Tailwind shell; FastAPI app; configuration, errors and
health/readiness endpoints; SQLAlchemy/Alembic/PostgreSQL foundation; Docker Compose;
Pytest/Vitest; and documented lint/type/test commands.

Exit: clean checkout starts locally; health/database migration integration tests and
frontend route/component tests pass. No authentication, repository processing, analysis,
or AI is included.

## Phase 2 — Identity and project access (complete)

Implement users, refresh sessions, projects/memberships; Argon2id/JWT/rotating-refresh
authentication; resource-level roles; audit events; login/register/protected routes and
project list/create UI; and rate limits.

Exit: token rotation, revocation, authorization matrix, and cross-project denial tested.

Delivery is gated by user verification after each milestone; see
`docs/PHASE_2_MILESTONES.md`. Use locally installed PostgreSQL, without Docker.

1. Registration foundation: users, Argon2id, unique normalized email, registration audit,
   shared registration rate limits, migration and PostgreSQL tests.
2. Authentication sessions: login, JWT access, opaque rotating refresh tokens, reuse
   detection, expiry, revocation/logout, protected dependencies and authentication audit.
3. Project access: CRUD, ownership, Owner/Admin/Member/Viewer memberships, resource-level
   authorization, audit events and the authorization/cross-project test matrix.
4. Frontend and exit verification: register/login, auth context, protected routes,
   dashboard/create project, logout, component tests and complete Phase 2 verification.

## Phase 3 — Repository registration and durable jobs (complete)

Implement safe repository-source metadata/validation, analysis-run/job state, idempotent
job creation, worker lease/recovery/cancellation, status UI, and static-content guardrails.
Choose one safe source mode end-to-end (recommended: validated public Git URL or upload
archive). Private repository credentials remain deferred.

Exit: state transitions, idempotency, lease recovery, authorization, and unsafe URL/path
rejection are tested; workers never execute repository code.

## Phase 4 — First-language structural analysis (complete)

The Tree-sitter adapter indexes JavaScript, JSX, TypeScript and TSX with manifest verification, bounded parsing, diagnostics and byte-level provenance. [Implementation and acceptance](docs/PHASE_4_MILESTONES.md)

Exit: immutable completed runs store structural output; malformed, ignored, unsupported,
and expected fixture extraction behavior is tested.

## Phase 5 — Dependency graph and explorer API (merged, PR #23)

Add NetworkX multigraph construction, resolution, validation, metrics, graph persistence,
durable worker execution (`DEPENDENCY_GRAPH`), and bounded graph/file/symbol/detail/summary APIs. [Graph contract and Phase 6 handoff](docs/PHASE_5_MILESTONES.md)

Exit: expected fixture graph, direction/multiplicity/confidence, traversal caps, cycles, worker recovery/cancellation, immutability, and
authorization are tested.

## Phase 6 — Interactive architecture explorer (merged, PR #25)

Implement run navigation/status, React Flow graph, filters/search, detail panel,
source-location display, and loading/empty/error states. [Explorer contract, acceptance and Phase 7 handoff](docs/PHASE_6_MILESTONES.md)

Exit: Vitest covers primary exploration flows and browser graph limits remain enforced.

## Phase 7 — Static execution flows (implemented locally)

[Phase 7 milestones](docs/PHASE_7_MILESTONES.md)

Add supported static call relationships, entry points, and routing-to-handler discovery.
Label all flow as inference, not observed runtime behavior.

Exit: recursion/cycles, confidence, semantics, and fixture results are tested.

## Phase 8 — Grounded AI explanations

Implement provider-neutral interface and one provider adapter first; then context bounds,
redaction, citations, conversations, usage/audit records, failures, and UI. Add other
providers only after the first adapter contract is proven.

Exit: provider contract, authorization, context-cap, citation, failure, and secret
non-disclosure tests pass; AI cannot mutate analysis.

## Phase 9 — Operations, hardening, and language expansion

Add observability, backups/recovery runbook, security review, dependency scanning,
performance/load testing, measured worker scaling, retention controls, deployment guidance,
and additional language extractors one at a time.

## Phase 12 — VELOCITY

Measure native worker scaling, explorer rendering, PostgreSQL traversal and grounded AI. The explorer targets are mobile Lighthouse performance ≥90, LCP ≤2.5 s and accessibility 100. Keep citation validation and provider selection intact. [Local measurements and outstanding work](docs/PHASE_12_MILESTONES.md).

## Phase 13 — FORTRESS

Audit authentication, authorization, intake, AI safeguards, database privileges, recovery and production configuration. Add regression tests for confirmed weaknesses, verify the least-privilege runtime role, measure bounded concurrency, and re-test the Phase 12 slowdown with interleaved pairs. [Findings, verification matrix and readiness checklist](docs/PHASE_13_MILESTONES.md).

## Phase 14 — ORBIT

Production deployment and operational readiness: native Linux install, systemd, Caddy/TLS, monitoring, scheduled backup and verified recovery, bounded capacity, a shorter explorer critical path, per-model AI verification and written deployment, upgrade and rollback procedures. Host-level items are reported BLOCKED where no Linux host or domain exists. [Matrix and readiness checklist](docs/PHASE_14_MILESTONES.md) · [Operations runbook](docs/OPERATIONS.md).

## Phase 15 — GENESIS

Final release preparation for the first stable open-source release. It separates software readiness from public hosting. The phase adds hashed Python locks, reproducible release artifacts with checksums, contributor and security documentation, per-model AI verification, and repository hygiene. Hosting gates stay BLOCKED until they are run on a real Linux host. [Matrix, release checklist and owner actions](docs/PHASE_15_MILESTONES.md).

## Deferred by design

Microservices, graph/vector databases, cache clusters, queue brokers, private-repository
OAuth, SSO/SCIM, public sharing, runtime instrumentation, and code-writing agents.
