"""Phase 13 FORTRESS: least-privilege runtime role checks.

Runs only when TEST_RUNTIME_DATABASE_URL names a separate runtime role (see conftest.pg_engine), in which
case the engine under test holds only the grants documented in docs/DEPLOYMENT.md.
"""
import os

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

pytestmark = pytest.mark.postgres

PRIVILEGED = [
    "CREATE TABLE fortress_probe (id int)",
    "ALTER TABLE analysis_runs DISABLE TRIGGER ALL",
    "ALTER TABLE repository_snapshots DISABLE TRIGGER ALL",
    "DROP TABLE audit_events",
    "TRUNCATE users",
    "CREATE FUNCTION fortress_probe() RETURNS int LANGUAGE sql AS 'SELECT 1'",
    "SET session_replication_role = replica",
]


@pytest.fixture
def runtime_engine(pg_engine):
    if not os.getenv("TEST_RUNTIME_DATABASE_URL"):
        pytest.skip("Set TEST_RUNTIME_DATABASE_URL to verify the least-privilege runtime role.")
    return pg_engine


def test_runtime_role_is_unprivileged(runtime_engine):
    with runtime_engine.connect() as connection:
        flags = connection.execute(text(
            "SELECT rolsuper, rolcreaterole, rolcreatedb, rolbypassrls FROM pg_roles WHERE rolname = current_user"
        )).one()
        assert not any(flags)
        owners = connection.execute(text(
            "SELECT count(*) FROM pg_tables WHERE schemaname = current_schema() AND tableowner = current_user"
        )).scalar()
        assert owners == 0
        tables = connection.execute(text(
            "SELECT count(*) FROM pg_tables WHERE schemaname = current_schema()")).scalar()
        assert tables > 10


@pytest.mark.parametrize("statement", PRIVILEGED)
def test_runtime_role_cannot_alter_schema_or_bypass_triggers(runtime_engine, statement):
    with runtime_engine.connect() as connection, pytest.raises(DBAPIError) as failure:
        with connection.begin():
            connection.execute(text(statement))
    assert failure.value.orig.sqlstate == "42501"  # insufficient_privilege, never a missing object
