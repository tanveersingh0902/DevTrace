# Page: Architecture explorer, execution flow view

| | |
| --- | --- |
| Route | same run route with `?view=flow`; flow keys `center, direction, depth, kind, resolution, relationship` are **frozen** |
| Component | `features/explorer/FlowWorkspace.tsx` (`FlowWorkspace`, `FlowCanvas`) |
| Data (unchanged) | `…/flow/status` (polled), `POST …/flow`, `…/flow/cancel`, `…/flow/retry` (idempotency key), `…/flow` projection, `…/flow/routes` (cursor), `…/flow/relationships/:id` |
| Baseline | `desktop-12-explorer-execution-flow.png`; `docs/screenshots/phase7/*` (failure + retry, route evidence, unresolved call) |
| External contract | `.local/phase7-check/browser.mjs` drives labels starting with "Route" and "Inspect relationship", `.react-flow__node`, `[aria-label="Inferred execution flow"]`, and the buttons "Generate execution flow", "Retry flow generation", "Explore target" |

Overrides to MASTER: none beyond the workspace archetype.

## Wireframe (xl, 1440 × 900)

```
│ Architecture explorer ● Completed …                         Analysis run [… ▾] │
│ [ Dependencies | Execution flow ]  ⓘ Possible calls and route handlers inferred from this snapshot.
├──────────────┬────────────────────────────────────────────┬────────────────────┤
│ Route        │ 5 of 5 nodes · 6 of 6 relationships ·       │ [Inspector][Summary]│
│ [Overview ▾] │ 1 recursive component        [⤢][⇅][⛶]     │ RELATIONSHIP       │
│ [More routes]│                                            │ app.get       h4   │
│ Relationships│  ▌Entry GET /users ┄┄route┄┄▶ ▌listUsers    │ src/api/routes.ts:5│
│ [All ▾]      │                               ├─call─▶ ▌query ⟲ │ call · resolved ·  │
│ Resolution   │                               │        ⇅      │ high confidence    │
│ [All ▾]      │                               └─call─▶ ▌retry ⟲ │ EVIDENCE           │
│ Explore      │                                            │ ┌ listUsers(req) ┐ │ Shiki
│ [Outgoing ▾] │                                            │ └────────────────┘ │
│ Depth [1]    │                                            │ [Explore caller]   │
│ [Show overv…]│ [+][-][⛶]          legend          ▣ mini   │ [Explore target]   │
│ RELATIONSHIPS│                                            │                    │
│ 🔍 filter…   │                                            │                    │
│ app.get …    │  ← filterable list replaces the giant      │                    │
│ call() …     │    "Inspect relationship" select           │                    │
└──────────────┴────────────────────────────────────────────┴────────────────────┘
```

- Same workspace, toolbar, node cards, edge styles, legend, minimap and fullscreen as the dependency view ([graphs.md](../patterns/graphs.md)).
  Route edges are dashed `graph-route`; recursive nodes carry a "recursive" badge + `graph-cycle` ring; unresolved calls draw to an
  "unresolved" ghost node or are listed only (current behaviour drops target-less edges from the canvas, so keep listing them).
- **Relationship list** (controls pane): each row shows expression (mono), `path:line`, kind badge and resolution badge; selecting it
  sets `relationship` in the URL (existing key). The native "Inspect relationship" select remains rendered
  (visually secondary, still labelled) until the Phase 7 script and tests are migrated in the same PR.
- **Status** card before generation uses the shared Stepper and `jobFailure()` text (fixes raw "failed · snapshot_integrity", U-08),
  with "Generate execution flow" / "Cancel flow generation" / "Retry flow generation" (members), and "Refresh flow status" when polling stops.
- Canvas fills the pane (no fixed 480 px height). Attribution hidden.

## Figma frame spec

| Frame | Size |
| --- | --- |
| `Explorer / Flow / Overview / XL` | 1440 × 900 |
| `Explorer / Flow / Route selected / XL` | 1440 × 900 |
| `Explorer / Flow / Relationship inspected / XL` | 1440 × 900 |
| `Explorer / Flow / Unresolved call / XL` | 1440 × 900 |
| `Explorer / Flow / Not generated (member)` · `(viewer)` · `/ Generating` · `/ Failed` | 1440 × 900 |
| `Explorer / Flow / Mobile` | 390 × 844 |

Layer structure and tokens are identical to [explorer-dependencies.md](explorer-dependencies.md#figma-frame-spec); add
`RelationshipRow` (horizontal, gap 8, padding 8×10, 40 px min height; mono expression `type/code-sm`; badges `type/caption`).

## Preserved contract

```contract
Static execution flow
Possible calls and route handlers inferred from this snapshot.
Generate execution flow
Cancel flow generation
Retry flow generation
Refresh flow status
No execution flow generated yet.
Inspect relationship
Choose a call site or route
More routes
First routes
Show overview
Explore caller
Explore target
Route handlers
Inferred execution flow
Loading execution flow
Flow unavailable
Routes unavailable
```
