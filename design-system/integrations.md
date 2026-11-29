# Integration guidelines

How each library joins DevTrace without breaking the AURA 0 non-negotiables. Versions come from the npm registry on
2026-11-30 ([dependency report](validation/dependency-compatibility.md)). **Installed in AURA 2:** Radix (slot, dialog, alert-dialog,
tabs, tooltip, dropdown-menu), class-variance-authority, clsx, tailwind-merge 2.6, tailwindcss-animate, Sonner and the two
font packages. Everything else is added only in the phase that first uses it.
2026-11-30 ([dependency report](validation/dependency-compatibility.md)). **Nothing here is installed yet**: each
library is added only in the phase that first uses it.

## Tailwind CSS

- **Stay on 3.4.x** (installed 3.4.16). Tailwind 4.3 is current but changes `@apply`/`@layer` semantics and the browser floor.
- Load the tokens before the app stylesheet and use the preset (as implemented in AURA 2, via the mirrored copies
  `frontend/src/styles/tokens.css` and `frontend/tailwind.preset.js` that `build-tokens.mjs` keeps in sync):
  ```ts
  import preset from "./tailwind.preset.js";
- Load `design-system/tokens/tokens.css` before the app stylesheet; add the preset to `frontend/tailwind.config.ts`:
  ```ts
  import preset from "../design-system/tokens/tailwind.preset.js";
  export default { presets: [preset], content: ["./index.html", "./src/**/*.{ts,tsx}"], plugins: [animate] } satisfies Config;
  ```
  Remove the legacy `colors.accent` cyan extension, which would shadow the shadcn `accent` alias. Verified: the preset compiles with the installed Tailwind 3.4, including opacity modifiers (`bg-surface-1/80`).
- **Never build class names dynamically.** Tailwind only emits classes it finds literally (AURA 0 F-01). Use typed maps of complete class strings.
- `darkMode: ["selector", '[data-theme="dark"]']` exists for rare overrides only; colours already swap through variables.

## shadcn/ui

- Use the Tailwind v3-compatible CLI: **`npx shadcn@2.3.0`** (`shadcn` 4.x targets Tailwind v4 and React 19 patterns).
- `components.json`: `style: "new-york"`, `tailwind.cssVariables: true`, `aliases.components: "@/components"`, `aliases.ui: "@/components/ui"`, `iconLibrary: "lucide"`. Add the `@/*` path alias to `tsconfig.app.json` and `vite.config.ts`.
- shadcn colour classes (`bg-primary`, `bg-muted`, `border-input`, `ring-ring`…) resolve through the preset aliases. **Do not** paste shadcn's default `:root { --primary: … }` block; delete it if the CLI writes it.
- shadcn `accent` = hover surface. DevTrace brand = `brand-*`.
- Dependencies (add per component): `@radix-ui/react-*` 1.x (peer React ^16.8–^19, works with React 18.3), `class-variance-authority` ^0.7, `clsx` ^2.1, **`tailwind-merge` ^2.6** (v3 targets Tailwind v4), `tailwindcss-animate` ^1.0.7.
- `cn()` must register DevTrace's custom scales, or `tailwind-merge` will drop classes it misreads (for example treating `text-h1` and `text-fg` as conflicting):
  ```ts
  const twMerge = extendTailwindMerge({ extend: { classGroups: {
    "font-size": [{ text: ["display","h1","h2","h3","h4","body-lg","body","body-strong","small","caption","overline","code","code-sm","metric"] }],
    shadow: [{ shadow: ["xs","sm","md","lg","glow"] }], z: [{ z: ["base","raised","sticky","rail","header","overlay","modal","popover","toast","tooltip"] }]
  } } });
  ```
- Keep React 18 `forwardRef` component versions; reject snippets that rely on React 19 `ref`-as-prop.
- Testing: Radix overlays need jsdom shims (`hasPointerCapture`, `releasePointerCapture`, `scrollIntoView`) in `src/test/setup.ts`. Prefer native-select wrappers where tests use `fireEvent.change`.

## Lucide

- Keep `lucide-react` 0.468 (installed). 1.x is a new major with renamed icons; upgrade separately, not during redesign PRs.
- Sizes: 16 (inline, buttons), 14 (dense rows), 20 (nav), 24 (empty states). Stroke width 1.75 (2 at 14 px). Colour inherits `currentColor`.
- Decorative icons `aria-hidden`; icon-only buttons have `aria-label` + Tooltip.
- Icon vocabulary is fixed per concept (one icon per meaning); see [graphs.md](patterns/graphs.md#node-card).

## Motion

- `motion` ^14 (`motion/react`; peer React ^18 || ^19). **One** animation package: never add `framer-motion` alongside it. Port copied snippets' imports to `motion/react`.
- Use `LazyMotion` + `domAnimation` with the `m` component to keep the main chunk small. Wrap the app in `<MotionConfig reducedMotion="user">`.
- Durations and easings come from [motion.md](standards/motion.md). Do not wrap React Flow nodes in motion components.

## React Flow (`@xyflow/react`)

- **Keep 12.12.x** (installed). 13.0 is a new major. Upgrading is out of AURA scope unless a blocking bug appears.
- Theme through CSS variables in a scoped stylesheet:
  ```css
  .react-flow { --xy-background-color: rgb(var(--dt-bg-canvas)); --xy-node-border-radius: var(--dt-radius-md);
    --xy-minimap-background-color: rgb(var(--dt-bg-surface-1)); --xy-controls-button-background-color: rgb(var(--dt-bg-surface-2));
    --xy-controls-button-border-color: rgb(var(--dt-border-strong)); --xy-edge-stroke: rgb(var(--dt-graph-edge)); }
  ```
- `colorMode` = resolved theme. Keep `onlyRenderVisibleElements` above 150 nodes, memoised node and edge types, and layout keyed by topology.
- Both views use `GraphNodeCard` / `RelationshipEdge` ([graphs.md](patterns/graphs.md)). Hide attribution in both.
- Pass `duration: 0` to viewport animations under reduced motion.

## Recharts

- `recharts` ^3.11 (peer React ^16.8–^19). **Also install `react-is@^18`** to match React 18.3 (a Recharts peer).
- Import only inside the explorer's lazy chunk. Colours come from `var(--dt-chart-1)` … `var(--dt-chart-6)` (SVG presentation attributes accept `var()` in all supported browsers; shadcn Chart uses the same technique).
- Follow [analytics.md](patterns/analytics.md): bars only, a table equivalent, text summary, no animation under reduced motion.

## Shiki

- `shiki` ^4 (ESM, Node ≥ 20, met by CI Node 20 and local 24). Use the fine-grained core: `createHighlighterCore` + `createJavaScriptRegexEngine` (no WASM) + languages `typescript`, `tsx`, `javascript`, `jsx`, `json` + two custom themes generated from tokens (`devtrace-dark`, `devtrace-light`).
- Lazy-load on first inspector use. Cache the highlighter singleton.
- **Security (required review before merge):** input is repository-controlled. Pipeline: `safeText(value)` → `codeToHast` → render HAST via `hast-util-to-jsx-runtime` (no `dangerouslySetInnerHTML`). Add tests proving `<script>`, `</pre>` and bidi override payloads render inert.
- Fallback: plain `code` block when highlighting fails or the input exceeds 2,000 characters (the existing evidence limit).

## Sonner

- `sonner` ^2.0 (peer React ^18 || ^19). One `<Toaster position="bottom-right" theme={resolvedTheme} richColors={false} closeButton />` in the shell, `z-toast`.
- Style via `toastOptions.classNames` with token classes (`bg-surface-2 border-border-strong text-fg shadow-md`).
- Use for transient success and info only. Errors stay inline ([interaction.md](standards/interaction.md#feedback)). Toast text from repository data passes through `safeText`.
- Remove the global `[role=status]` styling first (AURA 0 A-07), otherwise Sonner's live region inherits cyan text.

## React Resizable Panels

- `react-resizable-panels` current major is **4.27** (peer React ^18 || ^19). shadcn's Tailwind v3-era `resizable` wrapper targets the older `PanelGroup` / `PanelResizeHandle` API. Write DevTrace's own thin wrapper against the version installed in the explorer phase, after checking its exports. Pinning `^3` is acceptable if the v4 API differs from what the wrapper needs.
- Storage keys `devtrace.ui.explorer.*` only. Never touch `devtrace.session-change`.
- Behaviour in [workspaces.md](patterns/workspaces.md).

## Command palette (cmdk)

- `cmdk` ^1.1 (peer React ^18 || ^19) via shadcn `command`. Scope in [command-palette.md](patterns/command-palette.md).

## Fonts

- `@fontsource-variable/geist` ^5.3 and `@fontsource-variable/jetbrains-mono` ^5.3. Do **not** use the `geist` package (peer `next >= 13.2`).

## Magic UI and Aceternity UI

These are copy-in snippets, not dependencies. Admission criteria for every snippet:

1. Runs on Tailwind 3.4 (port v4-only utilities such as `shadow-xs`, `outline-hidden` and `@theme` usage).
2. Imports from `motion/react`; no `next/*`, no `"use client"`.
3. Static or single-cycle under `prefers-reduced-motion`; no continuous canvas or WebGL.
4. Uses tokens only (aurora gradient allowed); passes contrast for any text over it.
5. Adds < 3 kB gzip and appears on **brand surfaces only**: auth brand panel, empty-state art, the 404 / error state.

Candidates for AURA 4 / 8 evaluation: Aceternity *Aurora Background* (auth panel, static fallback), Magic UI *Dot Pattern*
(empty states, static SVG), Magic UI *Border Beam* (brace mark on the auth panel, one cycle). Rejected for app screens:
particles, meteors, spotlight cursors, 3D cards and number tickers (they misrepresent metric values while animating).

## UI/UX Pro Max

A Claude Code design-intelligence skill, **not installed in this environment** during AURA 1. Its method was applied manually
and its output layout (`design-system/MASTER.md` + `design-system/pages/*`) was adopted. If it is installed later, use it to
review page work against this system; this system's tokens and rules take precedence.
