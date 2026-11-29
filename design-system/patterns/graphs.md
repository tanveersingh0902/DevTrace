# Graph canvases

Two canvases share one visual language: **Dependencies** (`GraphCanvas`, static import/export graph) and **Execution flow**
(`FlowWorkspace`, inferred calls and routes). Today they look like different products (AURA 0 U-07); this pattern unifies them.

## Canvas

| Property | Spec |
| --- | --- |
| Background | `--dt-bg-canvas`; dot grid `--dt-graph-dot`, 24 px gap, 1 px dots (replaces React Flow's dark default background, U-19) |
| Theming | React Flow `colorMode` follows the resolved theme; `--xy-*` variables mapped to tokens (see [integrations.md](../integrations.md#react-flow-xyflowreact)) |
| Frame | Panel fill; `radius-lg` only when not inside a resizable workspace |
| Attribution | Hidden in both views (`proOptions.hideAttribution`), as the Dependencies view already does |
| Toolbar (top-right) | Fit view · Layout direction · Fullscreen; 36 px icon buttons, `surface-2/90` + `border-strong`, tooltips with shortcut hints |
| Zoom controls (bottom-left) | React Flow Controls restyled to match the toolbar; ≥ 32 px targets |
| Minimap (bottom-right) | `surface-1` with `border-subtle`; nodes painted in kind colours; mask `bg-canvas/70`; hidden under `md` |
| Legend (bottom-centre) | Kind swatches **with icons**, edge styles with line samples; collapsible to a "Legend" button under `lg` |
| View status bar (top-left) | "Overview · 16 nodes · 19 relationships" or "Neighborhood of {node} · depth 2 · incoming and outgoing", plus an "Updating…" spinner; `aria-live="polite"` |

## Node card

```
 ┌───────────────────────────────────────┐
 ▌ 📄  Workspace.tsx                      │   label: text-small 500, fg, truncate end
 ▌ FILE · typescript            ↓3  ↑7    │   meta: text-caption fg-subtle; counts mono tabular
 └───────────────────────────────────────┘
 ▌ = 3 px kind stripe   width 232   padding 10×12   radius-md   surface-1   border-subtle   shadow-xs
```

| Kind | Stripe and icon colour | Lucide icon | Border style |
| --- | --- | --- | --- |
| File | `--dt-graph-file` | `FileCode2` | solid |
| Module | `--dt-graph-module` | `Box` | solid |
| Symbol | `--dt-graph-symbol` | `Shapes` | solid |
| External package | `--dt-graph-external` | `Package` | solid, `surface-2` fill |
| Unresolved / ambiguous | `--dt-graph-unresolved` | `CircleHelp` | **dashed** `--dt-graph-unresolved` border, `danger-soft` fill |
| Flow route (entry) | `--dt-graph-route` | `Route` | solid + "Entry" badge |
| Flow function | `--dt-graph-file` | `SquareFunction` | solid |

Icons and border styles are the **mandatory second cue**: colour-vision simulation shows symbol/unresolved and
file/symbol become confusable (ΔE < 10) for deuteranopia and tritanopia ([contrast report](../validation/contrast-report.md)).

States: **selected** = `--dt-highlight` 2 px ring + `shadow-glow`. **Neighbour of selection** = `border-strong`. **Dimmed** = 35 % opacity.
**Centre of neighbourhood** = `--dt-warning-fg` 2 px outline offset 2. **In highlighted cycle** = `--dt-graph-cycle` 2 px ring.
**Recursive (flow)** = "recursive" badge + cycle ring. **Keyboard focus** = focus ring, separate from selection.

Minimum text is 12 px. When zoom < 0.5 the card shows only the stripe, icon and label (level-of-detail), and below 0.25 only a kind-coloured block.

## Edges

| Meaning | Stroke | Width | Pattern |
| --- | --- | --- | --- |
| Value import / call | `--dt-graph-edge` (kind-tinted when selected) | 1.5 (high confidence) → 1 (none) | solid |
| Re-export / export / dependency | Same base; kind name in the label on selection | same | solid |
| Type-only | `--dt-graph-edge-type` | 1 | dotted `2 4` |
| Ambiguous / unresolved | `--dt-graph-unresolved` | 1.25 | dashed `7 4` |
| Route handler (flow) | `--dt-graph-route` | 1.5 | dashed `6 3` |
| On highlighted cycle | `--dt-graph-cycle` | +1.2 | solid |
| Selected / in neighbourhood | `--dt-highlight` | +1.2 | as base |

Parallel edges keep the existing offset curves and the "×n" multiplicity label. Edge labels use `text-caption` on
`surface-2` with `border-strong`, and are shown only for the selected edge and multiplicity markers (no label clutter).

## Inspector

The right panel holds **Radix Tabs**: "Inspector" and "Metrics & cycles" (existing names) for Dependencies; "Inspector" and
"Summary" (flow stat tiles) for Flow. Inspector anatomy: overline kind ("FILE"), `h4` title, mono path with copy, DescriptionList facts, then
sections (Explore neighborhood, Incoming/Outgoing in view, Imports, Exports, Symbols, Diagnostics, Evidence). Evidence
uses a Shiki-highlighted `code` block ([integrations.md](../integrations.md#shiki)), and line numbers are one-based (existing rule).

## Flow view specifics

- Shares node and edge components, toolbar, minimap, legend and fullscreen with Dependencies.
- The relationship `<select>` labelled "Inspect relationship" becomes a filterable list in the side panel. The native select
  is **kept** (visually secondary) until the Phase 7 browser script and tests are updated, because they drive it.
- Status uses the shared Stepper and `jobFailure()` messages instead of raw `status · code` text (U-08).
- Canvas height follows the workspace (no fixed 480 px).

## Non-visual equivalent

The graph is never the only way to reach information: Search nodes, the file tree, Incoming/Outgoing lists, the cycle list,
the relationship list and the command palette's node search expose the same data as text. The canvas has
`role="application"`, `aria-label="Dependency graph canvas"` (existing) and visually hidden instructions ("Use arrow keys to move between nodes, Enter to inspect").
