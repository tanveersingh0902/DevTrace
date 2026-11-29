import asyncio
import hashlib
import io
import os
import threading
import time
import zipfile
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from uuid import UUID, uuid4

import pytest
from alembic import command
from sqlalchemy import func, select, text, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, sessionmaker

from app.acquisition.contracts import Acquisition, AcquisitionError, Artifact, Metadata, Revision, temporary_artifact
from app.core.errors import ApplicationError
from app.models import AuditEvent, Job, JobAttempt, RepositorySnapshot
from app.workers.errors import JobTimeout, WorkerError, classify
from app.workers.reconcile import reconcile
from app.workers.runner import Worker

pytestmark = pytest.mark.postgres
SHA = "ab" * 20


def archive(entries):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as output:
        for name, value in entries:
            output.writestr(name, value)
    return buffer.getvalue()


class FakeGitHub:
    """Stands in for the network adapter; yields a verified-looking local GitHub archive."""

    def __init__(self, data=None, errors=(), during=None):
        self.data = data or archive([("root/a.txt", "content")])
        self.errors = list(errors)
        self.refs = []
        self.during = during

    def __call__(self, settings):
        self.settings = settings
        return self

    @asynccontextmanager
    async def acquire(self, source):
        self.refs.append(source.requested_ref)
        if self.errors:
            raise self.errors.pop(0)
        with temporary_artifact(self.settings.acquisition_temp_dir) as path:
            path.write_bytes(self.data)
            if self.during:
                self.during()
            yield Acquisition(Artifact(path, hashlib.sha256(self.data).hexdigest(), len(self.data)),
                              Metadata("test/repo", 1, "main"), Revision("branch", source.requested_ref or "main", SHA))


@pytest.fixture
def env(workspace, pg_engine, tmp_path):
    api, project, ids, headers = workspace
    settings = api.app.state.settings
    settings.snapshot_storage_root = tmp_path / "storage"
    settings.acquisition_temp_dir = tmp_path / "tmp"
    settings.job_retry_base_seconds = 0
    settings.job_retry_max_seconds = 0
    settings.job_heartbeat_seconds = 0.2
    sessions = sessionmaker(pg_engine, autoflush=False, expire_on_commit=False)

    class Env:
        pass
    e = Env()
    e.api, e.project, e.ids, e.headers, e.settings, e.sessions = api, project, ids, headers, settings, sessions
    e.worker = lambda name="worker-a", github=None: Worker(settings, sessions, name, **({"github": github} if github else {}))

    def repository(kind="ZIP", name=None, role="OWNER", **extra):
        body = ({"name": name or "zip-" + uuid4().hex[:6], "source_type": "ZIP_UPLOAD"} if kind == "ZIP" else
                {"name": name or "gh-" + uuid4().hex[:6], "source_type": "GITHUB",
                 "source_url": "https://github.com/test/repo", "requested_ref": "main"})
        response = api.post(project + "/repositories", headers=headers[role], json=body | extra)
        assert response.status_code == 201, response.text
        return project + "/repositories/" + response.json()["id"]

    def upload(item, data=None, role="OWNER"):
        response = api.post(item + "/upload", headers=headers[role],
                            files={"file": ("source.zip", data or archive([("a.txt", "content")]))})
        assert response.status_code == 201, response.text
        return response.json()["upload_id"]

    def submit(item, body=None, role="OWNER", key=None, status=201):
        h = headers[role] | ({"Idempotency-Key": key} if key else {})
        response = api.post(item + "/jobs", headers=h, json=body or {})
        assert response.status_code == status, response.text
        return response.json()

    def job(job_id, role="VIEWER"):
        response = api.get(project + "/jobs/" + job_id, headers=headers[role])
        assert response.status_code == 200, response.text
        return response.json()

    e.repository, e.upload, e.submit, e.job = repository, upload, submit, job
    e.status = lambda item: api.get(item, headers=headers["VIEWER"]).json()["status"]
    return e


def expire(sessions, job_id):
    with sessions() as db, db.begin():
        db.execute(update(Job).where(Job.id == UUID(job_id)).values(lease_expires_at=func.now() - text("interval '1 second'")))


