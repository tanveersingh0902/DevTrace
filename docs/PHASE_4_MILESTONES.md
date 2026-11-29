# Phase 4 · Structural code analysis

The API queues structural analysis of a published snapshot. The existing PostgreSQL worker runs the analyzer and publishes file and syntax records atomically. Members can submit and cancel. Viewers can list and inspect runs. PR #19 at `7e9c11d` is the Phase 3 baseline.

## Input and reproducibility

Submission records the snapshot ID, analyzer version `structural-1` and effective limits. Matching retries of a submission reuse the original run. An intentional submission with a fresh key creates a separate run. The analyzer pins Tree-sitter 0.25.2, the JavaScript grammar 0.25.0 and the TypeScript grammar 0.23.2. Changes to grammars, interpretation, exclusions or identity rules require a new analyzer version.

LocalStorage verifies manifest v1 against the database digest, file count and total size. It reads only manifest paths under the snapshot tree and verifies each file's size and SHA-256, including skipped files. The digest authenticates the canonical file inventory. Provider metadata in the manifest is outside that digest. The worker reads the stored snapshot revision from PostgreSQL.

## File and syntax contract

| Input | Result |
| --- | --- |
| JS, MJS, CJS, JSX, TS, MTS, CTS, TSX, including declaration files | One file record and one module per parsed file |
| Directory component `.git`, `node_modules`, `build`, `dist` or `coverage` | File status `ignored` |
| Other extension or supported file above the byte limit | File status `unsupported` or `oversized` |
| Invalid UTF-8 or NUL in a supported file | File status `malformed` and a diagnostic at the offending byte |
| Recoverable syntax error | File status `partial`, Tree-sitter error or missing-token diagnostics, and recoverable declarations |

Symbols cover functions, generators, variable-bound arrows, classes, methods, TypeScript interfaces, method signatures, type aliases and variable bindings, including destructuring. Rows carry a name, qualified name, stable ID and enclosing symbol ID when present. Identity hashes the path, parent identity, kind, name and occurrence among same-name declarations of that kind in the same scope. IDs survive whitespace and line shifts. Reordering identically named siblings can change their occurrence numbers.

Each syntax row includes the path, half-open byte interval and zero-based start/end line and UTF-8 byte column. An ordinal preserves extraction order within the file. For example, the fixture's `Worker.run.café` is a function whose parent is `Worker.run`. Slicing its recorded byte interval yields `café = () => 1`.

Static imports include side effects, default, namespace and named bindings, aliases and TypeScript import-require clauses. Exports include declarations, default exports, named aliases, wildcard and namespace re-exports. An import of `Config as Options` from `"./config"` yields name `Options`, original `Config` and specifier `./config`. Specifiers retain literal spelling inside the quotes. The analyzer does not evaluate expressions, infer types or resolve modules.

## Limits

| Environment variable | Default | Effect |
| --- | --- | --- |
| `ANALYSIS_MAX_FILES` | 10,000 | Reject a larger manifest |
| `ANALYSIS_FILE_BYTES` | 524,288 | Hash larger files without retaining their bodies |
| `ANALYSIS_MAX_RECORDS` | 50,000 | Bound syntax records across the run |
| `ANALYSIS_PARSE_SECONDS` | 5 | Per-file parser deadline |
| `ANALYSIS_MEMORY_MB` | 256 | Supervise parser child resident memory in MiB |
| `JOB_TIMEOUT_SECONDS` | 300 | Run execution deadline |

The worker handles one file at a time. Parser memory supervision samples RSS, so transient peaks between samples are possible. Names are limited to 2,048 input bytes and qualified names to 4,096 characters. Jobs reaching a fatal limit return a safe error code. Integrity failures, exhausted budgets, lease loss and cancellation roll back unpublished records.

## Persistence and Phase 5 handoff

Revision `20261201_0007` extends `jobs` with the `STRUCTURAL` kind and a pinned snapshot foreign key. The run and job share an ID. A worker checks the requester's membership before reading the snapshot and again under the project write lock before finalizing. Job success, attempt completion, counters and structural records share one commit. Structural claims, retries and cancellation preserve the source's import status.

Completed runs expose the following keys.

- `analysis_runs.id = jobs.id` gives the pinned input, version, configuration, counts and status.
- `analysis_files(run_id, path)` gives language, file digest, byte size and parse status.
- `structural_entries(run_id, path, ordinal)` gives category, kind, name and provenance. Filter category by `module`, `symbol`, `import`, `export` or `diagnostic`.
- Within a run, join a symbol's `parent_id` to `stable_id` for lexical ownership. Binding records retain `original` and `specifier` where applicable.
- Treat each module specifier as unresolved evidence. Phase 5 owns target resolution, ambiguity, type/value semantics, package lookup policy and graph edges. Dynamic imports and runtime CommonJS assignments currently have no binding records.

The status API returns counts and diagnostic-code frequencies, including inventory skip reasons. Individual source text, raw parser messages and filesystem storage paths stay private. [API contract](../API_DESIGN.md#structural-analysis-runs)

## Run locally

From the repository root with PostgreSQL and the root `.env` configured, run these PowerShell commands. Launch the API and worker in separate terminals using the same working directory, database and storage root.

```powershell
$python = '.\backend\.venv\Scripts\python.exe'
& $python -m pip install -e './backend[dev]'
& $python -m alembic -c backend/alembic.ini upgrade head
& $python -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000 --no-proxy-headers
```

```powershell
& '.\backend\.venv\Scripts\python.exe' -m app.workers
```

To repeat the smoke test, set `TEST_DATABASE_URL` to a dedicated local PostgreSQL database ending in `_test`. The fixture migrates a random schema, imports a ZIP through the authenticated API, submits analysis, starts a standalone worker, polls the run and checks sealed records and reproducibility.

```powershell
& '.\backend\.venv\Scripts\python.exe' -m pytest backend/tests/test_analysis.py::test_snapshot_to_analysis -ra
```

## Local acceptance

| Check | Observed result |
| --- | --- |
| Full backend suite with PostgreSQL | 249 passed, zero skipped. Warnings from the Starlette test client and the existing duplicate ZIP fixture |
| Verified ZIP to analysis, replay and deterministic re-analysis | Standalone worker smoke passed. The seven-file fixture produced four modules, ten symbols, one import, seven exports and one syntax diagnostic. Three inventory rows carry skip reasons. |
| Resource limits, integrity, fencing, cancellation and project isolation | Passed |
| Schema drift and downgrade/upgrade | Direct 0006 → 0007 → 0006 → 0007 round trip passed both head checks with zero schema drift. The suite also exercised earlier revisions and verified preservation of Phase 3 snapshots. |
| Frontend | 29 tests passed, TypeScript project build and Vite production build passed. Vitest reported React test-update warnings |
| Diff formatting | `git diff --check` passed |

Phase 4 merged through PR #21 (`e2be06d`) with passing hosted CI. Phase 5 adds durable dependency graph construction and explorer APIs; the interactive browser explorer remains scheduled for Phase 6.
