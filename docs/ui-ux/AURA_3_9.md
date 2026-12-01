> Historical report: AI infrastructure and CI arrived in Phases 8–9; Phase 10 implements F4. Read [current gates](../PHASE_10_MILESTONES.md) before treating any historical blocker as current.

# Project AURA 3–9: Shell, pages, workspace, graphs, motion, brand and release readiness

**Date:** 2026-11-30 · **Branch:** `aura/03-09-complete-transformation` (based on `aura/02-visual-foundation`, not pushed) · **Design system:** [MASTER](../../design-system/MASTER.md) · **Previous phase:** [AURA_2_FOUNDATION.md](AURA_2_FOUNDATION.md)

This report records what AURA 3–9 delivered, how it was verified (actual results, not targets), what changed in behaviour,
dependencies and tests, and what is still open. Nothing here was pushed, merged, tagged or released.

---

## 1. Summary

| Phase | Delivered | Verification |
| --- | --- | --- |
| AURA 3 · Shell | Collapsible rail (`Ctrl/⌘ B`, persisted, md icon rail, mobile sheet), route-derived breadcrumbs and `document.title`, skip link, focus to `h1` after navigation, account menu, `Ctrl/⌘ K` palette, shortcuts dialog, contextual palette commands | Vitest shell tests; Playwright palette, rail persistence, mobile sheet |
| AURA 4 · Pages | Dashboard cards and create dialog, project overview (real repository list, getting-started state), members table, settings danger zone, repository list and detail with summary header and **Open explorer** CTA, import dropzone, unified `Stepper`, `ConfirmDialog` for every former `window.confirm`, skeletons, empty and error states, Sonner success toasts | All pre-existing workflow tests kept; Playwright page, confirm and error-state tests; axe |
| AURA 5 · Workspace | `IdeLayout`: resizable and collapsible controls, canvas, split analysis and inspector panels (React Resizable Panels v4), layouts under `devtrace.ui.explorer.*`, editor-style tabs, focus mode, canvas and node context menus, scoped shortcuts, stacked layout below 1024 px | Playwright keyboard resize, persistence across reload, tabs, focus mode, context menu |
| AURA 6 · Graphs and analysis | Token-themed React Flow (`--xy-*`), unified execution-flow canvas (shared card language, legend, minimap, fullscreen, accessible relationship list), Recharts analytics with tables, expandable findings, derived per-node insights, Shiki evidence | Vitest insights; Playwright Shiki, analytics, findings and cycle highlight, flow list |
| AURA 7 · Motion | LazyMotion provider, section page transitions, sliding tab indicators, staggered lists, panel entry, route progress, hover micro-interactions; `MotionConfig reducedMotion="user"` plus the global CSS rule | Reduced motion verified in the showcase browser checks (§4.4) |
| AURA 8 · Brand | Landing page (tagline, interactive preview, bento grid, open-source section), branded split auth layout, adapted Magic UI and Aceternity effects | Playwright landing and auth tests, axe in both themes, mobile reflow; Lighthouse |
| AURA 9 · Verification | Playwright suite, axe, console guard, Lighthouse, bundle budget, docs | §4 |

## 2. What changed for users

- `/` is a public landing page for signed-out visitors. Signed-in visitors still land on `/dashboard`, and every protected route still redirects to `/login` with the same return-path allow-list (`destination()` is unchanged).
- **Sign out** moved into the account menu (top right), which also shows the account ID with a copy button.
- Confirmations (delete project or repository, remove member, transfer ownership, cancel import, analysis, graph or flow) are accessible dialogs. Cancel is focused first, and destructive actions are red.
- The execution flow's relationship `<select>` is now a list of buttons in the Details panel. Choosing one sets the same `relationship=` URL key.
- Switching from the flow view back to Dependencies restores the dependency view's previous URL state (AURA 0 U-09).
- Unchanged: API calls, auth/session code, contracts, error messages, routes, URL query keys, role rules, idempotency keys and polling bounds. `git diff` on `api-client.ts`, `contracts.ts`, `errors.ts`, `features/*/api.ts`, `useAuth.ts` and `backend/` is empty.

## 3. Design decisions and deviations

