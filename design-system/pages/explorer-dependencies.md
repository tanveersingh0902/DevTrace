# Page: Architecture explorer, dependency view

| | |
| --- | --- |
| Route | `/projects/:p/repositories/:r/runs/:runId` (lazy chunk); URL keys `center, depth, dir, kinds, edges, types, n, e, node, edge` are **frozen** |
| Components | `ExplorerPage` (run + graph lifecycle), `Workspace`, `Sidebar` (`SearchPanel`, `FilterPanel`, `FileTree`), `GraphCanvas`, `GraphElements`, `Inspector`, `MetricsPanel` |
| Data (unchanged) | run get/poll, graph summary/status/submit/cancel/retry, projection, neighbors, search, files, file, symbol, edge, cycles |
| Baseline | `desktop-10-explorer-dependencies.png`, `desktop-11-explorer-node-inspector.png`, mobile equivalents; `docs/screenshots/phase6/*` |
| Patterns | [workspaces.md](../patterns/workspaces.md) · [graphs.md](../patterns/graphs.md) · [analytics.md](../patterns/analytics.md) |

Overrides to MASTER: workspace archetype (full-bleed, page does not scroll at ≥ lg, rail collapsed by default).

## Wireframe (xl, 1440 × 900)

```
┌rail┬ Projects / Atlas platform / Repositories / atlas-web / Run 11111111            ⌘K ◐ SR▾ ┐ 56
│ 56 │ Architecture explorer   ● Completed  snapshot eeeeeeee @ 4f2c9a1be07d   Analysis run [11111111 · … ▾] │ 48 sub-header
│    │ [ Dependencies | Execution flow ]   ⓘ Static dependency view: imports and exports, not runtime calls  │
│    ├──────────────┬───────────────────────────────────────────────────┬──────────────────────────┤
│    │ 🔍 Search no…│ Overview · 16 nodes · 19 relationships  Updating…  │ [Inspector][Metrics & cy…]│
│    │ ─────────────│ ⚠ Bounded view: showing 48 of 120 nodes …          │ FILE                      │
│    │ NODE KINDS   │                                   [⤢][⇅][⛶]       │ App.tsx              h4   │
│    │ ☑ File       │      ▌App.tsx ──────▶ ▌routes.tsx                  │ src/app/App.tsx ⧉   mono  │
│    │ ☐ Module     │          │                 │                       │ Qualified name …          │
│    │ ☐ Symbol     │          ▼                 ▼                       │ Fan-in / fan-out  1 / 3   │
│    │ ☑ External   │      ▌main.tsx       ▌AuthPage.tsx                 │ EXPLORE NEIGHBORHOOD      │
│    │ ☑ Unresolved │                                                    │ Direction [Both ▾] Depth[1▾]│
│    │ RELATIONSHIPS│                                                    │ [Focus] [Add neighbors]   │
│    │ …            │ [+][-][⛶]                ◻◻ legend ◻◻      ▣ mini  │ INCOMING IN VIEW (1)      │
│    │ FILES (12)   │                                                    │ ▌main.tsx → App.tsx  High │
│    │ ▸ src        │                                                    │ …                         │
│    ├──────────────┴───────────────────────────────────────────────────┴──────────────────────────┤
     22 % (min 240)          ║ resizable                50 %              ║          28 % (min 300)
```

- **Sub-header** (replaces the stacked h2 + breadcrumbs): `h1` "Architecture explorer" in `text-h4`, run StatusBadge,
  snapshot/commit as IdChips, the run switcher (native select, label "Analysis run", wider so options do not truncate), and the
  view SegmentedControl (Dependencies / Execution flow, `aria-pressed` kept).
- The info notice becomes a compact `ⓘ` line with the same text, dismissible per session.
- **Switching views preserves the dependency query string** (U-09): the toggle sets only `view`, keeping the other keys. No new keys.
- Controls panel: Search nodes (top, always visible), Filters (collapsible "Node kinds", "Relationship kinds", "Hide type-only relationships", limits with "Apply limits"), Files tree. Tree rows are 32 px with kind icons; the in-view highlight uses `graph-file` + a dot (second cue).
- Inspector tabs use Radix Tabs with the existing names "Inspector" / "Metrics & cycles". Metrics follow [analytics.md](../patterns/analytics.md).

