from hashlib import sha256
from uuid import UUID, uuid4

import pytest
from alembic import command
from sqlalchemy import delete, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import AuditEvent, Project, Repository, RepositorySnapshot
from app.services import repositories

pytestmark = pytest.mark.postgres
ZIP = {"name": "Service", "source_type": "ZIP_UPLOAD"}


@pytest.mark.parametrize("role", ["OWNER", "ADMIN", "MEMBER", "VIEWER", "outside", None])
def test_permissions_and_audit(workspace, pg_engine, role):
    api, project, ids, headers = workspace
    url = project + "/repositories"
    created = api.post(url, headers=headers["OWNER"], json=ZIP)
    assert created.status_code == 201
    row = created.json()
    assert row["status"] == "REGISTERED" and row["created_by"] == ids["OWNER"]
    item = url + "/" + row["id"]
    h = headers.get(role, {})
    writer = role in {"OWNER", "ADMIN"}
    denied = 401 if role is None else 404 if role == "outside" else 403
    for path in [url, item]:
        assert api.get(path, headers=h).status_code == (denied if role in (None, "outside") else 200)
    assert api.post(url, headers=h, json=ZIP | {"name": "other"}).status_code == (201 if writer else denied)
    assert api.patch(item, headers=h, json={"description": "changed"}).status_code == (200 if writer else denied)
    assert api.delete(item, headers=h).status_code == (204 if writer else denied)
    with Session(pg_engine) as db:
        events = db.scalars(select(AuditEvent).where(AuditEvent.target_id == UUID(row["id"]))).all()
        assert {e.event_type for e in events} == ({"repository.created", "repository.updated", "repository.deleted"}
                                                   if writer else {"repository.created"})
        for event in events:
            assert str(event.actor_id) == ids["OWNER" if event.event_type == "repository.created" else role]
            assert str(event.project_id) == row["project_id"] and event.request_id
        if role in ("MEMBER", "VIEWER", "outside"):
            assert db.scalar(select(AuditEvent.id).where(AuditEvent.event_type == "project.access_denied",
                                                        AuditEvent.actor_id == UUID(ids[role])))
        assert not db.scalar(select(RepositorySnapshot.id))


def test_scope_duplicates_and_pagination(workspace):
    api, project, _, headers = workspace
    url = project + "/repositories"
    h = headers["OWNER"]
    second = api.post("/api/v1/projects", headers=h, json={"name": "second"}).json()["id"]
    other = f"/api/v1/projects/{second}/repositories"
    assert api.post(other, headers=h, json=ZIP).status_code == 201
    first = api.post(url, headers=h, json=ZIP).json()["id"]
    assert api.post(url, headers=h, json=ZIP | {"name": "SERVICE"}).status_code == 409
    git = {"source_type": "GITHUB", "source_url": "https://github.com/Octo/Tools.git", "name": "tools"}
    response = api.post(url, headers=h, json=git)
    assert response.status_code == 201 and response.json()["source_url"] == "https://github.com/octo/tools"
    item = url + "/" + response.json()["id"]
    assert api.patch(item, headers=h, json={"name": "Service"}).status_code == 409
    assert api.patch(item, headers=h, json={"status": "READY"}).status_code == 422
    assert api.patch(item, headers=h, json={"name": "API", "description": None}).json()["name"] == "API"
    page = api.get(url, headers=h, params={"limit": 1}).json()
    rest = api.get(url, headers=h, params={"cursor": page["next_cursor"], "limit": 1}).json()
    assert [r["id"] for r in page["items"] + rest["items"]] == sorted([first, response.json()["id"]])
    assert rest["next_cursor"] is None
    mismatch = other + "/" + first
    assert api.get(mismatch, headers=h).status_code == 404
    assert api.patch(mismatch, headers=h, json={"name": "bad"}).status_code == 404
    assert api.delete(mismatch, headers=h).status_code == 404
    assert api.get(url + "/" + first, headers=h).json()["name"] == "Service"
    bad_url = api.post(url, headers=h, json=git | {"source_url": "https://user:secret@github.com/a/b"})
    assert bad_url.status_code == 422 and "secret" not in bad_url.text


def test_audit_failure_is_atomic(workspace, pg_engine, monkeypatch):
    api, project, _, headers = workspace
    url = project + "/repositories"
    h = headers["OWNER"]
    item = url + "/" + api.post(url, headers=h, json=ZIP).json()["id"]

    def fail(*args):
        raise RuntimeError("audit unavailable")

    monkeypatch.setattr(repositories, "record_repository_event", fail)
    assert api.post(url, headers=h, json=ZIP | {"name": "Other"}).status_code == 500
    assert api.patch(item, headers=h, json={"name": "Other"}).status_code == 500
    assert api.delete(item, headers=h).status_code == 500
    with Session(pg_engine) as db:
        assert db.scalars(select(Repository.name)).all() == ["Service"]


def test_snapshot_and_repository_constraints(workspace, pg_engine, tmp_path):
    api, project, _, headers = workspace
    row = api.post(project + "/repositories", headers=headers["OWNER"], json=ZIP).json()
    rid = UUID(row["id"])
    content = tmp_path / "fixture.txt"
    content.write_bytes(b"verified fixture\n")
    data = {"repository_id": rid, "storage_ref": content.name, "content_digest": sha256(content.read_bytes()).hexdigest(),
            "file_count": 1, "total_size": content.stat().st_size}
    for fields in [{"file_count": -1}, {"total_size": -1}, {"storage_ref": " "}, {"content_digest": "bad"},
                   {"repository_id": uuid4()}]:
        with pytest.raises(IntegrityError), Session(pg_engine) as db, db.begin():
            db.add(RepositorySnapshot(**(data | fields)))
    with Session(pg_engine) as db, db.begin():
        db.add(RepositorySnapshot(**data))
    with pytest.raises(IntegrityError), Session(pg_engine) as db, db.begin():
        db.add(RepositorySnapshot(**data))
    with pytest.raises(IntegrityError), Session(pg_engine) as db, db.begin():
        db.execute(update(RepositorySnapshot).values(file_count=2))
    for fields in [{"status": "ARCHIVED"}, {"source_type": "OTHER"}, {"project_id": uuid4()}, {"created_by": uuid4()},
                   {"source_url": "https://github.com/o/r"}]:
        with pytest.raises(IntegrityError), Session(pg_engine) as db, db.begin():
            db.execute(update(Repository).where(Repository.id == rid).values(**fields))
    with Session(pg_engine) as db, db.begin():
        db.execute(delete(Project).where(Project.id == UUID(row["project_id"])))
        assert db.scalar(select(func.count()).select_from(RepositorySnapshot)) == 0
        assert db.scalar(select(AuditEvent.id).where(AuditEvent.target_id == rid))


def test_migration_preserves_existing_project_and_session(workspace, pg_engine, migration_config):
    api, project, _, headers = workspace
    with pg_engine.begin() as conn:
        migration_config.attributes["connection"] = conn
        command.downgrade(migration_config, "20261128_0004")
        command.upgrade(migration_config, "head")
        command.check(migration_config)
    assert api.get(project, headers=headers["OWNER"]).json()["role"] == "OWNER"
    assert api.get(project + "/repositories", headers=headers["VIEWER"]).json()["items"] == []