| Topic | Decision |
| --- | --- |
| Contextual AI | **Not implemented as AI.** DevTrace has no AI or LLM endpoint, and MASTER forbids placeholder features. The explorer instead shows *derived insights and findings* computed from returned metrics (fan-in vs run average, instability, cycles, unresolved references, type-only share, truncation). Each states its numbers and is labelled "Not AI-generated". Real AI needs a backend (blocker B1). |
| UI/UX Pro Max | The skill is not available in this environment (also recorded in AURA 1, D13). Its method was applied through the persisted design system: MASTER, page specs and the pattern docs for navigation, palette, workspaces and graphs. |
| Figma | The Figma connector needs authorization that this session could not perform. The Figma-ready specs in `design-system/pages/*.md` and `design-system/figma/` were used instead. |
| Magic UI / Aceternity UI | Copy-in adaptations (`components/brand/BrandEffects.tsx`): DotPattern, BorderBeam, Bento Grid (Magic UI); Spotlight (Aceternity). Rewritten without Next.js, framer-motion or WebGL, on tokens, `aria-hidden`, stopped under reduced motion. Lighthouse showed the original-style SVG blur and the per-frame custom-property beam cost over a second of main-thread time on throttled devices, so the Spotlight became a gradient ellipse and the beam rotates a composited layer only on hover/focus. |
| Explorer breakpoints | Panels from 1024 px (lg) and stacked sections below, instead of the spec's lg sheet / md sheet / <md bottom-sheet split. Stacked sections keep every control inline and testable; bottom sheets are a follow-up. |
| Single-key shortcuts | Active only while focus is inside the canvas (WCAG 2.1.4). The canvas frame is focusable so a click on the canvas enables them. Global shortcuts use a modifier (`Ctrl/⌘ K`, `Ctrl/⌘ B`). |
| Bundle | The signed-in app, landing page, palette, Motion features, Recharts and Shiki are lazy chunks. Public pages use a native theme toggle instead of the Radix menu, so the first-paint bundle carries no Radix overlays. |
| Shiki | Fine-grained core + JavaScript regex engine + TS/TSX/JS/JSON, CSS-variables theme mapped to tokens. Repository text goes through `safeText`, and tokens are rendered by React as text nodes; Shiki HTML output is never used. |

## 4. Verification results (measured 2026-11-30, Windows 11, Node 24, Chrome stable)

### 4.1 Static checks and unit tests

| Check | Command (in `frontend/`) | Result |
| --- | --- | --- |
| TypeScript | `npm run typecheck` (app and node/e2e projects) | **Pass**, 0 errors |
| ESLint | `npm run lint` | **Pass**, 0 errors, 0 warnings |
| Unit and integration | `npm test -- --run` | **91 / 91 passed**, 11 files (AURA 2: 77) |
| Production build | `npm run build` | **Pass** |
| Design tokens | `npm run tokens:check` | **Pass** (generated files up to date) |
| Design-system consistency | `node design-system/scripts/check-consistency.mjs` | **Pass** after this report was added |
| Contrast | `node design-system/scripts/validate-contrast.mjs` | **Pass** |

Tests changed in this PR because behaviour intentionally changed (D12): the landing at `/` (one test split in two), Sign out via the account menu, `window.confirm` spies replaced by dialog answers (`src/test/confirm.ts`), Shiki-split evidence matched on the `<pre>` text, and the flow relationship list. New: `src/app/shell/Shell.test.tsx` (7) and `src/lib/aura.test.ts` (6).

### 4.2 Playwright browser regression (`npm run test:e2e`)

**23 / 23 passed, 0 flaky** (2 workers, ~2.5 min): 19 desktop (1440 × 900) and 4 on mobile emulation (Pixel 7, including two signed-out). Specs: `e2e/public.spec.ts`, `e2e/app.spec.ts`, `e2e/explorer.spec.ts`, `e2e/mobile.spec.ts`. They run the production build against `scripts/mock-api.mjs` fixtures.

- **Console guard:** every test fails on `console.error`, uncaught exceptions or any HTTP 5xx. Result: **0 application console errors**. The only browser log lines allowed are the designed 401 of the signed-out session probe and the 404 of a concealed project, which the UI handles.
- **axe-core (WCAG 2.0/2.1/2.2 A and AA tags):** **0 violations** on landing (dark and light), login, register, dashboard, project overview, members, the settings delete dialog, repository detail, repositories (light), the explorer (dark and light), mobile dashboard and mobile landing.
- Defects the suite found and that were fixed: label-in-name mismatches (WCAG 2.5.3) on the account, search, collapse and project-switcher controls; scrollable code blocks not keyboard-reachable (2.1.1); canvas shortcuts unreachable after a mouse click; the canvas Escape handler swallowing "leave focus mode"; command-palette filtering on internal IDs instead of visible text; layout keys outside `devtrace.ui.explorer.*`.

### 4.3 Lighthouse

Historical Lighthouse results are preserved in `.local/lighthouse/summary.json` on the original workstation, not a portable acceptance artifact. Current reruns and limitations are recorded in [Phase 10](../PHASE_10_MILESTONES.md). No missing measurement is inferred here.

### 4.4 Screenshots and browser checks

Fixture screenshots and browser metadata are committed in [aura9/](aura9/), including `report.json`. They demonstrate appearance, not live-provider or production-host acceptance.

### 4.5 Bundle (gzip, `vite build`)

