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

M2 uses temporary artifacts. Its smoke command and adapter do not write to PostgreSQL.
Revision 0006 (M4) adds the import lifecycle. Repository status summarizes the
latest import and never hides earlier snapshots.

```mermaid
stateDiagram-v2
    [*] --> REGISTERED : register metadata
    REGISTERED --> PENDING : submit job
    READY --> PENDING : submit job
    FAILED --> PENDING : submit or retry
    PENDING --> FETCHING : worker claims lease
    FETCHING --> PENDING : retryable failure or lease expiry
    FETCHING --> READY : snapshot published or reused
    FETCHING --> FAILED : attempts exhausted or non-retryable error
    PENDING --> REGISTERED : cancel, no earlier outcome
```

Cancellation restores the status implied by the latest succeeded or failed job,
or READY/REGISTERED from snapshot presence. Only workers holding the job's fence
move FETCHING forward. M1 created no snapshot records through the API.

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

## GitHub acquisition

`SourceProvider.acquire(source)` accepts a repository record or validated registration
and returns an async context manager. The GitHub provider validates the M1 fields
again, fetches repository metadata, resolves a revision and streams the archive.
Its result contains the upstream repository ID and name, default branch, resolution
kind, selected ref, commit SHA, temporary path, byte count and archive SHA-256.
The artifact path is internal and valid only inside the context. The shared result
allows a future ZIP provider to omit GitHub metadata and commit provenance.

