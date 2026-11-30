# DevTrace Database Design

**Database:** PostgreSQL 15+
**Access/migrations:** SQLAlchemy 2.x and Alembic

Migration `20261205_0011` (Phase 9.3) replaces the per-row INSERT checks on `analysis_files`,
`structural_entries`, `graph_nodes`, `graph_edges`, `flow_nodes` and `flow_edges` with one
statement-level `AFTER INSERT` guard per table: it locks each distinct parent result `FOR SHARE` and
rejects the statement if any parent is sealed (`counts`/`metrics`/`summary` set). UPDATE/DELETE keep
the row triggers. The guards also apply to `COPY`, which the workers now use to publish output.
No tables or columns change; `language` values may now include `python`.

Migration `20261204_0010` adds `ai_conversations` (project/run/creator scope, immutable by trigger;
the run must be a succeeded structural job in that project) and `ai_messages` (question, selection,
mode ∈ explain/architecture/flow/impact, status lifecycle, validated answer JSON, provider/model,
reserved and reported tokens, worker fence and deadline). Triggers make questions and finished rows
immutable and bind the session to the creator. A partial unique index allows one active message per
conversation. Downgrade drops both tables and functions. [Phase 8](docs/PHASE_8_MILESTONES.md)

The schema at revision `20261203_0009` includes identity, projects, repository sources, published snapshots, durable jobs (import, structural analysis, dependency graph), versioned structural analysis and immutable dependency graphs and execution flows.

## Milestone 1 schema

Alembic revision `20261117_0002` follows the unchanged empty Phase 1 baseline
`20261108_0001`. No ORM schema auto-creation is used.

- `users`: UUID primary key; `email varchar(254)` with named unique constraint
  `uq_users_email` and a lowercase/trimmed check; `password_hash varchar(255)`;
  nonblank `display_name varchar(100)`; active flag defaulting to true; UTC-aware
  creation/update timestamps. The ORM updates `updated_at` on user changes.
- `audit_events`: UUID primary key, nullable actor foreign key to users (`RESTRICT`),
  event type, target type/UUID, bounded request ID, creation timestamp. Indexes cover
  actor/time and request ID. Registration records `user.registered` in the same
  transaction as the user. No email, password/hash, token or arbitrary request payload
  is stored in the event. Project references and additional event kinds arrive with
  their owning milestones.
- `auth_rate_limits`: composite primary key `(scope, key_hash)`, positive attempt count,
  expiration timestamp and expiration index. The key is SHA-256 of the ASGI client
  address. Atomic PostgreSQL upserts serialize concurrent callers; counters are capped
  at limit + 1. Each new window starts at the first attempt and uses database time.
  Budget consumption commits separately so rejected registrations still count.

Passwords use the explicit Argon2id RFC 9106 low-memory profile (64 MiB, three iterations,
four lanes, random per-password salt). The encoded hash holds the algorithm parameters
and salt; plaintext passwords never persist. Audit failure rolls back account creation.
Uniqueness is enforced by PostgreSQL even for simultaneous registrations.

Integration tests require a separate local database ending in `_test`. Each test creates
and migrates a random `devtrace_test_<uuid>` schema and drops only that schema afterward.
They exercise real PostgreSQL constraints, migration upgrade/downgrade, schema drift,
concurrency, rollback and API persistence. SQLite is not substituted.

## Milestone 2 schema

Revision `20261128_0003` adds two tables. Each login creates a UUID family in
`refresh_sessions` with an indexed user foreign key, creation time, indexed absolute
expiry and nullable revocation time. Its primary key doubles as the family identifier.
`refresh_tokens` stores a SHA-256 hex digest as its primary key, an indexed session
foreign key, issuance time and nullable consumption time. Both foreign keys cascade
on deletion. Time columns use PostgreSQL timestamptz.

Refresh and logout lock the parent row. After the lock is granted, a fresh read at
PostgreSQL's default READ COMMITTED isolation sees any previous rotation. The old
digest remains available for replay detection throughout the family's lifetime.
Downgrading to `20261117_0002` drops both tables and invalidates all sessions.
There is no scheduled history cleanup in this milestone.

## Milestone 3 schema

Revision `20261128_0004` adds projects and project memberships. Both tables record
timezone-aware creation and update times. The composite membership primary key prevents
duplicate assignments. A user-first index supports project listing. A partial unique
index allows one OWNER per project. Deferred constraint triggers check the lower bound
at commit when a project is created or its owner membership changes.

```mermaid
erDiagram
    USERS ||--o{ PROJECT_MEMBERSHIPS : holds
    PROJECTS ||--|{ PROJECT_MEMBERSHIPS : contains
    USERS ||--o{ AUDIT_EVENTS : acts
```