def test_zip_import_end_to_end(env, pg_engine):
    item = env.repository()
    upload_id = env.upload(item)
    first = env.submit(item, {"upload_id": upload_id}, key="import-1")
    assert first["status"] == "QUEUED" and first["kind"] == "ZIP_IMPORT" and first["attempts"] == []
    assert env.status(item) == "PENDING"
    replay = env.submit(item, {"upload_id": upload_id}, key="import-1", status=200)
    assert replay["id"] == first["id"]
    env.submit(item, {"upload_id": str(uuid4())}, key="import-1", status=422)
    env.submit(item, {"upload_id": upload_id}, status=409)
    env.submit(item, {"upload_id": upload_id}, role="MEMBER", status=403)
    env.submit(item, {"upload_id": upload_id}, role="outside", status=404)
    env.submit(item, {"upload_id": upload_id, "requested_ref": "main"}, status=422)
    assert env.api.post(item + "/jobs", headers=env.headers["OWNER"] | {"Idempotency-Key": "bad key!"},
                        json={"upload_id": upload_id}).status_code == 422

    assert env.worker().run(drain=True) == 1
    done = env.job(first["id"])
    assert done["status"] == "SUCCEEDED" and done["stage"] == "COMPLETE" and done["snapshot_id"]
    assert done["finished_at"] and done["error_code"] is None and done["resolved_revision"] is None
    assert [(a["number"], a["outcome"]) for a in done["attempts"]] == [(1, "SUCCEEDED")]
    assert "lease_owner" not in str(done) and "fence" not in done
    assert env.status(item) == "READY"
    snapshots = env.api.get(item + "/snapshots", headers=env.headers["VIEWER"]).json()["items"]
    assert [s["id"] for s in snapshots] == [done["snapshot_id"]]
    assert not (env.settings.snapshot_storage_root / "uploads" / UUID(upload_id).hex).exists()
    env.submit(item, {"upload_id": upload_id}, status=409)  # Consumed receipts cannot be replayed.
    with Session(pg_engine) as db:
        events = set(db.scalars(select(AuditEvent.event_type).where(AuditEvent.target_id == UUID(first["id"]))))
        assert events == {"job.submitted", "job.started", "job.succeeded"}


def test_github_ref_override_and_duplicate_content(env):
    fake = FakeGitHub()
    item = env.repository("GITHUB")
    env.submit(item, {"upload_id": str(uuid4())}, status=422)
    env.submit(item, {"requested_ref": "../x"}, status=422)
    first = env.submit(item)
    assert first["requested_ref"] == "main" and first["kind"] == "GITHUB_IMPORT"
    env.worker(github=fake).run(drain=True)
    second = env.submit(item, {"requested_ref": "v1.0"})
    env.worker(github=fake).run(drain=True)
    one, two = env.job(first["id"]), env.job(second["id"])
    assert fake.refs == ["main", "v1.0"]
    assert one["status"] == two["status"] == "SUCCEEDED"
    assert one["snapshot_id"] == two["snapshot_id"] and one["resolved_revision"] == SHA
    assert len(env.api.get(item + "/snapshots", headers=env.headers["VIEWER"]).json()["items"]) == 1


