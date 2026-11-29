# Interaction standards

## Feedback

| Situation | Pattern | Why |
| --- | --- | --- |
| Action succeeded (create, update, add/remove member, role change, import queued) | **Toast** (Sonner, success, 4 s, pausable) **and** the page reflects the new state | Transient confirmation without persistent clutter (AURA 0 U-12) |
| Form or validation error | **Inline** `role="alert"` under the form or field, which persists until fixed | Errors must stay visible next to their cause |
| Request failed for a region (list, panel) | `ErrorState` in place with "Try again" | Matches the current behaviour and test contract |
| Background job state | StatusBadge + Stepper in place, polled with the existing bounded backoff | Live state belongs on the page, not in a toast |
| Polling paused or exhausted | Inline `role=status` note + "Refresh status" button (existing copy) | Existing contract |
| Long action (upload) | Determinate progress (trace line fill) with bytes and percentage, plus Cancel | Existing behaviour |
| Copy to clipboard | Icon swaps to a check for 1.5 s, and "Copied" is announced politely | No toast for micro-actions |

Toasts never carry the only copy of information a test or user needs later. Errors are never toast-only.

**Test-compat rule:** success messages asserted by tests ("Project created.", "Member removed.", "Role updated.",
"Ownership transferred. Your role is now ADMIN.", "Import queued.") move to toasts only together with a test change that mounts
`<Toaster/>` in the render helper. Until then they remain inline `role=status`.

## Forms

- Labels are always visible, above the control. Optional fields are marked "(optional)"; required fields are not starred.
- Validate on submit, then on change for fields already shown invalid. Keep the current client checks (password match,
  display name, project name, GitHub URL pattern) and their messages.
- The primary submit button sits at the start of the action row, followed by secondary actions. On mobile, full-width primary.
- Busy submit: button shows a spinner + "Saving…" / "Queuing…" (existing copy), width locked, form inputs stay enabled unless
  the existing code disables them.
- Never clear user input on a failed submit.

## Confirmation

Destructive or irreversible actions use `AlertDialog` through a `confirm()` service that keeps the current boolean
contract:

| Action | Title | Confirm button | Variant |
| --- | --- | --- | --- |
| Delete project | Delete {project}? | Delete project | destructive |
| Delete repository | Delete {repository}? | Delete repository | destructive |
| Remove member | Remove this member? | Remove | destructive |
| Transfer ownership | Transfer ownership? | Transfer ownership | primary |
| Cancel import / analysis / graph generation | Cancel this {job}? | Cancel {job} | secondary |

The body repeats the consequence in plain words (existing `window.confirm` text). Initial focus is on **Cancel**. Esc dismisses.
Names inside dialogs go through `safeText`.

## Loading

- First load of a route: `LoadingState` (existing copy, for example "Loading projects").
- Region reload, pagination, filter changes: keep the previous content visible, dim it to 60 %, and show a small inline spinner
  ("Updating…"). The explorer already does this; extend it to lists.
- Skeletons for lists, cards and tiles on first load once the route shell is visible. Never show skeleton and spinner together.

## Empty and error states

Empty = icon (Lucide, 24 px, `fg-subtle`) + title + one sentence + at most one primary action available to the user's role.
Role-aware copy is preserved ("A project owner or administrator can register repositories."). Error = same frame with a
danger icon, the mapped `errorMessage()` text and "Try again" when retryable.

## Keyboard shortcuts

Global shortcuts use a modifier. Single-key shortcuts are active **only while the graph canvas has focus** (WCAG 2.1.4).
All shortcuts are listed in the command palette and in a "Keyboard shortcuts" dialog (`?` while the canvas is focused).

| Scope | Keys | Action |
| --- | --- | --- |
| Global | `Ctrl/⌘ K` | Open the command palette |
| Global | `Ctrl/⌘ B` | Collapse or expand the navigation rail |
| Global | `Esc` | Close the topmost overlay; in the explorer, clear the selection |
| Explorer | `Ctrl/⌘ F` within the explorer | Focus "Search nodes" (only when the explorer has focus; otherwise the browser find wins) |
| Canvas focused | `F` | Fit graph to view |
| Canvas focused | `L` | Toggle layout direction |
| Canvas focused | `Shift F` | Toggle fullscreen |
| Canvas focused | `+` / `-` | Zoom in / out |
| Canvas focused | Arrow keys | Move between nodes (React Flow focus) |
| Canvas focused | `Enter` | Inspect the focused node or edge |
| Canvas focused | `[` / `]` | Collapse or expand the controls / inspector pane |

## Pointer and touch

- Hover reveals affordances (copy buttons, row actions) only as an enhancement. On touch they are always visible.
- Minimum targets: 24 × 24 px (WCAG 2.5.8) everywhere, 40 × 40 px on touch layouts (< lg).
- Drag is never the only way: resize handles accept arrow keys, and graph nodes can be inspected without dragging.
- Double-click on a graph node = Focus neighborhood (also in the inspector and command palette).
