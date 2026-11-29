# Typography

## Families

| Token | Family | Use | Loading |
| --- | --- | --- | --- |
| `--dt-font-sans` | **Geist** (variable, 100–900; use 400, 500, 600) | All UI text | `@fontsource-variable/geist`, imported once in `main.tsx`. Preload the Latin woff2. `font-display: swap`. |
| `--dt-font-mono` | **JetBrains Mono** (variable, 100–800; use 400, 500) | Code, evidence, file paths, IDs, hashes, metrics, overlines | `@fontsource-variable/jetbrains-mono`; not preloaded (first used below the fold or in the lazy explorer chunk) |

Both are self-hosted from the app origin. No Google Fonts or CDN. The fallback stacks (`ui-sans-serif, system-ui`, `ui-monospace, Consolas`)
have similar metrics; set `size-adjust` overrides only if measured layout shift exceeds 0.02 CLS.

## Scale

All sizes in px (rem in CSS at a 16 px root). The minimum rendered text is **12 px**. The current 10–11 px graph meta
text (AURA 0 A-02) is retired.

| Name (`text-*`) | Size / line | Weight | Tracking | Family | Use |
| --- | --- | --- | --- | --- | --- |
| `display` | 36 / 40 | 600 | −0.02em | sans | Auth brand panel headline only |
| `h1` | 30 / 36 | 600 | −0.02em | sans | One per page: project name, "Projects", "Architecture explorer" |
| `h2` | 24 / 32 | 600 | −0.015em | sans | Section titles in reading pages, repository name |
| `h3` | 20 / 28 | 600 | −0.01em | sans | Card titles in reading pages, dialog titles |
| `h4` | 16 / 24 | 600 | 0 | sans | Panel titles in workspaces, inspector titles |
| `body-lg` | 16 / 24 | 400 | 0 | sans | Auth and empty-state copy |
| `body` | 14 / 20 | 400 | 0 | sans | **Default** UI text, tables, forms |
| `body-strong` | 14 / 20 | 500 | 0 | sans | Labels, emphasised values, buttons |
| `small` | 13 / 18 | 400 | 0 | sans | Descriptions, helper text, secondary rows |
| `caption` | 12 / 16 | 500 | 0.01em | sans | Badges, timestamps, legends, axis labels |
| `overline` | 12 / 16 | 500 | 0.06em, uppercase | mono | Eyebrows ("FILE", "RELATIONSHIP"), section kickers |
| `code` | 13 / 20 | 400 | 0 | mono | Evidence blocks, paths, qualified names |
| `code-sm` | 12 / 16 | 400 | 0 | mono | IDs, hashes, line numbers, short commits |
| `metric` | 24 / 32 | 500 | −0.01em | mono | Stat tile values |

Heading **level** (`h1`–`h4` element) follows document outline; **style** (`text-h*`) follows visual role. Never pick a
heading element for its size. The global element styles in `styles.css` are removed in AURA 2 (AURA 0 U-03).

## Rules

- Numbers that are compared (counts, metrics, sizes, durations) use `font-variant-numeric: tabular-nums`.
- Mono text that shows identifiers sets `font-variant-ligatures: none`, so `->`, `!=`, `===` and `//` render literally.
- Paths truncate in the **middle** (`src/…/explorer/Workspace.tsx`), with the full path in a tooltip and on copy.
  Labels truncate at the end. Never truncate IDs without a copy affordance.
- Sentence case everywhere ("Import history", not "Import History"). Roles and statuses are humanised ("Owner", "Succeeded").
- Line length for prose: 60–80 characters (`max-w-prose`), used on auth, empty states, descriptions.
- Text colours: `text-fg` for primary, `text-fg-muted` for secondary, `text-fg-subtle` for metadata. Three tiers maximum in one component.