def test_bounded_retries_backoff_and_manual_retry(env):
    item = env.repository("GITHUB")
    fake = FakeGitHub(errors=[AcquisitionError("network_timeout")] * 3)
    job = env.submit(item)
    assert env.worker(github=fake).run(drain=True) == 3
    failed = env.job(job["id"])
    assert failed["status"] == "FAILED" and failed["error_code"] == "network_timeout" and failed["error_retryable"]
    assert [a["outcome"] for a in failed["attempts"]] == ["RETRY", "RETRY", "FAILED"]
    assert failed["attempt_count"] == failed["max_attempts"] == 3
    assert env.status(item) == "FAILED"

    assert env.api.post(env.project + "/jobs/" + job["id"] + "/retry", headers=env.headers["MEMBER"]).status_code == 403
    retried = env.api.post(env.project + "/jobs/" + job["id"] + "/retry", headers=env.headers["ADMIN"])
    assert retried.status_code == 201 and retried.json()["retry_of_id"] == job["id"]
    assert env.status(item) == "PENDING"
    env.worker(github=fake).run(drain=True)
    assert env.job(retried.json()["id"])["status"] == "SUCCEEDED" and env.status(item) == "READY"
    again = env.api.post(env.project + "/jobs/" + retried.json()["id"] + "/retry", headers=env.headers["ADMIN"])
    assert again.status_code == 409 and again.json()["code"] == "job_not_retryable"

    # Non-retryable failures end immediately. A failed reimport keeps the earlier snapshot.
    fake.errors = [AcquisitionError("repository_not_found")]
    later = env.submit(item)
    env.worker(github=fake).run(drain=True)
    assert env.job(later["id"])["attempt_count"] == 1 and env.job(later["id"])["status"] == "FAILED"
    assert len(env.api.get(item + "/snapshots", headers=env.headers["VIEWER"]).json()["items"]) == 1

    # Backoff makes a retried job unavailable until its delay elapses.
    env.settings.job_retry_base_seconds = env.settings.job_retry_max_seconds = 600
    fake.errors = [AcquisitionError("upstream_unavailable")]
    delayed = env.submit(item)
    worker = env.worker(github=fake)
    assert worker.run(drain=True) == 1
    assert env.job(delayed["id"])["status"] == "QUEUED" and worker.store.claim() is None


def test_concurrent_claims_are_disjoint(env, pg_engine):
    items = [env.repository("GITHUB") for _ in range(6)]
    ids = {env.submit(item)["id"] for item in items}
    with Session(pg_engine) as holder, holder.begin():
        locked = holder.scalar(select(Job).order_by(Job.created_at).limit(1).with_for_update())
        skipped = env.worker("skipper").store.claim()
        assert skipped is not None and skipped.job_id != locked.id  # SKIP LOCKED passes the held row.
    barrier = threading.Barrier(6)

    def claim(index):
        store = env.worker(f"worker-{index}").store
        barrier.wait()
        return store.claim()
    with ThreadPoolExecutor(max_workers=6) as pool:
        claims = [c for c in pool.map(claim, range(6)) if c is not None]
    claimed = {str(c.job_id) for c in claims} | {str(skipped.job_id)}
    assert len(claims) == 5 and claimed == ids
    with Session(pg_engine) as db:
        assert db.scalar(select(func.count()).select_from(JobAttempt)) == 6
        assert set(db.scalars(select(Job.status))) == {"RUNNING"}


def test_lease_expiry_fences_stale_worker(env, pg_engine):
    item = env.repository("GITHUB")
    job = env.submit(item)
    fake = FakeGitHub()
    stale, fresh = env.worker("stale", fake), env.worker("fresh", fake)
    old = stale.store.claim()
    env.settings.job_retry_base_seconds = env.settings.job_retry_max_seconds = 600
    expire(env.sessions, job["id"])  # Recovery requeues without failure backoff.
    assert fresh.store.recover_expired() == 1
    assert env.job(job["id"])["status"] == "QUEUED"
    new = fresh.store.claim()
    assert new.fence == old.fence + 2 and new.attempt == 2
    assert stale.store.renew(old) is None
    assert stale.store.fail(old, "internal_error", True) is None
    assert asyncio.run(stale.execute(old)) == "LOST"
    with Session(pg_engine) as db:
        assert db.scalar(select(func.count()).select_from(RepositorySnapshot)) == 0
    assert asyncio.run(fresh.execute(new)) == "SUCCEEDED"
    done = env.job(job["id"])
    assert [a["outcome"] for a in done["attempts"]] == ["EXPIRED", "SUCCEEDED"]
    with Session(pg_engine) as db:
        assert db.scalar(select(AuditEvent.id).where(AuditEvent.event_type == "job.lease_expired"))


