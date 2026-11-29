# AURA 2: Visual Foundation

**Completed:** 2026-11-30 · **Branch:** `aura/02-visual-foundation` · **Source of truth:** [`design-system/MASTER.md`](../../design-system/MASTER.md)
**Evidence:** screenshots and browser-check report in [`aura2/`](aura2/) · AURA 0 baseline in [`baseline/`](baseline/)

AURA 2 makes the Obsidian Aurora design system live in the frontend: tokens, fonts, persistent themes, a primitive
component library, an internal showcase and automated browser checks. **Existing pages were re-themed, not redesigned.** Routes,
API calls, authentication, URL keys, visible copy and behaviour are unchanged. The application shell and page layouts are AURA 3+.

---

## 1. Dependency audit

Added only what the requested components need. Versions were resolved against the npm registry on 2026-11-30.

| Package | Version | Kind | Why |
| --- | --- | --- | --- |
| `@radix-ui/react-slot` | ^1.5 | runtime | `asChild` composition (Button as a router Link, triggers) |
| `@radix-ui/react-dialog` | ^1.3 | runtime | Dialog and Sheet (focus trap, Escape, focus restore) |
| `@radix-ui/react-alert-dialog` | ^1.2 | runtime | Destructive confirmations (replaces `window.confirm` from AURA 4) |
| `@radix-ui/react-tabs` | ^1.2 | runtime | In-page tabs with ARIA linkage and roving focus (fixes AURA 0 A-01 when adopted) |
| `@radix-ui/react-tooltip` | ^1.4 | runtime | Tooltips (hover and keyboard focus) |
| `@radix-ui/react-dropdown-menu` | ^2.2 | runtime | Dropdowns, the theme menu |
| `class-variance-authority` | ^0.7.1 | runtime | Typed variant maps (no concatenated class names) |
| `clsx` / `tailwind-merge` | ^2.1 / **^2.6** | runtime | `cn()`; tailwind-merge 3.x targets Tailwind v4, so 2.6 is pinned |
| `sonner` | ^2.0.8 | runtime | Notifications (lazy chunk) |
| `@fontsource-variable/geist`, `@fontsource-variable/jetbrains-mono` | ^5.3 | runtime | Self-hosted variable fonts (no third-party origin) |
| `tailwindcss-animate` | ^1.0.7 | dev | Enter/exit animations driven by duration tokens |
| `eslint`, `@eslint/js` | ^9.39 | dev | Lint (v9 kept: v10 needs Node ≥ 20.19, CI pins only "20") |
| `typescript-eslint`, `eslint-plugin-react-hooks`, `globals` | ^8.74, ^7.1, ^17 | dev | TS and hooks rules |

Also moved `@vitejs/plugin-react` from `dependencies` to `devDependencies` (AURA 0 housekeeping). React stays a single 18.3.1.
**Not added:** the shadcn CLI (components were ported by hand so it could not rewrite the Tailwind config or inject `--primary`-style variables, per MASTER D8), Motion, cmdk, react-resizable-panels, Recharts and Shiki (later phases), `geist` (Next.js only), `framer-motion`, `tw-animate-css` (Tailwind v4).
Lucide stays at 0.468 (1.x is a new major).

## 2. Tokens and Tailwind

- `design-system/scripts/build-tokens.mjs` now also writes **mirrored copies**: `frontend/src/styles/tokens.css` and
  `frontend/tailwind.preset.js`. The frontend Docker image copies only `frontend/`, so the app cannot import from `design-system/`.
  `npm run tokens:check` (and `build-tokens.mjs --check`) fail if any copy is stale; the check now ignores CRLF/LF differences from `core.autocrlf`.
- `tailwind.config.ts` uses the preset and `tailwindcss-animate`; the legacy cyan `accent` colour is gone; `shadow-panel` now aliases the level-2 elevation token.
- `@/` path alias in `tsconfig.app.json` and `vite.config.ts`.
- `cn()` = clsx + tailwind-merge, extended with DevTrace's custom font-size, shadow and z-index scales so `text-h1 text-fg` is not collapsed.

## 3. Typography

