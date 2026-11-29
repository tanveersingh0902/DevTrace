# Phase 6 · Interactive architecture explorer

Phase 6 turns the Phase 5 dependency graph APIs into a browser workspace. Project members analyze an imported snapshot, generate its dependency graph and explore it on an interactive React Flow canvas. Viewers explore read-only. The explorer only renders static relationships extracted from source text. It never executes repository code and never presents imports as runtime calls.

Baseline: Phase 5 merged through PR #23 (`a0791f0`) with passing hosted CI (270 backend tests, 29 frontend tests, migration `20261202_0008`). Phase 6 adds no migration. Phase 6 merged in PR #25 at `9968c94` with successful hosted CI (272 backend tests and 55 frontend tests).

## Workflow and routes

| Route | Purpose |
| --- | --- |
| `/projects/:projectId/repositories/:repositoryId` | Repository page. Its new **Structural analysis and architecture explorer** panel lists this repository's runs. Members pick a snapshot and select **Analyze snapshot** |
| `/projects/:projectId/repositories/:repositoryId/runs/:runId` | Explorer. Shows the structural run lifecycle, then graph generation, then the workspace. Lazy-loaded |

Lifecycle handled in the explorer:

| Stage | States | Actions |
| --- | --- | --- |
| Structural run (`GET /analysis-runs/{id}`, polled) | queued, running, completed, failed, cancelled | Members cancel. Owners and admins retry through `POST /jobs/{id}/retry`. Members run analysis again on the same snapshot, because the job retry endpoint requires admin |
| Graph (`GET .../summary`, then `GET .../graph/status`, polled) | not_started, queued, running (worker stage shown), completed, failed (with code), cancelled | Members generate, cancel and retry with idempotency keys. Viewers see read-only states |

Polling reuses the import schedule (1 s growing to 10 s, at most 240 polls, paused after 3 consecutive failures with a refresh action). It stops on terminal states, and requests are aborted on unmount or run change. A run selector switches between the repository's runs.

### Deep-link parameters

All explorer state lives in the query string, so any view can be shared within the project.

| Parameter | Meaning | Validation |
| --- | --- | --- |
| `center` | Focused node ID | At most 128 characters; unknown IDs show an error that returns to the overview |
| `depth`, `dir` | Traversal depth and direction (`in`, `out`, `both`) | Depth clamped to 1–10 |
| `kinds`, `edges` | Node and relationship kinds | Unknown values dropped |
| `types=hide` | Exclude type-only relationships | |
| `n`, `e` | Requested max nodes and edges | Clamped to 500 and 2,000, or lower server caps |
| `node` / `edge` | Selected node or relationship | |

Sign-in after session restoration keeps explorer query strings. The redirect allow-list accepts only a bounded query of plain parameter characters.

## Explorer contracts

The explorer consumes Phase 5 contracts from `frontend/src/lib/contracts.ts` without changing them.

| UI | API |
| --- | --- |
| Run list and switcher | `GET /analysis-runs?repository_source_id=` (new optional filter) |
| Canvas overview and focus | `GET /graph` with `center_node_id`, `depth`, `direction`, repeated `kind`/`edge_kind`, `exclude_type_only`, `max_nodes`, `max_edges` |
| Add neighbors | `GET /graph/nodes/{id}/neighbors` |
| Search | `GET /graph/search` (debounced 300 ms, at least 2 characters, 25 results) |
| File tree | `GET /files` (100 per page, **Load more**) |
| Node inspector | `GET /files/{path}` for files, `GET /symbols/{stable_id}` for symbols, node metadata for packages and unresolved references |
| Relationship inspector | `GET /graph/edges/{id}` |
| Metrics and cycles | `GET /graph/summary`, `GET /graph/circular-dependencies` |

### Minimal backend changes

1. `GET /projects/{project_id}/analysis-runs` accepts optional `repository_source_id` and `snapshot_id` filters. Without them, repository-scoped navigation would have required paging through every run in the project. Filters only narrow the project-scoped query, so other projects stay concealed (tested).
2. **Fix for an existing defect found during browser acceptance.** The async ZIP upload route ran the synchronous `require(write=True)` (`SELECT … FOR UPDATE`) on the event loop. If a concurrent read held the project share lock while waiting for its session teardown, which needs the event loop, the whole API froze. The repository page now issues more concurrent reads, which made this reproducible. Its blocking database sections now run in the threadpool. A regression test holds a share lock, starts an upload and asserts the API keeps answering. It fails against the original route and passes with the fix.

## Components

`frontend/src/features/explorer/`

