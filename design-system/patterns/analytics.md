# Analytics and data visualisation

DevTrace analytics visualise **only fields the API already returns**. There are no time series (no history endpoint),
no cross-project aggregates and no invented scores.

## Data available today

| Source (existing endpoint) | Fields | Visualisation |
| --- | --- | --- |
| Graph summary `…/graph/summary` | node, edge, file, module, symbol, external and unresolved counts; `truncated` | Stat tiles |
| Graph metrics (`summary.metrics`) | avg/max fan-in and fan-out, components, density, value vs type-only edges | Stat tiles; value vs type-only as a 2-segment bar |
| `metrics.node_counts_by_kind`, `edge_counts_by_kind`, `resolution_counts` | category counts | Horizontal bar charts (sorted descending) |
| `metrics.coupling` | internal/external links, average instability, `top_coupled_nodes` (Ca, Ce, I) | Stat tiles + **diverging bar** (Ca left, Ce right) per file, with the existing table |
| Circular dependencies `…/graph/circular-dependencies` | count, cycles with participants and edges | Cycle list cards (size, members) + highlight / focus actions (existing) |
| Flow projection summary | nodes, relationships, recursive components | Stat tiles in the flow side panel |
| Projection nodes (current view only) | `fan_in`, `fan_out` per visible node | Optional fan-in vs fan-out scatter, **labelled "in current view"** |
| Analysis run `counts` | files | Text in run rows |
| Snapshots | `file_count`, `total_size` | Text in snapshot rows |

## Stat tile

```
┌──────────────────────┐
│ FILES                │  overline, fg-subtle
│ 1,284                │  text-metric, mono tabular, fg
│ of 1,302 analysed    │  small, fg-muted (only when the API gives the context)
└──────────────────────┘  surface-1, border-subtle, radius-lg, padding 12×14
```

No deltas, sparklines or trend arrows: there is no previous value to compare against. Values over 9,999 use grouping
separators. Decimal metrics use `fixed()` precision (existing: 2 digits; 4 for density).

## Charts (Recharts)

- Colours: `--dt-chart-1..6` in that order; grid `--dt-chart-grid`; axis labels `--dt-chart-axis` (`text-caption`).
- Bars only for categorical counts (no pie or donut charts). Horizontal bars when labels are paths or kinds.
- Every chart has a title, a one-sentence text summary ("Most relationships are imports (78 %)."), and a "Show table" toggle rendering the same data in a DataTable.
- Tooltip: `surface-2`, `border-strong`, `shadow-md`, mono values; keyboard-accessible via the table toggle.
- Series are distinguished by label and position, never by colour alone. Categories keep a stable colour across charts (file = chart-2 to match the graph, and so on).
- `isAnimationActive={false}` under reduced motion; otherwise a single 280 ms grow on first render only.
- Charts live in the explorer's lazy chunk (bundle budget in AURA 0 roadmap §5).

## Truncation and honesty

- When `summary.truncated` is true, show the existing warning ("totals are lower bounds") above the tiles, styled as a warning callout.
- When the cycle report is truncated, show "{n} reported (server report limit)" (existing copy).
- Anything computed from the visible projection is labelled "in current view".
