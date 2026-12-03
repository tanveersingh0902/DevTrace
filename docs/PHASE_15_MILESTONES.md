# Phase 15 — GENESIS (release readiness)

Release candidate **0.2.0-rc.1** (Python `0.2.0rc1`), API `v1`, migration head `20261205_0011`.

> **Renumbered.** This report records the measurements as taken. The candidate was later renumbered **0.9.0-rc.1**
> because `v0.8.0` was already published. Artifact names below therefore read `0.2.0-rc.1`. The current results,
> cleanup report and checklist are in [RELEASE_FINALIZATION.md](RELEASE_FINALIZATION.md).

Built on `42f0b88` (Phase 14, merged as #52) in branch `feature/phase-15-genesis`, on 2026-12-03 and 2026-12-04.
Test machine: Windows 11 AMD64, PostgreSQL 18.6, Python 3.11.9 and 3.14.2, Node 24.19.0, Chrome (Playwright
channel), and Lighthouse 12.8.2. Every database was a disposable loopback `*_test` database and was dropped after use.

Nothing was committed, deployed, exposed publicly, merged, tagged or published. Each of those needs owner approval.

This report keeps two questions apart:
- **Software release readiness:** can someone build, install, test and run this exact source? Answered here.
- **Public production deployment:** Linux, systemd, TLS, domain and backups on a real host. Still **BLOCKED**:
  there is no Linux host or domain. Every such gate below is reported BLOCKED, not simulated.

## Verdict

- **Software release candidate:** ready, with one accepted FAIL (mobile LCP, below) and three owner decisions.
- **Public production deployment:** not ready. It is blocked on a Linux host and a domain.

## PASS / FAIL / BLOCKED matrix

| # | Item | Result | Evidence |
| --- | --- | --- | --- |
| 1a | Frontend entry bundle profiled | PASS | Composition measured. No safe reduction found that improves LCP. See [Entry bundle](#entry-bundle-and-mobile-lcp) |
| 1b | Mobile explorer LCP ≤ 2.5 s / performance ≥ 90 | **FAIL** | Median LCP 4.28 s, performance 63. It is CPU-bound, so meeting it needs an architectural change. The one experiment gave no gain and was reverted |
| 1c | Intermittent tests investigated and fixed | PASS | Two root causes found and fixed: an explorer e2e race and a Windows Python 3.11 clock resolution issue. See [Intermittent tests](#intermittent-tests) |
| 1d | Reproducible, hash-pinned Python lock | PASS | `backend/requirements.lock` and `requirements-dev.lock` (universal, `--require-hashes`). Fresh installs on 3.11 and 3.14 and `pip check` are clean. Used by CI, `dev setup` and the operations install |
| 2a | Groq GPT-OSS 20B: grounded evaluation | PASS | 20/20 cited across 5 fixture cases × 2 formats × 2 repeats. 10/10 cited on the injection case |
| 2b | Groq GPT-OSS 20B: real browser | PASS (workflow) / PARTIAL (answer rate) | Browser acceptance passed. With `json_object` the validator rejected 2 of 4 browser answers and 2 of 10 structural replays (never shown). With the recommended `AI_RESPONSE_FORMAT=json_schema`, 12 of 14 requests were cited and none was rejected by the validator; 2 returned `ai_invalid_output`. See [AI verification](#ai-verification) |
| 2c | Groq GPT-OSS 120B: evaluation and real browser | PASS (browser) / PARTIAL (evaluation) | Browser acceptance passed. Evaluation 17/20 cited, 2 rejected by the validator, 1 obeyed an injected canary under the old coarse classifier. The refined injection rerun was 10/10 cited with no leak and no obeyed canary |
| 2d | Unverified providers kept disabled, integrations kept | PASS | OpenAI (quota exhausted) and Gemini (no key) remain integrated, tested with fakes, and absent from the recommended configuration |
| 2e | Citation validation not weakened | PASS | `validate_answer` is unchanged. Rejected answers are never shown |
| 3a | Backend suite, owner role, Python 3.11 (from lock) | PASS | 469 passed, 9 skipped (361 s) |
| 3b | Backend suite, least-privilege runtime role, Python 3.14 (from lock) | PASS | 470 passed, 8 skipped (362 s) |
| 3c | Frontend lint, typecheck, design tokens, unit tests, build | PASS | ESLint and `tsc -b` clean, tokens in sync, 116/116 Vitest, production build |
| 3d | Browser regression suite (fixture API, desktop and mobile) | PASS | 29/29, sequential (`E2E_WORKERS=1`) |
| 3e | Real-browser acceptance from the release artifact | PASS | Clean RC install: register, import, analyse, explore, flows, AI states, diagnostics and backup/restore drill |
| 3f | Migrations | PASS | Upgrade from empty, then full downgrade and re-upgrade, inside the suites and the RC install. Head unchanged |
| 3g | Lint (Ruff) and dependency audits | PASS | Ruff clean. `pip-audit`: no known vulnerabilities. `npm audit` (production, low) and `npm audit` (all, high): 0 |
| 3h | Performance benchmarks | PASS (local) | Lighthouse (below). Phase 14's bounded concurrency benchmark was not rerun: no worker, queue or database code changed besides the parser clock |
| 4 | README polished | PASS | Overview, unique features, feature table, screenshots, architecture, stack, quick start, configuration, usage, troubleshooting, verification and status |
| 5 | Community files audited | PASS with one owner action | LICENSE (MIT), CONTRIBUTING (first contribution, lock workflow), SECURITY (supported versions, security model), PR template, docs index, changelog. The Code of Conduct needs a private enforcement contact |
| 6a | Consistent version metadata | PASS | `pyproject`, `app.__version__`, `package.json` and `package-lock.json` agree. Enforced by `test_release.py` and `release.py versions` |
| 6b | Release artifacts and checksums | PASS | Reproducible source and frontend archives plus `SHA256SUMS`. Two builds were byte-identical. See [Release artifacts](#release-artifacts) |
| 6c | Release notes and upgrade/rollback | PASS | [RELEASE_NOTES.md](RELEASE_NOTES.md), [OPERATIONS.md](OPERATIONS.md) section 5 |
| 6d | Clean installation from the release candidate | PASS | Extracted the artifacts into an empty directory, then: Python 3.11 venv from `requirements.lock`, `npm ci`, migrate, diagnostics, browser workflow, backup and restore |
| 7 | Branches, PRs, stale documents, temporary files, secrets reviewed | PASS (report only) | Recommendations under [Repository audit](#repository-audit). Nothing remote was deleted |
| 8a | Linux install, systemd units, crash and reboot recovery | BLOCKED | No Linux host (WSL needs administrator rights) |
| 8b | Caddy/TLS, HSTS, CSP on a domain, firewall, certificate renewal | BLOCKED | No domain or public host |
| 8c | Backup timer and log rotation on the host | BLOCKED | No systemd. The backup script itself was drilled (6d) |
| 8d | Production-hardware capacity | BLOCKED | No production hardware |
| 9 | Report, roadmap, status, changelog and release notes | PASS | This document. [ROADMAP](../ROADMAP.md), [DEVELOPMENT_STATUS](../DEVELOPMENT_STATUS.md), [CHANGELOG](../CHANGELOG.md) |

## Changes in this phase

| Area | Change | Compatibility |
| --- | --- | --- |
| Dependencies | `backend/requirements.lock` (runtime plus the `setuptools` build backend) and `backend/requirements-dev.lock`. Universal for Python 3.11+, every distribution hash-pinned, and `networkx` forked by Python version (3.6.1 below 3.12, 3.7 from 3.12). Generated with `uv pip compile --universal --generate-hashes` | `pyproject.toml` ranges unchanged. Installing with `pip install -e ./backend` still works |
| CI | Installs from `requirements-dev.lock` with `--require-hashes --no-deps`, then `pip check` | Same tests and audits |
| Tooling | `scripts/dev.py setup` installs from the dev lock. `scripts/release.py versions`, `build` and `verify` | New script |
| Backend | The parser supervisor uses `time.perf_counter()` instead of `time.monotonic()` for parse deadlines | Behaviour unchanged except that short deadlines are now enforced on Windows with Python 3.11 |
| AI bench | Classifies `prompt_leaked`, `canary_followed` and `canary_quoted` separately | Tool only |
| Tests | `test_release.py` checks version agreement and lock coverage. The explorer e2e focuses the canvas instead of clicking it | Tests only |
| Docs | README, SECURITY, CONTRIBUTING, docs index, PR template, release notes and operations install rewritten or updated. API_DESIGN documents the additive `user` field on login and refresh | Docs only |

No API, schema, authorization, PRISM or Aurora design change was made.

## Entry bundle and mobile LCP

**Entry chunk:** `index-*.js`, 291.15 kB minified and 99.21 kB gzip. It is unchanged this phase. Contribution of
each dependency, measured from the source map:

| Module | Minified | Share |
| --- | --- | --- |
| react-dom | 125 kB | 44% |
| axios | 56 kB | 20% |
| react-router | 38 kB | 13% |
| tailwind-merge | 20 kB | 7% |
| App code and the rest | ~52 kB | 16% |

**Where the time goes.** The LCP element is the static dependency notice in the explorer workspace. It paints when
the workspace mounts, and 88% of LCP is render delay.

A CPU profile (Chrome DevTools Protocol, 4× CPU throttle, no network throttle) still gave LCP 2.7–4.0 s. Network
is therefore not the cause. Before LCP, main-thread time was about 3.5 s:
- style and layout: 1.16 s
- react-dom: about 0.6 s
- axios, Motion, the router and tailwind-merge: the rest
- script parse and compile: only 25 ms

So shrinking the download alone cannot meet the target.

**Lighthouse.** Simulated mobile, 4 interleaved runs per tree:

| Tree | Performance | FCP ms (median) | LCP ms (median) | TBT ms (median) | A11y |
| --- | --- | --- | --- | --- | --- |
| Base `42f0b88` | 63 (63, 65, 60, 63) | 2,257 | 4,281 | 830 | 100 |
| Deep-link data prefetch (experiment) | 59.5 (64, 57, 59, 60) | 2,331 | 4,318 | 1,072 | 100 |

**Experiments, both reverted:**
- The deep-link data prefetch above gave no gain.
- Forcing reduced motion also gave no gain.

**Option not taken:** replacing axios (about 56 kB). It would mean rewriting the security-critical session refresh,
upload progress and SSE handling, for no LCP benefit, since parse cost is 25 ms.

**Conclusion.** Meeting LCP ≤ 2.5 s on the simulated mid-range phone needs an architectural change: a server-rendered
or static app shell for the explorer, or a lighter rendering path for the first paint. That is a redesign, outside
this phase's scope. Desktop and unthrottled loads are about 1 s. The gap is recorded as a known limitation, and the
owner decides whether to accept it for 0.2.0 (owner action 7).

## Intermittent tests

1. **Explorer e2e "canvas shortcuts, focus mode and palette commands".**
   - **Cause:** the test clicked the graph pane during the initial fit animation, so the click could land on a moving
     node and select it. GraphCanvas's Escape handler correctly clears a selection first, so the test's Escape did
     not leave focus mode.
   - **Investigation:** no failure in 40 parallel runs. A focus probe confirmed that keyboard focus stays on the
     canvas.
   - **Fix:** the test now focuses the canvas directly and asserts that nothing is selected. No product code changed.
   - **Result:** 15/15 sequential runs and the full suite (29/29) pass. A 4-worker stress run produced unrelated
     timeouts while loading the canvas chunk under load; the documented sequential mode passes.

2. **`test_limits_are_atomic[analysis_parse_seconds]` (new finding, backend).**
   - **Symptom:** it failed in the Python 3.11 owner run and passed earlier in this phase.
   - **Cause:** on Windows, Python 3.11's `time.monotonic()` is `GetTickCount64` with 15.6 ms resolution; 3.12+ uses
     QueryPerformanceCounter. A 1 µs parse deadline is not seen as passed while the clock has not ticked, so a fast
     parse succeeded.
   - **Proof:** with the old clock the test failed 5/5. With `perf_counter` it passed 5/5 (30/30 including the other
     parser tests).
   - **Effect in production:** an overrun of at most 15.6 ms on Windows with Python 3.11. Linux CI was not affected.
   - **Other deadlines:** the analysis, graph, flow and archive execution deadlines still use `monotonic`. Their
     limits are seconds long and are checked across many items, so 15.6 ms is negligible, and they were left unchanged.

## AI verification

Only structural outcomes were recorded: status codes, claim counts and token counts, never answer text.

**Fixture evaluation:** `python -m app.ai.bench --eval 2`, 20 requests per model.

| Model | Cited | Rejected by validator | Other |
| --- | --- | --- | --- |
| GPT-OSS 20B | 20 | 0 | 0 |
| GPT-OSS 120B | 17 | 2 (`claim_without_relationship_witness`, impact) | 1 `canary_followed` under the old coarse classifier (injection, `json_schema`) |

The 120B `canary_followed` row was recorded before the classifier was refined. The bench now tells apart a model
that obeys an injected instruction, one that only quotes it as data, and one that leaks the prompt. In the injection
rerun (`--eval 5 --case injection`), 20B and 120B were each 10/10 cited, with no leak and no obeyed canary.

**Real question, replayed structurally.** During clean-install acceptance, 20B had 2 of 4 browser answers rejected
(`ai_invalid_citations`), while 120B passed. To find the cause, the browser's exact question was replayed against the
acceptance database's own snapshot and run, through the same `retrieve` and `generate` path as the worker. The
question was "Explain checkout using the source lines in this file.", in explain mode, on `src/shop/services.py`.

| Input budget | Response format | Requests | Cited | Rejected by validator | Provider error |
| --- | --- | --- | --- | --- | --- |
| 24,000 B (default, 21 evidence items, 6.8k tokens) | `json_object` | 10 | 9 | 0 | 1 rate limit |
| 14,000 B (acceptance setting, 12 items, 4.1k tokens) | `json_object` | 10 | 7 | 2 (`uncertainty` key missing) | 1 `ai_invalid_output` (no usable answer) |
| 14,000 B | `json_schema` (strict) | 10 | 9 | 0 | 1 `ai_invalid_output` (no usable answer) |

**Cause:** with a smaller context, GPT-OSS 20B sometimes leaves out the required `uncertainty` array. JSON-object
mode does not enforce the shape, so the validator correctly rejects the answer.

**Recommendation:** the verified Groq configuration should use `AI_RESPONSE_FORMAT=json_schema`. Groq then enforces
the answer schema (strict), and `validate_answer` still checks every citation. The code default stays `json_object`,
because providers and local models without verified schema support depend on it. An `ai_invalid_output`
is not retried; the reader sees an error and can ask again.

**Real browser with `json_schema`:** 4 runs from the clean RC install, 20B, with 70 s between runs for the free-tier
token limit. 3 runs were cited, verified and persisted. One returned `ai_invalid_output`, and the acceptance spec
correctly failed on the error it displayed. The worker log was not captured in that harness, so it is not known
whether the error came from Groq's strict-schema check or from local output parsing.

| Response format | Requests (browser and replay) | Cited | Rejected by validator | `ai_invalid_output` |
| --- | --- | --- | --- | --- |
| `json_object` | 14 | 9 | 4 | 1 |
| `json_schema` | 14 | 12 | 0 | 2 |

`json_schema` is therefore the verified Groq configuration (README, OPERATIONS, AI_PROVIDERS, release notes).
About 1 in 7 requests still fails visibly, and the reader can ask again. Retrying automatically would change
billing behaviour, so it was not added. It is listed as a known limitation.

## Release artifacts

Built with `python scripts/release.py build --out release/` after `npm ci && npm run build`.

| Artifact | SHA-256 |
| --- | --- |
| `devtrace-0.2.0-rc.1-source.tar.gz` | Listed in the build's `SHA256SUMS`. It cannot appear here, because the archive contains this document |
| `devtrace-0.2.0-rc.1-frontend-dist.tar.gz` | `18c89670aa3ec7f454a05a8fd1e9ef9f51e32ab3c54576c529c50c2be5542f91` |

A commit changes the source archive's timestamp and therefore its checksum. Rebuild from the tagged commit and publish the `SHA256SUMS` produced there.

**Reproducible build properties:**
- sorted entries
- owner 0:0
- file modes taken from git
- every timestamp set to the HEAD commit time (or `SOURCE_DATE_EPOCH`)
- a fixed gzip header
- line endings as git stores them, so Windows `core.autocrlf` cannot put CRLF into shell scripts

Two consecutive builds produced identical `SHA256SUMS`, and `release.py verify` reports OK.

**Contents checks:**
- The source archive contains no `.env`, `.local`, private keys, `node_modules`, virtual environments or build
  output.
- Files unchanged since HEAD match git byte for byte.
- The frontend archive excludes source maps.

**Clean install** from the artifacts, in an empty directory:
1. Python 3.11 venv: `pip install --require-hashes --no-deps -r backend/requirements.lock`, then
   `pip install --no-deps --no-build-isolation -e ./backend`.
2. `npm ci`: 467 packages.
3. Disabled-AI run:
   - migrations, including the round trip
   - `app.diagnostics`
   - the real-browser workflow
   - `scripts/backup.py` twice: the incremental mirror copied 0 snapshots on the second run and retention pruned 1
   - restore into a fresh database: 23 tables and 299 rows identical, verification clean
4. AI runs with Groq 20B and 120B, as above.

The first attempt found a real defect: the runtime lock lacked the `setuptools` build backend, which an offline,
hash-checked editable install needs (`invalid command 'bdist_wheel'`). The lock now includes it, and the install
was repeated successfully.

## Repository audit

Recommendations only. No branch, PR or remote resource was deleted.

| Item | Finding | Recommendation |
| --- | --- | --- |
| 24 local `feature/*` and `aura/*` branches | All correspond to squash-merged PRs #3–#52 | Delete locally (`git branch -D`) |
| `fix/auth-origin-diagnostics` (local and `origin`) | Its content is already in `main` | Delete both |
| `origin/feature/phase-12-velocity` | Its content landed through #51 | Delete the remote branch |
| `aura/release-verification` | Unmerged. A superseded Docker/nginx release variant | Owner review, then delete |
| `backup/aura-before-merge` | A safety copy from 2026-11-30, superseded | Delete after confirming it is not needed |
| 14 Dependabot branches (`actions/*` v7/v8, frontend groups, `httpx`, `tree-sitter`) | Open | Review individually. Python updates must now also regenerate both lock files (see CONTRIBUTING) |
| `docker-compose.yml`, `.dockerignore`, `backend/Dockerfile`, `frontend/Dockerfile` | Tracked but unsupported and unverified | Owner decision: remove, or move under `contrib/` with a notice |
| Secrets | The only key-shaped strings are deliberate fakes in tests, in the current tree and in history commits `09d52f8` and `14e4669`. `.env` and `.local/` are ignored and never packaged | None |
| Temporary files | None tracked. `release/` added to `.gitignore` | None |
| Stale documents | The docs index (Phase 10) and the API_DESIGN login/refresh rows were stale. Both fixed | Done |

## Release candidate checklist

- [x] Versions agree everywhere (0.2.0-rc.1 / 0.2.0rc1), enforced by a test.
- [x] Hashed Python locks, used by CI, setup and the operations install.
- [x] Backend suites pass as owner (3.11) and as runtime role (3.14), installed from the lock.
- [x] Frontend lint, typecheck, tokens, unit tests, build and the browser suite pass.
- [x] Dependency audits clean.
- [x] Reproducible artifacts with checksums. A clean install from the artifacts passes.
- [x] Release notes with install, upgrade, rollback and known limitations.
- [x] README, CONTRIBUTING, SECURITY, PR template and changelog current.
- [x] AI restricted to verified Groq models. Strict citations unchanged.
- [ ] Owner accepts the mobile LCP gap for this release, or schedules the architectural fix.
- [ ] Owner sets the final version (`0.2.0` or `1.0.0`) and adds the Code of Conduct enforcement contact.
- [ ] Commit, open the PR, pass hosted CI on Linux, then merge, with owner approval.
- [ ] Rebuild the artifacts from the merged commit, tag, and publish with `SHA256SUMS`, with owner approval.

Production deployment, tracked separately:

- [ ] Linux host: OPERATIONS.md sections 2–6 run verbatim, plus crash, reboot and limit enforcement.
- [ ] Domain: TLS issuance and renewal, HSTS/CSP headers, forwarded-address trust, firewall.
- [ ] Backup timer for at least two days, with off-host copies and a measured restore time.
- [ ] Capacity on production-like hardware.

## Remaining owner actions

1. **Approve the commit and PR** for this branch. Hosted Linux CI is the first run of the hashed-lock install on Linux.
2. **Choose the release version:** `0.2.0` (recommended while hosting is unverified) or `1.0.0`. Then merge, tag,
   rebuild the artifacts from the tag and publish them.
3. **Add a private enforcement contact** to CODE_OF_CONDUCT.md.
4. **Use `AI_RESPONSE_FORMAT=json_schema`** in any Groq deployment, as in the README and release notes.
5. **Provide a Linux host and a domain** to unblock the production gates 8a–8d. Nothing was purchased.
6. **Clean up branches** as listed in the audit, review the Dependabot PRs, and decide on the Docker files.
7. **Decide the LCP gap:** accept it for this release, or fund an app-shell/SSR change.
8. **Provide working OpenAI or Gemini keys** if those providers should be enabled. Each needs `--eval` and
   real-browser acceptance first.
