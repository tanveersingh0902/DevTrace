# DevTrace Architecture

**Status** · Phase 9 merged; Phase 10 release preparation. [Current gates](docs/PHASE_10_MILESTONES.md)

**Last updated** · 2026-12-01

## System boundary

DevTrace converts a pinned repository revision into queryable files, symbols, dependencies,
graph relationships, diagnostics, and selected static execution flows. Users create
projects, run analysis, explore immutable snapshots, and ask grounded AI questions.

The initial system is a modular monolith: React browser client, FastAPI API, PostgreSQL,
and bounded analysis-worker processes. PostgreSQL is the product system of record and the
initial graph store. Do not add microservices, a graph database, message broker, vector
database, or cache until measured requirements justify one.

```mermaid
flowchart LR
  UI[React / TypeScript] -->|HTTPS JSON| API[FastAPI]
  API --> DB[(PostgreSQL)]
  W[Durable worker] -->|claim jobs| DB
  W --> TS[Tree-sitter]
  W --> NX[NetworkX]
  W --> DB
  W --> PA[AI provider adapter]
  PA --> LLM[OpenAI / Gemini / Groq / loopback Ollama]
```

## Responsibilities

| Component | Owns | Does not own |
| --- | --- | --- |
| React frontend | Routing, interaction state, API lifecycle, React Flow rendering/layout | Parsing, trusted graph data, authorization |
| FastAPI | Validation, auth, resource authorization, transactions, response contracts | Long-running parsing in request threads |
| Worker | Safe content preparation, parsing, extraction, graph construction, diagnostics | Browser/session policy |
| PostgreSQL | Product data, jobs, immutable artifacts, graph rows, audit/AI records | Unbounded raw source archive storage |
| AI adapter | Provider-neutral calls and normalized result/usage | Database access or ungrounded repository access |

Frontend uses feature modules: `app`, `features` (auth/projects/analysis/explorer/ai),
`components`, `lib`, and `types`. React Router owns URL state. React Flow consumes a
server-filtered projection and owns only visual state. Axios is sufficient initially;
introduce a query cache only when invalidation complexity proves it necessary.

The Phase 6 explorer (`frontend/src/features/explorer`) is lazy-loaded on
`/projects/:p/repositories/:r/runs/:run`. Filters, focus, depth, direction, limits and
selection live in the query string. Every projection, neighborhood, search and detail
request is abortable and keyed so stale responses are discarded; the client never
requests more than 500 nodes, 2,000 edges or depth 10 and adopts lower caps the server
reports. dagre layout is recomputed only when the visible topology changes. Parallel
edges keep their stable IDs and render as separate curves. [Explorer contract](docs/PHASE_6_MILESTONES.md)

Backend modules are `api`, `core`, `models`, `repositories`, `services`, `analysis`, `dependencies`, `source`, `acquisition`, and `workers` (`ai` planned). Routes handle transport; services own use cases/authorization; analysis and dependency graph construction do not import HTTP code. Pydantic contracts and ORM models remain separate.

## Analysis pipeline

1. A Member selects a published snapshot. Submission pins its ID, analyzer version and configuration in PostgreSQL.
2. The worker claims a structural job, verifies the manifest and hashes each declared file through local storage.
3. A supervised parser process reads bounded source bytes and emits syntax records with byte spans.
4. The worker streams file results into a transaction, rechecks project access, then invokes the fenced job finalizer. Rollback discards partial output on failure, cancellation or lost ownership.
5. Phase 5 consumes structural entries, file inventories, stable symbol identities and verified passive snapshot configs from completed structural runs to build immutable `depgraph-1` dependency graphs asynchronously through durable `DEPENDENCY_GRAPH` worker jobs. [Dependency graph contract](docs/PHASE_5_MILESTONES.md)

Completed analysis runs are immutable. Re-analysis creates a new run, making graph links,
AI citations, debugging, and future comparisons reproducible.

Rules: never execute repository code, hooks, build scripts, or package managers; deny VCS
metadata, binaries, dependencies, generated output, oversized files, and likely-secret
paths by default; record parser errors as diagnostics where possible; record provenance,
source span, extractor version, and confidence. Ship one chosen language first
(TypeScript/JavaScript recommended) with fixture tests. Unsupported content is reported,
never implied to be fully analyzed.

### Language adapters (Phase 9)

Each analyzer version pins a language profile (extensions + ignore rules) so stored runs stay
reproducible. `structural-2` adds Python: `analysis/python_adapter.py` (records),
`dependencies/resolver.py` (`resolve_python_module`, dispatched by source path) and
`flows/python_flow.py` (LEGB call binding, FastAPI/Flask/Django routes). The graph builder, API, UI
and AI retrieval are language-neutral. Large output is published with `COPY` (`app/core/bulk.py`)
under statement-level seal guards. [Phase 9](docs/PHASE_9_MILESTONES.md)

## Static execution flows

