# Phase 12 — VELOCITY

Local candidate on Windows AMD64, 2026-12-03. Baseline commit `c714c49`. See the [architecture](../ARCHITECTURE.md), [Phase 10 mobile baseline](PHASE_10_MILESTONES.md) and [Phase 11 grounding results](PHASE_11_MILESTONES.md).

## Explorer

| Build | Performance /100 | LCP s | Accessibility /100 | Median TBT ms | API requests | 2,000 parallel edges ms | 200-node dagre CPU ms |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Baseline | 62, 63, 63 (median 63) | 4.763, 4.748, 4.761 (median 4.761) | 100, 100, 100 | 712 | 11 | 64.218 | 132.76 |
| Candidate | 65, 65, 63 (median 65) | 4.513, 4.465, 4.487 (median 4.487) | 100, 100, 100 | 653 | 10 | 1.076 | 154.465 |

ExplorerPage fell from 391.52 to 134.95 kB raw and from 123.37 to 41.48 kB gzip. The graph canvas is a separate 79.51 kB gzip chunk and execution flow is 5.25 kB gzip. These route figures exclude shared chunks. They measure the initial JavaScript boundary, not overall download savings for a fully interactive graph.

Lighthouse 12.8.2 used Chrome 158, default simulated mobile throttling, a fresh browser profile and the gzip fixture server for each navigation. The authenticated route and API fixture were identical. Three paired runs alternated baseline/candidate order on the same laptop. The signed-in shell, session restoration, project authorization and graph lifecycle still precede the final workspace. The largest paint was the static dependency explanation above the mobile canvas.

The first visit now requests the explorer module alongside project metadata. Execution flow and dependency canvas code load when their views need them. The dependency view uses the graph summary already present in its projection and requests an independent summary on initial projection failure. Existing same-origin font preload, hashed assets and immutable asset caching remain in use. No cross-session data cache was added.

The 200-node chain took over 100 ms to lay out synchronously. Large dependency views now transfer node IDs and edge endpoints to a same-origin module worker. Changing topology or direction terminates the old worker. Selection and highlighting reuse positions. Smaller projections use synchronous layout, and worker startup failures fall back to the same algorithm. Chrome verified the worker on a 200-node projection with viewport-limited DOM rendering. The execution-flow canvas still uses synchronous layout. The worker adds a 42.17 kB uncompressed asset on the large-graph path.

## Native analysis and PostgreSQL

| Actual files | Build | ZIP s | Structural s | Graph s | Flow s | Parent peak MiB | Queue waits ms (ZIP / structural / graph / flow) | Published nodes / edges |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 100 | Baseline | 1.19 | 6.32 | 1.72 | 4.71 | 195 | 166 / 96.4 / 68.5 / 53.7 | 2697 / 4336 |
| 100 | Candidate | 1.07 | 4.14 | 1.87 | 4.78 | 194.3 | 116.5 / 80.9 / 65.9 / 58.5 | 2697 / 4336 |
| 1000 | Baseline | 3.67 | 40.68 | 17.71 | 11.86 | 334.4 | 110 / 53.7 / 87.9 / 79.5 | 27216 / 43985 |
| 1000 | Candidate | 3.61 | 24.84 | 16.53 | 12.95 | 335 | 103.6 / 57.5 / 95.5 / 53.9 | 27216 / 43985 |
| 5000 | Baseline | 16.82 | 315.36 | 85.3 | 55.98 | 995.3 | 120.7 / 81.3 / 71.4 / 102.5 | 136193 / 220228 |
| 5000 | Candidate | 16.49 | 288.57 | 112.99 | 65.08 | 807.1 | 110.9 / 69.8 / 139.4 / 163.8 | 136193 / 220228 |

Every listed job succeeded on its first attempt. At 5,000 files the candidate structural stage was 8.5% faster and its parent peak 188 MiB lower, but the graph and flow stages were 32% and 16% slower. These are single unpaired samples taken in separate sessions. The in-process pipeline at the same scale shows no graph-building regression (20.07 to 19.69 s), and Phase 12 did not change graph or flow publication. The persisted 5,000-file graph and flow delta is therefore unexplained and remains an open regression until interleaved repeat runs confirm or rule it out.

