# DevTrace UI/UX Audit (AURA 0)

**Audit date:** 2026-11-30 · **Branch:** `feature/aura-ui-ux` · **Base commit:** `d8c7b2c` (Phase 7, execution flow)
**Scope:** `frontend/` only. No application code, dependency, API, authentication or database change was made.
**Companion document:** [AURA_ROADMAP.md](AURA_ROADMAP.md)

---

## 1. Summary

The DevTrace frontend is small, coherent in behaviour and well tested, but it has no design system. Everything is styled from one global stylesheet using Tailwind's default `slate`/`cyan` palette. The security and state-handling engineering is strong: the auth/session model, idempotent submissions, bounded polling, URL-driven explorer state and sanitised repository text are all deliberate. **AURA must treat this as fixed ground.**

| Area | Verdict |
| --- | --- |
| Functional baseline | **Green.** 59/59 frontend tests, 277/277 backend tests, `tsc -b` and production build pass. 26 baseline screenshots captured with zero console errors. |
| Visual system | **Red.** No tokens, no font loading, one hard-coded accent. 17 semantic state classes are **silently missing from the production CSS** (see [F-01](#f-01-semantic-state-colours-are-purged-from-production-css)). |
| Consistency | **Amber.** Two graph views styled differently, three status-label conventions, duplicated stage/pager/polling code. |
| Accessibility | **Amber.** Good foundations (labels, focus rings, live regions, aria on graph controls). Gaps: tabs pattern, contrast on secondary text, touch targets, reduced motion, route announcements. |
| Readiness for AURA 1 | **Ready.** No blocker. Three decisions must be confirmed first (see [§9](#9-blockers-and-decisions-before-aura-1)). |

---

## 2. Baseline verification

All checks ran on 2026-11-30 against the working tree at `d8c7b2c` (clean).

| Check | Command | Result |
| --- | --- | --- |
| Frontend unit/integration | `npx vitest run` (frontend) | **59 passed**, 6 files, 19.4 s. Noise: React `act(...)` warnings from `AppRoutes.test.tsx` (pre-existing, non-failing). |
| Type check + build | `npm run build` | **Pass.** `index` JS 304.6 kB (100.1 kB gzip), `ExplorerPage` chunk 292.6 kB (94.5 kB gzip), CSS 37.1 kB + 15.9 kB. |
| Backend suite (PostgreSQL) | `backend/.venv/Scripts/python -m pytest backend/tests -ra` with `TEST_DATABASE_URL` → `devtrace_test` | **277 passed**, 0 skipped. Two known warnings (Starlette `TestClient` deprecation, deliberate duplicate ZIP entry). Matches `DEVELOPMENT_STATUS.md`. |
| Browser baseline | Headless Chrome over CDP against the production bundle with a fixture API | **26/26 screenshots**, desktop 1440×900 and mobile 390×844. **No console errors, warnings or exceptions.** |

**Environment note:** `backend/venv/` (no dot) is a stale virtualenv without `PyJWT` and fails at import. The README's `backend/.venv/` is correct. Delete or ignore the stale one to avoid confusion.

### 2.1 Baseline screenshots

Stored in [`docs/ui-ux/baseline/`](baseline/) as `{desktop|mobile}-NN-name.png`. They were captured from the **production build** with deterministic fixtures (project "Atlas platform", 4 members, 2 repositories, 16-node graph with one cycle, 5-node execution flow), so AURA phases can re-capture and compare the same states.

| # | State | Route |
| --- | --- | --- |
| 01 | Sign in | `/login` |
| 02 | Registration | `/register` |
| 03 | Dashboard (4 projects, all roles) | `/dashboard` |
| 04 | Dashboard empty state | `/dashboard` |
| 05 | Project overview | `/projects/:id` |
| 06 | Members (owner view) | `/projects/:id/members` |
| 07 | Settings + delete | `/projects/:id/settings` |
| 08 | Repository list (ready + failed) | `/projects/:id/repositories` |
| 09 | Repository detail (import, history, runs, snapshots) | `/projects/:id/repositories/:rid` |
| 10 | Explorer, dependencies + metrics | `…/runs/:runId` |
| 11 | Explorer, node inspector | `…/runs/:runId?node=…` |
| 12 | Explorer, execution flow | `…/runs/:runId?view=flow` |
| 13 | Error state (project unavailable) | `/projects/<unknown>` |

Real-data screenshots from earlier phases remain valid references for states the fixtures do not cover: `docs/screenshots/m4` (auth/dashboard), `docs/screenshots/phase6` (truncation warning, cycle highlight, fullscreen, tablet, viewer restrictions), `docs/screenshots/phase7` (flow failure + retry, unresolved call).

---

## 3. Frontend inventory

### 3.1 Stack

| Concern | Current | Notes |
| --- | --- | --- |
| Framework | React 18.3, React Router 7 (`BrowserRouter`, declarative `<Routes>`) | StrictMode on. |
| Build | Vite 5.4, TypeScript 5.7 (`strict`, `verbatimModuleSyntax`) | Dev server on `https://localhost:5173` (mkcert), `/api` proxied to `127.0.0.1:8000`. |
| Styling | Tailwind CSS 3.4 + PostCSS/autoprefixer | Theme extends only `accent: #67e8f9` and `shadow-panel`. ~160 component rules in `src/styles.css` via `@apply`. |
| Graph | `@xyflow/react` 12.12, `@dagrejs/dagre` 1.1 | Lazy-loaded with the explorer route. |
| Icons | `lucide-react` 0.468 | Used everywhere; consistent. |
| HTTP | Axios 1.7 (two clients: `authClient`, `apiClient`) | Interceptors for request IDs, bearer tokens, single-flight refresh. |
| Tests | Vitest 2, Testing Library, jsdom 25 | React Flow layout shims in `src/test/setup.ts`. |
| Lint | **None.** The code contains `eslint-disable` comments but there is no ESLint config or dependency. | Hygiene gap. |
| Fonts | `Inter` named in CSS but **never loaded** | Renders as Segoe UI / system-ui. |

Minor hygiene: `@vitejs/plugin-react` is listed under `dependencies` rather than `devDependencies`.

### 3.2 Routes

Routing is defined in [`src/app/AppRoutes.tsx`](../../frontend/src/app/AppRoutes.tsx). Signed-out users are redirected to `/login` with `state.from`. The return target is validated by `destination()` in [`useAuth.ts`](../../frontend/src/features/auth/useAuth.ts) against an allow-list, which is a security boundary.

| Path | Component | Access |
| --- | --- | --- |
| `/login`, `/register` | `AuthPage` | Public; redirects when signed in |
| `/dashboard` | `DashboardPage` | Signed in |
| `/projects/:projectId` | `ProjectPage` → overview | Any member |
| `/projects/:projectId/members` | `ProjectPage` → `Members` | Any member (controls by role) |
| `/projects/:projectId/settings` | `ProjectPage` → settings | OWNER/ADMIN; OWNER for delete |
| `/projects/:projectId/repositories` | `RepositoryList` | Any member |
| `/projects/:projectId/repositories/:repositoryId` | `RepositoryPage` | Any member (import/edit by role) |
| `/projects/:projectId/repositories/:repositoryId/runs/:runId` | `ExplorerPage` (lazy) | Any member; query string carries the full explorer state (`center`, `depth`, `dir`, `kinds`, `edges`, `types`, `n`, `e`, `node`, `edge`, `view`, plus flow `direction`, `kind`, `resolution`, `relationship`) |
| `*` | → `/dashboard` | |

**Deep-link contract:** explorer query parameter names, the `destination()` regex and the route shapes are public behaviour and must not change during AURA.

### 3.3 Components and modules

```
src/
  app/            AppLayout (topbar + main), AppRoutes
  components/     Button (primary|secondary|ghost), Card, Input, PageState (Loading|Empty|Error)
  lib/            api-client (auth/session), contracts (types), errors (code → message), cn
  features/
    auth/         AuthPage, useAuth
    dashboard/    DashboardPage
    projects/     ProjectPage, ProjectForm, Members, api, useResource
    repositories/ RepositoryList, RepositoryForm, RepositoryPage, ImportPanel, JobMonitor, History, api, labels, useJobPolling
    explorer/     ExplorerPage (run + graph lifecycle), Workspace, Sidebar (search/filters/file tree), GraphCanvas,
                  GraphElements (node/edge renderers), Inspector, MetricsPanel, FlowWorkspace, AnalysisRuns, layout, api, labels,
                  usePolling, useRequest
```

About 4,400 lines of TypeScript/TSX, including about 1,000 lines of tests.

### 3.4 Core user workflows

1. **Account:** register (display name, email, 12–128 char password, confirm) → sign in → dashboard. Sessions use an in-memory access token, an HTTP-only refresh cookie, a CSRF header, Web Locks and a cross-tab sign-out signal.
2. **Projects:** create → overview → settings (rename, describe) → delete (OWNER, `window.confirm`).
3. **Membership:** add by **account UUID** + role, change role, remove, transfer ownership. Controls depend on role.
4. **Repository intake:** register a public GitHub repository or ZIP upload → import (GitHub ref, or ZIP with progress, cancel and re-queue) → live job monitor with bounded polling → history with retry → immutable snapshots.
5. **Structural analysis:** choose a snapshot → analyze → run lifecycle (queued/running/failed/cancelled, cancel/retry by role).
6. **Dependency explorer:** generate graph → staged progress → canvas with search, node/edge filters, limits, file tree, inspector (node/edge/file/symbol), metrics, cycles (highlight/focus), neighbourhood focus and expand, layout direction, fullscreen, minimap, and shareable URLs.
7. **Execution flow:** generate flow → route picker, relationship/resolution filters, depth/direction, relationship inspector with evidence.

---

## 4. Reusable components and patterns

| Asset | Location | Reuse verdict for AURA |
| --- | --- | --- |
| `Button` (3 variants) | `components/Button.tsx` | **Keep the API, rebuild internals** on shadcn `Button` + `cva`. Add `destructive`, `outline`, `link`, sizes and `icon`. Keep `type="button"` as the default; tests depend on it. |
| `Card` (`title`, `description`) | `components/Card.tsx` | Keep the props API; restyle with tokens. Title currently always renders an `h2`; make the level configurable. |
| `Input` (forwardRef) | `components/Input.tsx` | Keep; restyle. |
| `LoadingState` / `EmptyState` / `ErrorState` | `components/PageState.tsx` | Keep the API; add a `Skeleton` alternative for in-place loading. The dashboard has its own duplicate empty panel (`.empty-panel`) that should use `EmptyState`. |
| `cn()` | `lib/cn.ts` | Replace with `clsx` + `tailwind-merge`. It is signature-compatible: every current call passes strings, `false`, `null` or `undefined`. |
| Status badge | 5 call sites build `"status status-" + value` | Extract a `StatusBadge` with an explicit, typed `status → variant` map. This also fixes F-01. |
| Stage stepper | `JobMonitor.tsx` and `ExplorerPage.tsx` (`StageList`) | Duplicate. Extract one `Stepper` component. |
| Cursor pager | 6 copies (`Dashboard`, `Members`, `History.Pager`, `RepositoryList`, `AnalysisRuns`, `FileTree`) | Extract `CursorPager` plus a `useCursorPages` hook. |
| Data hooks | `useResource`, `useRequest`, `usePolling`, `useJobPolling`, `useAction` | Behaviour-critical (abort, stale-guard, bounded backoff). **Do not touch in AURA.** Wrap only. |
| Label helpers | `repositories/labels.ts` and `explorer/labels.ts` both define `shortId` and `when` | Consolidate into `lib/format.ts` as a pure move. |
| `safeText` | `explorer/labels.ts` | Security control (bidi/control chars). **Every new component that renders repository-controlled text must use it**, including Shiki input. |
| `GraphNodeCard`, `RelationshipEdge`, `edgeStyle`, `kindColor` | `explorer/GraphElements.tsx` | Good, memoised, kind-driven. Restyle via tokens. Reuse for the flow view (see U-07). |
| `Field`, `Stat`, `Counts` | Inspector/MetricsPanel | Promote to `DescriptionList`, `StatTile`. |

---

## 5. Findings: visual and consistency

Severity: **High** = visible defect or broken intent · **Medium** = clear UX cost · **Low** = polish.

### F-01. Semantic state colours are purged from production CSS
**High · confirmed in `dist/assets/*.css`.** Tailwind emits `@layer components` rules only for class names it finds literally in source files. These classes are built by concatenation (`"status-" + x.toLowerCase()`, `"stage-" + state`, `"pill-" + confidence`, `"graph-node-" + kind`), so they are dropped:

`status-ready`, `status-succeeded`, `status-failed`, `status-running`, `status-queued`, `status-registered`, `status-cancelled`, `stage-done`, `stage-current`, `stage-pending`, `pill-high`, `pill-medium`, `pill-low`, `pill-none`, `graph-node-file`, `graph-node-module`, `graph-node-symbol` (17 rules).

Effect: every repository, job and run status badge renders as a neutral outline (see `desktop-09-repository-detail.png`, where "Ready", "SUCCEEDED", "FAILED" and "Completed" all look identical). Stepper steps have no done/current colour, confidence pills have no colour, and file/module/symbol nodes lose their coloured left accent. jsdom tests cannot detect this. **Fix in AURA 1** with explicit typed class maps (preferred) or a `safelist`.

### Other findings

| ID | Finding | Evidence | Sev. |
| --- | --- | --- | --- |
| U-01 | **No design tokens.** Colours are raw Tailwind `slate-*`/`cyan-*`/hex across CSS, TSX and inline styles (`#172237`, `#22d3ee`, `#f43f5e`, `#94a3b8`…). Theming requires editing about 40 places. | `styles.css`, `GraphElements.tsx`, `GraphCanvas.tsx`, `FlowWorkspace.tsx` | High |
| U-02 | **Declared font is not loaded.** `Inter` has no `@font-face`, so typography differs by OS. | `styles.css:6` | Medium |
| U-03 | **Global element selectors in `@layer components`** style every `h1`–`h4`, `label` (as a grid), `button`, `select`, `textarea`, `[role=alert]` and `[role=status]`. `h3` is globally `truncate`. These will leak into any third-party component library. | `styles.css:142–180` | High (for AURA) |
| U-04 | **Explorer header/content misalignment.** On explorer routes `main` widens to 1800 px but the top bar stays at `max-w-6xl`, so the logo floats about 150 px right of the content edge. | `desktop-10`, `AppLayout.tsx:9` | Medium |
| U-05 | **Mobile header wraps** onto two rows (name, Sign out, GitHub icon). | `mobile-06-members.png` | Medium |
| U-06 | **Navigation is thin and breadcrumbs conflict.** No app navigation beyond the logo, no project switcher, generic crumbs ("Project details"), and a second breadcrumb stacked under the project header on repository and explorer pages. | `desktop-09`, `desktop-10` | Medium |
| U-07 | **The two graph views look like different products.** Dependencies uses custom node cards, a legend, a minimap, a toolbar, hidden attribution and token-ish colours. Execution flow uses default React Flow nodes with inline styles, a fixed 480 px height, no legend or minimap, visible attribution, and a native `<select>` listing every edge as the inspector. | `desktop-10` vs `desktop-12` | High |
| U-08 | **Raw codes reach users in the flow view.** Status shows `state + " · " + (error_code ‖ stage)`, for example "failed · snapshot_integrity", instead of `jobFailure()` and the stepper used elsewhere. | `FlowWorkspace.tsx:130` | Medium |
| U-09 | **Switching Dependencies ⇄ Execution flow discards view state.** `setQuery({})` / `setQuery({view:"flow"})` drops selection, focus and filters. | `ExplorerPage.tsx:203–204` | Medium |
| U-10 | **Status vocabulary is inconsistent.** Job statuses are raw uppercase ("SUCCEEDED"), repository statuses are humanised ("Ready", "Last import failed"), run statuses are title case ("Completed"), and roles are raw ("OWNER"). | `desktop-08`, `desktop-09` | Low |
| U-11 | **Destructive actions are under-signalled.** "Delete project" uses `secondary`, "Delete repository" uses `ghost`, and "Remove" uses `ghost`, all confirmed by unstyled `window.confirm` (7 call sites). | `ProjectPage`, `RepositoryPage` (delete, cancel import), `Members` (remove, transfer), `ExplorerPage` (cancel analysis, cancel graph) | Medium |
| U-12 | **Feedback is inline and persistent.** Success messages ("Project created.", "Role updated.") are `role=status` paragraphs that stay until the next action. There are no toasts. | Several | Low |
| U-13 | **Block loaders cause layout shift.** Every load replaces content with a 13 rem dashed "Please wait." box. There are no skeletons. | `PageState.tsx` | Low |
| U-14 | **The repository page is a long stack of 5 cards.** The most valuable action, Open explorer, sits below the fold with no "latest run" summary at the top. | `desktop-09` | Medium |
| U-15 | **Machine identifiers dominate.** Short IDs (`j1000000`, `eeeeeeee`) and full UUIDs are primary labels, and members are listed only by UUID. The member UUID is a backend contract limit (the members API returns `user_id` only), so it stays in scope as presentation only. | `desktop-09`, `mobile-06` | Medium |
| U-16 | **Timestamps are noisy.** `toLocaleString()` with seconds appears repeatedly per row, with no relative time. | History, runs, snapshots | Low |
| U-17 | **The explorer on mobile is unusable as a canvas.** Search and the full filter list come before the graph, and the canvas starts about 3 screens down. | `mobile-10` | Medium |
| U-18 | **The run switcher truncates** its option text mid-timestamp. | `desktop-10` | Low |
| U-19 | **Graph background `#141414`** (React Flow dark default) clashes with the navy app background `#020617`. | `desktop-10`, `desktop-12` | Low |
| U-20 | **Pagination labels vary** ("Next page", "More members", "Older imports", "More repositories", "Load more files"…) and there is no position indicator. | Several | Low |
| U-21 | **Static document title** "DevTrace" on every route, and no favicon. | `index.html` | Low |

---

## 6. Findings: accessibility (WCAG 2.2 AA lens)

Existing strengths to preserve: every input has a visible `<label>`; `:focus-visible` rings are global; graph controls have `aria-label`s; nodes and edges get `ariaLabel`s; live regions announce search, view and upload changes; the stepper uses `aria-current="step"`; the metrics table has a caption and `scope`; and the graph has non-visual equivalents (search, file tree, inspector lists).

| ID | Finding | Evidence | Sev. |
| --- | --- | --- | --- |
| A-01 | **Incomplete tabs pattern** in the explorer inspector: `role=tab` without `aria-controls`/`id`, a `tabpanel` without `aria-labelledby`, and no arrow-key or roving-tabindex support. | `Workspace.tsx:463–469` | Medium |
| A-02 | **Secondary text contrast.** `slate-500` (#64748b) on `slate-950` measures 4.24:1, below 4.5:1, and is used for 12 px search-result paths, inspector line numbers and the search icon. `slate-600` file icons for out-of-view files measure 2.66:1, below the 3:1 non-text minimum. 10–11 px text in node meta and legend. | `Sidebar.tsx`, `Inspector.tsx`, `styles.css:242–244` | Medium |
| A-03 | **No reduced-motion handling.** Spinners, React Flow `fitView`/`setCenter` animations and CSS transitions ignore `prefers-reduced-motion`. AURA will add more motion, so this must be solved first. | Global | Medium (High once Motion is added) |
| A-04 | **Route changes are not announced** and focus is not moved. The title is static. A skip link is missing. | `AppRoutes.tsx`, `index.html` | Medium |
| A-05 | **Small touch targets.** Graph toolbar buttons are 32 px, file-tree rows about 20 px high, and relation rows about 24 px. WCAG 2.2 sets a 24 px minimum and recommends 44 px. | `styles.css:223, 256, 268` | Low |
| A-06 | **Flow canvas semantics.** `aria-label` sits on a plain `div` (ignored without a role). Node and edge activation goes through `onNodeClick`/`onEdgeClick` only, so keyboard activation needs verification. The keyboard alternative today is the native "Inspect relationship" select. | `FlowWorkspace.tsx:90–93` | Medium |
| A-07 | **Global `[role=status]`/`[role=alert]` styling** forces cyan/rose text on any live region, including future toasts and alerts from libraries. Several live regions can also announce at once on explorer load. | `styles.css:164–165` | Low |
| A-08 | **Unexplained disabled checkboxes.** The last remaining node or edge kind checkbox is disabled with no explanation. | `Sidebar.tsx:542, 547` | Low |
| A-09 | **`window.confirm` for destructive actions.** It is accessible but unbranded and blocks the thread. A styled `AlertDialog` must keep focus trap, initial focus on Cancel, and Escape. | 7 call sites | Low |
| A-10 | **The account menu `<summary>`** shows only the display name, with no "Account" accessible name or expanded-state styling. | `AppLayout.tsx:15` | Low |

---

## 7. Library compatibility assessment

Current constraints: **React 18.3**, **Tailwind 3.4**, **Vite 5**, **TS 5.7**, **jsdom tests**, and a security posture that avoids raw HTML and third-party origins. Versions and peer ranges below must be re-checked against npm at install time in AURA 1.

| Library | Fit | Compatibility and conflicts | Recommendation |
| --- | --- | --- | --- |
| **UI/UX Pro Max** | Process | A Claude Code design-intelligence *skill* (style, palette and UX guidelines), **not a runtime dependency**. It is not installed in this environment. | Use as a design-review aid when building AURA screens. Zero bundle impact. Its outputs are advisory; this audit and the roadmap tokens are authoritative. |
| **Tailwind CSS** | Core | On 3.4. Current shadcn/ui and many Magic UI/Aceternity snippets now target **Tailwind v4** (CSS-first `@theme`, `tw-animate-css`, renamed utilities such as `shadow-xs`/`outline-hidden`). Migrating to v4 changes `@apply`/`@layer` semantics across a 160-rule stylesheet and raises the browser floor (Safari 16.4+, Chrome 111+). | **Stay on 3.4 for AURA 1–4.** Introduce CSS-variable tokens mapped in `tailwind.config.ts`, which v4 can absorb later. Re-evaluate v4 as a contained step once global CSS has been dismantled (AURA 5+). |
| **shadcn/ui** | Core | Copy-in source, not a package. It adds Radix primitives, `class-variance-authority`, `clsx`, `tailwind-merge` and optionally `tailwindcss-animate`. The latest CLI defaults to Tailwind v4 / React 19; use the **Tailwind v3-compatible CLI/registry** (historically `shadcn@2.3.x`). Needs an `@/` path alias (tsconfig + Vite). **Conflicts:** global `label`/`h3`/`button`/`select`/`[role=…]` rules (U-03); native-`<select>`-driven tests (`fireEvent.change` on "Role for …", "Route", "Analysis run"); Radix needs extra jsdom shims (`hasPointerCapture`, `scrollIntoView`). | Adopt. Add components individually. Keep **native `<select>`** (styled) wherever tests or the browser harness drive selects, and use Radix `Select` only for new controls. |
| **Motion** (`motion/react`) | Enhancement | Supports React 18. About 30+ kB gzip for the full `motion` component; `LazyMotion` + `m` reduces this. | Adopt in AURA 7 (micro-interactions in AURA 2+). Wrap the app in `MotionConfig reducedMotion="user"` from day one. **Never animate graph layout per node** (performance at 500 nodes). |
| **React Flow** (`@xyflow/react`) | Already used | 12.12 installed. v12 exposes CSS variables (`--xy-background-color`, `--xy-node-*`, `--xy-minimap-*`, `--xy-controls-*`) and `colorMode`. | Theme through `--xy-*` variables mapped to AURA tokens. Unify both views on `GraphNodeCard`/`RelationshipEdge`. Keep `onlyRenderVisibleElements` and memoisation. No upgrade needed. |
| **Recharts** | Enhancement | Supports React 18 (v2.x; v3 also supports 18). Heavy: roughly 90–100 kB gzip; SVG-based; animations must respect reduced motion. shadcn's `Chart` wrapper is built on Recharts; check which major it targets. | Adopt **inside the lazy explorer chunk only** (metrics, fan-in/out distribution, resolution outcomes). Keep the text/table equivalents for accessibility. |
| **Lucide** | Already used | `lucide-react` 0.468, and shadcn's default icon set. | Keep. Optional minor upgrade; icon renames between versions are a small regression risk. |
| **Shiki** | Enhancement | ESM; WASM Oniguruma or the pure-JS regex engine; a full bundle is very large. It **produces HTML strings** (`dangerouslySetInnerHTML`). The app currently renders no raw HTML, and evidence and paths are repository-controlled. | Adopt **only** via `shiki/core` + the JS regex engine + `ts/tsx/js/jsx/json` + one AURA theme, lazy-loaded on first inspector open. Pass input through `safeText` first, use `codeToHast`/`hast` → React rather than HTML strings where possible, and add a test asserting `<script>`/bidi payloads are inert. **Security review required.** |
| **Sonner** | Enhancement | React 18 supported. Renders in a portal with its own live region. | Adopt for transient success and info feedback (U-12). **Keep inline `role=alert` for form and validation errors.** Tests that `findByText("Member removed.")` must mount `<Toaster/>` in the test render, or keep the inline status. Remove the global `[role=status]` styling first (A-07). |
| **React Resizable Panels** | Enhancement | React 18 supported. shadcn's `Resizable` wraps it. `autoSaveId` persists to `localStorage`. | Adopt for the 3-pane explorer at ≥ lg; stacked layout below lg. Namespace keys `devtrace.ui.*` and never touch `devtrace.session-change`. Keyboard resize handles are built in. Verify focus styling. |
| **Magic UI** | Accent only | Copy-in components on Tailwind + Motion, many authored for Tailwind v4 and needing extra keyframes in the config. | **Selective copy-in** for low-frequency surfaces: auth background, empty states, the brand mark. Never in the explorer or data tables. Each piece must honour reduced motion and pass a performance check. |
| **Aceternity UI** | Accent only | Copy-in. Often imports `framer-motion` (not `motion/react`) and assumes Next.js (`"use client"`, `next/image`). Several effects use canvas or WebGL. | **Same as Magic UI, stricter.** Port imports to `motion/react`, strip Next.js specifics, and reject anything with continuous canvas or WebGL work on app screens. |
| **Geist + JetBrains Mono** | Core | The `geist` npm package targets Next.js `next/font`. For Vite, use self-hosted variable fonts (for example `@fontsource-variable/geist`, `@fontsource-variable/jetbrains-mono`; confirm names at install). | Self-host via npm (no Google Fonts CDN, consistent with the security posture). Preload the Geist variable woff2 and use `font-display: swap`. |

### 7.1 Dependency conflict summary

1. **Tailwind v3 ↔ v4 ecosystem drift.** This is the main friction point for shadcn, Magic UI and Aceternity. Mitigation: pin the v3-compatible shadcn registry and hand-port v4-only utilities.
2. **Global element CSS ↔ component libraries** (U-03, A-07). Must be removed or scoped *before* shadcn components land.
3. **`framer-motion` vs `motion` package names** in copied Aceternity code. Allow only one in `package.json`.
4. **React 19-first snippets.** Some registries now assume `ref` as a prop. Keep React 18 and `forwardRef` versions. **No React upgrade in AURA.**
5. **jsdom vs Radix.** Extra shims are needed in `src/test/setup.ts` when Radix overlays are tested.
6. **Bundle budget.** Recharts + Shiki + Motion could add 150–250 kB gzip if loaded eagerly. All three must sit in lazy chunks.

---

## 8. Regression risk register

| Risk | What could break | Guard |
| --- | --- | --- |
| **Test selectors** | Tests query by accessible names and labels: "Sign in", "Create account", "Project name", "User ID", `Role for <uuid>`, "Add member", "Transfer ownership", "Try again", "Loading projects", "No projects yet", `role=alert`/`status`, `aria-pressed`, etc. | Treat visible labels and roles as a contract. If copy changes, change the tests in the same PR with reviewer sign-off. |
| **`window.confirm` mocks** | 5 tests spy on `window.confirm` (3 in `AppRoutes.test.tsx`, 1 each in `Explorer.test.tsx` and `Repositories.test.tsx`). Swapping to `AlertDialog` silently skips the confirmation path. | Introduce a `confirm()` service with the same boolean contract, then migrate the tests. |
| **Native `<select>` + `fireEvent.change`** | Members role select, explorer run switcher, flow filters, inspector direction/depth. | Keep native selects (styled), or update the tests and the Phase 7 browser script together. |
| **Browser acceptance scripts** | `.local/phase7-check/browser.mjs` finds controls by label text (`startsWith("Route")`, "Inspect relationship"), `.react-flow__node`, `[aria-label="Inferred execution flow"]` and button text. | Re-run Phase 6 and 7 browser acceptance at the end of each AURA phase. |
| **React Flow in jsdom** | Custom node and edge types depend on the measurement shims in `setup.ts`; a new node DOM structure can change test-visible text (`↓1 ↑1`, kind labels). | Keep `GraphNodeCard` text content stable, or update `Explorer.test.tsx` deliberately. |
| **Auth/session** | `api-client.ts` (Web Locks, CSRF header, single-flight refresh, cross-tab marker) and `destination()` allow-list. | **Out of scope for AURA.** No edits except imports. Web Locks needs a secure context: preview builds must be served over HTTPS or `localhost`. |
| **Explorer URL state** | Query keys and `readQuery`/`writeQuery` defaults; shared links in the wild. | Freeze the keys. New UI state (panel sizes, theme) goes in `localStorage`, never the URL. |
| **Repository-controlled text** | New components (tooltips, Shiki, toasts, command palette) rendering paths, labels or evidence without `safeText`. | Lint rule or review checklist: all repository data goes through `safeText`. Add a bidi/control-char test for each new surface. |
| **Purge regressions** | New dynamic class names hit the same issue as F-01. | Explicit class maps plus a CI check that greps the built CSS for required state classes (or a Playwright visual check). |
| **Performance** | Graph re-renders from context or theme providers and Motion wrappers around nodes. | Keep `GraphCanvas` memoised. Benchmark a 500-node/2000-edge projection before and after each explorer change. |

---

## 9. Blockers and decisions before AURA 1

**No hard blockers.** The app builds, all 336 tests pass, and the baseline is captured. Before AURA 1 starts, confirm:

1. **Tailwind:** stay on 3.4 through AURA 4 (recommended) or migrate to v4 first.
2. **Selects:** keep styled native `<select>` where tests and browser scripts drive them (recommended), or migrate to Radix `Select` and rewrite those tests.
3. **Shiki security posture:** accept a reviewed `hast`-based renderer for repository-controlled evidence, or defer syntax highlighting.

Housekeeping (non-blocking): remove the stale `backend/venv`, add ESLint (the codebase already assumes `react-hooks` rules), and move `@vitejs/plugin-react` to `devDependencies`.