The flow worker reads verified source one file at a time and passes it to the existing supervised Tree-sitter child process. Extraction associates a call with its lexical caller, records the call site and identifies direct references. Resolution joins imports to local exports using Phase 5 module probing. A directed graph of resolved calls supplies recursive components. Route registrations contribute separate handler edges. The worker checks project membership again and publishes nodes, relationships, summary and terminal job status in one fenced transaction. [Phase 7 milestones](docs/PHASE_7_MILESTONES.md)

## Graph model

For each completed structural run, a durable `DEPENDENCY_GRAPH` worker job constructs
`G = (V, E)` as a `networkx.MultiDiGraph` (version `depgraph-1`). Nodes cover `file`,
`module`, `symbol` (reusing Phase 4 64-char SHA-256 IDs), `external`, and `unresolved`
(including ambiguous references). Directed edges represent static `import`, `export`,
`re_export`, lexical `containment`, and coalesced module `dependency` relationships,
carrying `confidence`, `resolution`, `is_type_only`, source line/column provenance, and
evidence metadata. Static dependency edges stay explicitly separate from Phase 7 static
execution flow inference.

The worker validates graph invariants (including containment acyclicity), computes
fan-in/fan-out, connectivity, afferent/efferent coupling, instability, and circular
dependency strongly connected components, then atomically seals immutable `dependency_graphs`,
`graph_nodes`, and `graph_edges` rows in PostgreSQL under fenced ownership. Explorer
routes return bounded React Flow projections (`limits`, `truncated`) and paginated queries
over PostgreSQL rather than exposing raw storage or unbounded traversals. [Graph contract](docs/PHASE_5_MILESTONES.md)

## AI grounding

Phase 8 implements this as `app.ai`: `provider` (OpenAI, Gemini, Groq and loopback Ollama adapters behind one bounded JSON transport),
`retrieval` (hash-verified, mode-aware lexical + graph/flow evidence), `grounding` (strict JSON,
citation allow-list, sanitizing), `service` (private conversations, durable budget admission),
`worker` (fenced, re-authorized generation inside the existing worker loop) and `security`
(redaction, sensitive paths). Per-user/project 24-hour budgets are enforced in PostgreSQL. The
per-process limiter remains an additional guard. Live-provider acceptance is pending (HTTP 429).
[Design and results](docs/PHASE_8_MILESTONES.md)

An internal `LLMProvider` interface normalizes completion requests/results: text, provider,
model, usage, and finish reason. OpenAI, Gemini, Groq and Ollama adapters sit behind it
(Project PRISM). The server's model registry (`app.ai.models`) decides which models are offered;
each question records and uses exactly one model, never an automatic fallback. See [AI providers](docs/AI_PROVIDERS.md).

AI is snapshot-scoped: verify membership and completed run; retrieve selected nodes plus a
capped graph neighborhood/diagnostics; include only necessary source excerpts with paths
and spans; cap files/nodes/edges/characters/prompt/output/time; require citations and
uncertainty; record safe conversation/usage metadata. First capability is explanatory Q&A
only. AI cannot mutate source, analysis, configuration, or authorization. Embedding/vector
retrieval is deferred because graph neighborhood plus source spans meets the first need.

## API, authentication, and authorization

The frontend calls versioned `/api/v1` HTTPS JSON endpoints with Pydantic schemas, UTC
RFC 3339 dates, UUIDs, cursor pagination, request IDs, idempotency keys where needed, and
problem-details errors. Analysis is asynchronous and initially polled; add SSE only after
need is measured. See `API_DESIGN.md` for contract details.

Passwords use Argon2id. Login returns a short-lived signed JWT access token held only in
memory, and sets a rotated opaque refresh token cookie. Refresh tokens are server-hashed,
`HttpOnly`, `Secure`, `SameSite`, and scoped to the common auth path for refresh and logout. JWT claims are minimal: user ID,
session ID, issuer/audience, token type, issued/expiry. Logout revokes the current session;
the reusable current-user dependency checks session ownership, expiry, revocation, and active user status on each protected request. Account and password management are planned. Every project/run/file/graph/source/AI action
has service-layer resource membership enforcement.

### Project permissions

| Operation | OWNER | ADMIN | MEMBER | VIEWER |
| --- | --- | --- | --- | --- |
| Create a separate project or list own projects | Yes | Yes | Yes | Yes |
| Read this project or list its members | Yes | Yes | Yes | Yes |
| Update project name or description | Yes | Yes | No | No |
| List repositories or read repository details | Yes | Yes | Yes | Yes |
| Register, update or delete repository metadata | Yes | Yes | No | No |
| Upload ZIPs, submit, cancel or retry imports | Yes | Yes | No | No |
| Read import jobs and snapshot metadata | Yes | Yes | Yes | Yes |
| Add, change or remove MEMBER/VIEWER | Yes | Yes | No | No |
| Add, promote, demote or remove ADMIN | Yes | No | No | No |
| Assign, demote or remove OWNER through membership routes | No | No | No | No |
| Transfer ownership to an existing active member | Yes | No | No | No |
| Delete project | Yes | No | No | No |