def test_stale_publication_is_rejected_and_cleaned(env, pg_engine):
    item = env.repository("GITHUB")
    job = env.submit(item)

    def steal():  # Another worker takes over while this one is mid-import.
        with env.sessions() as db, db.begin():
            db.execute(update(Job).where(Job.id == UUID(job["id"])).values(fence=Job.fence + 5))
    worker = env.worker(github=FakeGitHub(during=steal))
    claim = worker.store.claim()
    worker.store.renew = lambda claim, stage=None: False  # Stage checks pass; only publication sees the fence.
    assert asyncio.run(worker.execute(claim)) == "LOST"
    with Session(pg_engine) as db:
        assert db.scalar(select(func.count()).select_from(RepositorySnapshot)) == 0
    root = env.settings.snapshot_storage_root
    assert [p.name for p in root.iterdir() if p.name != "uploads"] == []


def test_crash_recovery_exhausts_attempts(env):
    env.settings.job_max_attempts = 1
    item = env.repository("GITHUB")
    job = env.submit(item)
    worker = env.worker()
    assert worker.store.claim() is not None
    expire(env.sessions, job["id"])
    worker.store.recover_expired()
    failed = env.job(job["id"])
    assert failed["status"] == "FAILED" and failed["error_code"] == "lease_expired"
    assert [a["outcome"] for a in failed["attempts"]] == ["EXPIRED"] and env.status(item) == "FAILED"


def test_cancellation(env, pg_engine):
    item = env.repository("GITHUB")
    queued = env.submit(item)
    url = env.project + "/jobs/"
    assert env.api.post(url + queued["id"] + "/cancel", headers=env.headers["MEMBER"]).status_code == 403
    cancelled = env.api.post(url + queued["id"] + "/cancel", headers=env.headers["ADMIN"])
    assert cancelled.status_code == 200 and cancelled.json()["status"] == "CANCELLED"
    assert env.status(item) == "REGISTERED"
    again = env.api.post(url + queued["id"] + "/cancel", headers=env.headers["ADMIN"])
    assert again.status_code == 409 and again.json()["code"] == "job_finished"

    running = env.submit(item)
    worker = env.worker(github=FakeGitHub())
    claim = worker.store.claim()
    requested = env.api.post(url + running["id"] + "/cancel", headers=env.headers["OWNER"])
    assert requested.status_code == 202 and requested.json()["cancel_requested"]
    assert requested.json()["status"] == "RUNNING"
    assert env.api.post(url + running["id"] + "/cancel", headers=env.headers["OWNER"]).status_code == 202
    assert asyncio.run(worker.execute(claim)) == "CANCELLED"
    final = env.job(running["id"])
    assert final["status"] == "CANCELLED" and final["attempts"][0]["outcome"] == "CANCELLED"
    with Session(pg_engine) as db:
        assert db.scalar(select(func.count()).select_from(RepositorySnapshot)) == 0

    # A cancellation that lands after the last stage check is caught under the publication lock.
    late = env.submit(item)

    def request_cancel():
        with env.sessions() as db, db.begin():
            db.execute(update(Job).where(Job.id == UUID(late["id"])).values(cancel_requested_at=func.now()))
    worker = env.worker(github=FakeGitHub(during=request_cancel))
    claim = worker.store.claim()
    worker.store.renew = lambda claim, stage=None: False
    assert asyncio.run(worker.execute(claim)) == "CANCELLED"
    with Session(pg_engine) as db:
        assert db.scalar(select(func.count()).select_from(RepositorySnapshot)) == 0
    assert [p.name for p in env.settings.snapshot_storage_root.iterdir() if p.name != "uploads"] == []


