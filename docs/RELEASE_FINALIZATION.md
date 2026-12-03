# Release finalization — DevTrace 0.9.0-rc.1

| | |
| --- | --- |
| Release candidate | **0.9.0-rc.1** (npm / SemVer), **0.9.0rc1** (Python / PEP 440) |
| API | `v1` |
| Migration head | `20261205_0011` |
| Base | `main` at `e4d616f` (Phase 15, #53), branch `feature/release-finalization` |
| Checked | 2026-12-04 on Windows 11, PostgreSQL 18.6, Python 3.11.9 and 3.14.2, Node 24.19.0, Chrome |

Nothing was committed, merged, tagged, published or deployed, and no remote branch, PR or release was changed. Every
database was a disposable loopback `*_test` database and was dropped after use.

**Verdict:**
- **Software release candidate:** ready, pending owner approval and the owner inputs listed at the end.
- **Public production deployment:** **BLOCKED**. There is no Linux host or domain.

## 1. Release history and version decision

| Release | Tag | Published | Points to | Package metadata in that commit |
| --- | --- | --- | --- | --- |
| v0.8.0, "DevTrace — Project AURA" | annotated `v0.8.0` | 2026-11-30, GitHub release, no assets | `0eee93d` on `aura/03-09-complete-transformation` | `0.1.0` (frontend and Python) |

Findings:
- The `v0.8.0` tag object is **not** on `main`. Its tree is byte-identical to `main` commit `573f5d3` (#32, the squash
  merge of the same work), so the release content is on `main`. Only the tag's commit lives on a side branch, kept
  reachable by the tag.
- The release body lists PRs #1–#31. The tree also contains #32's content, because the tag was cut from that branch.
- Migration head at v0.8.0: `20261203_0009`.
- The previous candidate number, `0.2.0-rc.1`, was never published and would have sorted **below** the published
  `0.8.0`. The candidate is therefore **0.9.0-rc.1**.

Changes made:

| File | Change |
| --- | --- |
| `backend/pyproject.toml`, `backend/app/__init__.py` | `0.9.0rc1` |
| `frontend/package.json`, `frontend/package-lock.json` (both version fields) | `0.9.0-rc.1` |
| `backend/tests/test_release.py` | New: the version must be newer than the latest published release (`LATEST_PUBLISHED = "0.8.0"`). The changelog's first section and the release-notes title must name the package version. The `[0.8.0]` history must stay in the changelog |
| `CHANGELOG.md` | Split into `[0.9.0-rc.1] — Unreleased` (Phase 8 onward) and `[0.8.0] — 2026-11-30` (everything up to AURA 3–9), with compare links. Existing entries were moved, not rewritten |
| `docs/RELEASE_NOTES.md` | Retitled. Adds the changes since v0.8.0, upgrading from v0.8.0 (applies `0010` and `0011`), and rollback to v0.8.0: restore the backup, or `alembic downgrade 20261203_0009`, which **drops all AI conversations** |
| `README.md`, `SECURITY.md`, `DEVELOPMENT_STATUS.md`, `ROADMAP.md`, `docs/README.md`, `scripts/release.py` | Version, status and links. SECURITY now marks v0.8.0 and earlier unsupported |
| `docs/PHASE_15_MILESTONES.md` | A note that the candidate was renumbered. The measurements stay as recorded |

Earlier phase reports (Phases 10–15) keep the `0.2.0-rc.1` name where they record what was measured at the time.

## 2. Matrix

| # | Item | Result | Evidence |
| --- | --- | --- | --- |
| 1 | Releases and tags inspected; version aligned to 0.9.0-rc.1 | PASS | Section 1. `release.py versions` agrees, and `test_release.py` passes (4 tests) |
| 2 | README, changelog, release notes, version tests and documentation consistent | PASS | No `0.2.0` remains outside historical phase records and the renumbering notes |
| 3a | Dependency locks | PASS | Both locks regenerate with identical requirements and hashes from the recorded tested versions. Fresh Python 3.11 install from `requirements.lock` with `--require-hashes`: `pip check` clean. `pip-audit` on both locks: no known vulnerabilities |
| 3b | Reproducible release artifacts and checksums | PASS (after a fix) | Two builds were byte-identical. `release.py verify` and the standard `sha256sum -c SHA256SUMS` both pass. **Fixed:** a Windows build wrote `SHA256SUMS` with CRLF line endings, so `sha256sum -c` failed. Section 3 |
| 3c | Clean installation from the release candidate | PASS (AI-disabled workflow) / PARTIAL (AI answer) | Empty directory: Python 3.11 venv from `requirements.lock` (`--require-hashes`), `pip check` clean, installed version `0.9.0rc1`, `npm ci` (467 packages). Migrations, diagnostics, real-browser workflow, `backup.py` twice, and restore of 23 tables / 299 rows identical with verification clean. The Groq 20B strict-schema browser run returned `ai_invalid_output` (known limitation, section 6) |
| 4 | Repository cleanup report | PASS (report only) | Section 4. Nothing deleted |
| 5 | Code of Conduct contact | **OWNER INPUT** | Section 5. No contact was invented |
| 6 | Groq strict-schema configuration kept; AI and mobile limitations documented | PASS | Section 6 |
| 7a | Backend suite, owner role, Python 3.11 | PASS | 471 passed, 9 skipped (616 s), including the new version tests |
| 7b | Backend suite, least-privilege runtime role, Python 3.14 | PASS | 472 passed, 8 skipped (413 s) |
| 7c | Frontend: clean `npm ci`, lint, typecheck, tokens, unit tests, build | PASS | 467 packages. 116/116 tests. Entry chunk 291.15 kB (99.21 kB gzip), unchanged |
| 7d | Browser regression suite (fixture API, desktop and mobile) | PASS | 29/29, sequential (`E2E_WORKERS=1`) |
| 7e | Ruff, `npm audit` (production, low) and (all, high), `pip-audit` | PASS | All clean / 0 vulnerabilities |
| 8a | Linux install, systemd, crash and reboot recovery | BLOCKED | No Linux host |
| 8b | Domain, Caddy/TLS, HSTS/CSP, firewall, certificate renewal | BLOCKED | No domain or public host |
| 8c | Backup timer, log rotation, off-host copies | BLOCKED | No systemd host. The backup script was drilled in the clean install |
| 8d | Production-hardware capacity | BLOCKED | No production hardware |
| 9 | Mobile explorer LCP ≤ 2.5 s | **FAIL (known)** | 4.28 s median (Phase 15). Needs an architectural change. Section 6 |

## 3. Release artifacts

Build: `npm ci && npm run build` in `frontend/`, then `python scripts/release.py build --out release/`.

| Artifact | SHA-256 (this working tree) |
| --- | --- |
| `devtrace-0.9.0-rc.1-source.tar.gz` | In the build's `SHA256SUMS`. It cannot appear here, because the archive contains this document |
| `devtrace-0.9.0-rc.1-frontend-dist.tar.gz` | `b159073e32964440c0655414e8b72903917dac9a8f77650b7e2849059379a1b1` |

A commit changes the source archive's timestamp (the HEAD commit time) and therefore its checksum. **Build the
published artifacts from the merged commit**, and publish the `SHA256SUMS` produced there.

**Checks:**
- Two consecutive builds produced identical `SHA256SUMS`.
- Both `python scripts/release.py verify` and `sha256sum -c SHA256SUMS` report OK.
- `SHA256SUMS` contains 0 CR bytes.
- The source archive contains no `.env`, `.local/`, keys, `node_modules`, virtual environments or build output.

**Fix in this round:** `scripts/release.py` wrote `SHA256SUMS` with `write_text`. On Windows that produces CRLF, so
`sha256sum -c` looked for `name
` and failed, even though `release.py verify` passed. It now writes LF on every
platform.

**Clean install (artifacts only, empty directory):**
1. `tar --force-local -xzf` both archives.
2. `py -3.11 -m venv`, then `pip install --require-hashes --no-deps -r backend/requirements.lock`, then
   `pip install --no-deps --no-build-isolation -e ./backend`, then `pip check`.
3. `npm ci`.
4. AI-disabled acceptance:
   - migrations
   - `app.diagnostics`
   - real-browser register, import, analyse, explore, flows and AI-disabled states
   - `scripts/backup.py` twice: the second run copied 0 new snapshots and pruned 1 backup
   - `pg_restore` into a fresh database: 23 tables, 299 rows identical, `reconcile --verify` with 0 failures
5. One run with the recommended Groq 20B strict-schema configuration. The workflow completed to the AI step, and the
   answer failed with `ai_invalid_output` (section 6).

## 4. Repository cleanup report

Recommendations only. Commands are listed for the owner to run after review. Nothing was run against GitHub.

### Pull requests

| PR | State | Finding | Recommendation |
| --- | --- | --- | --- |
| **#50** "perf: complete Phase 12 VELOCITY optimization" (`feature/phase-12-velocity`) | Open | **Redundant.** Its head `9c5262b` is an ancestor of #51's head `afa9f9f`, and #51 was squash-merged as `3249965`. Every #50 commit is already in `main`. Merging it now would only conflict (CHANGELOG, roadmap) | Close without merging, with a comment pointing to #51. Then delete `origin/feature/phase-12-velocity` |

### Dependabot (14 open PRs, all from 2026-11-28 to 2026-11-30, before the hashed locks)

| PR | Update | Recommendation |
| --- | --- | --- |
| #4, #5 | vitest (and `@vitest/mocker`) 2.1.9 → 5.1.2 | **Superseded:** `main` already has vitest ^5.1.2. Close |
| #26 | vite 5.4.21 → 8.4.0, vitest → 5.1.2 | **Superseded:** `main` already has vite ^8.4.0. Close |
| #35, #37, #38, #39, #36 | `actions/setup-node` 7, `checkout` 7, `setup-python` 7, `upload-artifact` 7, `download-artifact` 8 | Review together after this release. Upload and download artifact versions must stay compatible. The first CI run after merging proves them |
| #41 | httpx `<0.29` → `<0.30` | After the release. **Both lock files must be regenerated** (CONTRIBUTING), or `test_hashed_locks_cover_every_runtime_dependency` and the hashed install fail |
| #40 | tree-sitter 0.25.2 → 0.27.0 | After the release, with care. Parser output underpins the immutable `structural-2` results. Needs the language fixtures, a lock regeneration, and an analyzer-version decision if output changes |
| #42 | ESLint 9 → 10, TypeScript 5.7 → 7.0 | Defer. Both are major toolchain changes and need their own PR |
| #43 | `@testing-library/jest-dom` 6 → 8, jsdom 25 → 31 | Defer. Major test-environment changes, test-only |
| #44 | `@xyflow/react` 12 → 13 | Defer. A major version of the explorer canvas, which needs the browser suite and accessibility checks |
| #46 | lucide-react 0.468 → 1.84 | Defer. A major version, so icon names may change |

Dependabot rebases its PRs on request (`@dependabot rebase`). Every PR predates the Phase 15 CI change and will rerun
against the hashed-lock pipeline.

### Branches

| Branch | Where | Finding | Recommendation |
| --- | --- | --- | --- |
| `origin/feature/phase-12-velocity` | remote | Contained in `main` through #51 | Delete after closing #50 |
| `fix/auth-origin-diagnostics` | local and remote | Its head is contained in merged #28 | Delete both |
| `feature/phase-11-sentinel`, `-13-fortress`, `-14-orbit`, `-15-genesis` | local | Tree-identical to their squash merges (`c714c49`, `3249965`, `42f0b88`, `e4d616f`) | Delete locally |
| `feature/phase-12-velocity` and 15 older branches (`auth-sessions`, `project-rbac`, `frontend-auth`, `repository-management`, `github-integration`, `repository-snapshots`, `phase-3-completion`, `structural-analysis`, `dependency-graph`, `execution-flow`, `grounded-ai`, `atlas-production-hardening`, `launch-release-readiness`, `aura-ui-ux`, `aura/02-visual-foundation`) | local | Each head is an ancestor of a merged PR's head (#3–#51) | Delete locally |
| `feature/architecture-explorer` | local | One commit past #25's head (`621ec08` "error fixed"). 19 of its 20 added lines are in `main`, carried by a later PR | Delete locally after a glance at `621ec08` |
| `aura/03-09-complete-transformation` | local | Holds the `v0.8.0` tag commit. The **tag** keeps it reachable | Safe to delete the branch. **Never delete the `v0.8.0` tag** |
| `aura/release-verification` | local | Unmerged: a superseded Docker/nginx release variant from 2026-11-30 | Owner review, then delete |
| `backup/aura-before-merge` | local | A safety copy from before the AURA merge. Its head is contained in merged #32 | Delete |
| **`feature/prism-multi-provider-ai`** | local only | **Contains unpushed, unmerged work:** commit `2d45c64` "implemented gemini" (2026-12-02), 12 files. It adds a per-request answer schema (citations limited to the request's evidence IDs, at least one `uncertainty` entry), billed-usage recording on rejection, and `docs/PRISM_ACCEPTANCE.md`. Only 1 of its 28 added code lines is in `main` | **Do not delete.** Review it. Its per-request schema targets the remaining GPT-OSS 20B failure mode. It would be a separate, verified change after this release, not part of this candidate |

The `feature/release-finalization` branch (this work) is current.

### Unsupported Docker files

`docker-compose.yml`, `.dockerignore`, `backend/Dockerfile` and `frontend/Dockerfile` have not changed since
Phase 1 (2026-11-08). They are not part of the supported path, and several details conflict with it:
- The frontend image uses `node:20` (DevTrace requires Node 22+) and runs the Vite **dev** server.
- The backend image runs `pip install .` without the hashed lock, has no worker service or migration step, and runs
  uvicorn on `0.0.0.0`.

Recommendation: remove them in a follow-up PR (also update the one line in `design-system/MASTER.md` that mentions
the frontend image), or move them to `contrib/docker/` with a "community, unsupported" notice. The release notes
already say they are unsupported.

### Secrets and temporary files

Unchanged from Phase 15:
- The only key-shaped strings are deliberate fakes in tests.
- `.env`, `.local/` and `release/` are ignored and never packaged.
- No temporary files are tracked.

## 5. Code of Conduct contact (owner input required)

[CODE_OF_CONDUCT.md](../CODE_OF_CONDUCT.md) adopts Contributor Covenant 2.1. Under "Reporting and enforcement" it
asks reporters to use "a contact method they [the maintainers] have published on their GitHub profile", or GitHub's
reporting tools. There is **no private enforcement contact** in the repository.

The Covenant's enforcement section expects one. The owner should choose a monitored private address (for example a
project alias) and add it to that section. A GitHub private vulnerability report is not suitable for conduct
reports. No address was added or invented here.

## 6. AI configuration and known limitations

**Recommended AI configuration (kept as verified):**

```ini
AI_PROVIDERS=groq
AI_MODELS=groq:openai/gpt-oss-20b,groq:openai/gpt-oss-120b
AI_DEFAULT_MODEL=groq:openai/gpt-oss-20b
AI_RESPONSE_FORMAT=json_schema
```

This configuration is documented in the README, OPERATIONS, AI_PROVIDERS and the release notes. The clean-install
acceptance below uses it.

**AI limitations:**
- **GPT-OSS 20B with `json_schema`:** across all real-question requests (Phase 15 and this round), 17 of 20 were
  cited and 0 were rejected by the validator. 3 returned `ai_invalid_output`, which the reader sees as an error and
  can retry. Without `json_schema`, 4 of 14 were rejected (missing `uncertainty`).
  - This round's requests: 1 browser run from the clean install (`ai_invalid_output`) and 5 structural replays (all
    5 cited).
  - A further 5 replays hit Groq's free-tier **daily** token quota (HTTP 429, `ai_provider_quota_exhausted`). So the
    source of `ai_invalid_output` (Groq's strict-schema check or local output parsing) is still unidentified.
  - Unpushed commit `2d45c64` (section 4) contains a per-request schema aimed at this failure mode.
- **GPT-OSS 120B:** 17 of 20 fixture evaluations were cited. 2 impact answers were rejected for lacking a
  relationship witness.
- **Answers are never shown uncited.** Validation is unchanged.
- **OpenAI** (quota exhausted on the test account; `gpt-4o-mini` retires 2027-01-14) and **Gemini** (no key) remain
  integrated but disabled until verified.
- **Retries:** no automatic retry on `ai_invalid_output`, because a retry would be billed again.
- **Free-tier quota:** a free-tier Groq key exhausts GPT-OSS 20B's daily token quota after a few dozen
  real-question requests (about 4–7k tokens each). Production use needs a paid tier, or budgets set to match
  (`AI_*` budget settings, AI_PROVIDERS.md).

**Mobile performance:**
- Explorer, simulated mid-range phone (Lighthouse 12.8.2): median performance 63, LCP 4.28 s (targets ≥ 90 and
  ≤ 2.5 s).
- The cost is main-thread style, layout and React rendering, not download size: parse and compile take 25 ms. A
  data-prefetch experiment gave no gain.
- Desktop and unthrottled loads are about 1 s.
- Meeting the target needs an app shell or server rendering for the explorer's first paint.

## 7. Final release checklist

**Software release (0.9.0-rc.1):**

- [x] Version metadata aligned (`0.9.0-rc.1` / `0.9.0rc1`) and newer than the published `v0.8.0` (enforced by a test).
- [x] Changelog keeps the `0.8.0` history. Release notes cover upgrade and rollback from v0.8.0.
- [x] Hashed locks reproducible, installable and audited.
- [x] Release artifacts reproducible with `SHA256SUMS`. A clean install from them passes.
- [x] Backend (owner and runtime role), frontend, browser suite, lint, audits: see the matrix.
- [x] Groq strict-schema configuration documented. AI and mobile limitations documented.
- [ ] **Owner:** add a private Code of Conduct contact (section 5).
- [ ] **Owner:** accept the mobile LCP gap for this candidate, or defer the release.
- [ ] **Owner:** approve commit and PR. Hosted Linux CI must pass, including the first Linux hashed-lock install.
- [ ] **Owner:** merge. Then, from the merge commit: `npm ci && npm run build`, `python scripts/release.py build`,
      `python scripts/release.py verify release/`.
- [ ] **Owner:** create the annotated tag `v0.9.0-rc.1` on the merge commit and publish a GitHub **pre-release** with
      both archives and `SHA256SUMS`, using RELEASE_NOTES.md as the body.
- [ ] After publishing: set `LATEST_PUBLISHED` in `test_release.py` when the next version is prepared.

**Production deployment (separate, BLOCKED):**

- [ ] Linux host: OPERATIONS.md sections 2–6 run verbatim, plus crash, reboot and limit enforcement.
- [ ] Domain: TLS issuance and renewal, HSTS/CSP, forwarded-address trust, firewall.
- [ ] Backup timer for at least two days, off-host copies, measured restore time.
- [ ] Capacity on production-like hardware.

## 8. Owner actions

1. Approve the commit and PR for `feature/release-finalization`.
2. Add a Code of Conduct enforcement contact.
3. Decide on the mobile LCP gap: accept it for 0.9.0-rc.1, or schedule the app-shell work.
4. After merge and CI: build, verify, tag `v0.9.0-rc.1` and publish the pre-release.
5. Close PR #50. Close Dependabot #4, #5 and #26 as superseded. Schedule the others as listed.
6. Delete the merged branches listed in section 4. Keep `feature/prism-multi-provider-ai` until `2d45c64` is reviewed.
   Keep the `v0.8.0` tag.
7. Decide on the Docker files: remove them, or move them to `contrib/`.
8. Provide a Linux host and a domain to unblock 8a–8d. Nothing was purchased.
9. Provide working OpenAI or Gemini keys only if those providers should be enabled. Each needs evaluation and
   real-browser acceptance first.