| File | Responsibility |
| --- | --- |
| `api.ts` | Typed, abortable API calls, `GRAPH_LIMITS`, request clamping, FastAPI list serialization |
| `ExplorerPage.tsx` | Route, run switcher, structural and graph lifecycles |
| `AnalysisRuns.tsx` | Repository-page run list and snapshot submission |
| `Workspace.tsx` | URL state, projection loading, bounded expansion, selection, cycles, layout of panels |
| `GraphCanvas.tsx` | React Flow canvas, minimap, controls, fit view, layout direction, fullscreen, legend |
| `GraphElements.tsx` | Memoized custom node card and relationship edge |
| `layout.ts` | dagre layout keyed on topology, parallel-edge indexing |
| `Sidebar.tsx` | Search, filters and limits, file tree |
| `Inspector.tsx` | Node and relationship inspectors |
| `MetricsPanel.tsx` | Counts, fan-in/out, density, coupling table, cycle list |
| `usePolling.ts`, `useRequest.ts` | Bounded polling and keyed, abortable requests |
| `labels.ts` | Labels, worker error codes, `safeText`, one-based line display |

Dependencies added: `@xyflow/react` 12 and `@dagrejs/dagre` 1. Both are MIT-licensed.

## Rendering semantics

- **Nodes.** One memoized card per kind: file (cyan), module (indigo), symbol (green), external package (amber, `built-in` badge), unresolved (dashed red, `ambiguous · N` when there are candidates). Cards show language or symbol kind plus fan-in/fan-out.
- **Edges.** Each API edge is one React Flow edge with its stable ID. Parallel and antiparallel edges between a pair get distinct curve offsets, so none hide another. The first edge of a parallel group is labeled `×n`. Colour encodes kind. Width and opacity encode confidence. Type-only edges are dotted, and ambiguous or unresolved edges are dashed red. A selected edge is labeled with its kind and confidence.
- **Lines.** Phase 4 records zero-based lines and UTF-8 byte columns. The UI shows one-based lines (`Line 4:1–4:25 (line:byte column)`).
- **Cycles.** Highlighting a strongly connected component outlines its nodes and edges in red. Module members map onto visible file nodes with the same path.
- **Static only.** A persistent notice and the relationship inspector state that relationships come from import and export declarations and are not runtime calls or execution order.

## Performance and security

- The client never requests more than 500 nodes, 2,000 edges or depth 10. When a response reports a lower `limits.max_nodes` or `max_edges` than requested, inputs and later requests adopt it. Expansion never grows the canvas past those caps; when it is full, the inspector suggests focusing instead.
- Truncation is always stated: a bounded-view banner shows counts against graph totals and the applied limits. A separate notice appears when the graph itself was truncated at build time. Ambiguous candidates, unresolved references, confidence and type-only status are shown explicitly.
- Search is debounced. Every projection, search, detail and expansion request is aborted when superseded, and responses are stored only under the key they were requested for.
- Layout runs only when the visible topology changes, not on selection or highlight. Node and edge components and their type maps are memoized. Off-screen elements are skipped above 150 nodes. The explorer chunk is lazy-loaded.
- RBAC follows the API. Viewers see no submit, cancel or retry controls, and the server enforces the same rules. Outsiders get the concealed **Project unavailable** state.
- Repository-controlled text goes only through React text nodes, never `dangerouslySetInnerHTML`. `safeText` replaces control and bidirectional-override characters and bounds length. Storage paths are never requested or shown.

## Verification (local Windows, 2026-11-29)

| Check | Result |
| --- | --- |
| Backend with PostgreSQL | **272 passed**, 0 skipped, two existing warnings |
| Alembic, isolated schema | `upgrade head` → `check` → `downgrade 20261201_0007` → `upgrade head` → `check`, zero drift |
| TypeScript `tsc -b` | Passed |
| Vitest | **55 passed** (26 new: run navigation and submission, structural and graph polling with stop on terminal states, cancel, retry by role, viewer restrictions, run switching, rendering, parallel edges, truncation, filters with repeated parameters, limit clamping, debounced search with abort and stale protection, traversal and expansion bounds, node and edge inspectors, ambiguous candidates, cycles, lower server caps, error recovery, outsider concealment, inert hostile text, deep-link parsing, layout, one-based lines and redirect allow-listing) |
| Vite production build | Passed. Main bundle 304 kB and lazy explorer chunk 285 kB, with no size warning |
| `git diff --check` | Passed |

### Browser acceptance

Headless Chrome driven over the DevTools protocol against a real uvicorn API, a separate `python -m app.workers` process, PostgreSQL (disposable schema) and the Vite HTTPS dev server. The input was the Phase 5 `dependency_graph` fixture uploaded as a ZIP. **21 of 21 checks passed with no browser console errors.**