Geist Variable (UI) and JetBrains Mono Variable (code, IDs, metrics) are imported once in `main.tsx` and served from the app
origin with `font-display: swap`; browsers fetch only the unicode-range subsets they need. Ligatures are disabled for monospace text,
so `->` and `!=` render literally. The phantom `Inter` declaration is removed.

## 4. Themes (dark, light, system) without flashing

| Piece | Behaviour |
| --- | --- |
| `index.html` inline script | Runs in `<head>` before CSS and the app module: reads `localStorage["devtrace.ui.theme"]`, resolves `system` through `prefers-color-scheme`, sets `data-theme` and `color-scheme` on `<html>`. Default **dark**. |
| `src/lib/theme.ts` | `useSyncExternalStore` store: persists the preference, applies it, follows OS changes in `system` mode, and syncs across tabs via the `storage` event. Ignores corrupt stored values. |
| `ThemeMenu` | Dropdown (Dark / Light / System) added to the existing header. The only shell change in this phase. |
| Consumers | Sonner and both React Flow canvases (`colorMode`) follow the resolved theme. |
| Contract test | `theme.test.ts` asserts the inline script uses the same key, values and default as the store. |

Verified in Chrome: the **first rendered frame** already has the saved theme (dark `rgb(9, 9, 11)`, light `rgb(250, 250, 250)`).

## 5. Components

All in `frontend/src/components/ui/`, marked with `data-slot`, using semantic tokens only:

| Requested | Implementation |
| --- | --- |
| Buttons | `button.tsx`: primary, secondary, outline, ghost, destructive, link × sm, md, lg, icon; `asChild`; `type="button"` default |
| Inputs | `input.tsx`: `Input`, `Textarea` (invalid state via `aria-invalid`) |
| Cards | `card.tsx`: keeps the pre-AURA `title`/`description` API (h2) and adds `CardHeader/Title/Description/Content/Footer` |
| Dialogs | `dialog.tsx`, `alert-dialog.tsx` (initial focus on Cancel; not dismissed by outside click) |
| Sheets | `sheet.tsx`: left, right, bottom |
| Tabs | `tabs.tsx`: underline (trace-line indicator) and segmented |
| Badges | `badge.tsx` (6 tones, dot, mono) and `status-badge.tsx`, the single status vocabulary for all 15 domain statuses |
| Tooltips | `tooltip.tsx`: provider in `AppLayout` (400 ms delay) |
| Tables | `table.tsx`: native semantics, sticky header, own scroll region, dense/comfortable |
| Dropdowns | `dropdown-menu.tsx`: items, radio items, labels, separators, shortcuts, destructive items |
| Skeletons | `skeleton.tsx`: decorative (`aria-hidden`) |
| Alerts | `alert.tsx`: info, success, warning, danger with icon + title (colour is never the only cue) |
| Notifications | `toaster.tsx`: Sonner themed with tokens, loaded in its own chunk, `toast` re-exported |

**No duplicates:** `components/Button.tsx`, `Card.tsx` and `Input.tsx` were deleted and all 18 importing feature files point at
`components/ui/*`. `PageState` keeps its API and is re-themed.

## 6. Re-theme of existing pages and AURA 0 fixes

- `styles.css` uses semantic tokens only: no `slate-*`/`cyan-*` utilities or hex. Every existing selector and layout is kept.
- **F-01 fixed:** status badges use `StatusBadge`; stage, confidence-pill and node-kind classes come from typed literal maps
  (`src/lib/state-classes.ts`). Verified that all 12 previously purged legacy classes and the 6 tone classes are in the production CSS.
  The class names the explorer tests query (`graph-node-unresolved`, `-external`, `-cycle`) are unchanged.
- **Global element rules neutralised (U-03, A-07):** the legacy `h1`–`h4`, `label`, `select`, `textarea` and `[role=alert|status]`
  defaults now live in `@layer base` at element specificity and exclude `[data-slot]`, so they cannot leak into the new components.
  Removing them entirely needs page markup changes (AURA 3–5).
