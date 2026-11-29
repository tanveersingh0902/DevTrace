# Command palette

`Ctrl/⌘ K` opens a `cmdk` dialog (shadcn `Command`) from anywhere when signed in. It is a faster way to reach existing
routes and existing actions. **It introduces no new capability and no new endpoint.**

## Anatomy

```
┌──────────────────────────────────────────────────────────┐
│ 🔍  Type a command or search…                        Esc  │  input, h 48, text-body-lg
├──────────────────────────────────────────────────────────┤
│ NAVIGATION                                               │  overline group headings
│   ▣  Projects                                            │
│   ◧  Atlas platform · Repositories                       │
│ PROJECTS                                                 │
│   ◩  Billing service                          Admin      │
│ GRAPH NODES · atlas-web run 11111111                     │  explorer routes only
│   ▏📄 src/api/client.ts                        File       │  kind stripe + icon
│ ACTIONS                                                  │
│   ⤢  Fit graph to view                            F      │  kbd hint
│   ◐  Theme: Light                                        │
│   ⎋  Sign out                                            │
└──────────────────────────────────────────────────────────┘
 width 640 (≤ 100vw − 32), max-height 60vh, surface-2, radius-lg, shadow-lg, z-popover
```

## Command catalogue

| Group | Command | Source | Visibility |
| --- | --- | --- | --- |
| Navigation | Projects | route `/dashboard` | Always |
| Navigation | {project} · Overview / Repositories / Members / Settings | current project (already loaded) | Inside a project; Settings for OWNER/ADMIN |
| Projects | Each project on the first page | `GET /projects` (existing, limit 12) | Always; filtered client-side |
| Repositories | Each repository of the current project | `GET /projects/:id/repositories` (existing, first page) | Inside a project |
| Graph nodes | Node search results → focus or select the node | `GET …/graph/search?q=` (existing, debounced 300 ms, aborts stale requests) | Explorer dependencies view only, after 2 characters |
| Actions | New project | existing create form (opens the dashboard form) | Always |
| Actions | Fit graph to view · Toggle layout direction · Toggle fullscreen · Switch to Execution flow / Dependencies | existing explorer controls | Explorer routes |
| Actions | Copy account ID | `useAuth().user.id` | Always |
| Actions | Theme: Dark / Light / System | local preference | Always |
| Actions | Keyboard shortcuts | shortcuts dialog | Always |
| Actions | Sign out | `auth.logout()` (existing) | Always |

Explicitly out of scope: global search across projects or repositories (no endpoint), recent items history, AI actions, and
creating repositories or starting imports from the palette (they need form context and role checks shown on the page).

## Behaviour

- Fuzzy filtering is client-side (cmdk) over loaded items. The server search is used only for graph nodes.
- Results render repository-controlled names through `safeText`. Paths use middle truncation with full text in `title`.
- Selecting a command closes the palette and returns focus to the element that had it, unless the command navigates (focus then goes to the new page's `h1`).
- Role checks mirror the page: commands the user cannot perform are hidden, not disabled.
- Accessibility: Radix Dialog + cmdk listbox semantics; the active option is announced; Esc closes; Tab is trapped.
- Loading: inline "Searching…" row; errors as a non-selectable row with the `errorMessage()` text.
