# Resizable workspaces

Used by the architecture explorer (both views). Reading pages never use resizable panels.

## Layout

```
xl (≥ 1280):
┌ Controls ──────┬ Canvas ──────────────────────────────┬ Inspector ─────────┐
│ Search         │                                      │ [Inspector|Metrics]│
│ Filters        │            graph                     │                    │
│ Files          │                                      │                    │
└────────────────┴──────────────────────────────────────┴────────────────────┘
 default 22 %      ║ handle      default 50 %       handle ║   default 28 %
 min 240 px / max 32 %                                       min 300 px / max 40 %

lg (1024–1279):   Controls collapse into a left Sheet (toolbar button "Controls"); Canvas 64 % | Inspector 36 %.
md (768–1023):    Canvas full width; Inspector as a right Sheet opened on selection; Controls as a left Sheet.
< md:             Canvas first (min-height 60vh); Controls and Inspector as bottom Sheets (snap 40 % / 90 %);
                  a sticky bottom bar holds Controls · Inspect · Metrics.
```

## Rules

- **Library:** `react-resizable-panels`, wrapped in `components/ui/resizable.tsx`. Pin the major version and verify the
  component API at install. v4 is the current major; shadcn's Tailwind v3-era wrapper was written against the earlier
  `PanelGroup` / `PanelResizeHandle` API ([dependency report](../validation/dependency-compatibility.md)).
- **Handles:** 1 px `border-strong` line with an 8 px hit area; on hover or focus, a 2 px `highlight` line plus a grip.
  Keyboard: focusable, arrow keys resize by 2 %, `Home`/`End` go to min/max, `Enter` toggles collapse. Accessible name: "Resize controls panel" / "Resize inspector panel".
- **Collapse:** each side panel is collapsible to 0 (`[` / `]` with the canvas focused, or a toolbar button). A collapsed panel leaves a 32 px rail with an expand button.
- **Persistence:** layout saved in `localStorage` under `devtrace.ui.explorer.layout` (sizes + collapsed state), per breakpoint class. **Never in the URL**: URL keys are a frozen contract.
- **Canvas sizing:** the canvas fills its panel height (`100dvh − header − page header`). React Flow re-fits only on topology change (existing behaviour), not on panel resize; resizing keeps the viewport centre.
- **Scroll:** each panel scrolls independently; the page itself does not scroll on workspace routes at ≥ lg.
- **Fullscreen:** the existing fullscreen toggle expands the canvas panel over the workspace (`z-modal`); panels are restored on exit.
- **Reduced motion:** collapse and expand are instant.
