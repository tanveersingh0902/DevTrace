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
