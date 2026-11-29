# DevTrace Design System: Obsidian Aurora (MASTER)

> **Authority.** This file is the single source of truth for DevTrace's visual and interaction design. When a page
> guideline in [`pages/`](pages/) conflicts with this file, the page guideline wins **for that page only**. Otherwise
> MASTER wins. Token *values* live only in [`tokens/tokens.json`](tokens/tokens.json). Every other document refers to
> tokens by name.

| | |
| --- | --- |
| Version | 1.0.0 (AURA 1, 2026-11-30) |
| Status | **Adopted in the frontend (AURA 2, 2026-11-30).** Tokens, fonts, themes and primitives are live; page and shell redesigns follow in AURA 3+. Showcase: `/design-system` (dev builds). |
| Status | Approved for implementation in AURA 2. **Not yet wired into the app.** |
| Stack target | React 18.3 · Tailwind CSS 3.4 · shadcn/ui (Tailwind v3 registry) · Vite 5 |
| Evidence | [AURA 0 audit](../docs/ui-ux/UI_AUDIT.md) · [contrast report](validation/contrast-report.md) · [dependency report](validation/dependency-compatibility.md) · [consistency report](validation/consistency-report.md) |

---

## 1. Identity

**Obsidian Aurora** is a calm graphite workspace lit by two lights: **violet** for identity and **cyan** for attention.

It borrows *discipline* from the best developer tools (Linear's density and keyboard-first flow, Vercel's typographic
restraint, Cursor's code-native surfaces, Raycast's command-first navigation) but copies none of their marks, gradients
or layouts. DevTrace's own signatures are:

| Signature | What it is | Where it appears |
| --- | --- | --- |
| **The trace line** | A 2 px violet→cyan gradient stroke (`--dt-gradient-trace`) | The active nav item's leading edge, active tab underline, determinate progress, the selected path in a graph. Never decorative. |
| **The brace mark** | `{ }` set in Geist Semibold inside an 8 px-radius square with a 1 px aurora border | Logo, favicon, loading splash |
| **Kind stripes** | A 3 px leading stripe in the entity-kind colour (file, module, symbol, external, unresolved) | Graph node cards *and* every list row that represents a graph entity, so lists and canvas read as one language |
| **Mono overlines** | Small JetBrains Mono uppercase labels (`text-overline`) | Eyebrows, IDs, section kickers, so machine identifiers look intentional rather than leaked |

### Principles

1. **Meaning before decoration.** Colour encodes state, selection, focus or brand. Never mood.
2. **Violet is who we are; cyan is what is happening now.** Brand and primary actions are violet. Focus, selection, live progress and highlighted paths are cyan.
3. **Dense, not cramped.** 14 px body, 4 px grid, hierarchy from type and spacing rather than boxes inside boxes.
4. **The aurora is rare.** At most one `--dt-gradient-aurora` surface per view, only on brand moments.
5. **Keyboard first, pointer friendly, touch capable.** Every action is reachable by keyboard; the command palette reaches every destination.
6. **Honest data.** Show truncation, uncertainty and staleness explicitly. Never invent data the API does not return. **No placeholder features.**
7. **Motion explains state change and respects `prefers-reduced-motion`.**

---

## 2. Decisions (with rationale)

