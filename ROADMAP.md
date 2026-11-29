# DevTrace roadmap

The browser workspace supports registration, session restoration and role-aware project access.

| Phase | Status | Outcome |
| --- | --- | --- |
| 0 · Architecture | Complete | System boundaries, API design, data model, and phased delivery plan |
| 1 · Foundation | Complete | React shell, FastAPI probes and metadata, PostgreSQL migrations, and test harnesses |
| 2 · Identity and project access | Merged | M4 merged through PR #12 with passing hosted CI. |
| 3 · Repository intake | Implementation complete | Registration, GitHub acquisition, ZIP snapshots, durable jobs and workers, and the browser intake UI are implemented and locally verified. Hosted CI and manual acceptance are pending. [Milestone gates](docs/PHASE_3_MILESTONES.md#phase-3-acceptance-checklist) |
| 4 · Structural analysis | Planned | File and symbol extraction for a first supported language |
| 5 · Dependency graph | Planned | Persisted graph and bounded explorer API |
| 6 · Architecture explorer | Planned | Interactive graph navigation, filters, and source details |
| 7 · Execution flows | Planned | Static call and route-to-handler relationships with evidence |
| 8 · Grounded AI | Planned | Snapshot-scoped explanations with source citations |
| 9 · Operations and expansion | Planned | Recovery, observability, hardening, and additional languages |

OS-1 adds the repository's open-source foundation alongside Phase 2. For verification results, see [development status](DEVELOPMENT_STATUS.md). The engineering plan owns the detailed scope and exit criteria. [Development roadmap](DEVELOPMENT_ROADMAP.md) · [Phase 2 milestones](docs/PHASE_2_MILESTONES.md)

M2 merged through PR #16 and M3 through PR #18. M4 adds PostgreSQL-backed jobs and
workers with leases, fencing, retries, cancellation and storage reconciliation. M5 adds
project-scoped repository intake in the browser. Phase 4 has not started.
[Phase 4 handoff](docs/PHASE_3_MILESTONES.md#phase-4-handoff)
