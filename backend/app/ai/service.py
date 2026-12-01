from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select

from app.ai import models
from app.ai.provider import configured
from app.ai.retrieval import require_run
from app.ai.security import redact
from app.core.errors import ApplicationError
from app.models.ai import AIConversation, AIMessage
from app.models.analysis import AnalysisFile, StructuralEntry
from app.models import User

ACTIVE = ("queued", "running")


def missing():
    return ApplicationError(404, "ai_not_found", "Conversation or message not found.")


def conversation(projects, project_id, conversation_id, write=False):
    projects.require(project_id, write=write)
    row = projects.db.scalar(select(AIConversation).where(AIConversation.id == conversation_id,
        AIConversation.project_id == project_id, AIConversation.creator_id == projects.actor_id))
    if row is None:
        raise missing()
    return row


def view(row):
    return dict(id=str(row.id), conversation_id=str(row.conversation_id), question=row.question,
                selection=row.selection, mode=row.mode, status=row.status, answer=row.answer,
                error_code=row.error_code, provider=row.provider, model=row.model,
                usage=dict(input_tokens=row.input_tokens, output_tokens=row.output_tokens,
                           reserved_tokens=row.reserved_tokens), created_at=row.created_at.isoformat(),
                finished_at=row.finished_at.isoformat() if row.finished_at else None)


def thread_view(row):
    return dict(id=str(row.id), run_id=str(row.run_id), title=row.title, created_at=row.created_at.isoformat())


def create(projects, project_id, run_id, title):
    projects.require(project_id, write=True)
    require_run(projects, project_id, run_id)
    count = projects.db.scalar(select(func.count()).select_from(AIConversation).where(
        AIConversation.project_id == project_id, AIConversation.creator_id == projects.actor_id))
    if count >= 200:
        raise ApplicationError(429, "ai_conversation_limit", "Conversation limit reached for this project.")
    row = AIConversation(project_id=project_id, run_id=run_id, creator_id=projects.actor_id,
                          title=redact(title).strip() or "Repository questions")
    projects.db.add(row)
    projects.db.flush()
    projects.event("ai.conversation_created", project_id)
    result = thread_view(row)
    projects.db.commit()
    return result


def message(projects, project_id, cid, mid):
    conversation(projects, project_id, cid)
    row = projects.db.scalar(select(AIMessage).where(AIMessage.id == mid, AIMessage.conversation_id == cid))
    if row is None:
        raise missing()
    return row


def enqueue(projects, settings, project_id, cid, session_id, body):
    thread = conversation(projects, project_id, cid, write=True)
    db = projects.db
    # Serialize admission for this user across projects as well as within this project.
    db.scalar(select(User).where(User.id == projects.actor_id).with_for_update())
    question = redact(body.content).strip()
    selection = body.selection.model_dump(exclude_none=True)
    existing = db.scalar(select(AIMessage).where(AIMessage.conversation_id == cid, AIMessage.request_key == body.request_key))
    if existing:
        same_model = body.model is None or (existing.provider, existing.model) == (body.provider, body.model)
        if (existing.question, existing.selection, existing.mode) != (question, selection, body.mode) or not same_model:
            raise ApplicationError(409, "ai_key_conflict", "Request key already has different content.")
        return view(existing)
    spec = choose(settings, body.provider, body.model)
    require_run(projects, project_id, thread.run_id)
    if "path" in selection and db.get(AnalysisFile, (thread.run_id, selection["path"])) is None:
        raise ApplicationError(404, "ai_context_not_found", "Selected file not found in this run.")
    if "symbol_id" in selection and db.scalar(select(StructuralEntry).where(
        StructuralEntry.run_id == thread.run_id, StructuralEntry.stable_id == selection["symbol_id"])) is None:
        raise ApplicationError(404, "ai_context_not_found", "Selected symbol not found in this run.")
    now = datetime.now(timezone.utc)
    base = select(AIMessage).join(AIConversation)
    project_rows = base.where(AIConversation.project_id == project_id)
    user_rows = base.where(AIConversation.creator_id == projects.actor_id)
    def count(query):
        return db.scalar(select(func.count()).select_from(query.subquery()))
    if count(base.where(AIMessage.conversation_id == cid)) >= 100:
        raise ApplicationError(429, "ai_history_limit", "Start a new conversation; this one has reached 100 questions.")
    if count(project_rows.where(AIMessage.status.in_(ACTIVE))) >= 4 or count(user_rows.where(AIMessage.status.in_(ACTIVE))) >= 1:
        raise ApplicationError(429, "ai_busy", "Another AI request is active. Wait or cancel it first.")
    if count(user_rows.where(AIMessage.created_at >= now - timedelta(minutes=1))) >= settings.ai_requests_per_minute:
        raise ApplicationError(429, "ai_rate_limited", "Too many AI requests. Try again later.")
    reserve = reservation(settings)
    for spent, cap in spending(db, settings, project_id, projects.actor_id, now):
        if spent + reserve > cap:
            raise ApplicationError(429, "ai_budget_exceeded", "The rolling 24-hour AI budget is exhausted.")
    row = AIMessage(conversation_id=cid, session_id=session_id, request_key=body.request_key,
                    question=question, selection=selection, mode=body.mode, provider=spec.provider,
                    model=spec.id, reserved_tokens=reserve)
    db.add(row)
    db.flush()
    projects.event("ai.message_submitted", project_id)
    result = view(row)
    db.commit()
    return result


