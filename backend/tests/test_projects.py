from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from secrets import token_urlsafe
from threading import Barrier
from uuid import UUID, uuid4

import pytest
from alembic import command
from fastapi.testclient import TestClient
from sqlalchemy import delete, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.database import get_db
from app.core.tokens import issue_access
from app.main import create_app
from app.models import AuditEvent, Membership, Project, RefreshSession, User

pytestmark = pytest.mark.postgres
ROOT = "/api/v1/projects"


@pytest.fixture
def workspace(pg_engine):
    settings = Settings(_env_file=None, JWT_SIGNING_SECRET=token_urlsafe(48))
    app = create_app(settings)

    def sessions():
        with Session(pg_engine, autoflush=False, expire_on_commit=False) as db:
            yield db

    app.dependency_overrides[get_db] = sessions
    ids, headers = {}, {}
    now = datetime.now(timezone.utc)
    with Session(pg_engine) as db, db.begin():
        for role in ("OWNER", "ADMIN", "MEMBER", "VIEWER", "outside"):
            user = User(display_name=role, password_hash="unused", email=f"{role.lower()}@example.org")
            db.add(user)
            db.flush()
            session = RefreshSession(user_id=user.id, expires_at=now + timedelta(days=1))
            db.add(session)
            db.flush()
            ids[role] = str(user.id)
            token = issue_access(settings, user.id, session.id, now, session.expires_at)
            headers[role] = {"Authorization": "Bearer " + token}

    with TestClient(app) as api:
        created = api.post(ROOT, headers=headers["OWNER"], json={"name": " Example "})
        assert created.status_code == 201
        project = created.json()
        assert project["name"] == "Example" and project["role"] == "OWNER"
        url = ROOT + "/" + project["id"]
        for role in ("ADMIN", "MEMBER", "VIEWER"):
            response = api.post(url + "/members", headers=headers["OWNER"],
                                json={"user_id": ids[role], "role": role})
            assert response.status_code == 201
        yield api, url, ids, headers


@pytest.mark.parametrize("role", ["OWNER", "ADMIN", "MEMBER", "VIEWER", "outside"])
def test_endpoint_matrix(workspace, role):
    api, url, ids, headers = workspace
    h = headers[role]
    visible = role != "outside"
    admin = role in ("OWNER", "ADMIN")
    denial = 403 if visible else 404
    target = url + "/members/" + ids["MEMBER"]
    assert api.get(url, headers=h).status_code == (200 if visible else 404)
    members = api.get(url + "/members?limit=2", headers=h)
    assert members.status_code == (200 if visible else 404)
    if visible:
        page = members.json()
        assert len(page["items"]) == 2
        assert set(page["items"][0]) == {"project_id", "user_id", "role", "created_at", "updated_at"}
        rest = api.get(url + "/members", headers=h, params={"cursor": page["next_cursor"]}).json()
        assert len({m["user_id"] for m in page["items"] + rest["items"]}) == 4
    listed = api.get(ROOT, headers=h).json()
    assert len(listed["items"]) == int(visible)
    assert api.patch(url, headers=h, json={"description": "changed"}).status_code == (200 if admin else denial)
    assert api.post(url + "/members", headers=h, json={
        "user_id": ids["outside"], "role": "VIEWER"}).status_code == (201 if admin else denial)
    assert api.patch(target, headers=h, json={"role": "VIEWER"}).status_code == (200 if admin else denial)
    assert api.delete(target, headers=h).status_code == (204 if admin else denial)
    transfer = url + "/transfer-ownership"
    if role == "OWNER":
        assert api.post(transfer, headers=h, json={"user_id": ids["ADMIN"]}).status_code == 200
        assert api.get(url, headers=h).json()["role"] == "ADMIN"
        assert api.delete(url, headers=h).status_code == 403
        h = headers["ADMIN"]
    else:
        assert api.post(transfer, headers=h, json={"user_id": ids["ADMIN"]}).status_code == denial
    assert api.delete(url, headers=h).status_code == (204 if role == "OWNER" else denial)