1. Require public visibility and the registered owner/name. Reject metadata redirects
   and identity mismatches. Register a replacement after a rename or transfer.
   GitHub may conceal a private repository with 404. M1 stores the name, so reuse of
   that name by a different upstream repository cannot be detected on first acquisition.
   [Repository metadata](https://docs.github.com/en/rest/repos/repos#get-a-repository)
2. An omitted ref selects the exact default branch. A full 40-hex ref selects
   a commit. Other explicit refs try the exact branch first and then the exact tag
   on 404. An abbreviated hash can only match a named ref. Peel annotated tags up to
   eight levels, rejecting cycles and non-commit targets. Verify the final SHA by
   reading the Git commit object. This establishes revision identity, not authorship.
   [References](https://docs.github.com/en/rest/git/refs#get-a-reference) · [Tags](https://docs.github.com/en/rest/git/tags#get-a-tag) · [Commits](https://docs.github.com/en/rest/git/commits#get-a-commit)
3. Request the zipball for the verified SHA. Allow only the expected HTTPS codeload
   archive path for that owner/name and SHA, with case-insensitive GitHub identity.
   Changed redirect formats fail closed. Each hop gets fresh headers and a fresh
   client. Environment proxy routing and automatic redirects are disabled.
   [Archive endpoint](https://docs.github.com/en/rest/repos/contents#download-a-repository-archive-zip)
4. Resolve IPv4 addresses for the allowlisted host, reject the entire answer set
   if it includes a prohibited address, then dial one vetted numeric IP. Keep the
   logical hostname for Host, TLS SNI and certificate verification. This requires
   direct IPv4 egress, a working local resolver, trusted CAs and trusted outbound
   routing. Deployments can additionally restrict egress at the network boundary.
5. Require a successful full response, expected media type and identity encoding.
   Enforce the actual streamed byte limit and compare Content-Length when supplied.
   Check ZIP header and end-record framing even without a length. SHA-256 identifies
   the received archive bytes. Validation of entries and the normalized content
   digest belong to M3. Nothing is extracted or executed.

### Configuration and ownership

| Setting | Default | Purpose |
| --- | --- | --- |
| GITHUB_API_TIMEOUT_SECONDS | 10 | Bound each metadata request, including DNS and body reads |
| GITHUB_DOWNLOAD_TIMEOUT_SECONDS | 30 | Bound each archive request or redirect hop |
| ACQUISITION_TIMEOUT_SECONDS | 90 | Bound the entire network acquisition across requests |
| ACQUISITION_MAX_BYTES | 33554432 | Cap disk usage per archive at 32 MiB by default |
| GITHUB_MAX_REDIRECTS | 1 | Allow GitHub's usual API-to-codeload handoff |
| ACQUISITION_TEMP_DIR | OS temp / devtrace-acquisition | Absolute local application-owned directory |

JSON responses have a separate 1 MiB cap. Use a private local filesystem and
service-account permissions on the configured root. Each acquisition creates a
unique child directory and exclusively creates its file. Close consumer handles
before context exit on Windows. The context removes the directory on success,
exception or cancellation. A process or host crash can leave a directory for
operator cleanup. Aggregate disk quotas, crash recovery and durable handoff
belong to deployment and future workers.

### Errors and retries

The adapter returns stable exception codes and a retryable flag. It makes no
automatic retries. Future jobs should impose backoff and a retry budget.

| Classification | Codes |
| --- | --- |
| Retryable | rate_limited, network_timeout, network_unavailable, upstream_unavailable, incomplete_download, temporary_storage_failure |
| Requires changed input, configuration or investigation | invalid_source, invalid_source_ref, repository_not_found, repository_not_public, identity_changed, unresolved_revision, prohibited_destination, invalid_upstream_response, download_size_exceeded |

### Operator verification

From the repository root with backend dependencies installed, run the offline suite
and optionally the live smoke command. The latter contacts only the public
octocat/Hello-World fixture and prints repository, ref, SHA, bytes and digest.
Success exits 0 after cleanup. A provider failure exits 1 with its safe code.
CI uses mocked upstream responses and never invokes this command.

```powershell
$python = '.\backend\.venv\Scripts\python.exe'
& $python -m pytest backend/tests/test_github_acquisition.py
& $python -m app.acquisition.smoke
```

Use the PostgreSQL and frontend commands above for full verification.

## M3 source snapshots

M3 implements staged multipart ZIP uploads, a shared source processor and read-only
snapshot metadata APIs. Repository status remains REGISTERED. Availability is
represented by completed snapshot records. Durable scheduling belongs to M4.

The processor consumes an acquisition inside its async context, validates and
extracts into private staging, inventories files and publishes a completed directory.
The existing GitHub adapter supplies verified metadata and commit provenance.
Uploaded ZIPs have no commit identity.

### Validation and normalization

Reject absolute paths, traversal, backslashes, reserved Windows names, trailing
dots or spaces, forbidden characters, non-NFC paths, duplicate names, case collisions,
file/directory conflicts, encrypted entries, symlinks and special files. Support
stored and deflated ZIPs. ZIP64 and multidisk archives are unsupported.
Metadata checks precede writes. Actual reads enforce byte limits and ZIP CRC checks.
The storage root must be private to the service, with no untrusted local writers.

GitHub archives lose one common wrapper directory. Uploaded paths retain their root.
Empty directories are omitted. Binary, hidden, generated and dependency files retain
their exact bytes. Analysis exclusions are separate from snapshot identity.

Digest version 1 sorts inventory entries by UTF-8 path bytes. Each entry contains
path, size and the SHA-256 of file contents. Serialize {"version":1,"files":[...]}
as ASCII JSON with ensure_ascii=true, sorted object keys and compact separators.
SHA-256 of that serialization is the source digest. Packaging order, compression,
timestamps and temporary paths have no effect. Archive SHA-256 remains separate.
manifest.json holds the inventory, digest version and acquisition provenance.

### Storage consistency and recovery

The private storage root holds UUID directories containing tree/ and manifest.json.
Publication renames a sibling staging directory, then commits the snapshot and audit
rows. Project locks serialize competing publishers and project deletion. A duplicate
digest within a repository returns the original snapshot and its original provenance.
Different repositories publish independently.

A pre-commit failure removes newly published content. An uncertain commit outcome
preserves complete files for reconciliation. These filesystem and database operations
are separate. Crashes, repository deletion and abandoned uploads can leave orphaned
directories. M4 must reconcile storage against committed metadata and establish
retention. Service APIs never mutate published content. Filesystem administrators
remain trusted. Local filesystems with atomic same-volume rename are required.

Uploads are staged under uploads/<UUID>/source.zip with upload.json containing
project, repository, actor, archive digest and byte count. A receipt is not a job.
M4 must authorize scheduling against those identifiers. Operators can process the
staged file now using the CLI and the matching project/repository. Remove staged
uploads only after successful handoff or an explicit retention decision.

### Limits and configuration

| Setting | Default |
| --- | --- |
| ZIP_UPLOAD_MAX_BYTES | 33554432 |
| SOURCE_MAX_BYTES | 134217728 |
| SOURCE_MAX_FILE_BYTES | 16777216 |
| SOURCE_MAX_ENTRIES | 10000 |
| SOURCE_MAX_DEPTH | 20 |
| SOURCE_MAX_PATH | 180 |
| SOURCE_MAX_EXPANSION | 100 |
| SOURCE_PROCESSING_SECONDS | 30 |
| SOURCE_TEMP_MAX_BYTES | 167772160 |
| SNAPSHOT_STORAGE_ROOT | Absolute cwd/.local/snapshots |

GitHub retains its 32 MiB acquisition cap. Multipart parsing permits at most 64 KiB
request overhead. The parser may spool one bounded file in the OS temporary directory.
Temporary byte limits apply per processing operation. Concurrent imports, parser
spools and retained uploads additionally require deployment disk quotas.
Processing deadlines are cooperative between bounded reads. Hard process deadlines
and aggregate admission controls are future worker/deployment responsibilities.
Use an absolute private root outside publicly served directories.

### API and operator verification

POST /api/v1/projects/{project_id}/repositories/{repository_id}/upload requires
Owner or Admin and ZIP_UPLOAD. Send one multipart field named file. Expect 201
with upload_id, repository_id and status STAGED. It validates framing and stages
input. Full archive validation occurs during processing.

GET the same repository's /snapshots collection or /snapshots/{snapshot_id}.
All four project roles can read. Responses exclude storage references and paths.
Lists use ascending UUID cursor, default limit 50, maximum 100.

After creating a repository, an operator can invoke the processor using existing
project, repository and authorized actor UUIDs. For a local ZIP supply --zip.
For a GITHUB registration omit --zip. The operator CLI is privileged local tooling.

```powershell
$python = '.\backend\.venv\Scripts\python.exe'
& $python -m app.source.smoke --project PROJECT_UUID --repository REPOSITORY_UUID --actor USER_UUID --zip C:/private/source.zip
& $python -m pytest backend/tests/test_source.py -ra
```

The command returns snapshot ID, digest and counts. Repeating identical content
returns the existing snapshot. Sources are never executed.

## M4 durable jobs and workers

Revision `20261130_0006` adds `jobs` and `job_attempts` and widens the repository
status check. Submission, listing, cancellation and retry are project-scoped APIs.
An independent worker process (`python -m app.workers`) claims queued rows and runs
the existing GitHub or ZIP provider through `SnapshotProcessor`. No broker is used.

### Execution guarantees

Execution is **at least once**. A job can run again after a crash, lost lease,
timeout or retryable failure. Correctness relies on three properties:

1. **Fencing.** Each claim increments `jobs.fence`. Heartbeats, stage updates and
   terminal writes match `(id, fence, status = RUNNING)`. A stale worker's writes
   match no row, and it stops without changing state.
2. **Transactional publication.** The success transition runs inside the snapshot
   publication transaction, after the project write lock and a `FOR UPDATE` re-read
   of the job. A lost fence or a pending cancellation rolls back the snapshot row and
   removes the just-published directory. The job, attempt, repository status, snapshot
   and audit rows commit together.
3. **Idempotent content.** Snapshots are unique per repository content digest. A
   repeated import reuses the existing snapshot and records `job.succeeded_existing`.

Later imports, failures and cancellations never modify or remove earlier snapshots.

### Claiming, leases and recovery

Workers claim the oldest available `QUEUED` row with `FOR UPDATE SKIP LOCKED`, so
concurrent workers never claim the same job. A daemon thread renews the lease every
`JOB_HEARTBEAT_SECONDS`, so synchronous archive validation cannot starve it. Each
loop iteration first reclaims `RUNNING` rows whose lease expired. These return to
`QUEUED` without backoff while attempts remain. Otherwise they end `FAILED` with
`lease_expired`. Lease comparisons use PostgreSQL `now()` to avoid clock skew.

| Failure | Outcome |
| --- | --- |
| Retryable acquisition code, `storage_failure`, `database_unavailable`, `job_timeout`, `internal_error` | Requeue with exponential backoff and jitter until `max_attempts`, then FAILED |
| Archive rejection, private or missing repository, `access_revoked`, `upload_unavailable`, `upload_corrupted` | FAILED immediately |
| Worker crash or partition | Lease expiry, then requeue. The attempt is marked EXPIRED |
| Repository or project deleted mid-job | Rows cascade away. The worker loses its fence and stops |

Stored errors are stable codes only. Exception messages, paths and SQL are never
persisted or returned. The worker re-checks that the requester is still an Owner or
Admin before acquisition and again under the publication lock.

### Cancellation and idempotency

Cancelling a queued job ends it immediately (200). Cancelling a running job sets
`cancel_requested_at` (202). The worker observes the request through its heartbeat,
at every stage update, at in-memory checkpoints between archive chunks, and under the
publication lock. It then records `CANCELLED`. Async network work is cancelled
promptly. Synchronous extraction stops at its next chunk.

`Idempotency-Key` is optional and scoped to the requesting user. It takes 1–128
characters from `A-Z a-z 0-9 . _ : -`. A replay of the same request returns the
original job with 200. A different request with the same key returns 422
`idempotency_key_reused`. A partial unique index allows one queued or running job per
repository (409 `import_in_progress`). `JOB_MAX_ACTIVE_PER_PROJECT` bounds project
concurrency (429 `job_limit`). The project write lock serializes submissions, and the
unique indexes are a backstop.

### ZIP handoff and storage retention

`POST /upload` returns a staged receipt. `POST /jobs` with that `upload_id` verifies
that the receipt names the same project and repository. The worker re-verifies scope
and the archive SHA-256 before processing and removes the receipt after success.
Failed and cancelled jobs keep the receipt for retry until retention expires.

`python -m app.workers.reconcile` compares storage with committed metadata. It is a dry
run unless `--apply` is passed. It considers only names the application creates, never
follows or removes links or junctions, and never modifies database rows.

| Category | Rule | Action |
| --- | --- | --- |
| `orphan_snapshot` | Snapshot directory without a row, older than `STORAGE_GRACE_HOURS` | Delete |
| `stale_staging`, `stale_artifact` | Abandoned `.stage-*` or acquisition `artifact-*`, older than grace | Delete |
| `consumed_upload` | Receipt used by a succeeded job, older than grace | Delete |
| `orphan_upload` | Unreadable receipt or deleted repository, older than grace | Delete |
| `expired_upload` | Not used by an active job, older than `UPLOAD_RETENTION_HOURS` | Delete |
| `missing_snapshot`, `unknown_entry`, `linked_entry` | Integrity issue or foreign entry | Report only |

`--apply` re-reads references before deleting. Snapshot directories of deleted
repositories are left to this sweep. Schedule it with Windows Task Scheduler or run it
manually. The grace period protects publications between rename and commit.

### Configuration

| Setting | Default | Purpose |
| --- | --- | --- |
| JOB_MAX_ATTEMPTS | 3 | Attempts per job (1–10), including lease expiries |
| JOB_MAX_ACTIVE_PER_PROJECT | 10 | Queued plus running jobs per project |
| JOB_LEASE_SECONDS | 60 | Lease duration. Must be at least twice the heartbeat |
| JOB_HEARTBEAT_SECONDS | 15 | Lease renewal and cancellation polling interval |
| JOB_TIMEOUT_SECONDS | 300 | Wall-clock bound per attempt |
| JOB_RETRY_BASE_SECONDS, JOB_RETRY_MAX_SECONDS | 30, 900 | Exponential backoff base and cap |
| WORKER_POLL_SECONDS | 2 | Idle polling interval |
| UPLOAD_RETENTION_HOURS | 24 | Retention for unused staged uploads |
| STORAGE_GRACE_HOURS | 1 | Minimum age before reconciliation deletes anything |

API and worker processes must share `DATABASE_URL` and `SNAPSHOT_STORAGE_ROOT`. Run
any number of workers. Ctrl+C stops a worker after the current job. A second Ctrl+C
exits immediately, and the lease is then recovered. `--drain` exits when nothing is
claimable.

## M5 repository intake UI

Routes are `/projects/:projectId/repositories` and
`/projects/:projectId/repositories/:repositoryId`. Owners and Admins register, edit and
delete repositories, start GitHub imports with an optional branch, tag or commit, upload
ZIPs and cancel or retry imports. Members and Viewers see lists, status, import history
and snapshot metadata only. The server enforces every permission independently.

- **Upload progress** comes from Axios upload events. The receipt is kept if queuing
  fails, so "Queue import" resubmits it without uploading again.
- **Idempotency.** Each submission or retry uses one random key until it succeeds,
  so resubmitting after a network failure cannot create a duplicate job.
- **Monitoring** polls one job with geometric backoff from 1 s to 10 s. It stops at a
  terminal state, after 240 polls, or after three consecutive failures. A refresh
  action resumes it. Jobs already seen in a terminal state are never polled again. The
  stage list shows only stages the worker reports. No percentage is invented.
- Each stored error code maps to a fixed message.

## Phase 3 acceptance checklist

| Requirement | Evidence | Status |
| --- | --- | --- |
| Repository CRUD, validation, RBAC, isolation | `test_repositories.py`, frontend repository tests | Verified locally |
| Public GitHub acquisition with SSRF, size and redirect controls | `test_github_acquisition.py`, live smoke | Verified locally |
| Secure ZIP validation, immutable snapshots, reproducible digest | `test_source.py` | Verified locally |
| Durable jobs, idempotent submission, duplicate prevention | `test_jobs.py` API and concurrency cases | Verified locally |
| SKIP LOCKED claiming, leases, fencing, crash recovery | `test_jobs.py`, multi-process E2E | Verified locally |
| Bounded retries, backoff, cancellation, timeouts | `test_jobs.py` | Verified locally |
| Storage reconciliation and retention, dry run | `test_jobs.py`, reconcile CLI | Verified locally |
| Migration upgrade, downgrade and drift | pytest round trips, Alembic CLI | Verified locally |
| Frontend intake, polling, role controls and states | Vitest, `tsc -b`, production build | Verified locally |
| End-to-end GitHub and ZIP intake through worker processes | E2E smoke, 23 checks | Verified locally |
| Imported code is never executed | No execution path exists. E2E stores Python and `postinstall` fixtures unexecuted | Verified by design and test |
| Hosted CI on the Phase 3 PR | GitHub Actions | Passed on PR #19, merged at `7e9c11d` |
| Manual browser acceptance (below) | Maintainer | Pending |

### Manual browser acceptance

Start PostgreSQL, the API, a worker and the HTTPS frontend as the README describes.
As an Owner, register `https://github.com/octocat/Hello-World`, import the default
branch, watch the stages and confirm one snapshot at commit `7fd1a60b…`. Import that
commit again and confirm the snapshot is reused. Register a ZIP repository, upload a
small archive, and observe upload progress and the import. Stop the worker, queue an
import, cancel it, retry it and restart the worker. Sign in as a Viewer and confirm the
views are read-only. Check the layout at 390 px width.

## Phase 4 handoff

- **Snapshot contract.** A trigger keeps `repository_snapshots` rows immutable.
  `storage_ref` names `<SNAPSHOT_STORAGE_ROOT>/<ref>/`, which contains `tree/` and
  `manifest.json`. Analysis must read only through the storage root and must never
  write into a published directory.
- **Manifest v1.** Its keys are `normalization_version` (1), `content_digest`, `files`
  (`path`, `size`, `sha256`, sorted by UTF-8 path bytes), `archive_sha256`, `metadata`
  (GitHub identity, numeric ID and default branch, or null) and `revision` (kind,
  reference and commit SHA, or null). The digest is the SHA-256 of
  `{"version":1,"files":[...]}` serialized as compact, sorted ASCII JSON. Analysis can
  verify a tree against it.
- **Job extension points.** Add a `kind` value through a migration on `ck_job_kind`,
  an input column such as `input_snapshot_id`, and a handler beside `Worker.process`.
  Reuse `JobStore` claiming, leases, fencing, retries and `finalizer` so outputs commit
  with the job's success. Keep stable error codes in `workers/errors.classify`.
  Analysis jobs inherit at-least-once execution, so their outputs must be idempotent
  per snapshot.
- **Out of scope for Phase 3.** Private repositories, credentials, static analysis,
  graphs and AI.
