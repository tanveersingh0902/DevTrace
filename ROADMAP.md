# DevTrace roadmap

The browser workspace supports registration, session restoration and role-aware project access.

| Phase | Status | Outcome |
| --- | --- | --- |
| 0 · Architecture | Complete | System boundaries, API design, data model, and phased delivery plan |
| 1 · Foundation | Complete | React shell, FastAPI probes and metadata, PostgreSQL migrations, and test harnesses |
| 2 · Identity and project access | Merged | M4 merged through PR #12 with passing hosted CI. |
| 3 · Repository intake | In progress | Registration merged through PR #14. M2 implements internal public GitHub acquisition. ZIP intake, snapshots, durable jobs and browser integration follow. [Milestone gates](docs/PHASE_3_MILESTONES.md) |
| 4 · Structural analysis | Planned | File and symbol extraction for a first supported language |
| 5 · Dependency graph | Planned | Persisted graph and bounded explorer API |
| 6 · Architecture explorer | Planned | Interactive graph navigation, filters, and source details |
| 7 · Execution flows | Planned | Static call and route-to-handler relationships with evidence |
| 8 · Grounded AI | Planned | Snapshot-scoped explanations with source citations |
| 9 · Operations and expansion | Planned | Recovery, observability, hardening, and additional languages |

OS-1 adds the repository's open-source foundation alongside Phase 2. For verification results, see [development status](DEVELOPMENT_STATUS.md). The engineering plan owns the detailed scope and exit criteria. [Development roadmap](DEVELOPMENT_ROADMAP.md) · [Phase 2 milestones](docs/PHASE_2_MILESTONES.md)

M2 merged through PR #16 with successful hosted CI. M3 adds staged ZIP uploads and
internal immutable snapshot publication. Durable scheduling and recovery follow in M4.
