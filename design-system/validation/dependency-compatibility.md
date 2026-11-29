# Dependency compatibility

Checked against the public npm registry on **2026-11-30** (`npm view <pkg> version peerDependencies`), against DevTrace's
installed stack: **React 18.3.1, react-dom 18.3.1, Tailwind CSS 3.4.16, Vite 5.4, TypeScript 5.7, Node 24.19 (local) / 20 (CI)**.
Nothing was installed.

| Package | Latest | Peer / engine requirement | Compatible with DevTrace? | Pin for AURA | Phase |
| --- | --- | --- | --- | --- | --- |
| `tailwindcss` | 4.3.5 | n/a | Installed 3.4.16. **v4 not adopted** | stay `^3.4` | n/a |
| `shadcn` (CLI) | 4.23.1 | n/a | Latest targets Tailwind v4 / React 19 patterns | **`shadcn@2.3.0`** (Tailwind v3 registry) | 2 |
| `@radix-ui/react-*` (slot 1.5.0, dialog 1.3.1, tabs 1.2.1) | 1.x | react `^16.8 ‖ ^17 ‖ ^18 ‖ ^19` | ✅ | `^1` | 2 |
| `class-variance-authority` | 0.7.1 | none | ✅ | `^0.7.1` | 2 |
| `clsx` | 2.1.1 | none | ✅ | `^2.1.1` | 2 |
| `tailwind-merge` | 3.7.1 | v3 line targets Tailwind v4 | ❌ v3 · ✅ **2.6.2** | **`^2.6`** + custom class groups ([integrations.md](../integrations.md#shadcnui)) | 2 |
| `tailwindcss-animate` | 1.0.7 | tailwindcss `>=3.0.0` | ✅ | `^1.0.7` | 2 |
| `tw-animate-css` | 1.4.0 | Tailwind v4 CSS-first | ❌ not needed on v3 | do not install | n/a |
| `@fontsource-variable/geist` | 5.3.0 | none | ✅ | `^5.3` | 2 |
| `@fontsource-variable/jetbrains-mono` | 5.3.0 | none | ✅ | `^5.3` | 2 |
| `geist` | 1.9.2 | `next >= 13.2.0` | ❌ Next.js only | do not install | n/a |
| `lucide-react` | 1.84.0 | react `^16.5.1 … ^19` | Installed 0.468 ✅; 1.x is a new major (icon renames) | keep `^0.468` | n/a |
| `sonner` | 2.0.8 | react / react-dom `^18 ‖ ^19` | ✅ | `^2.0` | 4 |
| `cmdk` | 1.1.1 | react / react-dom `^18 ‖ ^19` | ✅ | `^1.1` | 3 |
| `motion` | 14.14.0 | react / react-dom `^18 ‖ ^19` | ✅ | `^14` | 3+ (micro), 8 (polish) |
| `framer-motion` | 14.14.0 | same | ✅ but **duplicate** of `motion` | do not install | n/a |
| `@xyflow/react` | 13.0.3 | react `>=18` | Installed 12.12.1 ✅; 13 is a new major | keep `^12.12` | n/a |
| `react-resizable-panels` | 4.27.0 | react / react-dom `^18 ‖ ^19`, @types/react `^18.2.6 ‖ ^19` | ✅ peers; **v4 API differs** from shadcn's v3-era wrapper | own wrapper; pin `^4` (or `^3.0.6`) after an API check | 6 |
| `recharts` | 3.11.3 | react `^16.8 … ^19`, **react-is** `^16.8 … ^19` | ✅, needs `react-is@^18` | `^3.11` + `react-is@^18` | 7 |
| `shiki` | 4.6.0 | engines node `>=20` | ✅ (CI 20, local 24) | `^4` fine-grained core + JS engine | 6 |
| `hast-util-to-jsx-runtime` | n/a (not queried) | n/a | Needed for safe HAST → React rendering of Shiki output | verify at install | 6 |

## Findings

1. **No blocking incompatibility** with React 18.3 for any planned library. Every React peer range includes 18.
2. **Three version traps** need explicit pins: `shadcn@2.3.0` (not latest), `tailwind-merge@^2.6` (not 3.x), and Recharts' `react-is@^18` peer.
3. **Do not upgrade** `@xyflow/react` (13) or `lucide-react` (1.x) during AURA. Both are new majors with no design benefit that justifies the regression risk.
4. **Exclusions:** `geist` (Next-only), `tw-animate-css` (Tailwind v4), `framer-motion` (duplicate of `motion`).
5. **Open check:** the `react-resizable-panels` v4 API must be verified against the wrapper when the explorer workspace is built (AURA 6). Not a blocker for AURA 2.

## Bundle impact plan (gzip, estimates to verify at install)

| Addition | Where | Budget note |
| --- | --- | --- |
| Radix primitives + cva + clsx + tailwind-merge | main | ~15–25 kB across the components used |
| cmdk | main (palette is global) | ~5 kB |
| sonner | main | ~5 kB |
| Fonts | CSS assets (not JS) | Geist Latin variable woff2 preloaded |
| motion (`LazyMotion` + `domAnimation`) | main | ~15–20 kB |
| react-resizable-panels | explorer chunk | ~5–8 kB |
| recharts + react-is | explorer chunk | ~90–100 kB, the largest addition |
| shiki core + JS engine + 5 grammars + 2 themes | separate lazy chunk on first inspector use | ~60–90 kB |

Budgets (AURA 0 roadmap §5): main ≤ 120 kB gzip (from 100.1), explorer ≤ 180 kB gzip excluding the separately lazy Shiki chunk (from 94.5).
