"""Bounded concurrent-user and worker benchmark against real API and worker processes (Phase 13, sampled in Phase 14).

    python scripts/bench_concurrency.py --database-url postgresql+psycopg://...@127.0.0.1/<empty>_test

Requires an empty loopback database whose name ends in _test (it is migrated here). Every process runs in an empty
temporary directory with AI disabled, so no .env file or provider credential is read. Prints one JSON report.
"""
from __future__ import annotations

import argparse
import asyncio
import io
import json
import os
import secrets
import socket
import statistics
import subprocess
import sys
import tempfile
import threading
import time
import zipfile
from pathlib import Path

import httpx
import psutil
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url

BACKEND = Path(__file__).resolve().parents[1] / "backend"
sys.path.insert(0, str(BACKEND))
from app.bench import synthetic

CSRF = {"X-CSRF-Protection": "1"}
PASSWORD = "bench-" + secrets.token_urlsafe(12)


def free_port() -> int:
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        return probe.getsockname()[1]


def percentile(values, q):
    ordered = sorted(values)
    return round(ordered[min(len(ordered) - 1, int(q * len(ordered)))] * 1000, 1) if ordered else None


class Stack:
    def __init__(self, dsn: str, work: Path, api_workers: int):
        self.work, self.port, self.procs = work, free_port(), []
        self.env = dict(
            {k: v for k, v in os.environ.items() if not k.endswith("_API_KEY") and not k.startswith("AI_")},
            DATABASE_URL=dsn, JWT_SIGNING_SECRET=secrets.token_urlsafe(48), APP_ENV="development",
            SNAPSHOT_STORAGE_ROOT=str(work / "storage"), ACQUISITION_TEMP_DIR=str(work / "tmp"),
            CORS_ORIGINS="http://127.0.0.1", AI_PROVIDER="disabled", AI_PROVIDERS="", LOG_LEVEL="WARNING",
            REGISTRATION_RATE_LIMIT="1000", LOGIN_RATE_LIMIT="1000", LOGIN_ACCOUNT_RATE_LIMIT="1000",
            WORKER_POLL_SECONDS="0.25", JOB_MAX_ACTIVE_PER_PROJECT="1000",
            PYTHONPATH=os.pathsep.join([str(BACKEND), os.environ.get("PYTHONPATH", "")]))
        self.api_workers = api_workers
        self.base = f"http://127.0.0.1:{self.port}/api/v1"

    def run(self, *args):
        subprocess.run([sys.executable, "-m", *args], cwd=self.work, env=self.env, check=True,
                       stdout=subprocess.DEVNULL)

    def start(self, *args):
        proc = subprocess.Popen([sys.executable, "-m", *args], cwd=self.work, env=self.env,
                                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        self.procs.append(proc)
        return proc

    def api(self):
        self.start("uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", str(self.port),
                   "--workers", str(self.api_workers), "--no-proxy-headers", "--log-level", "warning")
        for _ in range(240):
            try:
                if httpx.get(f"http://127.0.0.1:{self.port}/health", timeout=1).status_code < 500:
                    return
            except httpx.HTTPError:
                pass
            time.sleep(0.25)
        raise RuntimeError("API did not start")

    def stop(self, procs=None):
        # uvicorn --workers children outlive a terminated parent on Windows, so stop whole trees.
        for proc in procs or list(self.procs):
            try:
                tree = psutil.Process(proc.pid).children(recursive=True)
            except psutil.NoSuchProcess:
                tree = []
            proc.terminate()
            for child in tree:
                child.terminate()
            _, alive = psutil.wait_procs(tree, timeout=20)
            for child in alive:
                child.kill()
            try:
                proc.wait(20)
            except subprocess.TimeoutExpired:
                proc.kill()
            if proc in self.procs:
                self.procs.remove(proc)


def tree_rss(proc) -> int:
    try:
        root = psutil.Process(proc.pid)
        return sum(p.memory_info().rss for p in [root, *root.children(recursive=True)])
    except psutil.Error:
        return 0


class Sampler:
    """Phase 14: peak memory per role, queue depth, connections and buffer-cache hits, sampled every 0.5 s."""

    def __init__(self, engine, roles):
        self.engine, self.roles, self.stop_flag = engine, roles, threading.Event()
        self.peak_rss = {name: 0 for name in roles}
        self.peak_ready = self.peak_running = self.peak_connections = 0
        self.thread = threading.Thread(target=self.loop, daemon=True)

    def stats(self, db):
        return db.execute(text("SELECT blks_hit, blks_read, xact_commit FROM pg_stat_database "
                               "WHERE datname = current_database()")).one()

    def loop(self):
        with self.engine.connect() as db:
            while not self.stop_flag.wait(0.5):
                for name, procs in self.roles.items():
                    self.peak_rss[name] = max(self.peak_rss[name], sum(tree_rss(p) for p in procs()))
                ready, running, connections = db.execute(text(
                    "SELECT (SELECT count(*) FROM jobs WHERE status = 'QUEUED' AND available_at <= now()), "
                    "(SELECT count(*) FROM jobs WHERE status = 'RUNNING'), "
                    "(SELECT count(*) FROM pg_stat_activity WHERE datname = current_database())")).one()
                db.rollback()
                self.peak_ready, self.peak_running = max(self.peak_ready, ready), max(self.peak_running, running)
                self.peak_connections = max(self.peak_connections, connections)

    def __enter__(self):
        with self.engine.connect() as db:
            self.before, self.started = self.stats(db), time.monotonic()
        self.thread.start()
        return self

    def __exit__(self, *exc):
        self.stop_flag.set()
        self.thread.join()
        with self.engine.connect() as db:
            after = self.stats(db)
            size = db.scalar(text("SELECT pg_database_size(current_database())"))
        hit, read, commits = (a - b for a, b in zip(after, self.before))
        self.result = {"peak_rss_mib": {k: round(v / 2**20) for k, v in self.peak_rss.items()},
                       "peak_ready_jobs": self.peak_ready, "peak_running_jobs": self.peak_running,
                       "peak_db_connections": self.peak_connections,
                       "db_cache_hit_ratio": round(hit / (hit + read), 4) if hit + read else None,
                       "db_commits_per_s": round(commits / (time.monotonic() - self.started), 1),
                       "db_size_mib": round(size / 2**20, 1)}


def zip_bytes(files: int, seed: int) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        for path, body in sorted(synthetic(files, seed).items()):
            archive.writestr(path, body)
    return buffer.getvalue()


def account(client: httpx.Client, email: str) -> tuple[str, str]:
    created = client.post("/auth/register", json={"email": email, "password": PASSWORD, "display_name": "Bench"})
    assert created.status_code == 201, created.text
    login = client.post("/auth/login", headers=CSRF, json={"email": email, "password": PASSWORD})
    assert login.status_code == 200, login.text
    return created.json()["id"], login.json()["access_token"]


def wait(predicate, timeout=3600, poll=0.5):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        value = predicate()
        if value:
            return value
        time.sleep(poll)
    raise TimeoutError("benchmark step did not finish")


def pipelines(stack: Stack, client, owner, project, repos, files, workers, label, engine):
    """repos independent import -> structural -> graph chains, drained by `workers` worker processes."""
    h = {"Authorization": "Bearer " + owner}
    p = f"/projects/{project}"
    items = []
    for index in range(repos):
        repo = client.post(p + "/repositories", headers=h, json={"name": f"{label}-{index}", "source_type": "ZIP_UPLOAD"})
        assert repo.status_code == 201, repo.text
        rid = repo.json()["id"]
        upload = client.post(f"{p}/repositories/{rid}/upload", headers=h,
                             files={"file": ("source.zip", zip_bytes(files, seed=index + 1))})
        assert upload.status_code == 201, upload.text
        items.append({"repo": rid, "upload": upload.json()["upload_id"]})
    procs = [stack.start("app.workers", "--worker-id", f"{label}-w{n}") for n in range(workers)]
    sampler = Sampler(engine, {"api": lambda: stack.procs[:1], "workers": lambda: procs}).__enter__()
    started = time.monotonic()
    for item in items:
        job = client.post(f"{p}/repositories/{item['repo']}/jobs", headers=h, json={"upload_id": item["upload"]})
        assert job.status_code == 201, job.text
        item["job"] = job.json()["id"]
    pending = list(items)
    while pending:
        for item in list(pending):
            if "run" not in item:
                job = client.get(f"{p}/jobs/{item['job']}", headers=h).json()
                if job["status"] == "SUCCEEDED":
                    run = client.post(p + "/analysis-runs", headers=h | {"Idempotency-Key": item["job"]},
                                      json={"snapshot_id": job["snapshot_id"]})
                    assert run.status_code == 202, run.text
                    item["run"] = run.json()["id"]
                elif job["status"] in ("FAILED", "CANCELLED"):
                    raise RuntimeError("import " + job["status"])
            elif "graph" not in item:
                status = client.get(f"{p}/analysis-runs/{item['run']}", headers=h).json()["status"]
                if status == "completed":
                    graph = client.post(f"{p}/analysis-runs/{item['run']}/graph", headers=h)
                    assert graph.status_code == 202, graph.text
                    item["graph"] = True
                elif status in ("failed", "cancelled"):
                    raise RuntimeError("analysis " + status)
            else:
                status = client.get(f"{p}/analysis-runs/{item['run']}/graph/status", headers=h).json()["status"]
                if status == "completed":
                    pending.remove(item)
                elif status in ("failed", "cancelled"):
                    raise RuntimeError("graph " + status)
        time.sleep(0.25)
    makespan = time.monotonic() - started
    sampler.__exit__()
    stack.stop(procs)
    with engine.connect() as db:
        rows = db.execute(text(
            "SELECT j.kind, j.status, j.attempt_count, extract(epoch FROM j.started_at - j.created_at)::float8, "
            "extract(epoch FROM j.finished_at - j.started_at)::float8, (SELECT count(*) FROM job_attempts a WHERE a.job_id = j.id) "
            "FROM jobs j JOIN repository_sources r ON r.id = j.repository_id WHERE r.name LIKE :label"),
            {"label": label + "-%"}).all()
    assert len(rows) == 3 * repos, len(rows)
    waits = [r[3] for r in rows]
    return {"workers": workers, "repos": repos, "files_per_repo": files, "jobs": len(rows), "makespan_s": round(makespan, 2),
                "jobs_per_min": round(len(rows) / makespan * 60, 2),
                "all_succeeded_first_attempt": all(r[1] == "SUCCEEDED" and r[2] == 1 and r[5] == 1 for r in rows),
                "queue_wait_p50_s": round(statistics.median(waits), 2), "queue_wait_max_s": round(max(waits), 2),
                "run_s_by_kind": {k: round(statistics.median(r[4] for r in rows if r[0] == k), 2)
                               for k in sorted({r[0] for r in rows})}, "resources": sampler.result}, items


async def load(base, tokens, targets, concurrency, seconds):
    latencies, statuses = [], {}
    deadline = time.monotonic() + seconds
    limits = httpx.Limits(max_connections=concurrency, max_keepalive_connections=concurrency)
    async with httpx.AsyncClient(base_url=base, limits=limits, timeout=60) as client:
        async def user(n):
            h = {"Authorization": "Bearer " + tokens[n % len(tokens)]}
            i = n
            while time.monotonic() < deadline:
                url, params = targets[i % len(targets)]
                i += 1
                start = time.perf_counter()
                try:
                    response = await client.get(url, headers=h, params=params)
                    code = response.status_code
                except httpx.HTTPError as exc:
                    code = type(exc).__name__
                latencies.append(time.perf_counter() - start)
                statuses[str(code)] = statuses.get(str(code), 0) + 1
        started = time.monotonic()
        await asyncio.gather(*(user(n) for n in range(concurrency)))
        elapsed = time.monotonic() - started
    return {"concurrency": concurrency, "requests": len(latencies), "rps": round(len(latencies) / elapsed, 1),
                "p50_ms": percentile(latencies, 0.5), "p95_ms": percentile(latencies, 0.95),
                "p99_ms": percentile(latencies, 0.99), "statuses": statuses}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--database-url", required=True)
    parser.add_argument("--repos", type=int, default=6)
    parser.add_argument("--files", type=int, default=200)
    parser.add_argument("--workers", default="1,2,4")
    parser.add_argument("--users", type=int, default=16)
    parser.add_argument("--concurrency", default="1,8,32")
    parser.add_argument("--seconds", type=float, default=20)
    parser.add_argument("--api-workers", type=int, default=2)
    args = parser.parse_args()
    url = make_url(args.database_url)
    if url.host not in ("127.0.0.1", "localhost", "::1") or not (url.database or "").endswith("_test"):
        raise SystemExit("Use an empty loopback database whose name ends in _test.")
    if min(args.repos, args.users) < 1 or args.files > 2000 or args.seconds > 120:
        raise SystemExit("Keep the benchmark bounded: --files <= 2000, --seconds <= 120.")
    engine = create_engine(url)
    with tempfile.TemporaryDirectory(prefix="devtrace-concurrency-", ignore_cleanup_errors=True) as work:
        stack = Stack(url.render_as_string(hide_password=False), Path(work), args.api_workers)
        stack.run("alembic", "-c", str(BACKEND / "alembic.ini"), "upgrade", "head")
        report = {"machine": {"cpus": os.cpu_count(), "python": sys.version.split()[0]}, "api_workers": args.api_workers,
                      "pipelines": [], "api": [], "mixed": None}
        try:
            stack.api()
            with httpx.Client(base_url=stack.base, timeout=120) as client:
                _owner_id, owner = account(client, "owner@bench.example")
                project = client.post("/projects", headers={"Authorization": "Bearer " + owner},
                                      json={"name": "bench"}).json()["id"]
                tokens = []
                for n in range(args.users):
                    uid, token = account(client, f"viewer{n}@bench.example")
                    added = client.post(f"/projects/{project}/members", headers={"Authorization": "Bearer " + owner},
                                        json={"user_id": uid, "role": "VIEWER"})
                    assert added.status_code == 201, added.text
                    tokens.append(token)
                last = None
                for count in [int(w) for w in args.workers.split(",")]:
                    result, items = pipelines(stack, client, owner, project, args.repos, args.files, count,
                                              f"w{count}", engine)
                    report["pipelines"].append(result)
                    last = items[0]
                run = f"/projects/{project}/analysis-runs/{last['run']}"
                hub = client.get(run + "/graph/nodes", headers={"Authorization": "Bearer " + owner},
                                 params={"kind": "file", "limit": 1}).json()["items"][0]["id"]
                targets = [(run + "/graph", {}), (run + f"/graph/nodes/{hub}/neighbors", {"depth": 2}),
                           (run + "/graph/search", {"q": "f1"}), (run + "/graph/nodes", {"limit": 100}),
                           (run + "/summary", {}), (f"/projects/{project}", {})]
            for concurrency in [int(c) for c in args.concurrency.split(",")]:
                with Sampler(engine, {"api": lambda: stack.procs[:1]}) as sampled:
                    result = asyncio.run(load(stack.base, tokens, targets, concurrency, args.seconds))
                report["api"].append(dict(result, resources=sampled.result))
            # Mixed: eight concurrent readers while two workers drain a fresh batch.
            with httpx.Client(base_url=stack.base, timeout=120) as client:
                holder = {}

                def drain():
                    holder["result"], _ = pipelines(stack, client, owner, project, args.repos, args.files, 2,
                                                    "mixed", engine)


                thread = threading.Thread(target=drain)
                thread.start()
                time.sleep(3)
                readers = asyncio.run(load(stack.base, tokens, targets, 8, args.seconds))
                thread.join()
                report["mixed"] = {"readers": readers, "pipeline": holder.get("result")}
        finally:
            stack.stop()
            engine.dispose()
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
