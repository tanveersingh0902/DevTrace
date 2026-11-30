"""Independent import worker. At-least-once execution with fenced, idempotent publication.

A job may execute more than once (crash, lost lease, retry). Publication is idempotent
per repository content digest and commits only while this worker holds the job's fence.
Imported content is only read and hashed. Nothing in it is executed or installed.
"""

import asyncio
import hashlib
import logging
import os
import socket
import threading
from collections.abc import Callable
from uuid import uuid4

from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session, sessionmaker

from app.acquisition.github import GitHubProvider
from app.acquisition.zip import ZipProvider
from app.analysis import processor
from app.core.config import Settings
from app.dependencies import processor as dep_processor
from app.flows import processor as flow_processor
from app.models.job import JobKind
from app.services.projects import Projects
from app.source.service import KEEP, SnapshotProcessor
from app.source.uploads import read_upload, remove_upload
from app.workers.errors import JobCancelled, JobInterrupted, JobTimeout, LeaseLost, WorkerError, classify
from app.workers.store import Claim, JobStore

logger = logging.getLogger(__name__)


def default_worker_id() -> str:
    return f"{socket.gethostname()[:64]}-{os.getpid()}-{uuid4().hex[:8]}"


class Lease:
    """Renews the lease from a thread so synchronous archive work cannot starve it."""

    def __init__(self, store: JobStore, claim: Claim, interval: float):
        self.store, self.claim, self.interval = store, claim, interval
        self.cancelled = threading.Event()
        self.lost = threading.Event()
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._run, name=f"lease-{claim.job_id}", daemon=True)

    def __enter__(self):
        self._thread.start()
        return self

    def __exit__(self, *_):
        self._stop.set()
        self._thread.join()

    def _record(self, flag: bool | None):
        if flag is None:
            self.lost.set()
        elif flag:
            self.cancelled.set()

    def _run(self):
        while not self._stop.wait(self.interval) and not self.lost.is_set():
            try:
                self._record(self.store.renew(self.claim))
            except SQLAlchemyError:
                # Transient database loss: keep trying. Expiry hands the job to recovery.
                logger.warning("lease renewal failed for job %s", self.claim.job_id)

    def check(self):
        """Cheap in-memory checkpoint, safe to call per archive chunk."""
        if self.lost.is_set():
            raise LeaseLost()
        if self.cancelled.is_set():
            raise JobCancelled()

    def stage(self, name: str):
        self._record(self.store.renew(self.claim, name))
        self.check()


