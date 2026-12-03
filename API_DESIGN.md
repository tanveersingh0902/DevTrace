# DevTrace API Design

**Base path:** `/api/v1`
**Format:** HTTPS JSON, UTF-8
**Status:** Health, readiness, version metadata, authentication, projects, memberships,
repository registration, staged uploads, snapshots, durable import jobs, structural
analysis, dependency and execution-flow generation, and bounded explorer
APIs are implemented. Grounded AI routes are implemented (Phase 8, below).

Phase 9 adds no new public API routes and changes no response shapes. New analysis runs report
`analyzer_version: "structural-2"`, graphs `depgraph-2` (adds `metrics.resolution_quality`) and flows
`flow-2`; file and graph `language` may now be `python`, and flow route nodes include `framework`.
`GET /metrics` (outside `/api/v1`, not in OpenAPI) is an operator endpoint: 404 unless `METRICS_TOKEN`
is configured, then `Authorization: Bearer <token>`. [Phase 9](docs/PHASE_9_MILESTONES.md)

Phase 8 AI endpoints (`/projects/{p}/ai/status`, `…/analysis-runs/{run}/ai/conversations`,
`/projects/{p}/ai/conversations/{c}[/messages[/{m}[/cancel|/events]]]`) supersede the earlier
non-streaming proposal below. Questions are queued (202) and answered by the worker. SSE streams
only validated, persisted claims, and responses are `Cache-Control: no-store`.
[Endpoint table, admission rules and codes](docs/PHASE_8_MILESTONES.md#84-api-backendappapiv1aipy-migration-20261204_0010)

## Conventions

- JSON uses `snake_case`; IDs are UUID strings; dates are RFC 3339 UTC.
- Protected calls use `Authorization: Bearer <access-token>`.
- Lists use opaque `cursor` and `limit` (default 50, maximum 100), returning `items` and
  `next_cursor`. Pass the returned cursor back unchanged.
- Clients may send `X-Request-ID` and APIs return it. Job submission and retry accept an
  optional `Idempotency-Key`. Retrying project creation can create a second project.
- Graph calls require bounded depth, filters, and node/edge limits; unbounded traversal is
  rejected.
- Errors use problem-details fields: `type`, `title`, `status`, `detail`, `code`,
  `request_id`, and validation `errors` where applicable. Never expose stack traces,
  secrets, raw source, or provider errors. Login failures must not reveal whether an
  account exists; the registration duplicate-status tradeoff is documented below.

## Endpoint plan

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `GET` | `/health` | Deployment restricted | Liveness without sensitive details |
| `GET` | `/ready` | Deployment restricted | Readiness/database check |
| `POST` | `/auth/register` | Public | Create a local account |
| `POST` | `/auth/login` | Public | Return access token and set refresh cookie |
| `POST` | `/auth/refresh` | Refresh cookie + CSRF | Rotate session and return access token |
| `POST` | `/auth/logout` | Refresh cookie + CSRF | Revoke current session and clear cookie |
| `GET` | `/auth/me` | Authenticated | Read current user |
| `POST` | `/auth/change-password` | Authenticated | Change password and revoke other sessions |
| `GET`, `POST` | `/projects` | Authenticated | List/create projects |
| `GET`, `PATCH` | `/projects/{project_id}` | Viewer / Admin | Read/update project |
| `DELETE` | `/projects/{project_id}` | Owner | Delete project (retention rules apply) |
| `GET`, `POST` | `/projects/{project_id}/members` | Viewer / Admin | List/add memberships |
| `PATCH` | `/projects/{project_id}/members/{user_id}` | Admin | Change permitted roles |
| `POST` | `/projects/{project_id}/transfer-ownership` | Owner | Transfer to an existing active member |
| `DELETE` | `/projects/{project_id}/members/{user_id}` | Admin | Remove member within role restrictions |
| `GET`, `POST` | `/projects/{project_id}/repositories` | Viewer / Admin | List/register repository metadata |
| `GET`, `PATCH`, `DELETE` | `/projects/{project_id}/repositories/{repository_id}` | Viewer / Admin / Admin | Read, edit or delete a registration |
| `POST` | `/projects/{project_id}/repositories/{repository_id}/upload` | Admin | Stage a ZIP archive (multipart `file`) |
| `GET` | `/projects/{project_id}/repositories/{repository_id}/snapshots[/{snapshot_id}]` | Viewer | List or read snapshot metadata |
| `GET`, `POST` | `/projects/{project_id}/repositories/{repository_id}/jobs` | Viewer / Admin | Import history (newest first) or submit an import |
| `GET` | `/projects/{project_id}/jobs` | Viewer | Project import jobs, optional `status` filter |
| `GET` | `/projects/{project_id}/jobs/{job_id}` | Viewer | Job status, stage and attempts |
| `POST` | `/projects/{project_id}/jobs/{job_id}/cancel` | Admin | Cancel now (`200`) or request it (`202`) |
| `POST` | `/projects/{project_id}/jobs/{job_id}/retry` | Admin | Queue a new job from a failed or cancelled one |
| `GET`, `POST` | `/projects/{project_id}/analysis-runs` | Viewer / Member | List (optional `repository_source_id`, `snapshot_id` filters) / create queued run (`202`) |
| `GET` | `/projects/{project_id}/analysis-runs/{run_id}` | Viewer | Run status/counts |
| `POST` | `/projects/{project_id}/analysis-runs/{run_id}/cancel` | Member | Request cancellation (`202`) |
| `GET` | `/projects/{project_id}/analysis-runs/{run_id}/summary` | Viewer | Structural and graph availability summary |
| `GET` | `/projects/{project_id}/analysis-runs/{run_id}/files` | Viewer | Paginated file inventory |
| `GET` | `/projects/{project_id}/analysis-runs/{run_id}/files/{path}` | Viewer | File declarations, imports, exports, diagnostics and graph edges |
| `GET` | `/projects/{project_id}/analysis-runs/{run_id}/symbols` | Viewer | Searchable, paginated symbol inventory |
| `GET` | `/projects/{project_id}/analysis-runs/{run_id}/symbols/{symbol_id}` | Viewer | Symbol details, lexical children and graph edges |
| `POST` | `/projects/{project_id}/analysis-runs/{run_id}/graph` | Member | Submit or reuse durable `DEPENDENCY_GRAPH` job (`202` / `200`) |
| `GET` | `/projects/{project_id}/analysis-runs/{run_id}/graph/status` | Viewer | Poll dependency graph job status and stage |
| `POST` | `/projects/{project_id}/analysis-runs/{run_id}/graph/cancel` | Member | Cancel queued (`200`) or running (`202`) graph job |
| `POST` | `/projects/{project_id}/analysis-runs/{run_id}/graph/retry` | Member | Retry failed or cancelled graph job (`202`) |
| `GET` | `/projects/{project_id}/analysis-runs/{run_id}/graph` | Viewer | Bounded React Flow graph projection (`center_node_id`, `depth`, filters, `max_nodes`/`max_edges`) |
| `GET` | `/projects/{project_id}/analysis-runs/{run_id}/graph/summary` | Viewer | Graph metrics, coupling summary and diagnostics |
| `GET` | `/projects/{project_id}/analysis-runs/{run_id}/graph/nodes` | Viewer | Paginated, searchable graph nodes (`kind`, `path_prefix`) |
| `GET` | `/projects/{project_id}/analysis-runs/{run_id}/graph/nodes/{node_id}/neighbors` | Viewer | Bounded deterministic BFS neighborhood |
| `GET` | `/projects/{project_id}/analysis-runs/{run_id}/graph/edges` | Viewer | Paginated graph edges (`kind`, `resolution`, `confidence`, `is_type_only`) |
| `GET` | `/projects/{project_id}/analysis-runs/{run_id}/graph/edges/{edge_id}` | Viewer | Relationship evidence and source/target node summaries |
| `GET` | `/projects/{project_id}/analysis-runs/{run_id}/graph/circular-dependencies` | Viewer | Circular dependency SCCs and cycle edges |
| `GET` | `/projects/{project_id}/analysis-runs/{run_id}/graph/search` | Viewer | Node search with total count and truncation indicator |
| `POST`, `GET` | `/projects/{project_id}/analysis-runs/{run_id}/ai/conversations` | Viewer | Create/list snapshot-scoped threads |
| `GET` | `/projects/{project_id}/ai/conversations/{conversation_id}` | Viewer | Read scoped conversation |
| `POST` | `/projects/{project_id}/ai/conversations/{conversation_id}/messages` | Viewer | Ask grounded question |

## Behavior details

### Implemented: registration (Phase 2, Milestone 1)

`POST /api/v1/auth/register` takes exactly these JSON fields:

```json
{
  "email": "person@example.com",
  "password": "a long unique passphrase",
  "display_name": "Person"
}
```

Email is validated, trimmed and lowercased, with a maximum normalized length of 254.
Addresses are case insensitive; aliases such as `+tag` and dots are not rewritten.
Passwords are 12–128 characters, are not trimmed, and use Argon2id. Display names are
trimmed, nonblank, 1–100 characters, with no ASCII control characters. Unknown fields
are rejected. Email syntax validation does not verify mailbox ownership or deliverability.

`201` returns only `id`, `email`, `display_name`, `is_active`, `created_at`, and `updated_at`.
It does not log the user in, create a session, set cookies, or return tokens. Registration
and `user.registered` audit insertion commit together.

| Status | Code | Meaning |
| --- | --- | --- |
| 409 | `registration_conflict` | Registration could not be completed (duplicate normalized email) |
| 422 | `validation_error` | Invalid fields; safe locations/types only, no raw input/context |
| 429 | `rate_limited` | Registration budget exhausted; `Retry-After` gives seconds |
| 500 | `internal_error` | Unexpected failure; safe response with request ID |

The duplicate response has generic wording but its status distinguishes existing emails;
it is not enumeration-proof. Full indistinguishable registration would need a mailbox
verification flow. Login uses generic invalid-credential responses and performs Argon2id verification for unknown accounts.

Registration allows five attempts per client address per 3,600-second window by default.
Counters are PostgreSQL-backed and survive worker restarts. Valid JSON requests consume
the budget before field validation or hashing; rejected and duplicate requests also count.
Malformed JSON is rejected by FastAPI before dependencies. Expired counters are removed
on subsequent attempts. Rate-limit failure is closed if PostgreSQL is unavailable.
Configure with `REGISTRATION_RATE_LIMIT` and `REGISTRATION_RATE_WINDOW_SECONDS`.

The application uses the ASGI peer address, not forwarded headers directly. For local
startup use `--no-proxy-headers`; deployments must configure only explicitly trusted proxy
addresses at the server layer. SHA-256 client-address digests are transient rate-limit
keys, not an anonymization guarantee.

`X-Request-ID` accepts 1–128 ASCII letters, digits, periods, underscores, or hyphens;
invalid values are replaced with a generated UUID. Neither validation nor unexpected
error responses/logs include request bodies, SQL parameter values, or exception messages.

## Project management

All paths below follow `/api/v1` and require a bearer token. Every call checks the
user and session in PostgreSQL. Each project has its own roles.

| Method and path | Request body | Success |
| --- | --- | --- |
| POST /projects | `{"name":"Atlas","description":"Shared tools"}` | 201 project with creator role OWNER |
| GET /projects | — | 200 page of caller's projects |
| GET /projects/{id} | — | 200 project with caller's role |
| PATCH /projects/{id} | `{"description":null}` | 200 updated project |
| DELETE /projects/{id} | — | 204 empty |
| GET /projects/{id}/members | — | 200 page of memberships |
| POST /projects/{id}/members | `{"user_id":"<registered-user-uuid>","role":"VIEWER"}` | 201 membership |
| PATCH /projects/{id}/members/{user_id} | `{"role":"MEMBER"}` | 200 membership |
| DELETE /projects/{id}/members/{user_id} | — | 204 empty |
| POST /projects/{id}/transfer-ownership | `{"user_id":"<existing-member-uuid>"}` | 200 recipient membership with OWNER role |

Example project list response:

```json
{"items":[{"id":"874abdfa-185d-4911-a811-32a25fbe5778","name":"Atlas","description":"Shared tools","role":"OWNER","created_at":"2026-11-28T10:00:00Z","updated_at":"2026-11-28T10:00:00Z"}],"next_cursor":null}
```

Both lists accept `limit` (1–100, default 50) and `cursor`. Pages sort by ascending
project UUID or member user UUID. A null cursor ends the list. Each page reflects
current memberships. Membership responses contain only project ID, user ID, role and
timestamps. Names are trimmed, required and limited to 120 characters. Descriptions
allow 2,000 characters. PATCH accepts either or both fields. An explicit null clears
the description. Unexpected body fields return 422.

Assignment takes immediate effect. A registered user supplies their UUID privately,
for example from their own current-user response. Administrators can assign regular
roles to known active accounts. The API provides no email search, public directory,
invitation or acceptance workflow. A duplicate assignment returns 409. An unknown
or inactive assignment target returns 404 after permission checks.

Missing or invalid sessions return 401. A nonmember receives the same 404
`project_not_found` as a nonexistent project. An existing member with insufficient
permissions receives 403. A missing target membership returns 404. Self-transfer and
transfer to an inactive member return 409. Invalid UUIDs, role names and field values
return 422. Assigning OWNER through ordinary membership routes returns 403.

A transfer changes both memberships in one transaction and records the former owner
as actor and the recipient as target. Deletion permanently removes the project and
its memberships, repository registrations and snapshot metadata in one transaction.
Audit history survives. Future stored content needs a cleanup policy. [Permission matrix](ARCHITECTURE.md#project-permissions)

## Repository registration

Use the collection and item paths in the endpoint table with a bearer token.

| Method | Input | Success |
| --- | --- | --- |
| POST collection | `{"name":"Tools","source_type":"GITHUB","source_url":"https://github.com/Octo/Tools.git","requested_ref":"main"}` or `{"name":"Archive","source_type":"ZIP_UPLOAD"}` | 201 record |
| GET collection | Optional UUID cursor and limit 1–100, default 50 | 200 page ordered by ascending UUID |
| GET item | Repository UUID | 200 record |
| PATCH item | Name, description or both. A null description clears it. | 200 record |
| DELETE item | Repository UUID | 204 empty |

Records include `id`, `project_id`, `created_by`, name, nullable description,
source type, nullable URL/ref, status and UTC creation/update timestamps.
Name is trimmed, starts with an ASCII letter or digit, permits letters, digits,
spaces, dots, underscores and hyphens, and is limited to 120 characters.
Description is optional and limited to 2,000 characters.
GitHub URLs require HTTPS and exactly github.com/owner/repository. A trailing
slash and one .git suffix are optional. The canonical URL is lowercase.
Credentials, ports, encoded paths, query strings and fragments are rejected.
Refs accept up to 255 ASCII letters, digits, underscores, dots, slashes and
hyphens. Start with a letter, digit or underscore. Empty components, dot-prefixed
components, consecutive dots, .lock component suffixes and trailing dots are rejected.
ZIP registrations take neither a URL nor a ref. Source identity is fixed at creation.

Missing authentication returns 401. Insufficient project role returns 403.
Invisible projects and unknown or mismatched items return 404. Case-insensitive
name collisions within a project return 409 (`repository_exists`). Multiple names
may reference the same upstream, including different refs. Invalid fields, IDs,
cursors or client-assigned lifecycle states return 422. Errors follow the standard
problem-details envelope. Snapshot writes have no public endpoint.

## Manual project walkthrough

1. Migrate the local API to head and start it with a signing key as described in the README.
   Use the local FastAPI `/docs` or an API client. Register two test users and save their
   UUIDs. Log in to each account with `X-CSRF-Protection: 1` and retain each access token.
2. Authorize as the first user and create Atlas with the POST body above. Copy the
   response ID. Confirm the creator is OWNER and the members list contains one entry.
3. As the second user, list projects and try the Atlas detail URL. Expect an empty list
   for a fresh account and 404 on the detail URL.
4. As the owner, add the second UUID as VIEWER. As the viewer, read Atlas (200) and
   try to edit its name (403). As the owner, change that membership to MEMBER, then
   transfer ownership to it. Read Atlas with both tokens to confirm OWNER and ADMIN.
5. Try deletion as the former owner (403), then delete as the new owner (204).
   Both accounts should now receive 404 on the detail URL.

### Structural analysis runs

Analysis runs include source reference, status, snapshot identity, analyzer version, counts,
timestamps, and safe failure information. File/symbol/node/edge responses include run-scoped
identity, display data, and applicable provenance/evidence.

Submit `{"snapshot_id":"<uuid>"}` or `{"repository_source_id":"<uuid>","ref":"main"}` with an `Idempotency-Key`. A repository selector picks the newest published matching snapshot. Optional ref matches a stored commit SHA or an explicitly requested ref from a successful GitHub import. When both IDs are supplied they must match. The first request returns 202 and matching replays return 200 with the same run. A changed request with the same key returns 422.

The response includes the run and snapshot IDs, digest, source revision, analyzer version, configuration, timestamps, safe error code, counts and a diagnostic summary. Counts are null until publication. Poll until `completed`, `failed` or `cancelled`. List runs newest first with `cursor` and `limit` (default 20, maximum 100). Queued cancellation returns 200 and pending cancellation returns 202.

### Static execution flows (Phase 7)

All routes below are relative to `/api/v1/projects/{project_id}/analysis-runs/{run_id}/flow`. Reads require VIEWER. Generation, cancellation and retry require MEMBER. A concealed project returns 404 and incomplete structural analysis returns 409.

| Method | Suffix | Result |
| --- | --- | --- |
| POST | (root), `/retry`, `/cancel` | Durable lifecycle. Submit/retry accept Idempotency-Key and return 202 for a new job. A replay returns 200. |
| GET | `/status`, `/summary` | Lifecycle including `not_started`, or published counts and version |
| GET | (root), `/traversal` | Projection with optional `center_node_id`, `direction=in/out/both`, `depth`, `kind`, `resolution`, `max_nodes` and `max_edges`. Includes applied limits, truncation and one BFS witness per reached node. |
| GET | `/routes`, `/entry-points` | Stable-ID cursor pages with limit 1–100, next cursor and truncation |
| GET | `/nodes/{id}/callers`, `/nodes/{id}/callees` | One-hop incoming or outgoing call sites |
| GET | `/relationships/{id}` | Call or handler expression, endpoints, evidence, resolution, confidence and source span |

A published flow is required for all data queries. Unknown targets serialize as JSON null. Source offsets and points are zero-based. [Phase 7 milestones](docs/PHASE_7_MILESTONES.md)

### Dependency graph and explorer APIs (Phase 5)

All explorer and graph routes verify project membership (`VIEWER` for reads, `MEMBER` for graph generation/cancel/retry; nonmembers receive `404 project_not_found`) and require a completed structural run (`409 analysis_not_complete` otherwise). Graph query routes require a published immutable graph (`404 graph_not_found` if never requested, `409 graph_not_complete` if queued, running, failed, or cancelled).

- `POST /graph` queues a durable `DEPENDENCY_GRAPH` job (`202`), replays idempotently (`200`) with `Idempotency-Key`, returns an already completed graph (`200`), or rejects concurrent active submissions (`409 graph_in_progress`).
- `GET /graph` returns a bounded React Flow projection supporting `center_node_id`, `depth` (`1..GRAPH_MAX_TRAVERSAL_DEPTH`, default `1`, `422 traversal_depth_exceeded` above cap), `direction` (`in`, `out`, `both`), `kind`, `edge_kind`, `exclude_type_only`, `max_nodes` (`1..500`, default `200`), and `max_edges` (`1..2000`, default `500`). Responses always include applied `limits` and `truncated`.
- `GET /graph/nodes`, `GET /graph/edges`, `GET /files`, and `GET /symbols` enforce `limit` (`1..100`, default `50`) and deterministic keyset `cursor` pagination. `GET /files/{path}` rejects path traversal (`../`) and never exposes internal storage directories. `GET /graph/edges/{edge_id}` returns full resolution status, confidence (`high`, `medium`, `low`, `none`), source line/column spans and evidence text. [Full Phase 5 specification](docs/PHASE_5_MILESTONES.md)

AI message creation accepts `content` and optional `selected_node_ids`; selected IDs must
belong to the conversation run. The response contains assistant content plus navigable
citations (`node_id`, `file_id`, line range). The first release is non-streaming. Provider
failures have safe retryable/non-retryable codes and no provider internals.

## Authentication sessions

The following sequence also serves as a manual smoke test. Start the migrated API over
HTTPS, configure its signing secret, and register a disposable account as described
above. Use an HTTP client with an in-memory cookie jar. Keep access tokens in memory.

| Step | Request | Expected response |
| --- | --- | --- |
| 1 | POST `/api/v1/auth/login` with JSON `{"email":"person@example.com","password":"a long unique passphrase"}` | 200, `{"access_token":"<JWT>","token_type":"bearer","user":{…}}` and a `devtrace_refresh` cookie. `user` (Phase 14, additive) is the same object `GET /auth/me` returns |
| 2 | GET `/api/v1/auth/me` with `Authorization: Bearer <JWT>` | 200, the same six public user fields returned by registration |
| 3 | POST `/api/v1/auth/refresh` with the cookie and an empty body | 200, a new access token and `user` (as in step 1), and a replacement cookie with the original family expiry |
| 4 | POST `/api/v1/auth/logout` with the replacement cookie and an empty body | 204, empty body, cookie cleared. Repeating the request returns 204 |
| 5 | Repeat step 2 using either access token | 401 after the logout transaction commits |

Send `X-CSRF-Protection: 1` on each of the three POST operations. Browser forms cannot
set this custom header. Cross-origin scripts require a successful credentialed CORS
preflight. Any supplied Origin must exactly match a trusted origin in `CORS_ORIGINS`.
Use same-site HTTPS for the UI and API and include credentials on browser requests.
The host-only refresh cookie uses HttpOnly, Secure, SameSite=Strict and Path=/api/v1/auth
under the default API prefix. Auth responses with credentials or user data use no-store.

The HS256 key comes from `JWT_SIGNING_SECRET` (minimum 32 characters, generate with a
cryptographic random source). Without the key, issuance fails closed with 503.
`JWT_ISSUER` and `JWT_AUDIENCE` default to devtrace and devtrace-api. Access JWTs carry
sub, sid, jti, iat, exp, iss, aud and type=access. Their lifetime is capped by both
`ACCESS_TOKEN_MINUTES` (15) and the absolute `REFRESH_SESSION_DAYS` deadline (7 days).
Changing the key immediately invalidates outstanding access tokens. Active refresh
sessions can obtain tokens signed with the new key.

Each opaque refresh token contains 256 random bits. PostgreSQL retains its digest and
rotation time. A reused token revokes the whole login session, including its access tokens.
Other logins remain usable. Serialize refresh calls per session, including across tabs.
A lost successful refresh response followed by retrying the old cookie requires a fresh login.
Logout also accepts a previously issued token from that family.

| Status | Meaning |
| --- | --- |
| 401 | Invalid credentials, access token, or refresh session |
| 403 | Missing CSRF header or untrusted Origin |
| 422 | Invalid login body |
| 429 | Login budget exhausted. Retry-After gives seconds |
| 503 | Signing key unavailable |

The login budget defaults to 10 attempts per client address per 900 seconds
(`LOGIN_RATE_LIMIT`, `LOGIN_RATE_WINDOW_SECONDS`). A second budget of 20 attempts per
account over the same window (`LOGIN_ACCOUNT_RATE_LIMIT`) applies whatever the client
address, is keyed by a SHA-256 digest of the normalized email, and treats unknown accounts
identically. Once it is spent, the correct password also receives 429 until the window
expires; this bounds distributed guessing at the cost of a temporary, targeted lockout.
Configure trusted proxy handling at
deployment so the ASGI client address represents the caller. Audit records include login
success/failure, successful rotation, detected reuse and logout. Session state changes
and their audit events commit together.

## Browser authentication and communication

The browser posts registration fields and returns to login on 201. Login sends the CSRF
header and credentials, holds the returned access token in memory, then loads `/auth/me`.
A reload runs one refresh followed by `/auth/me` before rendering protected content.
Login redirects accept only known internal dashboard and project paths.

Each protected Axios request gets a request UUID and bearer header. On 401, requests
in one tab share a refresh promise. A late 401 for an already-replaced token uses the
new token. Each eligible request can retry once. Cookie endpoints use a separate
credentialed client with no response retry interceptor. Login, refresh and logout all
send `X-CSRF-Protection: 1` and acquire the same origin-scoped Web Lock. Different tabs
may rotate sequentially, each using the browser's most recent HttpOnly cookie. Serve
one frontend origin per shared cookie. Browsers without Web Locks require a supported
browser for session access and issue no automatic refresh.

A localStorage marker contains only a sign-in/sign-out flag and random change ID.
Storage events invalidate other tabs. Requests check the marker and their in-memory
session generation before returning data or retrying. A failed or ambiguous refresh
blocks further automatic rotation until explicit login. A logout immediately clears
the current view and propagates invalidation when its lock is acquired. Network failure
shows that server revocation is unconfirmed. Access tokens and passwords stay out of
persistent storage and URLs. Explicitly requested user data lives in component memory.

Access tokens are short-lived JWT JSON responses. Refresh tokens are opaque, server-hashed,
rotated `HttpOnly`, `Secure`, `SameSite` cookies scoped to the common auth path. Login uses
generic failures to prevent enumeration. Additive API fields are compatible; breaking
changes get a new version prefix. FastAPI OpenAPI becomes the authoritative machine-readable
contract after Phase 1.

## Staged uploads and snapshot reads

POST /projects/{project_id}/repositories/{repository_id}/upload takes multipart
field file, requires Owner/Admin and ZIP_UPLOAD, and returns 201 with upload_id,
repository_id and status STAGED. Submit the receipt as a job to process it.
Oversize uploads return 413 and invalid framing 422.

GET /projects/{project_id}/repositories/{repository_id}/snapshots and its
/{snapshot_id} item require membership and verify every parent identifier.
Pagination uses UUID cursor and limit 1–100. Safe fields are id, repository_id,
source_revision, content_digest, file_count, total_size and created_at.
Unknown or mismatched identifiers return 404. Physical paths are excluded.

## Durable import jobs

POST `/repositories/{repository_id}/jobs` requires Owner or Admin. GitHub registrations
accept `{"requested_ref": "..."}` (optional; defaults to the registered ref, otherwise
the default branch). ZIP registrations require `{"upload_id": "<receipt>"}` and no ref.
New jobs return 201. Idempotent replays return 200 with the original job.

| Field | Meaning |
| --- | --- |
| `kind` | `GITHUB_IMPORT` or `ZIP_IMPORT` |
| `status` | `QUEUED`, `RUNNING`, `SUCCEEDED`, `FAILED`, `CANCELLED` |
| `stage` | Last stage the worker reported: `QUEUED`, `ACQUIRING`, `EXTRACTING`, `PUBLISHING`, `COMPLETE` |
| `attempt_count`, `max_attempts`, `available_at` | Retry budget and the earliest next attempt |
| `cancel_requested` | Cancellation is pending at the next checkpoint |
| `error_code`, `error_retryable` | Stable safe code of the last failure |
| `snapshot_id`, `resolved_revision` | Result snapshot and pinned GitHub commit |
| `retry_of_id` | Job this one retries |
| `attempts` (detail only) | `number`, `outcome`, `error_code`, `started_at`, `finished_at` |

Lease owners and fencing tokens are internal and never returned. Lists are newest first
with a job UUID cursor (default 20, maximum 100). Mismatched project, repository or job
identifiers return 404. Clients should poll the detail resource with backoff and stop at
a terminal status.

| Status and code | Meaning |
| --- | --- |
| 409 `import_in_progress` | The repository already has a queued or running job |
| 409 `upload_unavailable` | Receipt missing, consumed or scoped to another repository |
| 409 `job_finished`, `job_not_retryable` | Cancel or retry does not apply in the current state |
| 422 `idempotency_key_reused`, `invalid_idempotency_key`, `invalid_job` | Key or body conflict |
| 429 `job_limit` | `JOB_MAX_ACTIVE_PER_PROJECT` reached |

Execution is at least once with fenced, transactional publication. [Guarantees, retries and retention](docs/PHASE_3_MILESTONES.md#m4-durable-jobs-and-workers)