| # | Decision | Rationale |
| --- | --- | --- |
| D1 | Brand colour **#8B5CF6** (`--dt-brand`) is reserved for **non-text** marks, indicators and chart series 1. | It is 4.70:1 on canvas but only 4.17:1 on `surface-2`, and white text on it is 4.23:1, so it fails AA as text or as a text background. |
| D2 | Primary buttons use **#7C3AED** (`--dt-brand-solid`) with white text (5.70:1). Violet text uses `--dt-brand-fg` (#A78BFA dark / #6D28D9 light). | Keeps the specified violet family with measured AA compliance. |
| D3 | Highlight **#22D3EE** (`--dt-highlight`) is the focus ring, selection and live-progress colour in dark mode; light mode uses #0891B2 for marks and #155E75 for text. | Cyan on white fails text contrast (1.8:1). |
| D4 | Surfaces are the specified **#09090B / #111116 / #18181F**, plus #1F1F27 for hover/selected; borders are **#27272A** (subtle) and #3F3F46 (strong). Form controls get a dedicated **#6B6B75** boundary (3.35:1 or better). | #27272A is 1.3:1, decorative only, and WCAG 1.4.11 needs 3:1 for input boundaries. |
| D5 | **Dark is the default theme.** Light is a first-class alternative; "System" follows the OS. | Developer-tool context, long sessions, graph legibility. |
| D6 | Themes swap **CSS variables** under `[data-theme]`. Components never use `dark:` variants for colour. | One component definition serves both themes; no class duplication. |
| D7 | **Tailwind 3.4 stays.** Tokens are exposed as RGB-channel variables so opacity modifiers work (`bg-surface-1/80`). | Avoids the v4 migration risk documented in AURA 0; channels map directly to v4 `@theme` later. |
| D8 | All CSS variables are prefixed **`--dt-`**. shadcn colour names (`primary`, `accent`, `muted`…) are provided as **Tailwind aliases** in the preset, not as raw `--primary` variables. | No collisions with React Flow (`--xy-*`), Sonner or copied components. shadcn markup works unmodified. |
| D9 | shadcn **`accent` ≠ DevTrace brand.** In shadcn, `accent` is a hover surface (mapped to `surface-3`). DevTrace's accent colour is `brand`. | Prevents the most likely naming mistake. |
| D10 | **Geist** for UI, **JetBrains Mono** for code, IDs, paths and metrics, both self-hosted (`@fontsource-variable/*`). | No third-party font origin; the `geist` npm package requires Next.js. |
| D11 | Categorical colours always carry a **second cue** (icon, stroke pattern, label, position). | Colour-vision simulation finds graph kinds and chart series confusable under deuteranopia/tritanopia (ΔE < 10). |
| D12 | Existing **visible labels, roles and URL keys are a contract**: redesign changes their look, not their text, unless the matching tests change in the same PR. | 59 frontend tests and the Phase 6/7 browser scripts depend on them ([contract checks](validation/consistency-report.md)). |
| D13 | The UI/UX Pro Max *skill* was **not available** in this environment. Its method (style → palette → type → UX rules → per-page overrides persisted under `design-system/`) was applied manually. | Documented as an AURA 1 blocker; it does not block AURA 2. |

---

## 3. Token summary

Full values and contrast: [foundations/color.md](foundations/color.md). Build outputs: [`tokens/tokens.css`](tokens/tokens.css), [`tokens/tailwind.preset.js`](tokens/tailwind.preset.js).

| Family | Tokens (CSS) | Tailwind |
| --- | --- | --- |
| Surfaces | `--dt-bg-canvas`, `--dt-bg-surface-1..3`, `--dt-bg-overlay` | `bg-canvas`, `bg-surface-1..3`, `bg-overlay` |
| Borders | `--dt-border-subtle`, `--dt-border-strong`, `--dt-border-input` | `border-border`, `border-border-strong`, `border-input` |
| Text | `--dt-fg`, `--dt-fg-muted`, `--dt-fg-subtle`, `--dt-fg-disabled`, `--dt-fg-on-solid` | `text-fg`, `text-fg-muted`, `text-fg-subtle`, … |
| Brand | `--dt-brand`, `--dt-brand-solid(-hover)`, `--dt-brand-fg`, `--dt-brand-soft` | `bg-brand-solid`, `text-brand-fg`, `bg-brand-soft`; shadcn `bg-primary` |
| Highlight | `--dt-highlight`, `--dt-highlight-fg`, `--dt-highlight-soft`, `--dt-focus-ring` | `ring-ring`, `text-highlight-fg` |
| Status | `--dt-success-*`, `--dt-warning-*`, `--dt-danger-*` | `text-success`, `bg-danger-soft`, `bg-destructive` |
| Graph | `--dt-graph-{dot,file,module,symbol,external,unresolved,cycle,edge,edge-type,route}` | `stroke-graph-file`, … |
| Charts | `--dt-chart-1..6`, `--dt-chart-grid`, `--dt-chart-axis` | `fill-chart-1`, … |
| Type | `--dt-font-sans`, `--dt-font-mono`; scale display, h1–h4, body-lg, body, body-strong, small, caption, overline, code, code-sm, metric | `text-h1`, `text-body`, `text-metric`, `font-mono` |
| Shape | `--dt-radius-{sm 6, md 8, lg 12, xl 16, full}` | `rounded-md` … |
| Depth | `--dt-shadow-{xs,sm,md,lg,glow}` (per theme) | `shadow-md`, `shadow-glow` |
| Motion | `--dt-duration-{instant,fast 120,base 180,slow 280,slower 400}`, `--dt-ease-{standard,emphasized,exit}` (durations become 0 under reduced motion) | `duration-fast`, `ease-standard` |
| Layers | `--dt-z-{base,raised,sticky,rail,header,overlay,modal,popover,toast,tooltip}` | `z-modal` |
| Layout | header 56, rail 240/56, content max 1200, form max 560, auth panel 400, touch 40 | `h-header`, `w-rail`, `max-w-content` |
| Breakpoints | sm 640 · md 768 · lg 1024 · xl 1280 · 2xl 1536 (Tailwind defaults, unchanged) | `lg:` … |

---

## 4. Non-negotiable rules