class Worker:
    def __init__(self, settings: Settings, sessions: sessionmaker[Session], worker_id: str | None = None,
                 github: Callable[[Settings], object] = GitHubProvider):
        self.settings = settings
        self.sessions = sessions
        self.worker_id = worker_id or default_worker_id()
        self.store = JobStore(sessions, settings, self.worker_id)
        self.github = github

    def provider(self, claim: Claim):
        if claim.kind == JobKind.GITHUB_IMPORT:
            return self.github(self.settings)
        receipt = read_upload(self.settings, claim.upload_id)
        if receipt is None or (receipt.project_id, receipt.repository_id) != (claim.project_id, claim.repository_id):
            raise WorkerError("upload_unavailable")
        digest = hashlib.sha256()
        with receipt.path.open("rb") as source:
            while chunk := source.read(1 << 20):
                digest.update(chunk)
        if digest.hexdigest() != receipt.archive_sha256:
            raise WorkerError("upload_corrupted")

        async def chunks():
            with receipt.path.open("rb") as source:
                while chunk := source.read(65536):
                    yield chunk
        return ZipProvider(self.settings, chunks())

    async def process(self, claim: Claim, lease: Lease):
        with self.sessions() as db:
            projects = Projects(db, claim.requested_by, f"job-{claim.job_id}")
            if claim.kind == JobKind.STRUCTURAL:
                processor.process(projects, self.settings, claim, lease, self.store.finalizer(claim))
                return
            if claim.kind == JobKind.EXECUTION_FLOW:
                flow_processor.process(projects, self.settings, claim, lease, self.store.finalizer(claim))
                return
            if claim.kind == JobKind.DEPENDENCY_GRAPH:
                dep_processor.process(projects, self.settings, claim, lease, self.store.finalizer(claim))
                return
            await SnapshotProcessor(projects, self.settings).process(
                claim.project_id, claim.repository_id, self.provider(claim),
                requested_ref=claim.requested_ref if claim.kind == JobKind.GITHUB_IMPORT else KEEP,
                stage=lease.stage, checkpoint=lease.check, finalize=self.store.finalizer(claim),
            )

    async def supervise(self, claim: Claim, lease: Lease):
        """Run processing, cancelling it promptly on lost lease, cancellation or deadline."""
        loop = asyncio.get_running_loop()
        deadline = loop.time() + self.settings.job_timeout_seconds
        task = asyncio.create_task(self.process(claim, lease))
        while not task.done():
            await asyncio.wait({task}, timeout=0.2)
            if task.done():
                break
            interrupted = lease.lost.is_set() or lease.cancelled.is_set()
            if interrupted or loop.time() >= deadline:
                task.cancel()
                try:
                    await task
                except BaseException:  # noqa: BLE001 - the task's own outcome is superseded.
                    pass
                lease.check()
                raise JobTimeout()
        task.result()

    async def execute(self, claim: Claim) -> str:
        from app.core.observability import job_id_context, worker_id_context
        job_token, worker_token = job_id_context.set(str(claim.job_id)), worker_id_context.set(self.store.worker_id)
        try:
            return await self._execute(claim)
        finally:
            job_id_context.reset(job_token)
            worker_id_context.reset(worker_token)

    async def _execute(self, claim: Claim) -> str:
        with Lease(self.store, claim, self.settings.job_heartbeat_seconds) as lease:
            try:
                await self.supervise(claim, lease)
            except JobCancelled:
                return self.store.cancel(claim) or "LOST"
            except LeaseLost:
                return "LOST"
            except JobInterrupted:
                return "LOST"
            except Exception as exc:  # noqa: BLE001 - classified into a stable public code.
                code, retryable = classify(exc)
                logger.info("job %s attempt %s failed: %s (%s)", claim.job_id, claim.attempt, code,
                            type(exc).__name__)
                return self.store.fail(claim, code, retryable) or "LOST"
        if claim.upload_id is not None:
            remove_upload(self.settings, claim.upload_id)
        return "SUCCEEDED"

    def run(self, stop: threading.Event | None = None, *, drain: bool = False, max_jobs: int | None = None) -> int:
        """Poll for work until stopped. With drain, exit once no job is claimable."""
        stop = stop or threading.Event()
        processed = 0
        from app.ai.worker import AIWorker
        ai_worker = AIWorker(self.settings, self.sessions)
        ai_due = False

        def ai_step() -> bool:
            try:
                return ai_worker.run_one()
            except SQLAlchemyError:
                logger.warning("AI queue unavailable; retrying")
                return False

        while not stop.is_set():
            # Interleave: after each analysis job one AI question may run, so a busy analysis
            # queue cannot starve AI requests until their queue deadline expires.
            if ai_due:
                ai_due = False
                if ai_step():
                    processed += 1
                    if max_jobs is not None and processed >= max_jobs:
                        break
                    continue
            try:
                self.store.recover_expired()
                claim = self.store.claim()
            except SQLAlchemyError:
                logger.warning("job queue unavailable; retrying")
                stop.wait(self.settings.worker_poll_seconds)
                continue
            if claim is None:
                if ai_step():
                    processed += 1
                    if max_jobs is not None and processed >= max_jobs:
                        break
                    continue
                if drain:
                    break
                stop.wait(self.settings.worker_poll_seconds)
                continue
            try:
                outcome = asyncio.run(self.execute(claim))
            except SQLAlchemyError:
                # The outcome could not be recorded. The lease will expire and be recovered.
                outcome = "UNRECORDED"
            logger.info("job %s attempt %s finished: %s", claim.job_id, claim.attempt, outcome,
                        extra=dict(event="job_finished", kind=str(claim.kind), outcome=outcome, attempt=claim.attempt,
                                   job_id=str(claim.job_id)))
            ai_due = True
            processed += 1
            if max_jobs is not None and processed >= max_jobs:
                break
        return processed