def reservation(settings):
    """Worst-case charge admitted before provider I/O: every byte may be a token, every retry billed."""
    return (settings.ai_max_input_bytes + settings.ai_max_output_tokens) * (settings.ai_max_retries + 1)


def spending(db, settings, project_id, actor_id, now):
    """Rolling 24-hour reservations as (project, user) pairs. Reservations are never refunded."""
    base = select(AIMessage).join(AIConversation).where(AIMessage.created_at >= now - timedelta(days=1))
    result = []
    for query, cap in ((base.where(AIConversation.project_id == project_id), settings.ai_project_daily_tokens),
                       (base.where(AIConversation.creator_id == actor_id), settings.ai_user_daily_tokens)):
        sub = query.subquery()
        result.append((db.scalar(select(func.coalesce(func.sum(sub.c.reserved_tokens), 0))), cap))
    return result


def unavailable(settings):
    """Why no model can be used at all, or None. Individual models report their own reasons."""
    if not settings.ai_enabled_providers:
        return "ai_disabled"
    try:
        if models.default(settings) is not None:
            return None
        specs = models.registry(settings)
    except models.RegistryError:
        return "ai_registry_invalid"
    if settings.ai_default_model:
        return "ai_default_model_unavailable"
    reasons = {models.unavailable_reason(settings, spec) for spec in specs
               if spec.provider in settings.ai_enabled_providers}
    return "ai_credentials_missing" if reasons <= {"credentials_missing"} else "ai_no_models"


def choose(settings, provider, model):
    """The exact model for a new question: the one the user picked, or the configured default.
    An unavailable choice is refused; nothing is ever substituted."""
    try:
        if model is None:
            spec = models.default(settings)
            if spec is None:
                reason = unavailable(settings)
                if reason == "ai_disabled":
                    raise ApplicationError(503, "ai_disabled",
                                           "AI is not configured. Ask an administrator to configure a provider.")
                if reason == "ai_credentials_missing":
                    raise ApplicationError(503, "ai_credentials_missing", "The AI provider credential is unavailable.")
                raise ApplicationError(503, "ai_model_unavailable", "No AI model is available. Ask an administrator.")
            return spec
        spec = models.find(settings, provider, model)
        if spec is None:
            raise ApplicationError(422, "ai_model_unknown", "That model is not in this server's model registry.")
        reason = models.unavailable_reason(settings, spec)
    except models.RegistryError:
        raise ApplicationError(503, "ai_registry_invalid", "The AI model registry is misconfigured.") from None
    if reason == "credentials_missing":
        raise ApplicationError(503, "ai_credentials_missing", "The AI provider credential is unavailable.")
    if reason:
        raise ApplicationError(503, "ai_model_unavailable", "The selected model is not available. Choose another model.")
    return spec


