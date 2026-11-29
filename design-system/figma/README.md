# Figma handoff

The repository is the source of truth; Figma mirrors it. No Figma file exists yet (the Figma connector was not authorised in this
environment). Everything below is ready to build one without guesswork.

## 1. Import tokens

`tokens/tokens.json` is W3C DTCG format (`$type` / `$value`, `{reference}` aliases).

- **Tokens Studio for Figma:** load `tokens.json` (single-file sync, or GitHub sync pointed at `design-system/tokens/tokens.json`).
  Create sets `primitive`, `theme/dark`, `theme/light` and `core`, and themes **Dark** = primitive + theme/dark + core and **Light** = primitive + theme/light + core.
  Export to Figma Variables.
- **Native Figma Variables** (manual or plugin), collections:

| Collection | Modes | Contents | Scoping |
| --- | --- | --- | --- |
| `Primitives` | n/a | `gray/*`, `violet/*`, `indigo/*`, `cyan/*`, `emerald/*`, `amber/*`, `red/*`, `rose/*` | Hidden from publishing |
| `Semantic` | **Dark**, **Light** | `bg/*`, `border/*`, `fg/*`, `brand/*`, `highlight/*`, `success/*`, `warning/*`, `danger/*`, `focus/ring`, `graph/*`, `chart/*` (aliases into Primitives) | Fill / stroke / text as appropriate |
| `Core` | n/a | `radius/*`, `space/*`, `layout/*` (number variables) | Corner radius, gap, padding, width |

Variable names mirror token paths (`bg/surface-1` ↔ `--dt-bg-surface-1` ↔ `bg-surface-1`). Never rename in Figma only.

- **Text styles:** one per `core.type.*` entry, named `Type/{name}` (for example `Type/h1`, `Type/code-sm`). Fonts: Geist (variable) and JetBrains Mono (variable).
- **Effect styles:** `Elevation/xs, sm, md, lg, glow`, in Dark and Light variants (dark values come from `theme.dark.shadow`).

## 2. Library structure

```
DevTrace — Obsidian Aurora (library file)
├─ 00 Cover & changelog
├─ 01 Foundations      colour swatches (both modes) · type specimen · spacing · radius · elevation · grid · iconography (Lucide set in use)
├─ 02 Primitives       Button · IconButton · Input · Textarea · NativeSelect · Checkbox · Radio · Label/Field · Badge · Tooltip · Kbd · Skeleton
├─ 03 Patterns         StatusBadge · RoleBadge · Stepper · Tabs (underline, segmented) · Card · PageHeader · DescriptionList · StatTile ·
│                      DataTable · CursorPager · IdChip · EntityRow · EmptyState · ErrorState · LoadingState · Toast · Dialog · AlertDialog ·
│                      Sheet · DropdownMenu · CommandPalette · ResizeHandle
├─ 04 Graph            NodeCard (kind × state × LOD) · Edge styles · Toolbar · Legend · Minimap · Canvas background
├─ 05 Charts           Bar (horizontal / vertical) · Diverging bar · Tooltip · Axis
└─ 06 Shell            Rail (expanded, collapsed, mobile sheet) · Header · Breadcrumbs · Project switcher · Account menu
```

Component property conventions: `variant`, `size` (`sm`/`md`/`lg`), `state` (`default`/`hover`/`focus`/`active`/`disabled`/`loading`),
boolean `iconLeading` / `iconTrailing`, instance-swap `icon` limited to the Lucide set. Use auto layout everywhere, with no absolute
positioning except graph overlays.

## 3. Page files

One page per route group, using the frame names listed in each `pages/*.md` "Figma frame spec":

| Figma page | Spec |
| --- | --- |
| Auth | [pages/auth.md](../pages/auth.md) |
| Dashboard | [pages/dashboard.md](../pages/dashboard.md) |
| Project | [pages/project.md](../pages/project.md) |
| Repositories | [pages/repositories.md](../pages/repositories.md) |
| Explorer · Dependencies | [pages/explorer-dependencies.md](../pages/explorer-dependencies.md) |
| Explorer · Flow | [pages/explorer-flow.md](../pages/explorer-flow.md) |
| Baseline (reference) | Import the 26 PNGs from `docs/ui-ux/baseline/` locked on a separate page for before/after review |

Frame naming: `{Page} / {State} / {Variant?} / {Breakpoint}`, for example `Repository / Detail / Importing / Desktop`. Sizes:
Desktop 1440 × 900, LG 1024 × 768, MD 768 × 1024, Mobile 390 × 844. Long pages extend height and never scale.

Content rules for mockups: use the baseline fixture data ("Atlas platform", "atlas-web", run `11111111`) so mockups, screenshots
and tests describe the same world. No lorem ipsum, and no features or metrics absent from the API.

## 4. Handoff checklist (per frame)

- [ ] Only Semantic variables and Type/Elevation styles are applied (no raw hex, no primitive colours)
- [ ] Both modes checked (switch the Semantic collection mode)
- [ ] Focus state drawn for every interactive element in at least one frame
- [ ] Loading, empty and error states exist where the page spec lists them
- [ ] Preserved-contract labels used verbatim
- [ ] Mobile frame present