def test_listing_isolation_and_pagination(env):
    item = env.repository("GITHUB")
    first = env.submit(item)
    env.api.post(env.project + "/jobs/" + first["id"] + "/cancel", headers=env.headers["OWNER"])
    second = env.submit(item)
    listed = env.api.get(item + "/jobs", headers=env.headers["VIEWER"], params={"limit": 1}).json()
    assert [j["id"] for j in listed["items"]] == [second["id"]]
    rest = env.api.get(item + "/jobs", headers=env.headers["VIEWER"],
                       params={"limit": 1, "cursor": listed["next_cursor"]}).json()
    assert [j["id"] for j in rest["items"]] == [first["id"]] and rest["next_cursor"] is None
    filtered = env.api.get(env.project + "/jobs", headers=env.headers["MEMBER"], params={"status": "CANCELLED"})
    assert [j["id"] for j in filtered.json()["items"]] == [first["id"]]
    assert "attempts" not in filtered.json()["items"][0]
    assert env.api.get(item + "/jobs", headers=env.headers["outside"]).status_code == 404
    assert env.api.get(item + "/jobs").status_code == 401
    other = env.api.post("/api/v1/projects", headers=env.headers["OWNER"], json={"name": "other"}).json()["id"]
    foreign = f"/api/v1/projects/{other}/jobs/{first['id']}"
    assert env.api.get(foreign, headers=env.headers["OWNER"]).status_code == 404
    assert env.api.post(foreign + "/cancel", headers=env.headers["OWNER"]).status_code == 404
    assert env.api.get(f"/api/v1/projects/{other}/jobs", headers=env.headers["OWNER"]).json()["items"] == []
    assert env.api.get(env.project + "/jobs/" + str(uuid4()), headers=env.headers["OWNER"]).status_code == 404


def test_upload_scope_and_integrity(env):
    a, b = env.repository(), env.repository()
    foreign = env.upload(a)
    response = env.api.post(b + "/jobs", headers=env.headers["OWNER"], json={"upload_id": foreign})
    assert response.status_code == 409 and response.json()["code"] == "upload_unavailable"
    job = env.submit(a, {"upload_id": foreign})
    staged = env.settings.snapshot_storage_root / "uploads" / UUID(foreign).hex / "source.zip"
    staged.write_bytes(staged.read_bytes() + b"tampered")
    env.worker().run(drain=True)
    failed = env.job(job["id"])
    assert failed["status"] == "FAILED" and failed["error_code"] == "upload_corrupted"
    assert not failed["error_retryable"]


def test_unsafe_archive_fails_without_retry(env):
    item = env.repository()
    job = env.submit(item, {"upload_id": env.upload(item, archive([("../escape", "x")]))})
    env.worker().run(drain=True)
    failed = env.job(job["id"])
    assert failed["status"] == "FAILED" and failed["error_code"] == "unsafe_archive"
    assert failed["attempt_count"] == 1 and failed["stage"] == "EXTRACTING"


def test_resource_limit_and_revoked_access(env):
    env.settings.job_max_active_per_project = 1
    first, second = env.repository("GITHUB"), env.repository("GITHUB")
    env.submit(first, role="ADMIN")
    limited = env.api.post(second + "/jobs", headers=env.headers["OWNER"], json={})
    assert limited.status_code == 429 and limited.json()["code"] == "job_limit"
    demoted = env.api.patch(env.project + "/members/" + env.ids["ADMIN"], headers=env.headers["OWNER"],
                            json={"role": "MEMBER"})
    assert demoted.status_code == 200
    env.worker(github=FakeGitHub()).run(drain=True)
    job = env.api.get(first + "/jobs", headers=env.headers["OWNER"]).json()["items"][0]
    assert job["status"] == "FAILED" and job["error_code"] == "access_revoked" and env.status(first) == "FAILED"


def test_job_timeout_is_retryable(env):
    env.settings.job_timeout_seconds = 0.3
    env.settings.job_max_attempts = 1
    item = env.repository("GITHUB")
    job = env.submit(item)

    class Slow(FakeGitHub):
        @asynccontextmanager
        async def acquire(self, source):
            await asyncio.sleep(5)
            yield None
    started = time.monotonic()
    env.worker(github=Slow()).run(drain=True)
    assert time.monotonic() - started < 4
    failed = env.job(job["id"])
    assert failed["error_code"] == "job_timeout" and failed["error_retryable"] and failed["status"] == "FAILED"


def test_repository_deletion_during_job(env, pg_engine):
    item = env.repository("GITHUB")
    env.submit(item)
    worker = env.worker(github=FakeGitHub())
    claim = worker.store.claim()
    assert env.api.delete(item, headers=env.headers["OWNER"]).status_code == 204
    assert asyncio.run(worker.execute(claim)) == "LOST"
    with Session(pg_engine) as db:
        assert db.scalar(select(func.count()).select_from(Job)) == 0


