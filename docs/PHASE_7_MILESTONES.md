# Phase 7 · Static execution flows

A completed structural run can have one published `flow-1` result. Select **Execution flow** in the run explorer to generate it or read an existing result. Entry badges, directed relationships and recursive components describe possibilities inferred from source syntax. Runtime frequency, order and reachability are unknown.

## What the analyzer recognizes

| Source pattern | Interpretation |
| --- | --- |
| Direct lexical call, including a named function or a variable initialized with an arrow | Resolve the nearest supported binding. Parameters shadow outer names. A call outside a function belongs to the file module. Anonymous callbacks have their own caller identity. |
| `const alias = fn; alias()` | Follow bounded immutable identifier aliases. A detected assignment to a name disables resolution of that name conservatively throughout the file. |
| Named, renamed, default and namespace ES imports | Join the import to a directly exported value in a verified, parsed source file. Phase 5 resolves relative specifiers, extension/index probes and passive tsconfig/jsconfig path aliases. Type-only bindings cannot supply callees. |
| `LocalClass.staticMethod()` | Match a declared static method on the identified local class. |
| `const app = express()`, `const r = Router()`, `const r = express.Router()` | Require a matching import from Express. A supported HTTP verb with a quoted path creates a route node and a separate relationship for each handler argument. Inline callbacks and directly resolvable handler references receive targets. |
| Resolved exported functions, literal routes and resolved route handlers | Mark as potential entry points. A route can be followed even when one of its handlers is unresolved. |
| Self-calls and mutually recursive calls | Compute strongly connected components on resolved call edges. A singleton requires a self-loop. Nodes in a component share a deterministic cycle ID. |

Supported registration verbs are `get`, `put`, `post`, `delete`, `patch`, `options`, `head` and `all`. Registrations also retain their syntactic call edge. Middleware arguments represent possible handler relationships. The registration site supplies no guarantee that a request reaches a particular handler.

## Evidence, identities and limits

- The worker reparses verified JS, JSX, TS and TSX files with Phase 4's pinned grammars and supervised parser. It analyzes files with structural status `parsed`. The summary counts skipped language files. Snapshot source is passive input throughout.
- Declared functions and methods use structural symbol IDs. Synthetic module, callback, route and relationship IDs use SHA-256 over deterministic path, kind and location inputs. IDs are interpreted within a run and result version.
- Each relationship carries its caller, nullable target, expression label, path, half-open byte range, zero-based lines and UTF-8 byte columns, resolution, confidence and evidence. The inspector displays one-based line and byte-column numbers. Import evidence records the specifier and file-resolution result. Extension probes can have medium confidence.
- Ambiguous names or module probes retain an ambiguous relationship. Unknown names, external implementations and unsupported binding forms retain an unresolved or dynamic relationship. Targetless records are available through the relationship selector and resolution filter.
- The worker freezes the graph node/edge budgets and execution deadline on submission. File size, parser time and parser memory come from the structural run. Exceeding a build budget fails the job atomically. A retry uses the recorded configuration.
- Read projections cap requests at 500 nodes, 2,000 edges and depth 10. Stored limits can lower these bounds. A focused projection returns one deterministic breadth-first edge sequence per reached node. Incoming sequences follow relationships backwards. A depth, node or edge boundary is reported through `truncated`. Route and entry indexes support keyset pagination.
- Unsupported patterns include general instance dispatch, higher-order return values, computed member names, CommonJS export matching, transitive re-exports, dynamic route paths, middleware mounts and decorator frameworks. Path strings preserve source spelling. Analysis does not model branch predicates, execution order, asynchronous scheduling, prototype mutations or actual request traffic.

## Publication and access

Revision `20261203_0009` introduces `EXECUTION_FLOW`, `execution_flows`, `flow_nodes` and `flow_edges`. An active job is unique per structural run. The worker rechecks membership, acquires its job fence, publishes rows and seals the summary in the same transaction as job success. Resolved endpoints are constrained to nodes in the same flow. PostgreSQL protects sealed output. The Phase 4 and Phase 5 result tables keep their existing contracts.

VIEWER can inspect a published flow. MEMBER can generate, cancel and retry. The API scopes every lookup to the project and completed structural run. The explorer reuses abortable reads, bounded polling and React Flow layout. View, focus, direction, depth, filters and relationship selection live in the URL. [API contract](../API_DESIGN.md) · [Database contract](../DATABASE_DESIGN.md)

## Acceptance and verification

| Gate | Verification |
| --- | --- |
| Deterministic inference | Fixture tests compare repeated extraction, local/import/namespace/static method calls, lexical shadowing, aliases, type-only imports, source spans, route handlers, recursion and unresolved targets. |
| Unsupported syntax and budgets | CommonJS `require`, instance dispatch, computed members, `eval`, middleware mounts and template-literal route paths stay targetless and create no routes. An exceeded node/edge budget raises `flow_record_limit`. |
| Lifecycle, tenancy and immutability | PostgreSQL integration imports a fixture ZIP, completes structural analysis and a dependency graph, submits a flow twice with one key, expires a lease, rejects the stale fence, cancels and retries. It checks role restrictions, outsider 404s on every data route, depth and unknown-node rejection, and that sealed headers, nodes and relationships reject changes. |
| Bounded exploration | API tests cover directed traversal witnesses, depth and size truncation, callers/callees, route lookup, entry pagination and relationship evidence. UI tests cover generation, viewer inspection, deep links and truncation. |
| Migration | Alembic CLI against a disposable database: upgrade to `20261203_0009`, check, downgrade to 0008, upgrade, check. Zero drift. |
| Browser | Local headless Chrome used the production bundle, HTTPS, real sessions, a PostgreSQL test project and durable worker. A viewer saw no generation control. A deliberately failed first flow attempt exposed retry controls. A member retried. A viewer navigated a route, inspected its evidence, followed its target, saw both recursive nodes highlighted and inspected an unresolved call with no target. |

Measured results: 277 backend tests and 59 frontend tests passed. Details are in [DEVELOPMENT_STATUS](../DEVELOPMENT_STATUS.md).

[Failed generation](screenshots/phase7/01-failed-job.png) · [Flow overview](screenshots/phase7/02-overview.png) · [Route evidence](screenshots/phase7/03-route-evidence.png) · [Unresolved call](screenshots/phase7/04-unresolved-call.png)

## Phase 8 handoff

Start retrieval from an authorized project, completed run and immutable snapshot. Include the flow version, relationship ID, stable symbol ID when present, path and half-open source span in each citation. Verify source bytes against the snapshot before quoting. Bound neighborhoods and excerpt sizes and carry confidence, resolution, skipped-file counts and truncation into the retrieved context. Preserve the distinction between structural declarations, dependencies and inferred calls. No AI provider or retrieval service is part of Phase 7.
