import asyncio
import shutil
from datetime import datetime
from uuid import UUID, uuid4

from fastapi import APIRouter, Request
from pydantic import BaseModel, ConfigDict
from sqlalchemy import select
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import UploadFile

from app.acquisition.zip import ZipProvider
from app.api.v1.repositories import Service
from app.api.v1.projects import Limit
from app.core.errors import ApplicationError
from app.models import RepositorySnapshot
from app.models.project import Role
from app.repositories.audit_events import record_repository_event
from app.schemas.projects import Page
from app.source.storage import LocalStorage, manifest

router = APIRouter(prefix="/projects/{project_id}/repositories/{repository_id}", tags=["snapshots"])


class SnapshotResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    repository_id: UUID
    source_revision: str | None
    content_digest: str
    file_count: int
    total_size: int
    created_at: datetime


@router.get("/snapshots")
def snapshots(project_id: UUID, repository_id: UUID, service: Service,
              cursor: UUID | None = None, limit: Limit = 50) -> Page[SnapshotResponse]:
    service.details(project_id, repository_id)
    query = select(RepositorySnapshot).where(RepositorySnapshot.repository_id == repository_id)
    if cursor:
        query = query.where(RepositorySnapshot.id > cursor)
    rows = service.db.scalars(query.order_by(RepositorySnapshot.id).limit(limit + 1)).all()
    return Page(items=[SnapshotResponse.model_validate(row) for row in rows[:limit]],
                next_cursor=rows[limit - 1].id if len(rows) > limit else None)


@router.get("/snapshots/{snapshot_id}")
def snapshot(project_id: UUID, repository_id: UUID, snapshot_id: UUID, service: Service) -> SnapshotResponse:
    service.details(project_id, repository_id)
    row = service.db.scalar(select(RepositorySnapshot).where(
        RepositorySnapshot.repository_id == repository_id, RepositorySnapshot.id == snapshot_id,
    ))
    if row is None:
        raise ApplicationError(404, "snapshot_not_found", "Snapshot not found.")
    return row


@router.post("/upload", status_code=201)
async def upload(project_id: UUID, repository_id: UUID, request: Request, service: Service):
    # Database work here is synchronous and can wait on project row locks. It runs in the threadpool so a
    # lock wait never blocks the event loop that concurrent requests need to finish and release their locks.
    def admit():
        service.projects.require(project_id, Role.ADMIN)
        found = service.lookup(project_id, repository_id)
        if found.source_type != "ZIP_UPLOAD":
            raise ApplicationError(409, "source_type_mismatch", "A ZIP repository is required.")
        service.db.rollback()
        return found

    repository = await run_in_threadpool(admit)
    settings = request.app.state.settings
    received = 0

    async def limited_receive():
        nonlocal received
        message = await request.receive()
        received += len(message.get("body", b""))
        if received > settings.zip_upload_max_bytes + 65536:
            raise ApplicationError(413, "upload_limit", "Upload is too large.")
        return message

    bounded = Request(request.scope, limited_receive)
    storage = LocalStorage(settings.snapshot_storage_root / "uploads")
    identifier = uuid4()
    published = False
    commit_started = False
    try:
        async with asyncio.timeout(settings.acquisition_timeout_seconds):
            async with bounded.form(max_files=1, max_fields=0, max_part_size=65536) as form:
                file = form.get("file")
                if len(form) != 1 or not isinstance(file, UploadFile):
                    raise ApplicationError(422, "invalid_upload", "Provide one ZIP file.")
                async def chunks():
                    while chunk := await file.read(65536):
                        yield chunk
                async with ZipProvider(settings, chunks()).acquire(repository) as acquired:
                    with storage.staging() as stage:
                        shutil.copyfile(acquired.artifact.path, stage / "source.zip")
                        manifest(stage / "upload.json", {
                            "id": str(identifier), "project_id": str(project_id),
                            "repository_id": str(repository_id), "actor_id": str(service.projects.actor_id),
                            "archive_sha256": acquired.artifact.archive_sha256,
                            "byte_count": acquired.artifact.byte_count,
                        })
                        def publish():
                            nonlocal published, commit_started
                            service.projects.require(project_id, Role.ADMIN, write=True)
                            service.lookup(project_id, repository_id)
                            storage.publish(stage, identifier)
                            published = True
                            record_repository_event(service.db, "repository.upload_accepted",
                                                    service.projects.actor_id, project_id,
                                                    service.projects.request_id, repository_id)
                            service.db.flush()
                            commit_started = True
                            service.db.commit()

                        await run_in_threadpool(publish)
        return {"upload_id": identifier, "repository_id": repository_id, "status": "STAGED"}
    except BaseException as exc:
        service.db.rollback()
        if published and not commit_started:
            storage.remove(identifier)
        if isinstance(exc, ApplicationError) and exc.status_code in (413, 422):
            record_repository_event(service.db, "repository.upload_rejected", service.projects.actor_id,
                                    project_id, service.projects.request_id, repository_id)
            service.db.commit()
        if isinstance(exc, TimeoutError):
            raise ApplicationError(408, "upload_timeout", "Upload timed out.") from None
        raise