Each project has exactly one OWNER among its memberships. A user deletion is restricted
while memberships exist. Project deletion cascades to its memberships. Audit rows keep a
nullable, indexed project UUID as historical context, including after deletion or a
denied lookup. Downgrading this revision drops project data and the audit project column.
Existing users, sessions, token history and other audit fields survive.

## Phase 3 repository and snapshot schema

Revision `20261129_0005` adds two tables. Repository UUIDs identify registrations
within a project. A unique index on project ID and lowercase name handles duplicate
writes at commit or flush. An index on (project ID, UUID) serves cursor pagination.
The creator FK restricts user deletion. CHECK constraints enforce the REGISTERED
state, source category, source/URL pairing and nonblank, trimmed names.

Snapshot UUIDs identify completed metadata records. The repository FK and SHA-256
content digest are unique together, allowing the same content in separate repositories.
The optional source revision supports archives without a commit ID. Digests require
64 lowercase hex characters, storage references are nonblank, and file/byte counts
are nonnegative bigints. The future publisher must verify the bytes and provenance
before insertion. A PostgreSQL trigger rejects updates, including direct SQL.
Creation and modification times use timestamptz and API timestamps are returned in UTC.

Deleting a registration hard-deletes its snapshot metadata. Project deletion cascades
to both tables. Audit target and project IDs remain available after deletion.
External byte retention and cleanup must be specified before storage ships.
Downgrading to revision 0004 removes both new tables and the snapshot trigger function.

## Data rules

- PostgreSQL is authoritative for product and analysis state.
- Use UUID primary keys, UTC `timestamptz`, explicit foreign keys, and normalized tables.
- Completed analysis artifacts are immutable. JSONB is only bounded sparse metadata, never
  query-critical graph structure or opaque data dumps.
- Deletion is restrictive by default; project/source deletion needs an explicit retention
  workflow rather than an accidental cascade.

## Structural persistence at revision 20261201_0007

A structural job pins `input_snapshot_id`. Its ID also identifies the `analysis_runs` row containing analyzer version, configuration, extraction counts and diagnostic summary. `analysis_files` keys file metadata by run and path. `structural_entries` stores typed module, symbol, import, export and diagnostic rows with a composite file foreign key, ordinal, spans and optional binding metadata. A unique run/symbol identity index supports scoped lookup. Database triggers seal published output and validate the structural job scope. Existing jobs and snapshots survive upgrade. Downgrade to 0006 refuses to discard structural jobs.

## Execution flow persistence at revision `20261203_0009`

`execution_flows.id` references the durable job. The header stores the completed structural run, version, effective limits and sealing summary. `flow_nodes` stores stable node IDs and entry flags. `flow_edges` references source and nullable target nodes through composite foreign keys scoped to the flow. Directional indexes support traversal. JSONB detail stores source spans, labels and inference evidence. Job constraints check project, repository, run and snapshot alignment. Partial unique indexes admit one active and one successful flow per source run. PostgreSQL triggers seal headers and child rows and permit parent cascades. Downgrade to 0008 requires a schema without flow jobs. [Phase 7 milestones](docs/PHASE_7_MILESTONES.md)

## Dependency graph persistence at revision 20261202_0008

Revision `20261202_0008` adds `jobs.source_run_id` (self-FK referencing structural `jobs.id ON DELETE CASCADE`), widens `jobs.kind` (`varchar(24)`) to allow `DEPENDENCY_GRAPH`, and enforces job/run invariants with the `protect_graph_input()` trigger and partial unique indexes `uq_jobs_active_graph_run` and `uq_jobs_succeeded_graph_run` (preventing concurrent runs and duplicate publication). All existing Phase 1–4 tables and rows survive upgrade.

- `dependency_graphs`: Primary key `id` references `jobs(id) ON DELETE CASCADE`; `analysis_run_id` references `analysis_runs(id) ON DELETE CASCADE` with unique published index `uq_dependency_graph_published` (`WHERE metrics IS NOT NULL`). Stores version (`depgraph-1`), effective limits `configuration`, nonnegative node/edge/kind counts, `truncated` flag, `diagnostics`, and sealing `metrics`.
- `graph_nodes`: Composite PK `(graph_id, stable_id)`, indexed by `(graph_id, kind)` and `(graph_id, path)`. Enforces controlled kinds (`file`, `module`, `symbol`, `external`, `unresolved`) and nonnegative `fan_in` / `fan_out`. Symbol nodes reuse Phase 4's exact 64-character `stable_id`.
- `graph_edges`: Composite PK `(graph_id, stable_id)` with composite foreign keys `fk_gedge_source` and `fk_gedge_target` referencing `graph_nodes(graph_id, stable_id) ON DELETE CASCADE` so edges cannot span runs or point to missing nodes. Stores directed relationship kind (`import`, `export`, `re_export`, `containment`, `dependency`), `import_kind`, binding names, `specifier`, `resolution` (`resolved`, `external`, `unresolved`, `ambiguous`), `confidence` (`high`, `medium`, `low`, `none`), `is_type_only`, `evidence`, source spans (`source_line`, `source_column`, `end_line`, `end_column`), and sparse `metadata` (such as ambiguous candidate lists).
- Immutability trigger `protect_graph_output()` forbids modifying or deleting `dependency_graphs`, `graph_nodes`, or `graph_edges` once `metrics IS NOT NULL`, while allowing cascading deletion when parent projects, repositories, jobs, or structural runs are deleted. Downgrading to `20261201_0007` drops the graph tables, triggers and `source_run_id` column while preserving Phase 4 structural analysis rows.