Each persisted workload used the existing deterministic ZIP generator, one real worker draining the durable queue, one new local test database per run, random test schemas and private temporary snapshot storage. Graph and flow outputs are counted after publication. Submit-to-drain time includes API submission, worker claiming, processing and publication. Import includes constructing and uploading the ZIP. Queue wait is the persisted interval from job creation to first claim. Peak memory is the parent process’s Windows peak working set measured after drain. PostgreSQL and supervised child-process memory are excluded. Single-worker timings do not establish concurrent capacity.

The existing opt-in capacity fixture sets the structural record cap to 500,000, graph caps to 200,000 nodes and 1,000,000 edges, and job timeout to 3,600 s. Application defaults, isolated parser execution, file verification and fencing remain in force outside that fixture. Source module counts 98, 989 and 4,949 generate exactly 100, 1,000 and 5,000 persisted files including package initializers.

| Actual files | Authenticated endpoint | Median ms, before → after | SQL calls | Response bytes |
| --- | --- | --- | --- | --- |
| 100 | graph_neighbors | 124.5 → 82.2 | 28 → 10 | 234771 → 234771 |
| 100 | graph_projection | 85.9 → 80 | 7 → 7 | 363114 → 363114 |
| 100 | graph_nodes_page | 40.5 → 46.2 | 7 → 7 | 28928 → 28928 |
| 100 | graph_edges_page | 47 → 42.3 | 7 → 7 | 50804 → 50804 |
| 100 | graph_search | 54.8 → 46.5 | 7 → 7 | 8331 → 8331 |
| 100 | flow_default | 102.6 → 93.5 | 9 → 9 | 161545 → 161545 |
| 1000 | graph_neighbors | 163 → 154 | 28 → 10 | 516238 → 516238 |
| 1000 | graph_projection | 112.4 → 97.5 | 7 → 7 | 510834 → 510834 |
| 1000 | graph_nodes_page | 58.1 → 57.9 | 7 → 7 | 28907 → 28907 |
| 1000 | graph_edges_page | 67.2 → 77.5 | 7 → 7 | 51029 → 51029 |
| 1000 | graph_search | 172.9 → 173.8 | 7 → 7 | 14513 → 14513 |
| 1000 | flow_default | 109.2 → 106.7 | 9 → 9 | 109714 → 109714 |
| 5000 | graph_neighbors | 124 → 127.8 | 16 → 10 | 313387 → 313387 |
| 5000 | graph_projection | 113.5 → 138.7 | 7 → 7 | 777065 → 777065 |
| 5000 | graph_nodes_page | 64.3 → 71.3 | 7 → 7 | 29259 → 29259 |
| 5000 | graph_edges_page | 172.5 → 167.5 | 7 → 7 | 51130 → 51130 |
| 5000 | graph_search | 288 → 297.7 | 7 → 7 | 14582 → 14582 |
| 5000 | flow_default | 145.3 → 158.8 | 9 → 9 | 110208 → 110208 |

The original neighborhood query selected adjacent IDs separately for every frontier node and direction. Baseline EXPLAIN ANALYZE used the existing source and target indexes. The candidate batches one layer at a time, groups duplicate neighbors by their earliest parent, sorts stable IDs with C collation and fetches at most the remaining node allowance plus one. This preserves the parent-first cutoff, depth, parallel edge identity, filters and truncation signal. Final node and edge materialization still applies the graph scope and edge cap. No migration or additional index was required. Keyset pagination and response contracts are unchanged. The opt-in test fails above ten SQL statements on its depth-two authenticated request.

