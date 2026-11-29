from dataclasses import asdict
from uuid import UUID, uuid4

from sqlalchemy import select

from app.models import AuditEvent, RepositorySnapshot
from app.core.errors import ApplicationError
from app.models.project import Role
from app.repositories.audit_events import record_repository_event
from app.schemas.repositories import RepositoryCreate
from app.services.repositories import Repositories
from app.source.archive import extract
from app.source.storage import LocalStorage, manifest


class SnapshotProcessor:
    def __init__(self, projects, settings):
        self.projects = projects
        self.db = projects.db
        self.settings = settings
        self.storage = LocalStorage(settings.snapshot_storage_root)

    async def process(self, project_id: UUID, repository_id: UUID, provider):
        try:
            return await self._process(project_id, repository_id, provider)
        except ApplicationError as exc:
            self.db.rollback()
            if exc.status_code == 422:
                record_repository_event(self.db, "repository.archive_rejected", self.projects.actor_id,
                                        project_id, self.projects.request_id, repository_id)
                self.db.commit()
            raise

    async def _process(self, project_id: UUID, repository_id: UUID, provider):
        self.projects.require(project_id, Role.ADMIN)
        repository = Repositories(self.projects).lookup(project_id, repository_id)
        source = RepositoryCreate.model_validate(repository, from_attributes=True)
        self.db.rollback()
        async with provider.acquire(source) as acquired:
            with self.storage.staging() as stage:
                tree = stage / "tree"
                tree.mkdir()
                inventory = extract(acquired.artifact.path, tree, self.settings,
                                    github=source.source_type == "GITHUB")
                manifest(stage / "manifest.json", {
                    "normalization_version": 1, "content_digest": inventory.digest,
                    "files": inventory.entries, "archive_sha256": acquired.artifact.archive_sha256,
                    "metadata": asdict(acquired.metadata) if acquired.metadata else None,
                    "revision": asdict(acquired.revision) if acquired.revision else None,
                })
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
                        self.db.rollback()
                        return existing
                    storage_ref = self.storage.publish(stage, identifier)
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