## Core tables and future graph design

| Table | Purpose and essential fields |
| --- | --- |
| `users` | ID, normalized unique email, password hash, display name, active flag, timestamps |
| `refresh_sessions` | Family/session UUID, user ID, creation, expiry and revocation time |
| `refresh_tokens` | Unique refresh digest, family ID, creation and consumption time |
| `projects` | UUID, required name (120 characters), optional description (2,000), timestamps |
| `project_memberships` | Project/user foreign keys form the primary key, role check, timestamps |
| `repository_sources` | Project and creator FKs, name, description, source category, canonical URL, requested ref, lifecycle status, timestamps |
| `repository_snapshots` | Repository FK, optional source revision, SHA-256 digest, storage reference, file count, byte count and creation time |
| `jobs` | Project, repository, requester and retry-of FKs, kind, status, stage, ref or upload, idempotency key and request hash, attempts, fence, lease, cancellation, safe error, result snapshot and revision, times |
| `job_attempts` | Job FK, attempt number, fence, worker ID, outcome, safe error, start and finish times |
| `analysis_runs` | Project/source/requester IDs, status, commit SHA/content digest, analyzer version, counts, times, safe failure fields |
| `jobs` with kinds `STRUCTURAL` / `DEPENDENCY_GRAPH` | Structural and dependency graph run lifecycle, attempts, lease, cancellation and safe errors |
| `analysis_files` | Run and normalized path form the key. Rows record language, digest, byte size and parse status. |
| `structural_entries` | File key and ordinal, category, kind, names, provenance, stable and parent IDs, unresolved import/export metadata |
| `dependency_graphs` | Job/run-scoped graph header, version, configuration, counts, truncation, diagnostics and metrics |
| `graph_nodes` | Graph/stable IDs, kind (`file`, `module`, `symbol`, `external`, `unresolved`), path, label, degrees, metadata |
| `graph_edges` | Graph/source/target node IDs, relationship kind, resolution, confidence, `is_type_only`, evidence span, metadata |
| Diagnostic entries | `structural_entries.category = 'diagnostic'` records the safe code and span |
| `ai_conversations` | Project/run/creator IDs, title, timestamps |
| `ai_messages` | Conversation ID, role/content, citations, provider/model/usage/status/timestamps |
| `audit_events` | Actor/project IDs, event/target fields, request ID, safe details, timestamp |

```mermaid
erDiagram
  USERS ||--o{ REFRESH_SESSIONS : owns
  %% Ownership is the unique OWNER membership.
  PROJECTS ||--o{ PROJECT_MEMBERSHIPS : has
  USERS ||--o{ PROJECT_MEMBERSHIPS : joins
  PROJECTS ||--o{ REPOSITORY_SOURCES : configures
  USERS ||--o{ REPOSITORY_SOURCES : registers
  REPOSITORY_SOURCES ||--o{ REPOSITORY_SNAPSHOTS : captures
  REPOSITORY_SOURCES ||--o{ JOBS : imports
  JOBS ||--o{ JOB_ATTEMPTS : records
  JOBS }o--o| REPOSITORY_SNAPSHOTS : produces
  PROJECTS ||--o{ ANALYSIS_RUNS : has
  JOBS ||--o| ANALYSIS_RUNS : executes
  ANALYSIS_RUNS ||--o{ ANALYSIS_FILES : inventories
  ANALYSIS_FILES ||--o{ STRUCTURAL_ENTRIES : contains
  ANALYSIS_RUNS ||--o{ DEPENDENCY_GRAPHS : derives
  JOBS ||--o| DEPENDENCY_GRAPHS : executes
  DEPENDENCY_GRAPHS ||--o{ GRAPH_NODES : contains
  GRAPH_NODES ||--o{ GRAPH_EDGES : participates
  ANALYSIS_RUNS }o--|| REPOSITORY_SNAPSHOTS : analyzes
  ANALYSIS_RUNS ||--o{ AI_CONVERSATIONS : grounds
  AI_CONVERSATIONS ||--o{ AI_MESSAGES : contains
```

## Job and run lifecycle

