from uuid import UUID, uuid4

from sqlalchemy.orm import Session

from app.models import AuditEvent, RefreshSession


def record_project_event(session: Session, event: str, actor_id: UUID, project_id: UUID,
                         request_id: str, member_id: UUID | None = None) -> None:
    session.add(AuditEvent(actor_id=actor_id, event_type=event, project_id=project_id,
                           target_type="project_member" if member_id else "project",
                           target_id=member_id or project_id, request_id=request_id))


def record_repository_event(session: Session, event: str, actor_id: UUID, project_id: UUID,
                            request_id: str, repository_id: UUID) -> None:
    session.add(AuditEvent(actor_id=actor_id, event_type=event, project_id=project_id,
                           target_type="repository", target_id=repository_id, request_id=request_id))


def record_auth_event(session: Session, event: str, request_id: str,
                      family: RefreshSession | None = None) -> None:
    session.add(AuditEvent(
        actor_id=family.user_id if family else None, event_type=event,
        target_type="session" if family else "login_attempt",
        target_id=family.id if family else uuid4(), request_id=request_id,
    ))


def record_registration(session: Session, *, user_id: UUID, request_id: str | None) -> None:
    # Deliberately no request body, email, password, token, or arbitrary details payload.
    session.add(AuditEvent(
        actor_id=user_id,
        event_type="user.registered",
        target_type="user",
        target_id=user_id,
        request_id=request_id,
    ))


def record_job_event(session: Session, event: str, actor_id: UUID | None, project_id: UUID,
                     request_id: str | None, job_id: UUID) -> None:
    session.add(AuditEvent(actor_id=actor_id, event_type=event, project_id=project_id,
                           target_type="job", target_id=job_id, request_id=request_id))
