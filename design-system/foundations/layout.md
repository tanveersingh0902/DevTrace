# Layout, spacing, shape and depth

## Spacing

A 4 px base grid using Tailwind's default spacing scale (`1` = 4 px), which the current code already uses. Semantic usage:

| Context | Value | Tailwind |
| --- | --- | --- |
| Icon ↔ label gap | 6–8 px | `gap-1.5`, `gap-2` |
| Control internal padding | 8 × 12 px (md), 6 × 10 px (sm) | `py-2 px-3`, `py-1.5 px-2.5` |
| Stack inside a card | 12–16 px | `space-y-3`, `space-y-4` |
| Card / panel padding | 16 px (workspace panels), 20 px (cards), 24 px (dialogs) | `p-4`, `p-5`, `p-6` |
| Between cards / sections | 16 px (workspace), 24 px (reading pages) | `gap-4`, `gap-6` |
| Page gutter | 16 px (< md), 24 px (md+), 32 px (xl+ reading pages) | `px-4 md:px-6 xl:px-8` |
| Page header → content | 24 px | `mb-6` |

## Breakpoints and page frames

Tailwind defaults (unchanged so existing `lg:`/`xl:` classes keep their meaning):

| Name | Min width | Shell behaviour | Explorer behaviour |
| --- | --- | --- | --- |
| base | 0 | Header with menu button; rail as a drawer | Canvas first; controls and inspector as bottom sheets |
| `sm` | 640 | Same as base | Same as base |
| `md` | 768 | Rail collapsed to icons (56 px) | Canvas + inspector sheet; controls in a drawer |
| `lg` | 1024 | Rail expanded (240 px), collapsible | Resizable 2 panes (controls drawer, canvas, inspector) |
| `xl` | 1280 | Same as `lg` | Resizable 3 panes |
| `2xl` | 1536 | Content max-width 1200 centred for reading pages | 3 panes with wider defaults |

Two page archetypes:

- **Reading pages** (dashboard, project, repositories, settings): content column `max-w-content` (1200 px), forms `max-w-form` (560 px).
- **Workspace pages** (explorer): full-bleed under the header, panes sized by `react-resizable-panels` ([workspaces.md](../patterns/workspaces.md)).

Layout grid for design files: 12 columns, 24 px gutters, 24 px margins at desktop; 4 columns, 16 px gutters and margins on mobile.

## Radius

| Token | Px | Use |
| --- | --- | --- |
| `--dt-radius-sm` | 6 | Badges, checkboxes, inputs (sm), tooltips, kbd |
| `--dt-radius-md` | 8 | Buttons, inputs, selects, graph nodes, menu items |
| `--dt-radius-lg` | 12 | Cards, panels, popovers, command palette, graph frame |
| `--dt-radius-xl` | 16 | Dialogs, sheets, auth panel |
| `--dt-radius-full` | 9999 | Avatars, status dots, pills |

Nested radius rule: inner radius = outer radius − padding (minimum `sm`).

Note: the preset overrides Tailwind's `rounded-sm/md/lg/xl` values. AURA 2 re-theming will visibly change existing rounded corners, which is intended.

## Borders

1 px everywhere. `border-border` (subtle) for cards and dividers, `border-border-strong` for structural splits and resize
handles, `border-input` for form controls. A 2 px stroke is reserved for focus rings, the trace line and selected graph elements.

## Elevation

Depth is mostly surface + border. Shadows support overlays only.

| Level | Surface | Border | Shadow | Examples |
| --- | --- | --- | --- | --- |
| 0 | canvas | none | none | Page, graph canvas |
| 1 | surface-1 | subtle | `xs` (dark: inner highlight) | Cards, panels, rail, graph nodes |
| 2 | surface-2 | strong | `md` | Popover, dropdown, select menu, tooltip, toast, command palette |
| 3 | surface-2 | strong | `lg` + `overlay` scrim | Dialog, alert dialog, sheet, drawer |
| Focus / selection | n/a | n/a | `glow` (ring + soft halo) | Selected graph node, focused command item |

## Z-index

| Token | Value | Layer |
| --- | --- | --- |
| `--dt-z-base` / `raised` | 0 / 1 | Content, selected graph edges |
| `--dt-z-sticky` | 10 | Sticky table headers, page sub-headers |
| `--dt-z-rail` | 20 | Navigation rail |
| `--dt-z-header` | 30 | App header |
| `--dt-z-overlay` | 40 | Scrims, mobile drawers |
| `--dt-z-modal` | 50 | Dialogs, sheets, **fullscreen graph** (matches the current `z-50`) |
| `--dt-z-popover` | 60 | Menus, popovers, select lists, command palette |
| `--dt-z-toast` | 70 | Sonner |
| `--dt-z-tooltip` | 80 | Tooltips |
