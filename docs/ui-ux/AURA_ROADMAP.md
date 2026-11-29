# Project AURA: UI/UX Transformation Roadmap

**Status:** AURA 0, 1 and 2 complete (2026-11-30) · **Design system:** [`design-system/MASTER.md`](../../design-system/MASTER.md) · **Evidence:** [UI_AUDIT.md](UI_AUDIT.md), [`baseline/`](baseline/), [AURA_2_FOUNDATION.md](AURA_2_FOUNDATION.md)
**Status:** AURA 0 and AURA 1 complete (2026-11-30) · **Branch:** `feature/aura-ui-ux` · **Evidence:** [UI_AUDIT.md](UI_AUDIT.md), [`baseline/`](baseline/)
**Status:** AURA 0 complete (2026-11-30) · **Branch:** `feature/aura-ui-ux` · **Evidence:** [UI_AUDIT.md](UI_AUDIT.md), [`baseline/`](baseline/)

AURA turns DevTrace's working but unstyled frontend into a premium, consistent, accessible product without changing what the product does. The design language is **Obsidian Aurora**: graphite surfaces, violet as the brand accent, cyan for live highlights, Geist for UI and JetBrains Mono for code.

---

## 1. Non-negotiables

These hold in every AURA phase. A PR that breaks one is not mergeable.

