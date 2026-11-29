# Phase 3 implementation gates

The API design previously called the planned resource `repository-sources`. Use
`/repositories` for the public resource and retain `repository_sources` in PostgreSQL.
The existing project policy grants all four roles read access. Extend its Admin
threshold to registration, metadata changes and deletion. Owner inherits Admin access.

| Milestone | Depends on | Deliverables and verification gate |
| --- | --- | --- |
| 1. Repository management foundation | Phase 2 sessions and project RBAC | Authenticated metadata CRUD, scoped pagination, audited transactions, validated source categories and immutable snapshot schema. Pass role, validation, rollback, migration and drift tests. |
| 2. GitHub integration and source acquisition | 1 and manual approval | Acquire a pinned public revision through a bounded source adapter. Verify destination and redirect controls, size and timeout limits, revision provenance and isolation. |
| 3. Secure ZIP uploads and immutable snapshots | 1 and acquisition contracts from 2 | Validate archive paths, links and expanded size. Publish only verified content with reproducible digest and durable storage. Exercise failed imports and cleanup. |
| 4. Persistent jobs and workers | 2–3 | PostgreSQL jobs and run state, idempotent submission, lease recovery, cancellation and bounded retries. Verify concurrent workers and crash recovery without executing repository code. |
| 5. Frontend management and phase exit | 1–4 | Project-scoped registration, source intake and status views. Verify role controls, safe errors, full CI and end-to-end intake with manual acceptance. |

The engineering roadmap requires at least one safe end-to-end source mode.
This breakdown stages the two requested modes separately and keeps durable job
and UI acceptance gates. Analysis belongs to later phases.

### Security boundaries

Registration never contacts the submitted host. Local validation establishes URL
shape only. M2 must verify visibility, the resolved destination on each connection
and redirect, reject private, loopback and link-local addresses, cap download size
and duration, and pin a verified revision. M3 must confine paths and links to an
isolated root and bound archive expansion. Workers must never execute source files,
hooks or build scripts. Private credentials are outside these contracts.

## Lifecycle

```mermaid
stateDiagram-v2
    [*] --> REGISTERED : register metadata
    REGISTERED --> [*] : delete
```

M1 permits only REGISTERED. A future job submission may move a registration to
PENDING. A worker with a lease may move PENDING to FETCHING, then to READY only
after it validates and publishes a snapshot, or to FAILED on error. A retry
may return FAILED to PENDING. Those transitions require a later migration and
worker ownership checks. M1 creates no snapshot records through the API.

## Manual API verification

1. Start the migrated local API using the README. In FastAPI's `/docs`, sign in
   via `POST /api/v1/auth/login` with the CSRF header, then enter the returned
   access token in **Authorize**. Create a disposable project and copy its UUID.
2. POST to that project's repositories collection with
   `{"name":"Example","source_type":"GITHUB","source_url":"https://github.com/Octo/Tools.git/","requested_ref":"main"}`.
   Expect 201, a repository UUID, REGISTERED and `https://github.com/octo/tools`.
   Repeat with the same name in uppercase and expect 409.
3. Register `{"name":"Archive","source_type":"ZIP_UPLOAD"}`. List with limit 1
   and pass the first page's next_cursor to see the second item. GET the GitHub
   item, PATCH its description and GET again to verify persistence.
4. PATCH with `{"status":"READY"}` and expect 422. Try the item UUID under another
   accessible project and expect 404. Use a viewer token to GET (200) and PATCH
   (403). Clear authorization and verify GET returns 401.
5. Authorize again as the owner and DELETE the disposable repository. Expect
   204, then 404 on GET. Delete the disposable project to clean up its other registration.

## Reproduce local checks

From the repository root, with the documented disposable cluster running:

```powershell
$python = '.\backend\.venv\Scripts\python.exe'
$env:TEST_DATABASE_URL = 'postgresql+psycopg://devtrace_test@127.0.0.1:55432/devtrace_test'
& $python -m pytest backend/tests -ra
& $python -m pytest backend/tests -ra -m postgres
& $python -m pytest backend/tests/test_repositories.py -k migration
Push-Location frontend
npm.cmd exec -- tsc -b
npm.cmd run test -- --run
npm.cmd run build
Pop-Location
git diff --check
```

The migration test supplies a random PostgreSQL schema to Alembic, upgrades to head,
downgrades to 0004, upgrades again and runs the metadata drift check. Use that test
for downgrade verification. [Schema and ER diagram](../DATABASE_DESIGN.md#phase-3-repository-and-snapshot-schema) · [Endpoint contract](../API_DESIGN.md#repository-registration) · [Permission matrix](../ARCHITECTURE.md#project-permissions)
