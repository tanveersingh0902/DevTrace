# DevTrace roadmap

The browser workspace supports registration, session restoration and role-aware project access.

| Phase | Status | Outcome |
| --- | --- | --- |
| 0 · Architecture | Complete | System boundaries, API design, data model, and phased delivery plan |
| 1 · Foundation | Complete | React shell, FastAPI probes and metadata, PostgreSQL migrations, and test harnesses |
| 2 · Identity and project access | Merged | M4 merged through PR #12 with passing hosted CI. |
| 3 · Repository intake | Merged | PR #19 passed hosted CI. Manual browser acceptance is tracked separately. [Milestone gates](docs/PHASE_3_MILESTONES.md#phase-3-acceptance-checklist) |
| 4 · Structural analysis | Merged | PR #21 (`e2be06d`) passed hosted CI. Versioned JS, JSX, TS and TSX analysis of immutable snapshots. [Output contract](docs/PHASE_4_MILESTONES.md) |
| 5 · Dependency graph | Merged | PR #23 (`a0791f0`) passed hosted CI. NetworkX multigraph engine, resolver, PostgreSQL persistence, worker jobs and bounded explorer API (`20261202_0008`). [Graph contract](docs/PHASE_5_MILESTONES.md) |
| 6 · Architecture explorer | Merged | React Flow explorer with run navigation, graph lifecycle, filters, search, bounded traversal, inspectors, metrics and cycles. PR #25 (`9968c94`) passed hosted CI. [Explorer contract and acceptance](docs/PHASE_6_MILESTONES.md) |
| 7 · Execution flows | Implemented locally | Static calls, routes, bounded traversal and source evidence. [Phase 7 milestones](docs/PHASE_7_MILESTONES.md) |
| 8 · Grounded AI | Implemented; live verification partial | Live Gemini and Groq answers, citations, SSE, cancellation and persistence measured. OpenAI quota and repeatability remain open. [Current evidence](docs/PHASE_11_MILESTONES.md) |
| 9 · Operations and expansion (ATLAS) | Merged; baseline hosted CI passed; production host gates open | Python analysis, performance, reliability, observability, security sweep, deployment guide, CI/CD. Java/Go deferred. [Milestones](docs/PHASE_9_MILESTONES.md) |
| 10 · Release readiness (LAUNCH) | Candidate preparation; mandatory gates open | Mobile sheets, persisted inspector IDs, native tooling, CSP fix and release evidence. [Measured results](docs/PHASE_10_MILESTONES.md) |
| 11 · Verification and stabilization (SENTINEL) | Release blocked | Native PostgreSQL, Aurora browser workflows, real PRISM probes, dependency audits and restore drills. [Results and remaining work](docs/PHASE_11_MILESTONES.md) |
| 12 · VELOCITY | Implemented locally, performance gates open | Explorer loading and layout, bounded PostgreSQL traversal and PRISM request efficiency. [Benchmarks and remaining gates](docs/PHASE_12_MILESTONES.md) |
| 13 · FORTRESS | Implemented locally; release blocked | Security audit and fixes, least-privilege role verification, restore drill, concurrency and AI format evaluation. [Findings and readiness checklist](docs/PHASE_13_MILESTONES.md) |
| 14 · ORBIT | Implemented locally; host gates blocked | Scheduled backup and verified restore, storage metrics, operations runbook, shorter session restore, per-model AI acceptance. Linux, systemd and TLS are blocked without a host. [Matrix](docs/PHASE_14_MILESTONES.md) |
| 15 · GENESIS | Release candidate 0.9.0-rc.1 (follows v0.8.0); software ready, hosting blocked | Hashed Python locks, reproducible release artifacts, clean-install verification, community documentation and repository audit. [Release readiness](docs/PHASE_15_MILESTONES.md) |

OS-1 adds the repository's open-source foundation alongside Phase 2. For verification results, see [development status](DEVELOPMENT_STATUS.md). The engineering plan owns the detailed scope and exit criteria. [Development roadmap](DEVELOPMENT_ROADMAP.md) · [Phase 2 milestones](docs/PHASE_2_MILESTONES.md)

M2 merged through PR #16 and M3 through PR #18. M4 adds PostgreSQL-backed jobs and
workers with leases, fencing, retries, cancellation and storage reconciliation. M5 adds
project-scoped repository intake in the browser. Phase 4 consumes the published snapshots.
[Phase 4 handoff](docs/PHASE_3_MILESTONES.md#phase-4-handoff)