| # | Check | Result |
| --- | --- | --- |
| 1 | Owner and viewer accounts, project, VIEWER membership | Passed |
| 2 | ZIP upload and import published a snapshot | Passed |
| 3 | Analyze snapshot → explorer route → run polled to completion | Passed |
| 4 | Generate graph → polled → canvas rendered (18 nodes and 31 relationships in the default file/external/unresolved view) | Passed |
| 5 | Bounded-view banner: 18 of 48 nodes, 31 of 78 relationships, with limits and kinds | Passed |
| 6 | Custom external and unresolved nodes, minimap, controls | Passed |
| 7 | `cycle_a.ts ↔ cycle_b.ts` cycle highlighted on 2 nodes | Passed |
| 8 | Debounced search → file selected → file imports, symbols and edges loaded | Passed |
| 9 | Relationship inspector: confidence, resolution, one-based line, evidence; selector shows the run as Completed; no horizontal overflow at 1440 px | Passed |
| 10 | All node kinds deep link renders all 48 nodes | Passed |
| 11 | Deep-linked outgoing neighborhood, depth 2 (6 nodes, center marked) | Passed |
| 12 | Add neighbors stays bounded (0 added, because depth 2 already held them) | Passed |
| 13 | `n=5000&e=99999` clamps to 500/2000. `n=3` renders exactly 3 nodes with banner | Passed |
| 14 | Unknown deep-linked center → error → **Try again** returns to the overview | Passed |
| 15 | Fullscreen toggle | Passed |
| 16 | Viewer explores, with no Analyze or Generate controls | Passed |
| 17 | Viewer sees read-only not-started state on a second run | Passed |
| 18 | Run switcher lists both runs | Passed |
| 19 | Outsider deep link → concealed project | Passed |
| 20 | 390 px and 1024 px layouts without horizontal overflow | Passed |
| 21 | Refresh cookie remains `Secure`, `HttpOnly`, `SameSite=Strict` | Passed |

Screenshots (`docs/screenshots/phase6`): `01-repository-analysis-panel`, `02-generate-graph`, `03-overview-desktop`, `04-metrics-cycle-highlight`, `05-node-inspector`, `06-edge-inspector`, `07-neighborhood-focus`, `08-bounded-limit`, `09-failure-recovery`, `10-fullscreen`, `11-viewer-restricted`, `12-mobile`, `13-tablet`.

Acceptance found four defects, all fixed before the final run: the upload event-loop lock (backend, pre-existing), lost deep-link query strings after session restoration, zero-based lines shown unchanged, and a stale run status in the selector. A real graph-generation failure was not induced in the browser. Failed and cancelled graph states, failure codes and retry are covered by Vitest.

## Limitations

- Automated acceptance only. Manual testing by a person, real touch devices and screen readers were not exercised. The 390 px check used an emulated mobile viewport.
- Browser performance was measured on a 48-node graph. Layout of a full 500-node, 2,000-edge projection runs synchronously on the main thread and has not been profiled.
- The run selector and snapshot picker show the 10 newest entries, plus the current run.
- Neighbor expansion uses the server's edge-kind and type-only filters, but node kinds are filtered in the client. Hidden neighbors are counted in the notice.
- Labels are small when a large graph is fit to view. Zoom in or focus on a node.
- Phase 4 columns are UTF-8 byte offsets, so non-ASCII lines show byte columns rather than character columns.
- Canvas edges can be focused through React Flow. The inspector's relationship lists are the keyboard-friendly way to reach edges.

## Phase 6 acceptance checklist

- [x] Repository-scoped run navigation, submission, polling, cancel and retry by role, run switching, deep links
- [x] React Flow canvas with zoom, pan, minimap, controls, fit view, fullscreen and automatic layout
- [x] Custom file, module, symbol, external and unresolved nodes. Directed edges with multiplicity, confidence, resolution and type-only styling. Stable IDs and parallel edges preserved
- [x] File tree, search, node, relationship and type-only filters
- [x] Bounded incoming/outgoing neighborhood focus and expansion
- [x] Node and relationship inspectors on the existing detail APIs, with source paths, one-based lines, symbol metadata and evidence
- [x] Metrics, coupling and circular dependency highlighting
- [x] Server limits respected, with truncation, ambiguity and unresolved states shown explicitly
- [x] Debounced search, request cancellation, stale-response protection, memoized components, topology-keyed layout
- [x] RBAC, project isolation, secure sessions, private storage paths, inert repository text
- [x] Tests, type checks, build, Alembic and browser acceptance

## Phase 7 handoff · Static execution-flow visualization

Phase 7 adds static call relationships, entry points and route-to-handler discovery, labeled as inference. The explorer is ready to host them:

- Add new edge kinds (for example `call`, `route`) to the backend enums and to `GraphEdgeKind`, `EDGE_KINDS` and `edgeKindLabel`. Filters, legend and styling follow from these lists.
- Keep flow edges visually and textually distinct from dependency edges. The existing static-semantics notice and inspector wording should name them as inferred static flow, never as observed execution.
- Reuse the bounded `/graph` projection and neighborhood patterns, including `limits` and `truncated`, for any flow endpoint. The client cap logic in `api.ts` applies unchanged.
- Entry points can be a node badge in `GraphElements.tsx` and a filter in `Sidebar.tsx`. The cycle highlight mechanism (`Highlight` sets) can show recursive call cycles.
- Phase 7 must not reuse the Phase 6 upload or analysis endpoints for flow output. It needs its own versioned job kind, as Phase 5 did.