Any authenticated active user can create a project, including users with zero memberships.
Repository routes authenticate through the project service dependency. Each operation
calls `Projects.require` before querying by project, and item lookups also match the
repository UUID. Project locks serialize metadata writes with deletion and membership
changes. Successful writes and their identifier-only audit events commit together.
Registration performs local string validation. A separate internal source provider
revalidates the registration, resolves public metadata and a commit, then lends a
temporary artifact to its caller within an async context. The adapter owns network
policy, streaming limits and cleanup. A future job must authorize and scope the
repository lookup before acquisition and release the database transaction before
network I/O. M3 owns content validation and publication, and M4 owns durable
state changes, retries and audit correlation. [Acquisition contract](docs/PHASE_3_MILESTONES.md#github-acquisition)
MEMBER is the minimum for analysis submission and cancellation. VIEWER has read-only
access within the project.

The route dependency binds the authenticated user, request ID and database session to the
project service. Its `require` method verifies resource membership and a minimum role.
List queries filter on the caller's membership before pagination. Scoped reads share a
project row lock. Writes acquire an exclusive row lock and read the caller's membership
again under PostgreSQL READ COMMITTED. All role checks, changes and success audit events
share the transaction opened by authentication. Denials roll back before writing their
own audit event. The membership policy checks both the target's current and requested
role. Future resource handlers should resolve their parent project and call the same
service guard within the transaction that reads or changes the resource.

Ownership transfer verifies the recipient, demotes the owner to ADMIN, flushes, promotes
the recipient, records both user identifiers and commits. Waiting writers recheck their
authority after the transfer. The unique index and deferred database checks also protect
ownership at commit. [Database relationships](DATABASE_DESIGN.md#milestone-3-schema)

## Browser workspace

React Router owns the public login and registration pages and the protected dashboard,
project overview, settings and member routes. The existing shell, input, card, button
and page-state components provide shared layout and feedback. Auth state lives outside
the React tree in a single in-memory store observed through `useSyncExternalStore`.
Strict Mode mounts share one initialization promise. A pending session displays a
loading state. User changes unmount protected routes and their project data.

Typed Axios clients in `lib/api-client.ts` separate cookie lifecycle calls from
authenticated resource requests. Project contracts and operations live in
`lib/contracts.ts` and `features/projects/api.ts`. Components load data by project
ID and cursor, discard superseded results, and render actions from the API role.
The backend independently authorizes each operation. [Session and retry lifecycle](API_DESIGN.md#browser-authentication-and-communication)

## Security and scaling

- Enforce TLS/HSTS in deployment, strict CORS, security headers, CSRF for cookie-bearing
  endpoints, parameterized queries, validation, generic safe errors, and rate limits.
- Treat repositories as hostile: unprivileged isolated workers, no execution, parser/job/
  graph/database limits. Validate repository URLs and block SSRF to private/link-local/
  metadata networks, unsafe redirects, and unsafe protocols.
- Exclude/redact probable secrets as defense-in-depth; store no plaintext passwords,
  refresh tokens, repository credentials, or provider keys. Audit security-relevant actions.
- Jobs are durable rows claimed with `FOR UPDATE SKIP LOCKED` leases. APIs scale
  horizontally from PostgreSQL; add a broker only for observed contention.
- Index memberships, runs, jobs, paths, node kinds, and edge endpoints/types. Enforce
  graph projection bounds. Cache immutable run projections only after profiling. Add safe
  structured logs, metrics, traces, backups/PITR, health checks, and graceful shutdown.

## Implementation invariants

1. Preserve immutable completed runs.
2. Every schema change has an Alembic migration; do not use production ORM auto-creation.
3. Test endpoints, security branches, extractors/resolvers, graph queries, and UI features
   in the phase that introduces them.
4. Add dependencies only when the approved stack cannot meet a documented requirement.

## M3 processing boundary

SourceProvider acquisition contexts feed the shared SnapshotProcessor. It validates,
normalizes and inventories files, then publishes local storage and snapshot metadata.
Public uploads stage bounded input for future scheduling. Project authorization is
checked before acquisition and again under a write lock before publication.
[Storage consistency and policy](docs/PHASE_3_MILESTONES.md#m3-source-snapshots)

## M4 worker boundary

The API only records intent. `JobStore` owns every job transition. The worker process
claims with SKIP LOCKED, renews its lease from a thread, and calls `SnapshotProcessor`
with stage, checkpoint and finalize hooks. The finalizer marks success inside the
publication transaction under the project lock, guarded by the job fence. Workers share
the API's models, services and settings, but import no HTTP code. They read and hash
imported files and never execute them. [Guarantees](docs/PHASE_3_MILESTONES.md#execution-guarantees)

```mermaid
flowchart LR
    UI["React intake"] -->|submit, poll, cancel| API["FastAPI jobs routes"]
    API --> DB[("PostgreSQL jobs")]
    W["Worker process"] -->|claim SKIP LOCKED, heartbeat| DB
    W --> P["SnapshotProcessor"]
    P --> S[("Private snapshot storage")]
    P -->|fenced finalize| DB
    R["Reconcile CLI"] --> S
    R --> DB
```