- 23 inline palette classes in feature TSX were swapped for tokens. The out-of-view file icon moved from 2.66:1 to `fg-subtle` (AURA 0 A-02).
- Explorer renderers: hex colours are replaced by `rgb(var(--dt-graph-*))` (one-to-one), so graphs work in light mode. Their visual redesign is AURA 6.
- Brace-mark SVG favicon, `color-scheme` meta (AURA 0 U-21 partially; per-route titles are AURA 3).

## 7. Showcase and verification

**Showcase:** `/design-system` renders every primitive, variant and state with the live tokens, plus a live contrast matrix computed
from the active theme. It is lazy-loaded, needs no session, calls no API, and is included only in dev builds or with
`VITE_ENABLE_SHOWCASE=true`. Normal production builds do not contain it (verified: no showcase chunk in `dist/`).

**Browser harness:** `frontend/scripts/visual-capture.mjs` (zero dependencies). It serves a build with a fixture API, screenshots
13 routes × (desktop dark, desktop light, mobile dark), and runs browser checks against the showcase build. Reproduce with:

```bash
cd frontend
VITE_ENABLE_SHOWCASE=true npx vite build --outDir /tmp/dt-showcase --emptyOutDir
node scripts/visual-capture.mjs --dist /tmp/dt-showcase --out ../docs/ui-ux/aura2 --themes dark,light --mobile-themes dark
```

| Check | Result |
| --- | --- |
| ESLint (`npm run lint`) | **Clean**. Two existing deliberate patterns annotated with reasons (control-character regex; `revision` refetch dependency) |
| Type check (`npm run typecheck`) | **Clean** |
| Frontend tests (`vitest run`) | **77 passed** (59 existing, unchanged, all passing; 18 new: keyboard behaviour of Dialog, AlertDialog, Sheet, Tabs, DropdownMenu and Tooltip; theme persistence, system mode, cross-tab sync; the no-flash contract; reduced-motion CSS; status mapping; `cn`; Card API; showcase smoke) |
| Production build | **Pass** |
| Backend tests (PostgreSQL, untouched by AURA 2) | **277 passed**, the 2 known warnings |
| Token mirrors current | **Pass** |
| Design-system consistency (10 checks) and contrast (168 checks) | **All pass** |
| Browser: no theme flash, dark and light | **Pass** |
| Browser: live contrast, 32 text pairings per theme | **Pass, both themes** |
| Browser: keyboard Tab through 59 stops, visible focus ring on each | **Pass, both themes** |
| Browser: reduced motion (`--dt-duration-*` = 0 ms; transitions and animations ≈ 0) | **Pass** |
| Browser: console errors, warnings and exceptions (39 route loads + 5 showcase loads) | **None** |

Bundle (gzip): main JS **143.4 kB** (AURA 0: 100.1), Sonner chunk 10.1 kB (lazy), explorer chunk 94.4 kB (AURA 0: 94.5), CSS 14.1 kB.

## 8. Blockers and decisions

1. **Bundle budget exceeded (decision needed).** The main chunk is 143.4 kB gzip against the AURA 0 budget of 120 kB. The ~43 kB
   increase is the Radix interaction stack (menu, tooltip, floating-ui positioning, focus scope, dismissable layer) required by the
   header theme menu, plus tailwind-merge. AURA 3's shell needs the same stack (account menu, mobile sheet, rail tooltips), so lazy-loading
   the theme menu would only move the cost. Options: (a) raise the main-chunk budget to 150 kB gzip; (b) keep 120 kB and lazy-load
   all header and shell overlays after first paint. Recommendation: (a).
2. **UI/UX Pro Max skill unavailable.** It is not installed in this environment, so MASTER.md was applied directly. Not blocking.
3. **Branch base.** `aura/02-visual-foundation` was created from `b6b223d`, before AURA 1 merged. The AURA 1 files were restored
   from `origin/main` into the working tree, with no commits or history rewrite. Rebase onto `main` before opening the PR, so the
   diff shows only AURA 2.
4. **Not yet done by design:** global element rules removal, `window.confirm` → `AlertDialog`, inline success → toasts, the shell
   redesign. These change page markup or test-observed behaviour and belong to AURA 3–5.