def test_privileged_targets_and_identifiers(workspace):
    api, url, ids, h = workspace
    members = url + "/members"
    for role in ("OWNER", "ADMIN"):
        for assigned in ("ADMIN", "OWNER"):
            assert api.patch(members + "/" + ids[role], headers=h["ADMIN"],
                             json={"role": assigned}).status_code == 403
        assert api.patch(members + "/" + ids[role], headers=h["ADMIN"], json={"role": "MEMBER"}).status_code == 403
        assert api.delete(members + "/" + ids[role], headers=h["ADMIN"]).status_code == 403
    assert api.delete(members + "/" + ids["OWNER"], headers=h["OWNER"]).status_code == 403
    for actor in ("ADMIN", "OWNER"):
        assert api.post(members, headers=h[actor], json={"role": "OWNER", "user_id": ids["outside"]}).status_code == 403
    assert api.post(members, headers=h["ADMIN"], json={"role": "ADMIN", "user_id": ids["outside"]}).status_code == 403
    assert api.patch(members + "/" + ids["MEMBER"], headers=h["ADMIN"], json={"role": "ADMIN"}).status_code == 403
    assert api.patch(members + "/" + ids["MEMBER"], headers=h["OWNER"], json={"role": "ADMIN"}).status_code == 200
    assert api.delete(members + "/" + ids["ADMIN"], headers=h["OWNER"]).status_code == 204
    assert api.post(members, headers=h["OWNER"], json={"role": "VIEWER", "user_id": ids["MEMBER"]}).status_code == 409
    for body in ({"role": "reader", "user_id": ids["outside"]}, {"role": "VIEWER", "email": "a@example.org"}):
        assert api.post(members, headers=h["OWNER"], json=body).status_code == 422
    assert api.post(members, headers=h["OWNER"], json={"role": "VIEWER", "user_id": str(uuid4())}).status_code == 404
    for body in ({}, {"name": " "}, {"name": None}, {"owner_id": ids["outside"]}, {"description": "\x00"}):
        assert api.patch(url, headers=h["OWNER"], json=body).status_code == 422
    assert api.get(ROOT + "/invalid", headers=h["OWNER"]).status_code == 422
    assert api.get(ROOT, headers=h["OWNER"], params={"limit": 101}).status_code == 422
    assert api.get(ROOT + "/" + str(uuid4()), headers=h["OWNER"]).json()["code"] == "project_not_found"
    assert api.post(url + "/transfer-ownership", headers=h["OWNER"], json={"user_id": ids["outside"]}).status_code == 404
    assert api.post(url + "/transfer-ownership", headers=h["OWNER"], json={"user_id": ids["OWNER"]}).status_code == 409


def test_scope_pagination_deletion_and_audit(workspace, pg_engine):
    api, url, ids, h = workspace
    other = api.post(ROOT, headers=h["outside"], json={"name": "Private"}).json()
    shared = api.post(ROOT, headers=h["OWNER"], json={"name": "Second"}).json()
    first = api.get(ROOT + "?limit=1", headers=h["OWNER"]).json()
    rest = api.get(ROOT, headers=h["OWNER"], params={"cursor": first["next_cursor"]}).json()
    assert [p["id"] for p in first["items"] + rest["items"]] == sorted([url.split("/")[-1], shared["id"]])
    assert rest["next_cursor"] is None
    assert api.delete(ROOT + "/" + other["id"], headers=h["OWNER"]).status_code == 404
    assert api.patch(url, headers=h["OWNER"], json={"description": "new"}).status_code == 200
    member = url + "/members/" + ids["VIEWER"]
    assert api.patch(member, headers=h["ADMIN"], json={"role": "MEMBER"}).status_code == 200
    assert api.delete(member, headers=h["ADMIN"]).status_code == 204
    assert api.get(url, headers=h["VIEWER"]).status_code == 404
    assert api.delete(url, headers=h["OWNER"]).status_code == 204
    assert api.get(url, headers=h["OWNER"]).status_code == 404
    pid = UUID(url.split("/")[-1])
    with Session(pg_engine) as db:
        assert not db.scalars(select(Membership).where(Membership.project_id == pid)).all()
        events = db.scalars(select(AuditEvent).where(AuditEvent.project_id == pid)).all()
        assert {e.event_type for e in events} == {"project.created", "project.updated", "project.deleted",
            "project.access_denied", "membership.created", "membership.role_changed", "membership.removed"}
        assert all(e.actor_id and e.request_id for e in events)


