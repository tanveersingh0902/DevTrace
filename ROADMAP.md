# DevTrace roadmap

The browser workspace supports registration, session restoration and role-aware project access. Phase 2 awaits manual acceptance.

| Phase | Status | Outcome |
| --- | --- | --- |
| 0 · Architecture | Complete | System boundaries, API design, data model, and phased delivery plan |
| 1 · Foundation | Complete | React shell, FastAPI probes and metadata, PostgreSQL migrations, and test harnesses |
| 2 · Identity and project access | Awaiting acceptance | M1–M3 merged. M4 implemented and verified locally. Manual review and hosted CI pending. |
| 3 · Repository intake | In progress | M1 metadata registration implemented. GitHub acquisition, ZIP intake, snapshots, durable jobs and browser integration follow. [Milestone gates](docs/PHASE_3_MILESTONES.md) |
| 4 · Structural analysis | Planned | File and symbol extraction for a first supported language |
| 5 · Dependency graph | Planned | Persisted graph and bounded explorer API |
| 6 · Architecture explorer | Planned | Interactive graph navigation, filters, and source details |
| 7 · Execution flows | Planned | Static call and route-to-handler relationships with evidence |
| 8 · Grounded AI | Planned | Snapshot-scoped explanations with source citations |
| 9 · Operations and expansion | Planned | Recovery, observability, hardening, and additional languages |

OS-1 adds the repository's open-source foundation alongside Phase 2. For verification results, see [development status](DEVELOPMENT_STATUS.md). The engineering plan owns the detailed scope and exit criteria. [Development roadmap](DEVELOPMENT_ROADMAP.md) · [Phase 2 milestones](docs/PHASE_2_MILESTONES.md)