# Last observed provider outcome -> coarse connection state. Other codes (cancellation,
# revoked access, retrieval failures) say nothing about the provider and are ignored.
CONNECTION = {"ai_invalid_citations": "connected", "ai_invalid_output": "connected",
              "ai_output_limit": "connected", "ai_provider_rate_limited": "rate_limited",
              "ai_provider_quota_exhausted": "quota_exhausted",
              "ai_credentials_rejected": "credentials_rejected", "ai_provider_rejected": "request_rejected",
              "ai_model_unavailable": "model_unavailable",
              "ai_provider_unavailable": "unreachable", "ai_transport_error": "unreachable",
              "ai_timeout": "unreachable"}


def connections(db, project_id):
    """Latest provider outcome per (provider, model), from this project's own requests only."""
    rows = db.execute(
        select(AIMessage.provider, AIMessage.model, AIMessage.status, AIMessage.error_code, AIMessage.finished_at)
        .join(AIConversation)
        .where(AIConversation.project_id == project_id, AIMessage.finished_at.is_not(None),
               ((AIMessage.status == "completed") & AIMessage.input_tokens.is_not(None))
               | AIMessage.error_code.in_(CONNECTION))
        .distinct(AIMessage.provider, AIMessage.model)
        .order_by(AIMessage.provider, AIMessage.model, AIMessage.finished_at.desc(), AIMessage.id.desc())).all()
    return {(r.provider, r.model): dict(state="connected" if r.status == "completed" else CONNECTION[r.error_code],
                                        code=r.error_code, checked_at=r.finished_at.isoformat()) for r in rows}


def model_views(settings, observed):
    try:
        specs = models.registry(settings)
    except models.RegistryError:
        return []
    views = []
    for spec in specs:
        item = models.public(spec, settings)
        item["connection"] = (observed.get((spec.provider, spec.id))
                              or dict(state="unverified" if item["available"] else "not_configured",
                                      code=None, checked_at=None))
        views.append(item)
    return views


def status(projects, settings, project_id):
    """Provider availability and the caller's remaining budget. Never includes credentials."""
    projects.require(project_id)
    now = datetime.now(timezone.utc)
    (project_spent, project_cap), (user_spent, user_cap) = spending(
        projects.db, settings, project_id, projects.actor_id, now)
    used = projects.db.execute(
        select(func.coalesce(func.sum(AIMessage.input_tokens), 0), func.coalesce(func.sum(AIMessage.output_tokens), 0))
        .select_from(AIMessage).join(AIConversation)
        .where(AIConversation.creator_id == projects.actor_id, AIConversation.project_id == project_id,
               AIMessage.created_at >= now - timedelta(days=1))).one()
    reason, reserve = unavailable(settings), reservation(settings)
    try:
        default = models.default(settings) if reason is None else None
    except models.RegistryError:
        default = None
    catalogue = model_views(settings, connections(projects.db, project_id))
    enabled = settings.ai_enabled_providers
    providers = [dict(id=key, label=models.PROVIDER_LABELS[key], kind=models.PROVIDER_KINDS[key],
                      enabled=key in enabled, configured=configured(settings, key),
                      active=default is not None and default.provider == key)
                 for key in ("openai", "gemini", "groq", "ollama")]
    connection = (next(m["connection"] for m in catalogue if m["key"] == default.key) if default
                  else dict(state="not_configured", code=reason, checked_at=None))
    return dict(enabled=reason is None, reason=reason,
                provider=default.provider if default else ("disabled" if not enabled else enabled[0]),
                model=default.id if default else None, default_model=default.key if default else None,
                request_reservation=reserve, providers=providers, models=catalogue, connection=connection,
                response_format=settings.ai_response_format,
                user=dict(reserved=int(user_spent), limit=user_cap),
                project=dict(reserved=int(project_spent), limit=project_cap),
                remaining_requests=max(0, min((user_cap - user_spent) // reserve,
                                              (project_cap - project_spent) // reserve)),
                reported_usage=dict(input_tokens=int(used[0]), output_tokens=int(used[1])))


def cancel(projects, project_id, cid, mid):
    conversation(projects, project_id, cid, write=True)
    row = projects.db.scalar(select(AIMessage).where(AIMessage.id == mid,
        AIMessage.conversation_id == cid).with_for_update())
    if row is None:
        raise missing()
    if row.status in ACTIVE:
        row.status, row.finished_at = "cancelled", datetime.now(timezone.utc)
        projects.event("ai.message_cancelled", project_id)
    result = view(row)
    projects.db.commit()
    return result
