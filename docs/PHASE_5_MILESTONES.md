# Phase 5 · Dependency graph engine and explorer API

Phase 5 converts completed Phase 4 structural analysis runs into versioned, immutable NetworkX directed multigraphs persisted in PostgreSQL, built asynchronously by the existing durable worker infrastructure, and exposed through project-scoped, bounded explorer APIs. PR #21 (`e2be06d`) is the Phase 4 baseline.

## Resolution policy

The resolver (`backend/app/dependencies/resolver.py`) processes static `structural_entries` (`module`, `symbol`, `import`, `export`) against the snapshot's analyzed file inventory (`AnalysisFile` rows with supported languages). It never executes repository source code, loads executable bundler scripts, or installs imported packages.

### Specifier resolution precedence

1. **Relative imports (`./`, `../`, `.`, `..`)**: Normalized with POSIX semantics relative to `source_path`. Any specifier normalizing outside the repository root (`../`) is rejected as `unresolved` (`confidence: none`).
2. **Extension and index probing**:
   - Exact file matches succeed immediately with `resolved` and `confidence: high`.
   - Otherwise, primary probe extensions (`.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs`, `.cjs`, `/index.ts`, `/index.tsx`, `/index.mts`, `/index.cts`, `/index.js`, `/index.jsx`, `/index.mjs`, `/index.cjs`) are checked collectively.
   - If primary probing yields zero matches, declaration fallbacks (`.d.ts`, `.d.mts`, `.d.cts`, `/index.d.ts`, `/index.d.mts`, `/index.d.cts`) are probed.
   - A single candidate yields `resolved` (`confidence: medium`).
   - Multiple candidates yield `ambiguous` (`confidence: low`, `resolved_path: null`, all candidates preserved in edge metadata and diagnostics). Phase 5 never fabricates a single resolved relationship on ambiguous targets.
3. **Bounded project configuration aliases**:
   - The worker passively reads at most one static `tsconfig.json` or `jsconfig.json` (JSON/JSONC, bounded by `262,144` bytes and `200` path rules) from verified `LocalStorage` without executing JS or resolving `extends` inheritance chains.
   - `compilerOptions.paths` rules (ordered exact first, then longest prefix) and `compilerOptions.baseUrl` are evaluated with a strict cap (`max_alias_expansions = 50`), yielding `resolved` (`confidence: low`) when uniquely matched, `ambiguous` on conflicts, or `unresolved` if an internal alias pattern matches with no target in the snapshot.
4. **Unmatched alias/subpath prefixes**: Specifiers starting with `@/`, `~/`, `#`, or `/` that did not resolve via configuration aliases are classified as `unresolved`, never mislabeled as npm packages.
5. **External packages**: Remaining bare specifiers classify deterministically into scoped (`@scope/pkg`), unscoped (`pkg`), or Node.js built-ins (`node:*` and core modules, tagged `metadata.builtin = true`) with `resolution: external` and `confidence: high`.

### Supported vs unsupported forms

| Form | Behavior |
| --- | --- |
| Named, aliased, default, namespace, side-effect imports | Resolved and preserved individually as directed `import` edges with binding metadata |
| Re-exports (`export { a as b } from`, `export * from`, `export * as ns from`) | Resolved and emitted as directed `re_export` edges |
| Local exports (`export class`, `export { x }`) | Linked from exporting file to the matching local `symbol` node (`export` edge), avoiding self-loops |
| Type-only vs runtime relationships | Detected via explicit declaration modifiers (`import type`, `export type`, inline `type`) read passively from verified snapshot spans and/or structural target symbol evidence (`interface`, `type`) |
| TypeScript `import x = require("...")` | Emitted by Phase 4 with literal specifier and resolved with `import_kind = require` |
| Dynamic `import(expr)`, computed/runtime `require(expr)`, `module.exports`, `package.json` `exports`/`imports` maps, webpack/Vite config aliases | **Unsupported.** Phase 4 extracts no runtime bindings for dynamic expressions or plain CommonJS assignments; no runtime execution or bundler evaluation is performed. |

## Graph schema and edge semantics

