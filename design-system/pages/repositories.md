# Page: Repositories (list and detail)

| | |
| --- | --- |
| Routes | `/projects/:projectId/repositories`, `/projects/:projectId/repositories/:repositoryId` |
| Components | `RepositoryList`, `RepositoryForm`, `RepositoryPage`, `ImportPanel`, `JobMonitor`, `History` (`ImportHistory`, `SnapshotHistory`), `explorer/AnalysisRuns` |
| Data (unchanged) | repositories CRUD, `POST …/upload` (progress, abort), jobs submit/list/get/cancel/retry with idempotency keys, snapshots list, analysis-runs list/submit; job polling 1 s → 10 s × 1.5, max 240 polls |
| Role rules | OWNER/ADMIN manage repositories, imports and retries; MEMBER+ analyze; VIEWER reads |
| Baseline | `desktop-08-repositories.png`, `desktop-09-repository-detail.png` |

## Repository list

```
Atlas platform [Owner]   Overview  Repositories  Members  Settings
                                     ━━━━━━━━━━━━ (trace line)
Repositories                                              [+ New repository]   h2 + action (OWNER/ADMIN)
Register public GitHub repositories or ZIP archives and import immutable snapshots.
┌────────────────────────────────────────────────────────────────────────────┐
│ ⎇  atlas-web            github.com/example/atlas-web        ● Ready     ›  │  EntityRow link, 56 px
│ ▤  legacy-tools         ZIP archive upload            ● Last import failed › │
└────────────────────────────────────────────────────────────────────────────┘
                                  [Previous repositories] [More repositories]
```

Registration form opens as a Card above the list (existing flow); the source choice is a 2-option segmented radio group with icons.

## Repository detail: restructured for the primary task

AURA 0 U-14: the most valuable action ("Open explorer") sat below five stacked cards. The new order puts status and
the next action first, then the history. **Same components and data; only order and grouping change.**

```
Projects / Atlas platform / Repositories / atlas-web
atlas-web  ● Ready                                         [Edit details] [⋯ Delete]      h2, actions (OWNER/ADMIN)
github.com/example/atlas-web ↗ · Default branch · ID cccccccc…cccc ⧉                      meta row
┌ Summary ───────────────────────────────────────────────────────────────────────────┐
│ LATEST SNAPSHOT            LATEST ANALYSIS RUN               NEXT STEP              │  from already-loaded lists:
│ eeeeeeee · 128 files       11111111 · ● Completed            [ Open explorer → ]    │  snapshots[0], runs[0]
│ 471 KiB · 2 days ago       structural-1 · 12 files                                  │  (no new endpoint)
└────────────────────────────────────────────────────────────────────────────────────┘
┌ Import ────────────────────────────────┐ ┌ Structural analysis and architecture explorer ┐
│ Import from GitHub                     │ │ Snapshot [ eeeeeeee · 128 files ▾ ]           │
│ Branch, tag or commit (optional)       │ │ [ Analyze snapshot ]                          │
│ [ Repository default branch ] [Start…] │ │ ● Completed 11111111 · …        Open explorer │
│   — or, while a job runs: JobMonitor   │ │                         [Newer runs][Older…]  │
│   Stepper ①──②──③──④  Cancel import    │ └───────────────────────────────────────────────┘
└────────────────────────────────────────┘
┌ Import history ─────────────────────────────────────┐ ┌ Snapshots ──────────────────────┐
│ ● Succeeded j1000000 · default branch · 2 days ago  │ │ ▸ eeeeeeee · 128 files · 471 KiB │
│ ● Failed    j2000000 · GitHub rate limited… [Retry] │ │                                  │
└─────────────────────────────────────────────────────┘ └──────────────────────────────────┘
≥ xl: 2-column grid as drawn. < xl: single column in the order Summary → Import → Analysis → History → Snapshots.
```

- **Summary next step** logic (pure presentation over loaded data): a completed latest run → "Open explorer"; an active
  import → "View progress" (scrolls to Import); a snapshot but no run → "Analyze snapshot" (focuses the analysis form, members only);
  no snapshot → "Start import" (managers) or a viewer explanation.
- The JobMonitor Stepper and ImportPanel occupy the same card (the current behaviour swaps them) so the layout does not jump.
- The ZIP upload becomes a dropzone (click or drop) around the existing file input, keeping the label "ZIP archive", the progress
  bar ("Upload progress"), "Cancel upload", "Choose another file" and the staged-receipt / idempotency logic.
- Job and run IDs render as `IdChip`; timestamps are relative with the absolute value in a tooltip; statuses use `StatusBadge`.

## Figma frame spec

| Frame | Size |
| --- | --- |
| `Repositories / List / Owner / Desktop` · `/ Viewer / Desktop` · `/ Empty` · `/ Mobile` | 1440 × 900 · 390 × 844 |
| `Repository / Detail / Ready / Desktop` | 1440 × 1400 (scroll) |
| `Repository / Detail / Importing / Desktop` (Stepper at stage 2) | 1440 × 1400 |
| `Repository / Detail / Upload in progress / Desktop` | 1440 × 1400 |
| `Repository / Detail / Viewer / Desktop` (no import, no analysis form) | 1440 × 1200 |
| `Repository / Detail / Mobile` | 390 × 2400 |

| Layer | Auto layout | Tokens |
| --- | --- | --- |
| `RepoHeader` | vertical gap 8; title row horizontal space-between | `type/h2`, StatusBadge, meta `type/small` `fg/muted`, IdChip `type/code-sm` |
| `SummaryCard` | horizontal, 3 equal columns (stack < md), gap 24, padding 20 | overline labels `fg/subtle`; values `type/body-strong`; CTA Button primary |
| `DetailGrid` | grid 2 columns ≥ xl, gap 16 | Cards |
| `Stepper` | horizontal ≥ md (vertical below), gap 8 | done `success/fg`, current `highlight` ring + `highlight/soft`, pending `border/strong` |
| `HistoryRow` | horizontal, space-between, padding 12×0, border-top `border/subtle` | StatusBadge, IdChip, `type/small` |

## States

All existing loading / empty / error copies are retained (see contract). Polling paused → inline note + "Refresh status".
Import success → toast + summary updates (existing notice "Import completed. Snapshot … is available." stays inline until tests change).

## Preserved contract

```contract
Repositories
New repository
Register a repository
Repository name
GitHub URL
Public GitHub repository
Register repository
No repositories yet
More repositories
Previous repositories
Repository details
Edit details
Delete repository
Import from GitHub
Start import
Upload a ZIP archive
ZIP archive
Upload and import
Cancel upload
Choose another file
Upload progress
Import progress
Cancel import
Refresh status
Import history
Older imports
Newer imports
Retry
Snapshots
No snapshots yet
Structural analysis and architecture explorer
Analyze snapshot
Open explorer
No analysis runs yet
Newer runs
Older runs
Import queued.
```