def test_job_constraints(env, pg_engine):
    job = env.submit(env.repository("GITHUB"))
    idle = UUID(env.api.get(env.repository("GITHUB"), headers=env.headers["OWNER"]).json()["id"])
    base = {"project_id": UUID(job["project_id"]), "repository_id": idle, "status": "CANCELLED",
            "requested_by": UUID(job["requested_by"]), "kind": "GITHUB_IMPORT", "max_attempts": 3}
    with Session(pg_engine) as db, db.begin():
        db.add(Job(**base, finished_at=func.now()))  # The valid baseline is accepted.
    for fields in [{"status": "RUNNING"}, {"kind": "ZIP_IMPORT"}, {"status": "BOGUS"}, {"max_attempts": 11},
                   {"finished_at": None}, {"error_code": "Bad Code"}, {"idempotency_key": "k"},
                   {"attempt_count": 4}, {"stage": "DONE"}, {"resolved_revision": "abc"},
                   {"status": "QUEUED", "repository_id": UUID(job["repository_id"]), "finished_at": None}]:
        with pytest.raises(IntegrityError), Session(pg_engine) as db, db.begin():
            db.add(Job(**({"finished_at": func.now()} | base | fields)))
    with pytest.raises(IntegrityError), Session(pg_engine) as db, db.begin():
        db.add(JobAttempt(job_id=UUID(job["id"]), number=1, fence=1, worker_id="w", outcome="FAILED"))


def test_reconcile_dry_run_and_apply(env, pg_engine):
    item = env.repository()
    done = env.submit(item, {"upload_id": env.upload(item)})
    env.worker().run(drain=True)
    snapshot_ref = None
    with Session(pg_engine) as db:
        snapshot_ref = db.scalar(select(RepositorySnapshot.storage_ref))
    root = env.settings.snapshot_storage_root
    orphan = root / uuid4().hex
    (orphan / "tree").mkdir(parents=True)
    stage = root / ".stage-abandoned"
    stage.mkdir()
    unknown = root / "operator-notes"
    unknown.mkdir()
    pending = env.upload(item)
    active_item = env.repository()
    active = env.upload(active_item)
    env.submit(active_item, {"upload_id": active})
    artifact = env.settings.acquisition_temp_dir / "artifact-crashed"
    artifact.mkdir(parents=True)
    env.settings.storage_grace_hours = 0
    env.settings.upload_retention_hours = 1
    old = time.time() - 7200
    for path in (orphan, stage, root / "uploads" / UUID(pending).hex, root / "uploads" / UUID(active).hex, artifact):
        os.utime(path, (old, old))
    with env.sessions() as db, db.begin():
        db.add(RepositorySnapshot(repository_id=UUID(done["repository_id"]), content_digest="f" * 64,
                                  storage_ref="0" * 32, file_count=0, total_size=0))

    dry = reconcile(env.settings, env.sessions)
    found = {(f["category"], os.path.basename(f["path"])) for f in dry["findings"]}
    assert found == {("orphan_snapshot", orphan.name), ("stale_staging", stage.name),
                     ("unknown_entry", unknown.name), ("expired_upload", UUID(pending).hex),
                     ("stale_artifact", artifact.name), ("missing_snapshot", "0" * 32)}
    assert dry["deleted"] == 0 and orphan.exists() and stage.exists()
    applied = reconcile(env.settings, env.sessions, apply=True)
    assert applied["deleted"] == 4
    assert not orphan.exists() and not stage.exists() and not artifact.exists() and unknown.exists()
    assert (root / snapshot_ref / "manifest.json").is_file()
    assert (root / "uploads" / UUID(active).hex).is_dir()
    assert not (root / "uploads" / UUID(pending).hex).exists()


