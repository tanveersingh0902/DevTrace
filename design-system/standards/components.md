# Component standards

Primitives come from shadcn/ui (copied into `frontend/src/components/ui/`, Tailwind v3 registry) and are restyled with
DevTrace tokens. DevTrace compositions live in `frontend/src/components/patterns/`. Existing components keep their
public props so features migrate without logic changes.

## Universal state model

Every interactive component defines all of these states:

| State | Treatment |
| --- | --- |
| Rest | As specified per component |
| Hover | One step up in surface (`surface-2` → `surface-3`) or `*-hover` token. Pointer devices only (`@media (hover: hover)`) |
| Active / pressed | Same as hover plus a 1 px inset translation for buttons (none under reduced motion) |
| Focus-visible | 2 px `--dt-focus-ring` outline, 2 px offset. Never removed, never replaced by colour alone |
| Selected / current | `surface-3` + `brand-fg` label + 2 px trace line on the leading or bottom edge; `aria-current` / `aria-selected` |
| Disabled | `fg-disabled` text, no hover, `cursor-not-allowed`; keep in tab order only if a tooltip explains why |
| Loading / busy | Label kept, spinner leading, `aria-busy="true"`, width locked (no layout shift) |
| Invalid | `danger-fg` border + message below with `aria-describedby`; icon + text, not colour alone |

## Inventory