def test_concurrent_transfer(workspace, pg_engine):
    api, url, ids, h = workspace
    barrier = Barrier(2)

    def transfer(role):
        with TestClient(api.app) as client:
            barrier.wait(timeout=10)
            return client.post(url + "/transfer-ownership", headers=h["OWNER"], json={"user_id": ids[role]})

    with ThreadPoolExecutor(2) as pool:
        results = list(pool.map(transfer, ("ADMIN", "MEMBER")))
    assert sorted(r.status_code for r in results) == [200, 403]
    winner = next(r.json()["user_id"] for r in results if r.status_code == 200)
    with Session(pg_engine) as db:
        assert str(db.scalars(select(Membership.user_id).where(Membership.role == "OWNER")).one()) == winner
        event = db.scalars(select(AuditEvent).where(AuditEvent.event_type == "project.ownership_transferred")).one()
        assert str(event.actor_id) == ids["OWNER"] and str(event.target_id) == winner


def test_concurrent_member_assignment(workspace):
    api, url, ids, h = workspace
    barrier = Barrier(2)

    def assign(actor):
        with TestClient(api.app) as client:
            barrier.wait(timeout=10)
            return client.post(url + "/members", headers=h[actor],
                               json={"user_id": ids["outside"], "role": "MEMBER"})

    with ThreadPoolExecutor(2) as pool:
        responses = list(pool.map(assign, ("OWNER", "ADMIN")))
    assert sorted(r.status_code for r in responses) == [201, 409]


def test_transaction_rollback(workspace, pg_engine, monkeypatch):
    api, url, ids, h = workspace

    def fail(*args):
        raise RuntimeError("unavailable")

    monkeypatch.setattr("app.services.projects.record_project_event", fail)
    assert api.post(ROOT, headers=h["OWNER"], json={"name": "Rollback"}).status_code == 500
    assert api.post(url + "/transfer-ownership", headers=h["OWNER"], json={"user_id": ids["MEMBER"]}).status_code == 500
    with Session(pg_engine) as db:
        assert db.scalars(select(Project)).one().name == "Example"
        assert str(db.scalars(select(Membership.user_id).where(Membership.role == "OWNER")).one()) == ids["OWNER"]


def test_project_authentication(workspace, pg_engine):
    api, url, ids, h = workspace
    assert api.post(ROOT, json={"name": "Anonymous"}).status_code == 401
    for field in ("expires_at", "revoked_at"):
        role = "OWNER" if field == "expires_at" else "ADMIN"
        with Session(pg_engine) as db, db.begin():
            db.execute(update(RefreshSession).where(RefreshSession.user_id == UUID(ids[role]))
                       .values({field: datetime.now(timezone.utc) - timedelta(seconds=1)}))
        assert api.get(url, headers=h[role]).status_code == 401


def test_database_invariants(workspace, pg_engine):
    _, url, ids, _ = workspace
    pid = UUID(url.split("/")[-1])
    for uid, role in [(ids["MEMBER"], "VIEWER"), (ids["outside"], "OWNER"),
                      (ids["outside"], "OTHER"), (str(uuid4()), "MEMBER")]:
        with pytest.raises(IntegrityError), Session(pg_engine) as db, db.begin():
            db.add(Membership(project_id=pid, user_id=UUID(uid), role=role))
    with pytest.raises(IntegrityError), Session(pg_engine) as db, db.begin():
        db.add(Project(name="No owner"))
    with pytest.raises(IntegrityError), Session(pg_engine) as db, db.begin():
        db.execute(delete(Membership).where(Membership.role == "OWNER"))


def test_revision_preserves_authenticated_users(workspace, pg_engine, migration_config):
    api, _, _, h = workspace
    with pg_engine.begin() as conn:
        migration_config.attributes["connection"] = conn
        command.downgrade(migration_config, "20261128_0003")
        command.upgrade(migration_config, "head")
        command.check(migration_config)
    assert api.get(ROOT, headers=h["OWNER"]).json() == {"items": [], "next_cursor": None}