| Files | Build | Sampled EXPLAIN roots | Execution ms, same order | Deep node pages ms/page |
| --- | --- | --- | --- | --- |
| 100 | Baseline | Index Scan, Index Scan, Index Scan, Index Scan | 0.108, 0.075, 0.055, 0.041 | 41 |
| 100 | Candidate | Limit, Limit, Limit | 0.135, 1.361, 2.038 | 42.7 |
| 1000 | Baseline | Index Scan, Index Scan, Index Scan, Index Scan | 0.045, 0.091, 0.029, 0.039 | 63.3 |
| 1000 | Candidate | Limit, Limit, Limit | 0.249, 2.919, 16.894 | 59.4 |
| 5000 | Baseline | Index Scan, Index Scan, Index Scan, Index Scan | 0.042, 0.057, 0.063, 0.056 | 67.5 |
| 5000 | Candidate | Limit, Limit, Limit | 0.158, 11.11, 5.381 | 68.6 |

Only the first four edge SELECTs per untimed neighborhood request are replayed. Earlier rounds repeatedly used ix_graph_edges_source and ix_graph_edges_target. The candidate combines the two directions and limits each aggregated frontier. EXPLAIN statement timings exclude API authorization, network, ORM and serialization costs.

| Modules | Files | Build | Extract s | Imports s | Graph s | Metrics s | Flow extract s | Flow resolve s | Total s | Peak MiB |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 100 | 102 | Baseline | 0.346 | 0.096 | 0.355 | 0.083 | 0.263 | 0.02 | 1.163 | 94.7 |
| 100 | 102 | Candidate | 0.278 | 0.057 | 0.368 | 0.083 | 0.238 | 0.022 | 1.046 | 93.5 |
| 1000 | 1011 | Baseline | 2.354 | 0.635 | 3.766 | 0.925 | 2.257 | 0.22 | 10.157 | 199.5 |
| 1000 | 1011 | Candidate | 2.331 | 0.666 | 3.91 | 0.864 | 2.281 | 0.237 | 10.289 | 198.5 |
| 5000 | 5051 | Baseline | 12.658 | 3.204 | 20.073 | 4.812 | 11.5 | 1.273 | 53.52 | 653.2 |
| 5000 | 5051 | Candidate | 12.144 | 3.218 | 19.688 | 4.528 | 11.157 | 1.204 | 51.939 | 653.2 |

The in-process fixture times structural extraction, import resolution, graph building, graph metrics, flow extraction and flow resolution without database or queue overhead. Each sample starts in a fresh Python 3.14.2 process. Requested source module counts are reported separately from the actual inventory. Cycle reporting now enumerates outgoing edges of component members instead of rescanning the complete multigraph for each reported component. Cycle evidence is still sorted before applying its existing cap.

## PRISM

| Groq GPT-OSS | Build | Format | Context bytes | Cited answers | Latency s | Input / output tokens |
| --- | --- | --- | --- | --- | --- | --- |
| 20B | Baseline | json_object | 284 | 1/1 | 1.527 | 443 / 106 |
| 20B | Baseline | json_schema | 284 | 1/1 | 1.267 | 549 / 94 |
| 20B | Candidate | json_object | 261 | 1/1 | 1.574 | 425 / 111 |
| 20B | Candidate | json_schema | 261 | 1/1 | 1.217 | 531 / 105 |
| 120B | Baseline | json_object | 284 | 1/1 | 2.231 | 443 / 204 |
| 120B | Baseline | json_schema | 284 | 1/1 | 1.723 | 549 / 200 |
| 120B | Candidate | json_object | 261 | 1/1 | 1.951 | 425 / 140 |
| 120B | Candidate | json_schema | 261 | 1/1 | 1.936 | 531 / 286 |

Both enabled registry models were selected explicitly. The compact fixture supplied one citable line of TypeScript. Each model/build/mode cell had one attempt, a 512-output-token cap and zero retries. The harness spaces the two formats by 65 seconds. Citation success requires a non-abstaining answer accepted by the production validator. The byte counts measure the serialized user context. Provider input tokens include the instruction and any schema overhead. These small samples cannot estimate a production citation success rate or establish a latency advantage.