def test_downgrade_preserves_repositories_and_snapshots(env, pg_engine, migration_config):
    item = env.repository()
    env.submit(item, {"upload_id": env.upload(item)})
    env.worker().run(drain=True)
    assert env.status(item) == "READY"
    with pg_engine.begin() as conn:
        migration_config.attributes["connection"] = conn
        command.downgrade(migration_config, "20261129_0005")
        assert conn.scalar(text("SELECT status FROM repository_sources")) == "REGISTERED"
        assert conn.scalar(text("SELECT count(*) FROM repository_snapshots")) == 1
        command.upgrade(migration_config, "head")
        command.check(migration_config)
    assert env.api.get(item + "/jobs", headers=env.headers["VIEWER"]).json()["items"] == []
    assert len(env.api.get(item + "/snapshots", headers=env.headers["VIEWER"]).json()["items"]) == 1


@pytest.mark.parametrize("exc,expected", [
    (AcquisitionError("rate_limited"), ("rate_limited", True)),
    (AcquisitionError("repository_not_public"), ("repository_not_public", False)),
    (ApplicationError(422, "source_limit", "x"), ("source_limit", False)),
    (ApplicationError(403, "project_forbidden", "x"), ("access_revoked", False)),
    (ApplicationError(408, "upload_timeout", "x"), ("upload_timeout", True)),
    (WorkerError("upload_unavailable"), ("upload_unavailable", False)),
    (JobTimeout(), ("job_timeout", True)), (OSError("secret path"), ("storage_failure", True)),
    (ValueError("secret"), ("internal_error", True)), (WorkerError("Not Safe!"), ("internal_error", False)),
])
def test_classification(exc, expected):
    assert classify(exc) == expected


@pytest.mark.parametrize("key", [None, "same-key"])
def test_concurrent_submission_creates_one_job(env, pg_engine, key):
    item = env.repository("GITHUB")
    barrier = threading.Barrier(4)

    def submit(_):
        barrier.wait()
        h = env.headers["OWNER"] | ({"Idempotency-Key": key} if key else {})
        return env.api.post(item + "/jobs", headers=h, json={})
    with ThreadPoolExecutor(max_workers=4) as pool:
        responses = list(pool.map(submit, range(4)))
    codes = sorted(r.status_code for r in responses)
    assert codes == ([200, 200, 200, 201] if key else [201, 409, 409, 409])
    assert len({r.json()["id"] for r in responses if r.status_code < 300}) == 1
    with Session(pg_engine) as db:
        assert db.scalar(select(func.count()).select_from(Job)) == 1


def test_upload_lock_wait_does_not_block_other_requests(env):
    """An upload waiting for the project write lock must not stall the event loop for other requests."""
    item = env.repository()
    project_id = env.project.rsplit("/", 1)[-1]
    holder = env.sessions()
    holder.execute(text("SELECT id FROM projects WHERE id = :id FOR SHARE"), {"id": project_id})
    holder_pid = holder.scalar(text("SELECT pg_backend_pid()"))
    results = {}

    def run(name, work):
        thread = threading.Thread(target=lambda: results.__setitem__(name, work()), daemon=True)
        thread.start()
        return thread

    try:
        uploading = run("upload", lambda: env.api.post(item + "/upload", headers=env.headers["OWNER"],
                                                       files={"file": ("source.zip", archive([("a.txt", "x")]))}))
        blocked = 0
        for _ in range(600):
            # A fresh transaction per poll: pg_stat_activity is snapshotted for the life of a transaction.
            with env.sessions() as db:
                blocked = db.scalar(text("SELECT count(*) FROM pg_stat_activity "
                                         "WHERE :holder = ANY(pg_blocking_pids(pid))"), {"holder": holder_pid})
            if blocked or not uploading.is_alive():
                break
            time.sleep(0.05)
        assert blocked, ("upload never waited for the project lock", getattr(results.get("upload"), "text", None))
        probe = run("probe", lambda: env.api.get("/api/v1"))
        probe.join(10)
        assert not probe.is_alive(), "the API stopped serving requests while an upload waited for a lock"
        assert results["probe"].status_code == 200
        assert uploading.is_alive()
    finally:
        holder.rollback()
        holder.close()
    uploading.join(30)
    assert results["upload"].status_code == 201, results["upload"].text