The analysis API projects the job status as `queued`, `running`, `completed`, `failed`, or `cancelled`.
Allowed transitions: `queued -> running -> completed|failed|cancelled`, or `queued ->
cancelled`. User cancellation requests it; workers commit terminal status only at safe
checkpoints. A completed run has a commit SHA or content digest.

`jobs` isolates retry/lease mechanics. Workers claim rows via `FOR UPDATE SKIP
LOCKED`, set a lease, and may only finalize their lease. Retries are bounded and stale
leases can be reclaimed safely.

## Graph representation and integrity

`structural_entries` is the extractor semantic inventory. `graph_nodes` is the unified
graph inventory (`file`, `module`, `symbol`, `external`, `unresolved`). Edges form a
graph-scoped directed multigraph constrained by composite foreign keys `(graph_id, source_id)`
and `(graph_id, target_id)` referencing `graph_nodes`. Unresolved and ambiguous imports
never fabricate target file edges; they target an explicit `unresolved` node with `candidates`
metadata and diagnostics.

Each edge has a controlled relation kind (`import`, `export`, `re_export`, `containment`,
`dependency`), discrete confidence (`high`, `medium`, `low`, `none`), provenance span
(`source_line`, `source_column`, `end_line`, `end_column`), `evidence` explanation, and
bounded metadata. Node and edge identifiers are deterministic SHA-256 hashes scoped to the graph.

## Indexes and constraints

- Membership: unique `(project_id, user_id)` and `(user_id, project_id)` lookup index.
- Runs: `(project_id, created_at DESC)` and `(project_id, status)`.
- Jobs: unique run ID, claimable-state partial index ordered by availability, lease-expiry index.
- Files: unique `(analysis_run_id, normalized_path)` and run/language index.
- Symbols/nodes: run plus file, kind, qualified name, and fingerprint indexes.
- Edges: run/source, run/target, and run/relation-kind indexes.
- Diagnostics: run/severity and file/severity; audit: project/time, actor/time, request ID.
- Check constraints cover confidence, nonnegative sizes/counts, valid spans, and time order.

## Sensitive data and migrations

Never store plaintext passwords, refresh tokens, repository credentials, or provider keys.
Store refresh hashes. Future repository secrets require deployment-key encryption and a
dedicated secret abstraction; initial sources should need no stored secret.

Store source metadata/spans first. Durable raw source/excerpts are deferred until
encryption, redaction, retention, deletion/export, and object-storage policy are approved.
AI messages are project data and follow retention/deletion policy.

Every schema change uses reviewed Alembic migrations. Add nullable columns before requiring
them for populated data; separate large backfills from locking DDL; maintain rolling
application/migration compatibility. No Neo4j, vector store, Redis schema, or blob store
exists in Phase 0.

## M3 persistence

Revision remains 0005. Existing snapshot fields store actual revision, digest,
counts and opaque UUID storage reference. Inventory and provenance are in a versioned
manifest. Existing immutable update triggers, foreign keys and per-repository digest
uniqueness remain authoritative. Filesystem publication precedes database commit.
[Consistency and recovery](docs/PHASE_3_MILESTONES.md#storage-consistency-and-recovery)

## M4 persistence

Revision `20261130_0006` widens `ck_repository_status` to REGISTERED, PENDING, FETCHING,
READY and FAILED and adds `jobs` and `job_attempts`. Project and repository deletion
cascade to both tables. A deleted snapshot sets `jobs.snapshot_id` to null.
Requesters are RESTRICT references, like repository creators.

| Constraint or index | Rule |
| --- | --- |
| `uq_jobs_active_repository` | Partial unique on `repository_id` where status is QUEUED or RUNNING |
| `uq_jobs_idempotency` | Partial unique on `(requested_by, idempotency_key)` |
| `ix_jobs_claimable` | `(available_at, created_at)` where QUEUED, used by SKIP LOCKED claims |
| `ix_jobs_lease` | `lease_expires_at` where RUNNING, used by recovery |
| `ix_jobs_project_created`, `ix_jobs_repository_created` | Newest-first keyset pagination |
| `ck_job_lease` | RUNNING exactly when lease owner and expiry are present |
| `ck_job_finished` | Terminal statuses exactly when `finished_at` is set |
| `ck_job_source` | ZIP jobs need an upload and no ref. GitHub jobs take no upload |
| `ck_job_attempts`, `ck_job_error`, `ck_job_revision`, `ck_job_idempotency` | Attempt bounds, safe error codes, 40-hex revisions, key format with request hash |
| `uq_attempt_job_number`, `ck_attempt_finished` | One row per attempt. RUNNING exactly when unfinished |

Downgrading to 0005 drops both tables and resets every repository status to REGISTERED,
which 0005 requires. Repositories, snapshots and stored files are preserved.
[Lifecycle and guarantees](docs/PHASE_3_MILESTONES.md#m4-durable-jobs-and-workers)