1. **No API, auth or database change.** `src/lib/api-client.ts`, `src/lib/contracts.ts`, `src/lib/errors.ts`, every `features/*/api.ts`, and the backend stay untouched apart from import paths.
2. **Behaviour parity.** Every workflow in [UI_AUDIT §3.4](UI_AUDIT.md#34-core-user-workflows) keeps working with the same role rules, idempotency keys, polling bounds and error messages.
3. **URL contract frozen.** Route shapes, the `destination()` allow-list and all explorer query keys stay unchanged.
4. **Security controls preserved.** All repository-controlled text goes through `safeText`. No new third-party origins (fonts and assets are self-hosted). No raw HTML without review.
5. **Tests stay green at every merge:** frontend (59), backend (277), `tsc -b`, production build. Changed copy changes its tests in the same PR.
6. **Accessibility never regresses.** Each phase ends at WCAG 2.2 AA or better for the surfaces it touched.
7. **No speculative dependencies.** A library is installed only in the phase that first uses it.

---

## 2. Obsidian Aurora design language

> **Superseded by AURA 1.** The authoritative design language, token values and rules are in [`design-system/MASTER.md`](../../design-system/MASTER.md). Values below are the AURA 0 proposal; where they differ (for example surfaces `#111116` / `#18181F`, light-theme text tokens), MASTER wins.

### 2.1 Principles

- **Calm graphite, purposeful light.** Surfaces are neutral graphite. Colour is reserved for meaning (state, selection, focus, brand).
- **Violet is identity, cyan is attention.** Violet marks brand and primary actions. Cyan marks *now*: focus, selection, live progress, highlighted graph paths.
- **Density with hierarchy.** DevTrace is an engineering tool. Information density stays high, but it is structured with type scale, spacing and quiet borders instead of boxes inside boxes.
- **The aurora is rare.** The violet → cyan gradient appears only in brand moments (logo, auth backdrop, empty-state art, the active path in a graph). Never on body text or on more than one element per view.
- **Motion explains, never decorates** on working screens, and always honours `prefers-reduced-motion`.

### 2.2 Colour tokens

Defined once as CSS custom properties (`src/styles/tokens.css`) and mapped into Tailwind's theme, so components use semantic names (`bg-surface-1`, `text-fg-muted`, `border-default`) and never raw palette steps. Contrast ratios are measured (WCAG 2.x formula) against `canvas` / `surface-2`.

**Surfaces (graphite)**

| Token | Value | Use |
| --- | --- | --- |
| `--canvas` | `#09090B` | App background, graph canvas |
| `--surface-1` | `#111113` | Cards, panels, sidebar |
| `--surface-2` | `#18181B` | Raised controls, inputs, table header, popovers |
| `--surface-3` | `#212126` | Hover, selected row, active tab background |
| `--border-subtle` | `#27272A` | Dividers, card outlines (decorative) |
| `--border-default` | `#3F3F46` | Panel edges, separators that carry structure |
| `--border-input` | `#6B6B75` | Form control boundaries (3.78:1 / 3.36:1, meets the 3:1 non-text minimum) |

**Text**

| Token | Value | Contrast (canvas / surface-2) | Use |
| --- | --- | --- | --- |
| `--fg` | `#EDEDEF` | 17.0 / 15.2 | Primary text |
| `--fg-muted` | `#A1A1AA` | 7.8 / 6.9 | Secondary text, descriptions |
| `--fg-subtle` | `#8B8B94` | 5.9 / 5.3 | Metadata, timestamps, paths (lowest text tier; replaces failing `slate-500`) |
| `--fg-disabled` | `#5E5E68` | — | Disabled text only (exempt) |

**Accent and semantic**

| Token | Value | Contrast | Use |
| --- | --- | --- | --- |
| `--violet-solid` | `#7C3AED` | White on it: 5.7 | Primary button fill, brand mark |
| `--violet-solid-hover` | `#6D28D9` | — | Primary hover |
| `--violet-fg` | `#A78BFA` | 7.3 / 6.5 | Links, active nav, accent text |
| `--violet-soft` | `#A78BFA` @ 12% | — | Accent backgrounds (badges, selected nav) |
| `--cyan` | `#22D3EE` | 11.0 / 9.8 | Focus ring, selection outline, live progress, highlighted graph path |
| `--cyan-fg` | `#67E8F9` | 13.7 / 12.2 | Live status text |
| `--success` | `#34D399` | 10.4 / 9.2 | Succeeded, ready, resolved |
| `--warning` | `#FBBF24` | 11.9 / 10.6 | Queued/running, truncated, external |
| `--danger` | `#F87171` | 7.2 / 6.4 | Failed, unresolved, cycles (text and strokes) |
| `--danger-solid` | `#DC2626` | White on it: 4.8 | Destructive button fill |

Note: white on violet-500 (`#8B5CF6`) is 4.23:1 and **fails** AA for button text, which is why the solid accent is violet-600.

**Aurora gradient:** `linear-gradient(135deg, #7C3AED 0%, #6366F1 45%, #22D3EE 100%)`. Brand use only.

**Graph semantics** are kept so existing users' mental model holds, retuned to the palette: file = cyan, module = violet, symbol = emerald (`--success`), external = amber (`--warning`), unresolved/ambiguous = rose (`--danger`, dashed), type-only = dotted `--fg-subtle`, cycle = `--danger` at 2 px. Selection is a cyan ring; the neighbourhood dims others to 35%.

### 2.3 Typography

| Role | Family | Notes |
| --- | --- | --- |
| UI | **Geist** (variable, 400–600) | Self-hosted woff2, preloaded, `font-display: swap`, fallback `ui-sans-serif, system-ui` |
| Code, IDs, paths, metrics | **JetBrains Mono** (variable, 400–500) | `font-variant-numeric: tabular-nums` for stats; ligatures **off** in IDs and paths (`font-variant-ligatures: none`) so `->`, `!=` and `==` read literally |

Scale (px / line height): 12/16 caption · 13/20 small · 14/20 body (default) · 16/24 body-lg · 18/28 h4 · 20/28 h3 · 24/32 h2 · 30/36 h1. The minimum rendered size is 12 px; the current 10–11 px graph meta becomes 12 px or moves into tooltips.

### 2.4 Shape, space, depth, motion

- **Spacing:** 4 px base; panel padding 16/20/24; page gutter 24 (desktop) / 16 (mobile).
- **Radius:** `sm 6` (badges, inputs), `md 8` (buttons, nodes), `lg 12` (cards, panels), `xl 16` (dialogs).
- **Depth:** borders and a 1 px top inner highlight (`inset 0 1px 0 rgb(255 255 255 / 0.04)`) rather than heavy shadows. Overlays get one soft shadow. Glow (`0 0 0 1px var(--cyan), 0 0 16px rgb(34 211 238 / .25)`) is reserved for selection and focus.
- **Focus:** 2 px `--cyan` outline, 2 px offset, on every interactive element, including graph nodes.
- **Motion tokens:** `fast 120 ms` (hover, press), `base 180 ms` (popover, tab), `slow 280 ms` (panel, dialog), easing `cubic-bezier(.2,.8,.2,1)`. Under `prefers-reduced-motion: reduce`, durations drop to 0 and graph `fitView`/`setCenter` stop animating.

---

## 3. Target UI architecture

```
frontend/src/
  styles/
    tokens.css          CSS variables (sections 2.2–2.4), the only place raw colours live
    base.css            reset, font-face, body; NO element-level component styling
    legacy.css          current styles.css rules, shrinking each phase until deleted
  components/
    ui/                 shadcn-derived primitives (button, badge, card, input, select, tabs, tooltip,
                        alert-dialog, dropdown-menu, skeleton, sonner, resizable, …)
    patterns/           DevTrace compositions: StatusBadge, Stepper, CursorPager, PageHeader,
                        EmptyState/ErrorState/LoadingState, DescriptionList, StatTile, ConfirmDialog
    Button.tsx, Card.tsx, Input.tsx, PageState.tsx   kept as thin re-exports during migration
  lib/
    cn.ts               clsx + tailwind-merge (same signature)
    format.ts           shortId, when, relative time, bytes (moved, not rewritten)
    confirm.ts          promise-based confirm() so window.confirm callers migrate without logic change
```

Rules: features import primitives from `components/ui` and patterns from `components/patterns`. No feature file contains a hex colour. Any state-to-style mapping is an explicit object literal (fixes the purge defect F-01 by construction).

---

## 4. Phases

Each phase is one or more PRs into `feature/aura-ui-ux` and ends with the **phase gate** in §5.

### AURA 0: Audit and plan ✅
Audit, baseline screenshots, compatibility assessment and this roadmap. No code changes.

### AURA 1: Design intelligence ✅
Unified design system persisted in [`design-system/`](../../design-system/MASTER.md): DTCG tokens (dark + light), generated CSS variables and Tailwind 3.4 preset, foundations, standards, patterns, integration guidelines, page wireframes and Figma specs, and validation scripts. No production code changed.

### AURA 2: Visual foundation (tokens, fonts, primitives) ✅
Delivered 2026-11-30. Full report: [AURA_2_FOUNDATION.md](AURA_2_FOUNDATION.md).
- Tokens, Geist / JetBrains Mono, persistent dark / light / system themes with no flash, 15 primitives, the `/design-system` showcase, ESLint, and the committed browser harness (`frontend/scripts/visual-capture.mjs`).
- F-01 fixed (typed class maps, verified in production CSS). All pages re-themed through tokens; no layout or copy changes.
- Open: main bundle 143.4 kB gzip exceeds the 120 kB budget (decision in §5); the global element rules are neutralised (element specificity, `data-slot` excluded) but not yet removed, since that needs page markup changes in AURA 3–5.

Original plan:

### AURA 1: Foundation (tokens, fonts, primitives)
**Goal:** the design system exists and the app adopts it with no layout redesign.

- Add `tokens.css` and map tokens in `tailwind.config.ts` (colours, radius, font families, motion). Stay on Tailwind 3.4.
- Self-host Geist and JetBrains Mono. Remove the phantom `Inter`.
- **Fix F-01:** replace concatenated state classes with typed maps (`StatusBadge`, `Stepper`, confidence pill, node kind accent). Add a CI check that the built CSS contains the state classes, or that no `"status-" +` pattern remains.
- Install the shadcn/ui base on a Tailwind v3-compatible registry: `clsx`, `tailwind-merge`, `class-variance-authority`, `@/` alias in `tsconfig.app.json` and `vite.config.ts`.
- Primitives: `Button` (primary, secondary, outline, ghost, destructive, link; sizes; icon), `Badge`, `Card`, `Input`, `Textarea`, styled native `Select`, `Checkbox`, `Label`, `Separator`, `Skeleton`, `Tooltip`.
- **Dismantle global element CSS** (U-03, A-07): move the `h1`–`h4`, `label`, `button`, `select`, `[role=alert|status]` rules into explicit classes or components.
- Re-theme the existing pages by swapping tokens only. Same layouts, same copy.
- `MotionConfig`-ready reduced-motion CSS baseline (no Motion package yet).
- Commit the screenshot harness under `frontend/scripts/` (or `.local/`) so every phase re-captures `baseline/` comparisons.

**Exit:** all 13 baseline states re-captured in Obsidian Aurora; F-01 fixed; no hex colours in features (except graph renderers pending AURA 6); tests green with zero copy changes.

### AURA 3: App shell and navigation
**Exit:** all 13 baseline states re-captured in Obsidian Aurora; F-01 fixed; no hex colours in features (except graph renderers pending AURA 5); tests green with zero copy changes.

### AURA 2: App shell and navigation
- New shell: left rail (Projects, current project sections, Repositories) with a top bar (breadcrumbs, account menu via `DropdownMenu`), and a collapsible rail on mobile (U-05, U-06).
- Project switcher. Breadcrumbs derived from route data (project and repository names, not "Project details").
- Full-width consistency for explorer routes (U-04).
- Per-route `document.title`, focus moved to `<h1>` on navigation, skip link, favicon (A-04, U-21).
- Optional command palette (`cmdk` via shadcn `Command`) for project and repository jump. Search queries stay on existing endpoints only.

### AURA 4: Auth, dashboard and project management
### AURA 3: Auth, dashboard and project management
- Auth: split layout with an aurora brand panel (the one place a Magic UI or Aceternity background is permitted, reduced-motion safe), password visibility kept, and all validation copy unchanged.
- Dashboard: project cards with role badges, skeleton loading, unified `EmptyState`.
- Members: table layout, role `Select` (native, styled), **`ConfirmDialog`** replacing `window.confirm` through `lib/confirm.ts`, copyable account ID chip. UUID entry remains (backend contract).
- Settings: a "Danger zone" with the `destructive` variant (U-11).
- **Sonner** toasts for transient success (U-12). Errors stay inline `role=alert`.

### AURA 5: Repositories, imports, jobs and analysis runs
### AURA 4: Repositories, imports, jobs and analysis runs
- Repository list as a status-rich table/list; repository detail restructured with a summary header (status, latest snapshot, latest run, **Open explorer** CTA above the fold) and tabs or sections for Import · History · Analysis · Snapshots (U-14).
- One `Stepper` for import, analysis, graph and flow jobs; one `StatusBadge` vocabulary (U-10).
- Relative timestamps with an absolute value in a tooltip (U-16). Short IDs in mono with a copy button (U-15).
- Upload dropzone that keeps the existing staged-receipt, cancel and idempotency behaviour.

### AURA 6: Architecture explorer
### AURA 5: Architecture explorer
- **React Resizable Panels** three-pane workspace (controls · canvas · inspector) at ≥ lg, persisted under `devtrace.ui.explorer.*`. Below lg, the canvas comes first with controls and inspector in sheets or drawers (U-17).
- React Flow themed via `--xy-*` tokens (U-19). Node cards redesigned on tokens with ≥ 12 px text. Toolbar targets ≥ 36 px (A-05). Legend and minimap restyled.
- Inspector tabs rebuilt on Radix `Tabs` (A-01).
- **Unify execution flow** with the dependency canvas: shared node and edge components, legend, minimap, fullscreen, attribution hidden, `jobFailure` and `Stepper` for status, and an accessible relationship list instead of a giant `<select>` (U-07, U-08, A-06). Keep labels used by the Phase 7 browser script, or update the script in the same PR.
- Preserve dependency view state when toggling to flow and back (U-09), using the existing URL keys only.
- **Shiki** (fine-grained core, JS engine, TS/JS/JSON, one Obsidian theme, lazy) for edge evidence and file excerpts, after a security review (§6).
- Performance gate: 500 nodes / 2,000 edges projection, interaction ≥ 50 fps on a mid-range laptop, no regression in time to first render compared with the AURA 0 build.

### AURA 7: Metrics and data visualisation
- **Recharts** inside the explorer lazy chunk: fan-in/fan-out distribution, resolution outcomes, node and edge kinds, top-coupled files as a bar chart with the existing table as the accessible equivalent.
- Stat tiles with mono tabular numbers. Cycle list as an interactive panel.

### AURA 8: Motion and polish
### AURA 6: Metrics and data visualisation
- **Recharts** inside the explorer lazy chunk: fan-in/fan-out distribution, resolution outcomes, node and edge kinds, top-coupled files as a bar chart with the existing table as the accessible equivalent.
- Stat tiles with mono tabular numbers. Cycle list as an interactive panel.

### AURA 7: Motion and polish
- **Motion** (`motion/react`, `LazyMotion`): page and panel transitions, list enter and exit, dialog and sheet, stepper progress, graph-selection emphasis (CSS on nodes, never per-node JS animation).
- Selective **Magic UI / Aceternity UI** copy-ins for brand surfaces only, ported to `motion/react` with Next.js specifics stripped.
- Microcopy pass (empty states, errors, pagination labels; U-20), with test updates in the same PRs.

### AURA 9: Hardening and release
### AURA 8: Hardening and release
- Full WCAG 2.2 AA audit (axe + manual keyboard and screen reader) on every route; contrast re-verified.
- Bundle budget check; Lighthouse on auth and dashboard; explorer performance gate re-run.
- Phase 6 and 7 browser acceptance re-run on real data; final screenshot set; update `DEVELOPMENT_STATUS.md`, `CHANGELOG.md` and README screenshots.
- Merge `feature/aura-ui-ux` → `main` via PR with CI green.

---

## 5. Phase gate (every phase)

| Gate | Requirement |
| --- | --- |
| Tests | Frontend `vitest run`, backend `pytest` (PostgreSQL), `tsc -b`, `npm run build`: all green |
| Visual | Re-capture the 26 baseline states; review the diff against the previous phase |
| Console | Zero errors or warnings in the capture run |
| A11y | Keyboard pass of touched surfaces; axe clean (serious/critical = 0); contrast measured for new tokens and usages |
| Bundle | Main chunk ≤ 120 kB gzip (AURA 0: 100.1 kB; **AURA 2: 143.4 kB, over budget, decision pending**); explorer chunk ≤ 180 kB gzip including Recharts and Shiki lazy parts (AURA 0: 94.5 kB; AURA 2: 94.4 kB) |
| Bundle | Main chunk ≤ 120 kB gzip (AURA 0: 100.1 kB); explorer chunk ≤ 180 kB gzip including Recharts and Shiki lazy parts (AURA 0: 94.5 kB) |
| Contract | No diff in `api-client.ts`, `contracts.ts`, `errors.ts`, `features/*/api.ts`, backend, migrations |
| Browser | Phase 6 and 7 acceptance scripts pass (from AURA 5 onwards, every phase) |

---

## 6. Library adoption schedule

| Library | Phase | Packages (confirm versions at install) | Guardrails |
| --- | --- | --- | --- |
| Tailwind | 1 | existing `tailwindcss@3.4` | Tokens via CSS variables; v4 revisited after AURA 5 |
| shadcn/ui | 1 → | `clsx`, `tailwind-merge`, `class-variance-authority`, `@radix-ui/*` per component, `tailwindcss-animate` | v3-compatible registry; add per component; jsdom shims for Radix |
| Lucide | existing | `lucide-react` | No change |
| Geist / JetBrains Mono | 1 | self-hosted variable fonts (for example `@fontsource-variable/geist`, `@fontsource-variable/jetbrains-mono`) | No CDN; preload Geist |
| Sonner | 3 | `sonner` | Success and info only; errors inline |
| React Resizable Panels | 5 | `react-resizable-panels` | `devtrace.ui.*` storage keys; stacked below lg |
| React Flow | existing | `@xyflow/react@12` | Theme via `--xy-*`; keep memoisation |
| Shiki | 5 | `shiki` (core + JS engine + 4 langs) | `safeText` first; hast → React; injection test; lazy |
| Recharts | 6 | `recharts` | Explorer chunk only; table equivalents; reduced motion |
| Motion | 7 | `motion` | `LazyMotion`, `MotionConfig reducedMotion="user"`; no per-node animation |
| Magic UI / Aceternity UI | 3, 7 | none (copy-in) | Brand surfaces only; `motion/react` imports; no continuous canvas or WebGL on app screens |
| UI/UX Pro Max | all | none (design skill) | Advisory review aid; this roadmap's tokens win on conflict |

---

## 7. AURA 2 backlog (completed; kept for reference)
## 7. AURA 1 starter backlog

1. Decision record: Tailwind 3.4 stays; native selects stay where tests and scripts drive them; Shiki deferred to AURA 5 pending security review.
2. `tokens.css` + Tailwind mapping + fonts + `base.css`; rename `styles.css` → `legacy.css`.
3. `cn` → clsx + tailwind-merge; `@/` alias.
4. `StatusBadge`, `Stepper`, pill and node-accent maps (**F-01 fix**) + built-CSS regression check.
5. shadcn primitives (§4, AURA 1) with the existing `Button`/`Card`/`Input`/`PageState` re-exported for zero-churn migration.
6. Move global element rules into components (U-03, A-07).
7. Token-only re-theme of all 13 baseline states; re-capture; compare.
8. Commit the capture harness; add ESLint (`react-hooks` rules the code already references).
9. Housekeeping: remove stale `backend/venv`; move `@vitejs/plugin-react` to `devDependencies`.

**Readiness:** AURA 3 (app shell and navigation) is unblocked once the bundle budget decision in §5 is made. See [AURA_2_FOUNDATION.md §8](AURA_2_FOUNDATION.md#8-blockers-and-decisions).
**Readiness:** AURA 1 can start as soon as item 1 is confirmed. See [UI_AUDIT §9](UI_AUDIT.md#9-blockers-and-decisions-before-aura-1).
