"""Durable AI work consumed by the existing Windows-compatible worker process.

No automatic replay after a lost worker: a provider may already have charged the call.
Deadline + random fence prevent a stale worker from publishing after cancellation/recovery.
"""
import asyncio
from datetime import datetime, timedelta, timezone
from uuid import uuid4

from sqlalchemy import or_, select, update

from app.ai import models
from app.ai.grounding import RejectedCompletion, generate
from app.ai.provider import JSONProvider, ProviderError
from app.ai.retrieval import retrieve
from app.core.errors import ApplicationError
from app.models.ai import AIConversation, AIMessage
from app.repositories.sessions import user_for_session
from app.services.projects import Projects
from app.workers.errors import WorkerError


class AIWorker:
    def __init__(self, settings, sessions, provider=None):
        self.settings, self.sessions = settings, sessions
        self.provider = provider if provider is not None else JSONProvider(settings)

    def claim(self):
        now = datetime.now(timezone.utc)
        with self.sessions() as db, db.begin():
            db.execute(update(AIMessage).where(or_(
                (AIMessage.status == "running") & (AIMessage.deadline < now),
                (AIMessage.status == "queued") & (AIMessage.created_at < now - timedelta(minutes=15))
            )).values(status="failed", error_code="ai_worker_expired", finished_at=now))
            row = db.scalar(select(AIMessage).where(AIMessage.status == "queued")
                            .order_by(AIMessage.created_at, AIMessage.id).with_for_update(skip_locked=True).limit(1))
            if row is None:
                return None
            row.status, row.fence = "running", uuid4()
            row.deadline = now + timedelta(seconds=self.settings.ai_timeout_seconds + 30)
            return row.id, row.fence

    def authorized(self, db, row, write=False):
        thread = db.get(AIConversation, row.conversation_id)
        if thread is None or user_for_session(db, thread.creator_id, row.session_id, datetime.now(timezone.utc)) is None:
            raise ProviderError("ai_access_revoked")
        projects = Projects(db, thread.creator_id, "ai-" + str(row.id))
        projects.require(thread.project_id, write=write)
        return thread, projects

    def prepare(self, mid, fence):
        with self.sessions() as db:
            row = db.get(AIMessage, mid)
            if row is None or row.fence != fence or row.status != "running":
                raise ProviderError("ai_cancelled")
            thread, projects = self.authorized(db, row)
            # Use exactly the model recorded when the question was accepted. If it is no longer
            # available, fail: never substitute another model or provider.
            try:
                spec = models.available(self.settings, row.provider, row.model)
            except models.RegistryError:
                spec = None
            if spec is None:
                raise ProviderError("ai_configuration_changed")
            if (self.settings.ai_max_input_bytes + self.settings.ai_max_output_tokens) * (self.settings.ai_max_retries + 1) > row.reserved_tokens:
                raise ProviderError("ai_configuration_changed")
            ctx = retrieve(projects, self.settings, thread.project_id, thread.run_id,
                           row.question, row.selection, row.mode)
            return ctx, row.question, row.mode, spec

    def check(self, mid, fence):
        with self.sessions() as db:
            row = db.get(AIMessage, mid)
            if row is None or row.status != "running" or row.fence != fence:
                return False
            if row.deadline <= datetime.now(timezone.utc):
                return False
            self.authorized(db, row)
            return True

    def finish(self, mid, fence, answer=None, result=None, code=None):
        with self.sessions() as db:
            row = db.get(AIMessage, mid)
            if row is None:
                return
            if answer is not None:
                try:
                    self.authorized(db, row, write=True)
                except (ApplicationError, ProviderError):
                    db.rollback()
                    answer, code = None, "ai_access_revoked"
            row = db.scalar(select(AIMessage).where(AIMessage.id == mid).with_for_update().execution_options(populate_existing=True))
            if row is None or row.status != "running" or row.fence != fence:
                return
            if row.deadline <= datetime.now(timezone.utc):
                answer, code = None, "ai_worker_expired"
            row.answer = answer
            row.status = "completed" if answer is not None else "failed"
            row.error_code = code
            row.finished_at = datetime.now(timezone.utc)
            if result:
                row.input_tokens, row.output_tokens = result.input_tokens, result.output_tokens
            db.commit()

    async def execute(self, claim):
        mid, fence = claim
        task = None
        try:
            ctx, question, mode, spec = self.prepare(mid, fence)
            task = asyncio.create_task(generate(self.provider, ctx, question, mode, spec))
            while not task.done():
                await asyncio.wait({task}, timeout=0.3)
                if not self.check(mid, fence):
                    raise ProviderError("ai_cancelled")
            answer, result = task.result()
            self.finish(mid, fence, answer, result)
        except RejectedCompletion as exc:
            self.finish(mid, fence, result=exc, code=exc.code)
        except (ApplicationError, ProviderError, WorkerError) as exc:
            code = exc.code if isinstance(exc, ProviderError) else "ai_source_unavailable" if isinstance(exc, WorkerError) else "ai_access_revoked"
            self.finish(mid, fence, code=code)
        except Exception:
            self.finish(mid, fence, code="ai_generation_failed")
        finally:
            if task is not None and not task.done():
                task.cancel()
                try:
                    await task
                except (Exception, asyncio.CancelledError):
                    pass

    def run_one(self):
        claim = self.claim()
        if claim is None:
            return False
        asyncio.run(self.execute(claim))
        return True