| Component | Source | Variants / sizes | Replaces (current code) | Notes |
| --- | --- | --- | --- | --- |
| **Button** | shadcn `button` + cva | `primary` (brand-solid), `secondary` (surface-2 + border-strong), `outline`, `ghost`, `destructive` (danger-solid), `link`; sizes `sm 32`, `md 36`, `lg 40`, `icon 36` | `components/Button.tsx` (primary, secondary, ghost) | Keep the `type="button"` default and the `variant` prop names. Exactly one `primary` per region |
| **IconButton** | Button `size="icon"` | ghost, secondary | `.graph-tool`, `.eye` | `aria-label` required; tooltip mirrors it |
| **Input / Textarea** | shadcn | sm, md | `components/Input.tsx`, raw `textarea` | `surface-2` fill, `border-input`, focus ring. Placeholder `fg-subtle` (never used as a label) |
| **Select (native)** | DevTrace `NativeSelect` | sm, md | raw `<select>` | **Default.** Styled native select keeps `fireEvent.change` tests and browser scripts working |
| **Select (Radix)** | shadcn `select` | md | none | Only for new controls not driven by existing tests |
| **Checkbox / Radio** | shadcn `checkbox`, `radio-group` | n/a | raw inputs in filters, source choice | Label click target ≥ 24 px tall |
| **Label / Field** | shadcn `label` + DevTrace `Field` | n/a | global `label { grid }` rule | `Field` = label + control + helper + error; owns the ids for `aria-describedby` |
| **Card** | shadcn `card` | default, `interactive` (link card), `inset` | `components/Card.tsx` | Keep `title` / `description` props; add `as` heading level (default `h3` style, outline-correct element) |
| **Badge** | shadcn `badge` | neutral, brand, success, warning, danger, highlight; `mono` modifier | `.badge`, `.pill`, `.status-*` | Typed variant map only |
| **StatusBadge** | pattern | from the status vocabulary ([color.md](../foundations/color.md#status-vocabulary-one-mapping-for-all-domains)) | 5 concatenated call sites | Includes a dot. Active statuses pulse (static under reduced motion) |
| **RoleBadge** | pattern | Owner, Admin, Member, Viewer | `.badge` with raw role | `brand-soft` for Owner/Admin, neutral otherwise |
| **Stepper** | pattern | horizontal (≥ md), vertical (< md) | `JobMonitor` stages, `StageList` | `aria-current="step"`; done = success check, current = highlight ring, pending = border |
| **Tabs** | shadcn `tabs` (Radix) | underline (page), segmented (view switch) | `.tabs` NavLinks, inspector tablist | Route tabs stay `NavLink`s (navigation semantics); in-page tabs use Radix (fixes A-01) |
| **SegmentedControl** | Radix `toggle-group` (single) | sm, md | Dependencies / Execution flow buttons | `aria-pressed` semantics preserved |
| **Tooltip** | shadcn `tooltip` | n/a | `title` attributes | 400 ms delay, instant when moving between tooltips; never the only source of essential info |
| **DropdownMenu** | shadcn `dropdown-menu` | n/a | `<details>` account menu | Keyboard and typeahead from Radix |
| **Dialog / AlertDialog** | shadcn | n/a | `window.confirm` (7 sites) | Via `confirm()` service: `Promise<boolean>`, initial focus on Cancel, destructive confirm uses `destructive` |
| **Sheet / Drawer** | shadcn `sheet` | left (nav), right (inspector), bottom (mobile explorer) | none | Focus trap, Esc closes, restores focus |
| **Command** | shadcn `command` (cmdk) | dialog | none | See [command-palette.md](../patterns/command-palette.md) |
| **Toast** | Sonner | success, info, error-with-retry | inline success `role=status` | See [interaction.md](interaction.md#feedback) |
| **Skeleton** | shadcn `skeleton` | text, row, card, tile | `LoadingState` inside regions | Shimmer off under reduced motion |
| **PageState** | pattern | Loading, Empty, Error | `components/PageState.tsx` + dashboard `.empty-panel` | Keep the API (`title`, `description`, `action`, `onRetry` → "Try again") |
| **PageHeader** | pattern | reading, workspace | `.section-head`, ad-hoc headers | Breadcrumb slot, `h1`, meta row (badges, IDs), actions slot |
| **DescriptionList** | pattern | 1-col, 2-col | `.metadata`, `.snapshot-meta`, `Inspector.Field` | `dt` subtle caption, `dd` body |
| **StatTile** | pattern | default, compact | `MetricsPanel.Stat` | `text-metric` mono tabular value, caption label, optional delta-free context line |
| **DataTable** | pattern on native `table` | dense (32 px rows), comfortable (40 px) | metric table, history lists | Sticky header, `scope`, caption (visually hidden allowed) |
| **CursorPager** | pattern | n/a | 6 ad-hoc pagers | Consistent labels "Previous" / "Next", plus a context label. Existing test labels are kept via a `labels` prop |
| **CopyButton / IdChip** | pattern | n/a | `.uuid` text | Mono `code-sm`, middle truncation, copies the full value, announces "Copied" |
| **KindStripe / EntityRow** | pattern | file, module, symbol, external, unresolved | `.result-row`, `.tree-row`, `.relation-row` | Same kind colour + icon as graph nodes |
| **Kbd** | pattern | n/a | none | `code-sm`, surface-2, border-strong, `radius-sm` |
| **ResizablePanels** | wrapper over `react-resizable-panels` | n/a | `.explorer-grid` | See [workspaces.md](../patterns/workspaces.md) |

## Anatomy specs (key components)

**Button (md)**: height 36, padding-x 14, gap 8, `radius-md`, `text-body-strong`, icon 16. Primary: `bg-brand-solid`, `text-fg-on-solid`, hover `bg-brand-solid-hover`. Secondary: `bg-surface-2`, `border-border-strong`, `text-fg`, hover `bg-surface-3`. Destructive: `bg-destructive`, hover `danger-solid-hover`.

**Input (md)**: height 36, padding-x 12, `radius-md`, `bg-surface-2`, `border-input`, `text-body`; focus: `ring-2 ring-ring ring-offset-2 ring-offset-canvas`; invalid: `border-danger`.

**Card**: `bg-surface-1`, `border-border`, `radius-lg`, padding 20, shadow `xs`; header = `h3` style title + `small` muted description; interactive cards raise border to `border-strong` on hover and focus the whole card link.

**Graph node card**: see [graphs.md](../patterns/graphs.md#node-card).

## Migration map (AURA 2)

| Current | Becomes | Behaviour change |
| --- | --- | --- |
| `Button` variants primary/secondary/ghost | Same names on the new Button | None |
| `Card` `title`/`description` | Same props | Heading element becomes configurable |
| `Input` (forwardRef) | shadcn Input (forwardRef kept for React 18) | None |
| `LoadingState`/`EmptyState`/`ErrorState` | Same exports | Visual only |
| `cn()` | `clsx` + `tailwind-merge` v2 with DevTrace class groups | None for current call sites |
| `.status-*`, `.stage-*`, `.pill-*`, `.graph-node-{kind}` | Typed maps in StatusBadge, Stepper, Badge, GraphNodeCard | Fixes purged colours (AURA 0 F-01) |
| Global `h1`–`h4`, `label`, `button`, `select`, `[role=alert|status]` rules | Component classes | Removes leakage into third-party components |
