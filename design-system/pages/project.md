# Page: Project (overview, members, settings)

| | |
| --- | --- |
| Routes | `/projects/:projectId`, `/projects/:projectId/members`, `/projects/:projectId/settings` (OWNER/ADMIN) |
| Components | `features/projects/ProjectPage.tsx`, `Members.tsx`, `ProjectForm.tsx` |
| Data | `GET/PATCH/DELETE /projects/:id`, `GET/POST /projects/:id/members`, `PATCH/DELETE …/members/:user`, `POST …/transfer-ownership` |
| Role rules (unchanged) | Viewer and Member: read; Admin: add Viewer/Member, edit settings; Owner: all roles, transfer, delete |
| Baseline | `desktop-05-project-overview.png`, `-06-members.png`, `-07-settings.png`, `-13-error-state.png` |

## Shared project header

```
Projects / Atlas platform                                          (breadcrumb in app header)
Atlas platform   [Owner]                                           h1 + RoleBadge (no overline: the name is the title)
[ Overview ][ Repositories ][ Members ][ Settings ]                 route tabs (NavLink), trace-line underline
```

The tabs remain `NavLink`s inside `nav aria-label="Project navigation"` and are mirrored in the rail. Settings is hidden for
Viewer/Member (existing rule).

## Overview

```
┌───────────────────────────────────────────────┬─────────────────────────────┐
│ About                                         │ Details                     │
│ Core web platform and shared UI packages.     │ Created   Nov 28, 2026      │
│ (or "No description provided.")               │ Updated   2 days ago        │
├───────────────────────────────────────────────┴─────────────────────────────┤
│ ┌ Repository intake ──────────────────┐ ┌ Architecture explorer ──────────┐ │
│ │ Register public GitHub repositories │ │ Analyze an imported snapshot …  │ │
│ │ or ZIP archives and import …        │ │                                 │ │
│ │ View repositories →                 │ │ Choose a repository →           │ │
│ └─────────────────────────────────────┘ └─────────────────────────────────┘ │
└──────────────────────────────────────────────────────────────────────────────┘
```

No counts or activity are shown: the project endpoint returns none, and adding them would need new API calls.

## Members

```
┌ Add a member ──────────────────────────────────────────────────────────────┐   OWNER / ADMIN only
│ Ask a registered user for their account ID. Access starts immediately.     │
│ User ID                                    Role                            │
│ [ Account UUID                          ]  [ Viewer ▾ ]   [ Add member ]   │
└────────────────────────────────────────────────────────────────────────────┘
┌ Project members ───────────────────────────────────────────────────────────┐
│ MEMBER                       ROLE                                 ACTIONS  │   DataTable
│ 99999999…9999  (You) ⧉       Owner                                         │   IdChip with copy
│ bbbbbbbb…bbbb ⧉              [ Admin ▾ ]          Remove   Transfer owner… │
│ cccccccc…1111 ⧉              [ Member ▾ ]         Remove   Transfer owner… │
│                                       [Previous members] [More members]    │
└────────────────────────────────────────────────────────────────────────────┘
Mobile: table rows become stacked cards; actions in a row menu (⋯) with the same accessible names.
```

- Members are identified by UUID only. That is a **backend contract limit**, so the design makes UUIDs legible (mono, middle truncation, copy) and does not invent names or avatars.
- The role select stays a **styled native select** with `aria-label` "Role for {uuid}" (test contract).
- Remove and Transfer use `AlertDialog` via `confirm()`. Transfer success shows "Ownership transferred. Your role is now ADMIN." (existing).

## Settings

```
┌ Project settings ──────────────────────────┐
│ Project name  [ Atlas platform          ]  │   ProjectForm, max-w-form
│ Description (optional)                     │
│ [                                       ]  │
│ [ Save changes ]                           │
└────────────────────────────────────────────┘
┌ Danger zone ───────────────────────────────┐   OWNER only; border danger-fg/40
│ Delete project                             │
│ Permanently delete this project and all    │
│ its memberships.          [ Delete project ]│   Button destructive
└────────────────────────────────────────────┘
```

## Figma frame spec

| Frame | Size |
| --- | --- |
| `Project / Overview / Desktop` · `/ Mobile` | 1440 × 900 · 390 × 844 |
| `Project / Members / Owner / Desktop` · `/ Viewer / Desktop` · `/ Owner / Mobile` | 1440 × 900 · 1440 × 900 · 390 × 844 |
| `Project / Settings / Owner / Desktop` · `/ Admin / Desktop` (no danger zone) | 1440 × 900 |
| `Project / Unavailable / Desktop` | 1440 × 900 (ErrorState with "Try again") |
| `Dialog / Delete project` · `Dialog / Transfer ownership` · `Dialog / Remove member` | 480 × auto overlays |

| Layer | Auto layout | Tokens |
| --- | --- | --- |
| `ProjectHeader` | vertical, gap 16 | `type/h1`, RoleBadge, Tabs/underline |
| `Overview/Grid` | 2 columns (2 : 1) ≥ lg; 1 column below; gap 16 | Cards `bg/surface-1` |
| `Members/Table` | DataTable comfortable (40 px rows) | header `bg/surface-2` `type/caption` `fg/subtle`; rows `border/subtle` |
| `DangerZone` | vertical, gap 12, padding 20 | `border` `danger/fg` 40 %, title `type/h4` |

## States

Loading project → full `LoadingState` "Loading project". Unavailable → `ErrorState` "Project unavailable" + "Try again".
Tab not permitted → `ErrorState` "Page unavailable". Members loading → 4 skeleton rows. Members error → "Members unavailable".

## Preserved contract

```contract
Project overview
Overview
Repositories
Members
Settings
No description provided.
Repository intake
View repositories
Choose a repository
Project unavailable
Page unavailable
Add a member
User ID
Account UUID
Role
Add member
Project members
Role for
Remove
Transfer ownership
Member removed.
Role updated.
Ownership transferred. Your role is now ADMIN.
More members
Previous members
Project settings
Save changes
Delete project
Permanently delete this project and all its memberships.
Project updated.
Project created.
```
