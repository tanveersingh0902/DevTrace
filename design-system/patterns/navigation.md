# Navigation

Navigation exposes only routes that exist today (AURA 0 §3.2). It adds no new destinations.

## App shell

```
┌──────────────┬────────────────────────────────────────────────────────────────┐
│ { } DevTrace │  Projects / Atlas platform / Repositories / atlas-web   ⌘K  ◐  SR ▾ │  header 56
├──────────────┼────────────────────────────────────────────────────────────────┤
│ ▣ Projects   │                                                                │
│              │                                                                │
│ ATLAS PLATF… │                       <main>                                   │
│ ▸ Switch     │                                                                │
│ ┃ Overview   │                                                                │
│   Repositor… │                                                                │
│   Members    │                                                                │
│   Settings   │   (Settings only for OWNER / ADMIN)                            │
│              │                                                                │
│              │                                                                │
│ ⟨⟨ Collapse  │                                                                │
└──────────────┴────────────────────────────────────────────────────────────────┘
 rail 240 (56 collapsed)        ┃ = 2 px trace line on the current item
```

| Region | Content | Notes |
| --- | --- | --- |
| **Rail** (`nav`, "Primary") | Brand mark; **Projects** (→ `/dashboard`); when inside a project: overline with the project name, project switcher, then Overview · Repositories · Members · Settings | Settings hidden unless OWNER/ADMIN (same rule as today). Current item: `surface-3` + trace line + `aria-current="page"` |
| **Header** | Breadcrumbs, command palette trigger (`⌘K` hint), theme toggle, account menu | Sticky, `z-header`, `bg-canvas/80` + backdrop blur 8 px (solid canvas under reduced transparency) |
| **Account menu** (DropdownMenu, labelled "Account") | Display name + email, account ID with copy (needed to be added to projects), Theme (Dark / Light / System), Sign out | Keeps the existing **"Sign out"** button name. The GitHub source link moves here as "Source code" |

## Breadcrumbs

Derived from the route and loaded entity names (passed through `safeText`); the last crumb is the current page and not a link.

| Route | Crumbs |
| --- | --- |
| `/dashboard` | Projects |
| `/projects/:id` | Projects / {project} |
| `/projects/:id/members` | Projects / {project} / Members |
| `/projects/:id/settings` | Projects / {project} / Settings |
| `/projects/:id/repositories` | Projects / {project} / Repositories |
| `/projects/:id/repositories/:rid` | Projects / {project} / Repositories / {repository} |
| `…/runs/:runId` | Projects / {project} / Repositories / {repository} / Run {shortId} |

This replaces the page-level crumbs ("Workspace / Dashboard", "Project details") and the second stacked crumb (AURA 0 U-06).
While a name is loading, show a 64 px skeleton rather than a generic word. Middle crumbs collapse into "…" (a menu) under `md`.

## Project switcher

A popover in the rail listing the first page of `GET /projects` (12, existing endpoint), with a client-side filter over the
loaded items, role badges, and "All projects" (→ `/dashboard`). It makes no new API calls beyond the existing list.

## Responsive

| Width | Rail | Header |
| --- | --- | --- |
| < md | Hidden; opened from a menu button as a left Sheet (focus-trapped) | Menu button, brand mark, current page title, ⌘K icon, account |
| md | Collapsed to 56 px icons with tooltips | Full breadcrumbs (middle collapsed) |
| ≥ lg | Expanded 240 px; `Ctrl/⌘ B` collapses; preference in `devtrace.ui.rail` | Full |
| Explorer routes | Collapsed by default at all widths to give the canvas space | Same |

This fixes the mobile header wrap (U-05) and the explorer header misalignment (U-04): header and main share the same
full-width shell, and reading pages centre their own content column.

## Signed-out shell

`/login` and `/register` use a minimal header (brand mark, theme toggle) with no rail; see [pages/auth.md](../pages/auth.md).