| Chunk | AURA 2 | AURA 9 | Budget |
| --- | --- | --- | --- |
| Main (first paint: router, auth, landing shell) | 143.4 kB | **100.7 kB** | ≤ 120 kB ✅ |
| Signed-in app (shell, pages, Motion core, Radix overlays) | — | 58.2 kB | lazy |
| Landing page | — | 6.9 kB | lazy |
| Command palette (cmdk) | — | 8.0 kB | on first open |
| Motion features (`domMax`) | — | 28.3 kB | lazy |
| Explorer (React Flow, dagre, workspace) | 94.4 kB | 129.1 kB | ≤ 180 kB ✅ |
| Recharts analytics | — | 124.9 kB | opens with the Analytics tab |
| Shiki core + JS engine + 4 grammars | — | ~107 kB | on first highlighted snippet |

The roadmap's explorer budget counts Recharts and Shiki "lazy parts" together with the explorer chunk. Read that way, the explorer and analytics together (254 kB) exceed 180 kB (follow-up F3).

### 4.6 Backend

Backend verification was subsequently performed in [Phase 9](../PHASE_9_MILESTONES.md). See [Phase 10](../PHASE_10_MILESTONES.md) for current PostgreSQL results.

## 5. Dependency changes

| Package | Version | Why | Where it loads |
| --- | --- | --- | --- |
| `cmdk` | ^1.1.1 | Command palette | Palette chunk (first open) |
| `react-resizable-panels` | ^4.27.0 | IDE panels (v4 `Group`/`Panel`/`Separator` API) | Explorer chunk |
| `recharts` | ^3.11.3 | Analytics | Analytics chunk |
| `shiki` | ^4.6.0 | Syntax highlighting (fine-grained core + JS engine) | Highlight chunks |
| `motion` | ^12.43.0 | Page, tab, list and panel motion (`motion/react`, LazyMotion) | Signed-in chunk + features chunk |
| `@radix-ui/react-context-menu` | ^2.4.1 | Canvas context menu | Explorer chunk |
| `@playwright/test` (dev) | ^1.65.1 | Browser regression | — |
| `@axe-core/playwright` (dev) | ^4.14.1 | Accessibility checks | — |

Lighthouse ran through `npx lighthouse@12` and is not a project dependency. No dependency was removed. No backend dependency changed.

## 6. Files

- **Shell:** `src/app/shell/{AppShell,Header,Navigation,CommandPalette,ShortcutsDialog,context}.tsx`, `src/app/SignedInApp.tsx`, `src/app/AppRoutes.tsx`.
- **Patterns and primitives:** `src/components/patterns/{PageHeader,Primitives}.tsx`, `src/components/{PageState,ConfirmHost,CodeBlock,Brand,ThemeToggle,RouteProgress,motion}.tsx`, `src/components/ui/{select,resizable,context-menu}.tsx`, `src/components/brand/BrandEffects.tsx`.
- **Libraries:** `src/lib/{confirm,preferences,hotkeys,media,format,highlight,notify,site}.ts`.
- **Features:** the dashboard, projects, repositories and explorer pages; `src/features/explorer/{IdeLayout,Analytics,Findings,insights}.tsx`; `src/features/landing/*`; `src/features/auth/AuthLayout.tsx`.
- **Verification:** `e2e/*`, `playwright.config.ts`, `scripts/mock-api.mjs` (extracted from `visual-capture.mjs`, which now imports it), `public/robots.txt`.
- **Removed:** `src/app/AppLayout.tsx`, the legacy page-layout classes in `styles.css`, and `STAGE_CLASS`.

## 7. Limitations

1. **No AI features.** Insights are deterministic and labelled as such (B1).
2. **Lighthouse below 90 on some pages on this machine.** See §4.3. Results vary widely between consecutive runs because the test laptop was under load from other applications.
3. **Production serving is not defined in the repo.** `frontend/Dockerfile` runs the Vite *dev* server. Lighthouse used the mock server with gzip, as a static host would serve the build.
4. Best Practices is 96 on public pages only because Chrome logs the designed 401 of the session probe as a console error.
5. The command palette searches the first page of projects (12) and repositories (12) client-side, as specified; there is no server-side global search endpoint.
6. Editor-style tabs in the inspector last for the session only (the URL still holds the single selection).
7. The mobile explorer uses stacked sections rather than bottom sheets.
8. Screenshots are generated with fixture data from the mock API; they show the UI, not a real analysis run.

## 8. Remaining blockers and follow-ups

| ID | Item |
| --- | --- |
| B1 | AI explanations need a backend service, a model provider decision and a citation contract before any UI. |
| B2 | Run the PostgreSQL backend suite with `TEST_DATABASE_URL` (see §4.6) and hosted CI before merging. |
| F1 | Add `npm run lint` and the Playwright suite (with `npm run build`) to `.github/workflows/ci.yml`. |
| F2 | Define production static serving (for example nginx with compression and long-cache headers for `/assets`) and re-run Lighthouse on quiet hardware. |
| F3 | Reduce the Recharts chunk (per-chart imports) or replace the simple bar charts with lightweight SVG to meet the 180 kB explorer budget when counted together. |
| F4 | Bottom-sheet explorer panels below md, and persisting open inspector tabs. |