**Always**
- Use semantic tokens. Raw hex, `slate-*`, `cyan-*` or arbitrary colours are forbidden in feature code (graph renderers included from AURA 6).
- Express state→style with an **explicit typed map** (`Record<Status, Variant>`), never string concatenation (AURA 0 F-01).
- Pass repository-controlled text through `safeText` before it reaches any component, including tooltips, toasts, the command palette, charts and Shiki.
- Give every interactive element a visible `--dt-focus-ring` focus state and a minimum 24×24 px target (40 px on touch layouts).
- Pair categorical colour with a second cue.
- Show loading in place (skeletons) for content regions; reserve full-panel loaders for first paint of a route.

**Never**
- Change API calls, auth/session code, contracts, error codes, URL keys or the `destination()` allow-list for design reasons.
- Animate layout of graph nodes individually, or run continuous canvas/WebGL effects on working screens.
- Use the aurora gradient on text, on more than one surface per view, or inside data views.
- Put text directly on `--dt-brand` (#8B5CF6) or on a raw cyan fill.
- Introduce a feature, metric or navigation target the backend does not serve.

---

## 5. Document map

| Area | Document | Covers |
| --- | --- | --- |
| Foundations | [color.md](foundations/color.md) | Palette, semantic roles, themes, theme switching, contrast summary |
| | [typography.md](foundations/typography.md) | Fonts, loading, scale, numerals, code text |
| | [layout.md](foundations/layout.md) | Spacing, grid, breakpoints, radius, borders, elevation, z-index |
| Standards | [components.md](standards/components.md) | Component inventory, anatomy, variants, states, migration from current components |
| | [interaction.md](standards/interaction.md) | Feedback, forms, confirmation, loading, empty/error, keyboard shortcuts |
| | [motion.md](standards/motion.md) | Durations, easing, choreography, reduced motion |
| | [accessibility.md](standards/accessibility.md) | WCAG 2.2 AA requirements and test procedure |
| Patterns | [navigation.md](patterns/navigation.md) | App shell, rail, header, breadcrumbs, project switcher, mobile |
| | [command-palette.md](patterns/command-palette.md) | ⌘K palette scope, commands, data sources |
| | [workspaces.md](patterns/workspaces.md) | Resizable panels, persistence, responsive collapse |
| | [graphs.md](patterns/graphs.md) | Dependency and flow canvases, nodes, edges, legend, inspector |
| | [analytics.md](patterns/analytics.md) | Metric tiles, charts, tables; data available today |
| Integrations | [integrations.md](integrations.md) | shadcn/ui, Tailwind, Motion, Lucide, React Flow, Recharts, Shiki, Sonner, Resizable Panels, Magic UI, Aceternity UI |
| Pages | [auth.md](pages/auth.md) · [dashboard.md](pages/dashboard.md) · [project.md](pages/project.md) · [repositories.md](pages/repositories.md) · [explorer-dependencies.md](pages/explorer-dependencies.md) · [explorer-flow.md](pages/explorer-flow.md) | Wireframes, Figma frame specs, states, responsive rules and the preserved-label contract for each existing page |
| Figma | [figma/README.md](figma/README.md) | Token import, variable collections, library structure, frame conventions |
| Validation | [contrast](validation/contrast-report.md) · [dependencies](validation/dependency-compatibility.md) · [consistency](validation/consistency-report.md) | Generated and assessed evidence |

---

## 6. Working with the system

```bash
node design-system/scripts/build-tokens.mjs           # tokens.json → tokens.css + tailwind.preset.js
node design-system/scripts/validate-contrast.mjs      # WCAG + colour-vision report (exit 1 on failure)
node design-system/scripts/check-consistency.mjs      # structure, references, docs ↔ code contract (exit 1 on failure)
```

Change process: edit `tokens.json` → build → validate contrast → check consistency → update the affected docs in the same
PR. A token rename is a breaking change: grep `frontend/src` and `design-system/` for the old `--dt-` name.

Adoption (done in AURA 2): `build-tokens.mjs` also writes mirrored copies to `frontend/src/styles/tokens.css` and
`frontend/tailwind.preset.js` (the frontend Docker image copies only `frontend/`), and `--check` fails if any copy is stale.
`frontend/tailwind.config.ts` uses the preset; the legacy cyan `accent` is removed. Components live in
`frontend/src/components/ui/`; see [docs/ui-ux/AURA_2_FOUNDATION.md](../docs/ui-ux/AURA_2_FOUNDATION.md).
Adoption (AURA 2): import `design-system/tokens/tokens.css` before the app stylesheet, add the preset to
`frontend/tailwind.config.ts` (`presets: [preset]`), and remove the legacy `accent: #67e8f9` extension that would
shadow the shadcn `accent` alias. See [integrations.md §Tailwind](integrations.md#tailwind-css).