Grounding now serializes the question and evidence once, with compact separators. Dependency retrieval reads source paths in one scoped query per nonempty batch. Flow witnesses take their paths from verified edge detail, avoiding an unused ORM lookup per edge. The evidence budget, redaction, verified excerpt checks, provider identity checks and authoritative citation validation still apply. A dated Retry-After exceeding the bounded wait now surfaces the rate limit immediately. The regression test verifies a single attempt. JSON-object remains the default.

## Verification

| Gate | Result | Observed evidence |
| --- | --- | --- |
| Explorer performance ≥90 | FAIL | Median 65, 65, 63 (median 65). Throttled authenticated navigation. |
| Explorer LCP ≤2.5 s | FAIL | Candidate 4.513, 4.465, 4.487 (median 4.487) s. |
| Explorer accessibility 100 | PASS | 100 on all three candidate mobile runs. Mobile sheets, focus and overflow checks passed. |
| Native PostgreSQL suite | PASS | 466 passed, 31 warnings, 468.00 s on the final backend suite run. The benchmark was enabled. |
| Frontend tests / lint / types / production build | PASS | 113 passed in 13 files. ESLint, TypeScript, Vite, generated tokens, 168 contrast checks and design consistency passed. |
| Chrome fixture suite | PASS | 29 desktop/mobile tests passed, including large-worker and viewport coverage. |
| Real Chrome / PostgreSQL / worker | PASS | 1/1 with AI disabled, including ZIP intake, graph, flow and disabled assistant. |
| Real Chrome, live Groq 20B json_object | PASS | 1 of 2 attempts passed. The first attempt displayed an assistant alert, whose text was overwritten before capture; the immediate rerun produced a cited shop answer that opened verified source and persisted across reload. |
| Real Chrome, live Groq 20B json_schema | PASS | 1 of 1 attempt passed. The cited shop answer opened verified source and persisted across reload. |
| Dependency and code checks | PASS | Ruff passed. npm production low and full high audits found zero vulnerabilities. pip-audit found no known vulnerabilities in installed dependencies, skipping the editable application. |
| Migration round trip | PASS | Upgrade head, check, downgrade base, upgrade head, check. PostgreSQL 18.6 diagnostics confirmed head 20261205_0011. |
| General release / strict-mode decision | BLOCKED | Performance and LCP targets remain open. Eight microprobe completions and three live browser attempts (json_object 1/2, json_schema 1/1) cannot establish reliability on representative repositories. JSON-object remains the default. |

## Reproduce locally

Use the existing native setup, a dedicated loopback PostgreSQL database ending in `_test`, and the locked frontend dependencies. Keep database URLs and provider keys in local environment settings. For a historical comparison, use a separate checkout of `c714c49` and a copy of the candidate measurement scripts there. Disable only the new ten-query regression assertion when measuring the baseline. Both revisions must use the same Python, wheels, Node, browser, settings and machine.

From `frontend/`, with Node 24.19.0:

```powershell
npm.cmd run lint
npm.cmd run typecheck
npm.cmd run tokens:check
node ../design-system/scripts/validate-contrast.mjs
node ../design-system/scripts/check-consistency.mjs
npm.cmd run test -- --run --maxWorkers=2
npm.cmd run build
node scripts/bench-graph.mjs
# LH_CLI is the local lighthouse 12.8.2 cli/index.js file. Use a fresh output name for each run.
node scripts/bench-explorer.mjs "$env:LH_CLI" explorer-1.json
$env:E2E_WORKERS='1'
npm.cmd run test:e2e -- --trace off
npm.cmd audit --omit=dev --audit-level=low
npm.cmd audit --audit-level=high
```

The graph microbenchmark reports the median of eleven samples after one warmup. The Lighthouse harness starts and stops its own loopback fixture server. PostgreSQL API measurements take the median of three authenticated requests. EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) is collected on a separate request after timing.

From a clean working directory with the repository backend on PYTHONPATH and the native environment active:

