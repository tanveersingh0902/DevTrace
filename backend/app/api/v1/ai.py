import asyncio
import json
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Query, Request
from fastapi.responses import StreamingResponse
from fastapi.security import HTTPAuthorizationCredentials
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import select
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.ai import service
from app.ai.retrieval import require_run
from app.api.auth_dependencies import current_user
from app.api.v1.projects import Service
from app.core.errors import ApplicationError
from app.core.tokens import read_access
from app.models.ai import AIConversation, AIMessage
from app.services.projects import Projects

router = APIRouter(prefix="/projects/{project_id}", tags=["ai"])


class NewConversation(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str = Field(default="Repository questions", min_length=1, max_length=120)


class Selection(BaseModel):
    model_config = ConfigDict(extra="forbid")
    path: str | None = Field(default=None, min_length=1, max_length=240)
    symbol_id: str | None = Field(default=None, pattern=r"^[a-f0-9]{64}$")


class Question(BaseModel):
    model_config = ConfigDict(extra="forbid")
    content: str = Field(min_length=1, max_length=3000, pattern=r"\S")
    selection: Selection = Field(default_factory=Selection)
    mode: Literal["explain", "architecture", "flow", "impact"] = "explain"
    request_key: UUID
    # Both or neither. Neither: the server default model, recorded on the message and shown to the user.
    provider: Literal["openai", "gemini", "groq", "ollama"] | None = None
    model: str | None = Field(default=None, min_length=1, max_length=120, pattern=r"^[a-zA-Z0-9][a-zA-Z0-9._:/-]*$")

    @model_validator(mode="after")
    def provider_with_model(self):
        if (self.provider is None) != (self.model is None):
            raise ValueError("provider and model must be given together")
        return self


@router.get("/ai/status")
def ai_status(project_id: UUID, request: Request, projects: Service):
    return service.status(projects, request.app.state.settings, project_id)


@router.post("/analysis-runs/{run_id}/ai/conversations", status_code=201)
def create(project_id: UUID, run_id: UUID, body: NewConversation, projects: Service):
    return service.create(projects, project_id, run_id, body.title)


@router.get("/analysis-runs/{run_id}/ai/conversations")
def listing(project_id: UUID, run_id: UUID, projects: Service,
            before: UUID | None = None, limit: int = Query(30, ge=1, le=100)):
    require_run(projects, project_id, run_id)
    query = select(AIConversation).where(AIConversation.project_id == project_id,
        AIConversation.run_id == run_id, AIConversation.creator_id == projects.actor_id)
    if before:
        anchor = service.conversation(projects, project_id, before)
        query = query.where(AIConversation.created_at < anchor.created_at)
    rows = list(projects.db.scalars(query.order_by(AIConversation.created_at.desc(), AIConversation.id.desc()).limit(limit + 1)))
    return dict(items=[service.thread_view(r) for r in rows[:limit]], next_cursor=str(rows[limit - 1].id) if len(rows) > limit else None)


@router.get("/ai/conversations/{cid}")
def history(project_id: UUID, cid: UUID, projects: Service):
    thread = service.conversation(projects, project_id, cid)
    rows = projects.db.scalars(select(AIMessage).where(AIMessage.conversation_id == cid)
        .order_by(AIMessage.created_at, AIMessage.id).limit(100))
    return dict(**service.thread_view(thread), messages=[service.view(r) for r in rows])


@router.post("/ai/conversations/{cid}/messages", status_code=202)
def ask(project_id: UUID, cid: UUID, body: Question, request: Request, projects: Service):
    _, session_id = read_access(request.app.state.settings, request.headers["authorization"].split(" ", 1)[1])
    return service.enqueue(projects, request.app.state.settings, project_id, cid, session_id, body)


@router.get("/ai/conversations/{cid}/messages/{mid}")
def get_message(project_id: UUID, cid: UUID, mid: UUID, projects: Service):
    return service.view(service.message(projects, project_id, cid, mid))


@router.post("/ai/conversations/{cid}/messages/{mid}/cancel")
def cancel(project_id: UUID, cid: UUID, mid: UUID, projects: Service):
    return service.cancel(projects, project_id, cid, mid)


@router.get("/ai/conversations/{cid}/messages/{mid}/events")
def events(project_id: UUID, cid: UUID, mid: UUID, request: Request, projects: Service):
    service.message(projects, project_id, cid, mid)
    engine = projects.db.get_bind()
    projects.db.commit()  # Streaming never holds the request transaction/project lock.
    credentials = HTTPAuthorizationCredentials(scheme="Bearer", credentials=request.headers["authorization"].split(" ", 1)[1])

    def read():
        with Session(engine, expire_on_commit=False) as db:
            actor = current_user(request, db, credentials)
            return service.view(service.message(Projects(db, actor.id, request.state.request_id), project_id, cid, mid))

    def event(kind, value):
        return "event: " + kind + "\ndata: " + json.dumps(value, ensure_ascii=True) + "\n\n"

    async def stream():
        for _ in range(180):
            if await request.is_disconnected():
                return  # Disconnect unsubscribes; explicit cancel stops durable work.
            try:
                row = await run_in_threadpool(read)
                yield event("status", dict(id=row["id"], status=row["status"]))
                if row["status"] not in service.ACTIVE:
                    if row["answer"]:
                        for claim in row["answer"]["claims"]:
                            await run_in_threadpool(read)  # Re-authorize between published sections.
                            yield event("claim", claim)
                    await run_in_threadpool(read)
                    yield event("done", row)
                    return
            except ApplicationError:
                yield event("error", {"code": "ai_access_revoked"})
                return
            await asyncio.sleep(1)
        yield event("error", {"code": "ai_stream_timeout"})

    return StreamingResponse(stream(), media_type="text/event-stream",
        headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"})
