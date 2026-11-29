# Page: Dashboard (Projects)

| | |
| --- | --- |
| Route | `/dashboard` (also the fallback for unknown routes) |
| Component | `features/dashboard/DashboardPage.tsx` + `features/projects/ProjectForm.tsx` |
| Data | `GET /projects?limit=12&cursor=` (cursor pagination), `POST /projects` |
| Baseline | `desktop-03-dashboard.png`, `desktop-04-dashboard-empty.png`, mobile equivalents |

## Wireframes

```
Desktop 1440 × 900 — reading page inside the app shell
┌ rail ┬ Projects                                              ⌘K  ◐  SR ▾ ┐
│      │                                                                     │
│      │  PROJECTS · 4                                        [+ New project] │  PageHeader
│      │  Projects                                                       h1  │
│      │  Manage your projects and team access.                              │
│      │ ─────────────────────────────────────────────────────────────────── │
│      │  ┌───────────────────┐ ┌───────────────────┐ ┌───────────────────┐   │
│      │  │ ◩ Atlas platform  │ │ ◩ Billing service │ │ ◩ Mobile client   │   │  ProjectCard ×n
│      │  │ Core web platform │ │ Invoices, payment │ │ No description    │   │  3 col ≥ lg
│      │  │ and shared UI…    │ │ intents and …     │ │                   │   │  2 col ≥ sm
│      │  │ Owner    Updated 2d│ │ Admin  Updated 2d │ │ Member Updated 2d │   │  1 col base
│      │  └───────────────────┘ └───────────────────┘ └───────────────────┘   │
│      │                                       [Previous page] [Next page]    │  CursorPager
└──────┴─────────────────────────────────────────────────────────────────────┘

New project (inline, replaces the old Card-in-page): a Card above the grid with the ProjectForm (max-w-form).
Empty: EmptyState centred in the grid area: icon FolderOpen, "No projects yet", copy, [+ New project].
```

Project card anatomy: `Card interactive`, padding 20, gap 12. Top row: project icon (20, `brand-fg`) + name (`text-h4`,
2-line clamp). Description (`small`, `fg-muted`, 2-line clamp, "No description" in `fg-subtle` when null). Footer: `RoleBadge` + relative
"Updated {time}" (absolute in tooltip). The whole card is one link; the hover border moves to `border-strong`.

## Figma frame spec

| Frame | Size | Notes |
| --- | --- | --- |
| `Dashboard / Populated / Desktop` | 1440 × 900 | Rail expanded; content `max-w-content` centred |
| `Dashboard / Empty / Desktop` | 1440 × 900 | |
| `Dashboard / Creating / Desktop` | 1440 × 900 | Form card open |
| `Dashboard / Loading / Desktop` | 1440 × 900 | 6 card skeletons |
| `Dashboard / Populated / Mobile` | 390 × 844 | Rail as menu button; single column |

| Layer | Auto layout | Tokens |
| --- | --- | --- |
| `PageHeader` | horizontal, space-between, wrap; gap 16; padding-bottom 24; bottom border | `border/subtle`; overline `type/overline` `fg/subtle`; title `type/h1`; description `type/body` `fg/muted` |
| `ProjectGrid` | grid 3 / 2 / 1 columns, gap 16 | |
| `ProjectCard` | vertical, gap 12, padding 20, min-height 168 | `bg/surface-1`, `border/subtle` → hover `border/strong`, `radius/lg`, `shadow/xs` |
| `RoleBadge` | horizontal, gap 4, padding 2×8 | Owner/Admin `brand/soft` + `brand/fg`; Member/Viewer `bg/surface-3` + `fg/muted` |
| `CursorPager` | horizontal, gap 8, end-aligned | Button secondary sm |

## States

Loading (first) → 6 skeleton cards. Error → `ErrorState` "Could not load projects" + "Try again". Empty → `EmptyState`.
Create success → navigate to the project (existing) + toast "Project created." (inline status retained until the tests mount the Toaster).
Create failure → inline alert inside the form card.

## Responsive

≥ lg 3 columns · ≥ sm 2 columns · base 1 column; the header action wraps below the title on mobile and becomes full width.

## Preserved contract

```contract
Projects
Manage your projects and team access.
New project
No projects yet
Create your first project or ask a project owner to add you.
Loading projects
Could not load projects
Previous page
Next page
Project name
Create project
Cancel
```
