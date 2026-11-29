from collections.abc import Callable
from dataclasses import asdict
from uuid import UUID, uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import AuditEvent, RepositorySnapshot
from app.core.errors import ApplicationError
from app.models.project import Role
from app.repositories.audit_events import record_repository_event
from app.schemas.repositories import RepositoryCreate
from app.services.repositories import Repositories
from app.source.archive import extract
from app.source.storage import LocalStorage, manifest

KEEP = object()
# finalize(db, snapshot, created) runs inside the publication transaction after the
# project lock and snapshot insert, and before commit. Raising aborts publication.
Finalize = Callable[[Session, RepositorySnapshot, bool], None]


class SnapshotProcessor:
    def __init__(self, projects, settings):
        self.projects = projects
        self.db = projects.db
        self.settings = settings
        self.storage = LocalStorage(settings.snapshot_storage_root)

    async def process(self, project_id: UUID, repository_id: UUID, provider, *, requested_ref=KEEP,
                      stage: Callable[[str], None] | None = None, checkpoint: Callable[[], None] | None = None,
                      finalize: Finalize | None = None):
        try:
            return await self._process(project_id, repository_id, provider, requested_ref,
                                       stage or (lambda _: None), checkpoint, finalize)
        except ApplicationError as exc:
            self.db.rollback()
            if exc.status_code == 422:
                record_repository_event(self.db, "repository.archive_rejected", self.projects.actor_id,
                                        project_id, self.projects.request_id, repository_id)
                self.db.commit()
            raise

    async def _process(self, project_id, repository_id, provider, requested_ref, stage, checkpoint, finalize):
        self.projects.require(project_id, Role.ADMIN)
        repository = Repositories(self.projects).lookup(project_id, repository_id)
        source = RepositoryCreate.model_validate(repository, from_attributes=True)
        if requested_ref is not KEEP:
            source = RepositoryCreate.model_validate(source.model_dump() | {"requested_ref": requested_ref})
        # Never hold a database transaction across network or archive I/O.
        self.db.rollback()
        stage("ACQUIRING")
        async with provider.acquire(source) as acquired:
            stage("EXTRACTING")
            with self.storage.staging() as stage_dir:
                tree = stage_dir / "tree"
                tree.mkdir()
                inventory = extract(acquired.artifact.path, tree, self.settings,
                                    github=source.source_type == "GITHUB", checkpoint=checkpoint)
                manifest(stage_dir / "manifest.json", {
                    "normalization_version": 1, "content_digest": inventory.digest,
                    "files": inventory.entries, "archive_sha256": acquired.artifact.archive_sha256,
                    "metadata": asdict(acquired.metadata) if acquired.metadata else None,
                    "revision": asdict(acquired.revision) if acquired.revision else None,
                })
                stage("PUBLISHING")
                identifier = uuid4()
                published = False
                commit_started = False
                try:
                    self.projects.require(project_id, Role.ADMIN, write=True)
                    Repositories(self.projects).lookup(project_id, repository_id)
                    existing = self.db.scalar(select(RepositorySnapshot).where(
                        RepositorySnapshot.repository_id == repository_id,
                        RepositorySnapshot.content_digest == inventory.digest,
                    ))
                    if existing:
                        if finalize is None:
                            self.db.rollback()
                            return existing
                        finalize(self.db, existing, False)
                        self.db.flush()
                        commit_started = True
                        self.db.commit()
                        return existing
                    storage_ref = self.storage.publish(stage_dir, identifier)
                    published = True
                    row = RepositorySnapshot(
                        id=identifier, repository_id=repository_id, content_digest=inventory.digest,
                        source_revision=acquired.revision.commit_sha if acquired.revision else None,
                        storage_ref=storage_ref, file_count=len(inventory.entries), total_size=inventory.total_size,
                    )
                    self.db.add(row)
                    self.db.add(AuditEvent(actor_id=self.projects.actor_id, project_id=project_id,
                                           target_type="snapshot", target_id=identifier,
                                           event_type="snapshot.published", request_id=self.projects.request_id))
                    record_repository_event(self.db, "repository.snapshot_published", self.projects.actor_id,
                                            project_id, self.projects.request_id, repository_id)
                    self.db.flush()
                    if finalize is not None:
                        finalize(self.db, row, True)
                        self.db.flush()
                    commit_started = True
                    self.db.commit()
                    return row
                except BaseException:
                    self.db.rollback()
                    # A commit transport error can have an unknown outcome. Preserve the
                    # complete artifact for reconciliation instead of risking a dangling row.
                    if published and not commit_started:
                        self.storage.remove(identifier)
                    raise