Revision `20261202_0008` extends `jobs` (`DEPENDENCY_GRAPH` kind + `source_run_id`) and adds `dependency_graphs`, `graph_nodes`, and `graph_edges`. Graphs are built inside `networkx.MultiDiGraph` using version `depgraph-1`.

- **Nodes (`graph_nodes`, PK `(graph_id, stable_id)`)**:
  - `file`: Analyzed repository file (`language`, `file_status`, `ca`, `ce`, `instability` metadata).
  - `module`: Parsed language module unit (`category = 'module'`).
  - `symbol`: Structural symbol reusing Phase 4's exact 64-char SHA-256 `stable_id`.
  - `external`: Deduplicated external package or Node built-in.
  - `unresolved`: Unresolved or ambiguous reference (`metadata.resolution`, `metadata.candidates`).
- **Directed edges (`graph_edges`, PK `(graph_id, stable_id)`, composite FKs to `graph_nodes`)**:
  - `import`: `file -> target file | external | unresolved` (one edge per binding; preserves `MultiDiGraph` multiplicity).
  - `re_export`: `file -> target file | external | unresolved`.
  - `export`: `file -> exported local symbol` (or module node when declaration-less).
  - `containment`: Acyclic lexical containment (`file -> module -> top symbol -> child symbol`).
  - `dependency`: Coalesced module-to-module or module-to-package dependency summary carrying `binding_count`, `type_only_bindings`, `value_bindings`, and maximum confidence.
- **Provenance and static separation**: Edges retain `confidence` (`high`, `medium`, `low`, `none`), `resolution`, `is_type_only`, source span (`source_line`, `source_column`, `end_line`, `end_column`), and human-readable `evidence`. Static dependency links remain explicitly distinct from Phase 7 static execution-flow inference.

## Metrics, validation and limits

`compute_metrics` and `validate_graph` run during graph construction:

- **Graph integrity checks**: Validates node/edge kinds, confidences, stable IDs, provenance evidence on every edge, endpoint existence, and lexical containment acyclicity (`is_directed_acyclic_graph`). Failed validation aborts publication with `graph_integrity`.
- **Structural and coupling metrics**: Counts per node/edge kind and resolution; total and dependency-only `avg_fan_in`, `avg_fan_out`, `max_fan_in`, `max_fan_out`; weakly connected components; graph and dependency densities; internal vs external links; afferent coupling ($C_a$), efferent coupling ($C_e$), instability ($I = C_e / (C_a + C_e)$), and top 20 coupled file nodes.
- **Circular dependencies**: Computes non-trivial strongly connected components (size >= 2 or self-loop) over the file/module dependency subgraph, reporting deterministically sorted cycle nodes and participating cycle edges up to `GRAPH_MAX_SCC_REPORT`.

| Environment variable / bound | Default | Limit / effect |
| --- | --- | --- |
| `GRAPH_MAX_NODES` | `50,000` | Truncates node additions deterministically and marks `truncated = true` |
| `GRAPH_MAX_EDGES` | `200,000` | Truncates edge additions deterministically and marks `truncated = true` |
| `GRAPH_MAX_TRAVERSAL_DEPTH` | `10` | Maximum BFS `depth` accepted by `/graph` and `/nodes/{id}/neighbors` (`422` above) |
| `GRAPH_MAX_NEIGHBORHOOD_SIZE` | `500` | Maximum nodes returned in a single bounded projection or BFS call (`edges <= 2,000`) |
| `GRAPH_MAX_SCC_REPORT` | `100` | Maximum circular dependency components embedded in graph metrics |

## Worker guarantees and immutability

- **Durable jobs**: `POST .../analysis-runs/{run_id}/graph` queues a `DEPENDENCY_GRAPH` job (`202` queued, `200` on idempotent replay or already completed run, `409` if already queued/running). Submitting requires `MEMBER`; reading requires `VIEWER`.
- **Leases, fencing and cancellation**: `app.workers.runner` claims via `FOR UPDATE SKIP LOCKED`, renews leases asynchronously, checks cancellation at `EXTRACTING`/`PUBLISHING` checkpoints, and invokes `JobStore.finalizer(claim)` under an exclusive fence check before inserting `graph_nodes` and `graph_edges`. Dependency graph job outcomes never alter `repository_sources.status`.
- **Atomic immutability and duplicate protection**: Partial unique indexes `uq_jobs_active_graph_run`, `uq_jobs_succeeded_graph_run`, and `uq_dependency_graph_published` forbid concurrent active runs or duplicate publication per `analysis_run_id`. Setting `dependency_graphs.metrics` seals the graph via the `protect_graph_output` PostgreSQL trigger while still allowing parent repository/project cascade deletion.