## Lifecycle states (before the graph exists)

These render in the canvas panel area as a centred Card (max 640):

| State | Content |
| --- | --- |
| Run queued / running | Stepper (Queued → Parsing → Complete), status text (existing), "Cancel analysis" (members) |
| Run failed / cancelled | Danger / neutral callout with `jobFailure()` text; "Retry analysis" (ADMIN+) or "Run analysis again" (MEMBER) |
| Graph not started | "Generate the dependency graph" + run counts + "Generate graph" (members) or viewer explanation |
| Graph generating | Stepper with the 4 `graphStage` labels, "Cancel generation" |
| Graph failed / cancelled | callout + "Retry generation" |
| Projection loading | Skeleton canvas (dot grid + 3 ghost nodes) + "Loading dependency graph" |
| Empty view | EmptyState "No nodes match this view" + "Reset view" |

## Responsive

xl: 3 panes · lg: canvas + inspector, Controls in a Sheet · md: canvas, inspector Sheet on selection · < md: canvas
first (60 vh), bottom bar [Controls] [Inspect] [Metrics] opening bottom Sheets; the minimap is hidden and the legend collapses (fixes U-17).

## Figma frame spec

| Frame | Size |
| --- | --- |
| `Explorer / Dependencies / Overview / XL` | 1440 × 900 |
| `Explorer / Dependencies / Node selected / XL` | 1440 × 900 |
| `Explorer / Dependencies / Edge selected / XL` | 1440 × 900 |
| `Explorer / Dependencies / Metrics tab / XL` | 1440 × 900 |
| `Explorer / Dependencies / Cycle highlighted / XL` | 1440 × 900 |
| `Explorer / Dependencies / Bounded view warning / XL` | 1440 × 900 |
| `Explorer / Dependencies / Fullscreen` | 1440 × 900 |
| `Explorer / Dependencies / LG` · `/ MD` · `/ Mobile` + `/ Mobile / Inspector sheet` | 1024 × 768 · 768 × 1024 · 390 × 844 |
| `Explorer / Lifecycle / {Run running, Run failed, Graph not started, Graph generating, Graph failed}` | 1440 × 900 |
| `Components / Graph / NodeCard` with variants kind × {default, selected, neighbour, dimmed, centre, cycle, focus} × LOD {full, compact, block} | n/a |

| Layer | Auto layout | Tokens |
| --- | --- | --- |
| `Workspace` | horizontal, 0 gap (handles between) | `bg/canvas` |
| `Pane/Controls` | vertical, gap 16, padding 16, scroll | `bg/surface-1`, right `border/strong` |
| `Pane/Canvas` | absolute children (toolbar top-right, status top-left, controls bottom-left, legend bottom-centre, minimap bottom-right) | `bg/canvas`, `graph/dot` |
| `Pane/Inspector` | vertical, gap 16, padding 16, scroll | `bg/surface-1`, left `border/strong` |
| `ResizeHandle` | 1 px line, 8 px hit area | rest `border/strong`; hover/focus `highlight` 2 px |

## Preserved contract

```contract
Architecture explorer
Analysis run
Dependencies
Execution flow
Search nodes
File, symbol or package
Node kinds
Relationship kinds
Hide type-only relationships
Max nodes
Max edges
Apply limits
Load more files
Inspector
Metrics & cycles
Explore neighborhood
Focus
Add neighbors
Incoming in view
Outgoing in view
Reset view
No nodes match this view
Fit graph to view
Enter fullscreen
Exit fullscreen
Dependency graph canvas
Generate graph
Generate the dependency graph
Cancel generation
Retry generation
Cancel analysis
Retry analysis
Run analysis again
Circular dependencies
No circular dependencies detected.
Focus cycle
Highlight
Clear highlight
Graph view unavailable
```