```powershell
# BACKEND is the absolute path to backend/. TEST_DATABASE_URL is the disposable loopback test database.
$env:DEVTRACE_BENCHMARK='100'
python -m pytest "$env:BACKEND/tests" -o addopts= -q -ra
foreach ($modules in 98,989,4949) {
  $env:DEVTRACE_BENCHMARK="$modules"
  $env:DEVTRACE_BENCHMARK_OUT="worker-$modules.json"
  python -m pytest "$env:BACKEND/tests/test_benchmark.py" -o addopts= -q -s
}
foreach ($modules in 100,1000,5000) { python -m app.bench --files $modules }
python -m ruff check "$env:BACKEND/app" "$env:BACKEND/tests" "$env:BACKEND/alembic"
python -m pip_audit --path "$env:BACKEND/.venv/Lib/site-packages" --skip-editable --progress-spinner off
python -m app.ai.bench
# Real-provider evaluation reads configured settings and sends the built-in synthetic fixture.
python -m app.ai.bench --model groq:openai/gpt-oss-20b
python -m app.ai.bench --model groq:openai/gpt-oss-120b
```

On this machine the existing virtual environment launcher pointed at Python 3.11, but its binary wheels were for 3.14. The successful commands used `py -3.14` with the checkout’s backend and its existing .venv/Lib/site-packages on PYTHONPATH. The application environment and dependency locks were preserved.

For the migration round trip, set DATABASE_URL to a new throwaway database and run the following from the clean working directory:

```powershell
python -m alembic -c "$env:BACKEND/alembic.ini" upgrade head
python -m alembic -c "$env:BACKEND/alembic.ini" check
python -m alembic -c "$env:BACKEND/alembic.ini" downgrade base
python -m alembic -c "$env:BACKEND/alembic.ini" upgrade head
python -m alembic -c "$env:BACKEND/alembic.ini" check
python -m app.diagnostics
```

Real browser acceptance used the native TLS setup, an isolated snapshot root, the shipped python_project fixture ZIP, API at loopback port 18220 and production preview at 14174. Start `python -m uvicorn app.main:app --host 127.0.0.1 --port 18220` and `python -m app.workers` with the same isolated database and settings. Set DEVTRACE_API_PROXY to the API origin, CORS_ORIGINS and ACCEPT_BASE_URL to https://localhost:14174, ACCEPT_ZIP to the fixture archive and NODE_EXTRA_CA_CERTS to the local mkcert CA. In frontend run `node node_modules/vite/bin/vite.js preview --port 14174 --strictPort`, followed by `node node_modules/@playwright/test/cli.js test -c playwright.real.config.ts --trace off`. Use AI_PROVIDER=disabled and an empty AI_PROVIDERS list for disabled acceptance. For the explicit live model set AI_PROVIDERS=groq, AI_DEFAULT_MODEL and ACCEPT_AI_MODEL to groq:openai/gpt-oss-20b, AI_MAX_INPUT_BYTES=14000, AI_MAX_OUTPUT_TOKENS=1000, AI_MAX_RETRIES=0 and choose AI_RESPONSE_FORMAT. This live branch submits one question about the synthetic shop fixture.

Ignored local machine evidence is under `.local/velocity/`. It includes full Lighthouse JSON, timings, parameter-free API query summaries, synthetic PostgreSQL plans and suite logs. Credentials and live response bodies are excluded from the report.

## Priorities

1. Reduce the signed-in mobile critical path. Measure the auth, project, run and graph lifecycle requests on a clean profiling host and keep the static interpretation notice accessible. Repeat all three mobile audits.
2. Expand the paired AI evaluation across explain, architecture, flow and impact, count rejections, abstentions and rate limits, and evaluate verified source navigation per exact model before changing the default. Capture the assistant alert text on live acceptance failures so intermittent json_object failures can be classified.
3. Repeat the 5,000-file persisted benchmark as interleaved baseline/candidate pairs to confirm or rule out the graph (+32%) and flow (+16%) stage slowdown.
4. Repeat CPU, queue and peak-memory measurements under bounded concurrent users and workers. The single-drain benchmarks establish scale costs, not saturation or production capacity.