## Explorer APIs and Phase 6 handoff

Phase 6 (Interactive architecture explorer) consumes the implemented backend endpoints and TypeScript contracts already prepared in [frontend/src/lib/contracts.ts](../frontend/src/lib/contracts.ts) (`GraphProjection`, `GraphStatus`, `GraphSummary`, `GraphNode`, `GraphEdge`, `GraphNeighborhood`, `EdgeDetail`, `FileDetail`, `SymbolDetail`, `CircularDependencyResponse`, `RunExplorerSummary`):

- `POST /api/v1/projects/{project_id}/analysis-runs/{run_id}/graph` (`MEMBER`, `202`/`200`): Queue or reuse graph generation; poll `GET .../graph/status` (`VIEWER`), cancel with `POST .../graph/cancel` (`MEMBER`), or retry with `POST .../graph/retry` (`MEMBER`).
- `GET /api/v1/projects/{project_id}/analysis-runs/{run_id}/summary` (`VIEWER`): Combined structural + graph readiness summary (`not_started` | `queued` | `running` | `completed` | `failed` | `cancelled`).
- `GET /api/v1/projects/{project_id}/analysis-runs/{run_id}/graph` (`VIEWER`): Bounded React Flow projection (`center_node_id`, `depth`, `direction`, `kind`, `edge_kind`, `exclude_type_only`, `max_nodes <= 500`, `max_edges <= 2000`). Defaults to `file`/`external`/`unresolved` module overview (`max_nodes=200`, `max_edges=500`) and always reports `limits` and `truncated` so React Flow never presents a bounded view as complete without indicator.
- `GET .../graph/summary`, `GET .../graph/nodes`, `GET .../graph/nodes/{node_id}/neighbors`, `GET .../graph/edges`, `GET .../graph/edges/{edge_id}`, `GET .../graph/search`, `GET .../graph/circular-dependencies`, plus run-scoped `GET .../files`, `GET .../files/{path}`, `GET .../symbols`, `GET .../symbols/{stable_id}`.
- Visualization constraints for Phase 6: Enforce server-side projection caps (do not fetch all `symbol` nodes into a single React Flow canvas), render `truncated` and `resolution`/`confidence`/`is_type_only` badges cleanly, keep physical storage paths private (never returned by the API), and use `edges/{edge_id}` / `files/{path}` / `symbols/{stable_id}` for inspector panels.

## Verification and acceptance criteria

- **Fixture smoke topology (`tests/fixtures/dependency_graph`)**: `13` files, `13` modules, `17` symbols, `3` externals (`react`, `@angular/core`, `node:path`), `2` unresolved/ambiguous (`./missing_module`, `./ambig`), `48` total nodes, `78` edges (`30` containment, `17` export, `15` import, `3` re_export, `13` dependency), `1` type-only edge (`@app/config`), `1` circular dependency cycle (`src/cycle_a.ts <-> src/cycle_b.ts`).
- **Verification suite**: `270 passed, 0 skipped` backend tests with PostgreSQL (`21` Phase 5 unit + PostgreSQL/worker/API integration tests), isolated Alembic CLI `upgrade head` / `downgrade 20261201_0007` / `upgrade head` / `check` with zero schema drift, `tsc -b`, `29/29` Vitest tests, Vite production build, and `git diff --check`.
- **Acceptance criteria verified**: deterministic resolution across all JS/TS import/export forms and JSONC `tsconfig.json` aliases; ambiguity and missing targets never fabricated; SCC cycle & coupling accuracy; worker lease recovery, stale fencing, queued/running cancellation, retries, immutability triggers, cascade delete, RBAC/cross-project 404/409 enforcement, Alembic `0007 <-> 0008` zero-drift round trip preserving Phase 4 data, full backend suite with PostgreSQL, frontend unit/type/build checks, and `git diff --check`.
