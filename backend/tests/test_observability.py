"""Phase 9.5/9.7: structured logs, metrics, diagnostics and production configuration safety."""
import json
import logging
import os
import re

import pytest
from pydantic import SecretStr, ValidationError

from app.core.config import Settings
from app.core.logging import JsonFormatter
from app.core.observability import HttpMetrics, MAX_SERIES, job_id_context, worker_id_context
from app.diagnostics import database_target, main as diagnostics_main, run as diagnostics
from test_jobs import archive, env  # noqa: F401  (pytest fixture)

TOKEN = "m" * 40

# Every environment name Settings reads (field names and aliases). pydantic-settings matches them
# case-insensitively, so lower-case variants on Linux are removed too.
SETTING_NAMES = {name.upper() for name in Settings.model_fields} | {
    field.validation_alias.upper() for field in Settings.model_fields.values() if isinstance(field.validation_alias, str)}

# Synthetic sensitive values: each must never appear in diagnostics output.
CANARY = {
    "JWT_SIGNING_SECRET": "canary-jwt-7f3a9c1e5b2d4f6a8c0e2b4d6f8a0c2e",
    "METRICS_TOKEN": "canary-metrics-9e8d7c6b5a4f3e2d1c0b9a8f7e6d",
    "OPENAI_API_KEY": "sk-canary-openai-5a4b3c2d1e0f",
    "DB_USER": "canary_db_user",
    "DB_PASSWORD": "canary-db-pass-41d2",
    "DB_QUERY_PASSWORD": "canary-query-pass-77ab",
}


@pytest.fixture
def isolated_settings(monkeypatch, tmp_path):
    """Settings see only what a test sets: no ambient OS variables, no repository .env files."""
    for key in list(os.environ):
        if key.upper() in SETTING_NAMES:
            monkeypatch.delenv(key)
    cwd = tmp_path / "cwd"
    cwd.mkdir()
    monkeypatch.chdir(cwd)  # Settings reads .env and ../.env relative to the working directory
    monkeypatch.setenv("SNAPSHOT_STORAGE_ROOT", str(tmp_path / "snapshots"))
    monkeypatch.setenv("ACQUISITION_TEMP_DIR", str(tmp_path / "tmp"))
    return monkeypatch


def leaked(text):
    return sorted(name for name, value in CANARY.items() if value in text)


def configure_all_secrets(monkeypatch, database_url=None):
    monkeypatch.setenv("JWT_SIGNING_SECRET", CANARY["JWT_SIGNING_SECRET"])
    monkeypatch.setenv("METRICS_TOKEN", CANARY["METRICS_TOKEN"])
    monkeypatch.setenv("OPENAI_API_KEY", CANARY["OPENAI_API_KEY"])
    monkeypatch.setenv("AI_PROVIDER", "openai")
    monkeypatch.setenv("DATABASE_URL", database_url or (
        f"postgresql+psycopg://{CANARY['DB_USER']}:{CANARY['DB_PASSWORD']}@db.example:5432/devtrace"
        f"?password={CANARY['DB_QUERY_PASSWORD']}&sslmode=require"))


def test_json_logs_carry_correlation_and_only_whitelisted_fields():
    record = logging.LogRecord("app", logging.INFO, __file__, 1, "job finished", None, None)
    record.__dict__.update(event="job_finished", outcome="SUCCEEDED", password="hunter2", body="source text")
    job, worker = job_id_context.set("job-1"), worker_id_context.set("worker-a")
    try:
        payload = json.loads(JsonFormatter().format(record))
    finally:
        job_id_context.reset(job)
        worker_id_context.reset(worker)
    assert payload["job_id"] == "job-1" and payload["worker_id"] == "worker-a"
    assert payload["event"] == "job_finished" and payload["outcome"] == "SUCCEEDED"
    assert "password" not in payload and "body" not in payload


def test_metric_series_are_bounded():
    metrics = HttpMetrics()
    for i in range(MAX_SERIES + 50):
        metrics.observe("GET", f"/route/{i}", 200, 0.01)
    assert len(metrics.requests) == MAX_SERIES + 1  # overflow collapses into route="other"
    assert metrics.requests[("GET", "other", "200")] == 50


@pytest.mark.parametrize("fields,problem", [
    (dict(), "JWT_SIGNING_SECRET"),
    (dict(jwt_signing_secret="s" * 40, CORS_ORIGINS="http://app.example"), "https://"),
    (dict(jwt_signing_secret="s" * 40, CORS_ORIGINS="https://app.example",
          DATABASE_URL="postgresql+psycopg://devtrace:devtrace@db/devtrace"), "development credentials"),
    (dict(jwt_signing_secret="s" * 40, CORS_ORIGINS="https://app.example", LOG_LEVEL="DEBUG",
          DATABASE_URL="postgresql+psycopg://svc:x@db/devtrace"), "DEBUG"),
    (dict(jwt_signing_secret="s" * 40, CORS_ORIGINS="https://app.example", ai_provider="openai",
          DATABASE_URL="postgresql+psycopg://svc:x@db/devtrace"), "OPENAI_API_KEY"),
])
def test_production_refuses_unsafe_configuration(fields, problem, monkeypatch):
    monkeypatch.delenv("JWT_SIGNING_SECRET", raising=False)
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    with pytest.raises(ValidationError) as exc:
        Settings(_env_file=None, APP_ENV="production", **fields)
    assert problem in str(exc.value)
    assert "s" * 40 not in str(exc.value)


def test_production_accepts_safe_configuration():
    settings = Settings(_env_file=None, APP_ENV="production", jwt_signing_secret="s" * 40,
                        CORS_ORIGINS="https://app.example", DATABASE_URL="postgresql+psycopg://svc:x@db/devtrace")
    assert settings.app_env == "production"


def test_isolation_ignores_ambient_secrets_and_env_files(isolated_settings, tmp_path):
    # A .env beside or above the working directory, like the repository's, must not leak into the test.
    (tmp_path / ".env").write_text("JWT_SIGNING_SECRET=" + "x" * 40 + "\n", encoding="utf-8")
    (tmp_path / "cwd" / ".env").write_text("METRICS_TOKEN=" + "y" * 40 + "\n", encoding="utf-8")
    settings = Settings(_env_file=None)
    assert settings.jwt_signing_secret is None and settings.metrics_token is None
    assert settings.openai_api_key is None and settings.app_env == "development"


def test_diagnostics_reports_unconfigured_secrets(isolated_settings):
    report = diagnostics(skip_database=True)
    configuration = report["checks"][0]
    assert report["status"] == "warn" and configuration["status"] == "warn"
    # Naming a missing secret is a legitimate, required warning, not a leak.
    assert "JWT_SIGNING_SECRET is not set (sign-in disabled)" in configuration["detail"]
    assert "METRICS_TOKEN is not set (/metrics disabled)" in configuration["detail"]
    assert configuration["settings"]["jwt_secret_configured"] is False
    names = {c["name"]: c["status"] for c in report["checks"]}
    assert names["snapshot_storage"] == "pass" and names["acquisition_temp"] == "pass"
    assert names["ai_provider"] == "pass"


def test_diagnostics_reports_configured_secrets_without_values(isolated_settings, capsys):
    configure_all_secrets(isolated_settings)
    report = diagnostics(skip_database=True)
    configuration = report["checks"][0]
    assert configuration["status"] == "warn"  # only the development APP_ENV warning remains
    assert "JWT_SIGNING_SECRET" not in configuration["detail"] and "METRICS_TOKEN" not in configuration["detail"]
    assert configuration["settings"]["jwt_secret_configured"] is True
    assert configuration["settings"]["database"] == "db.example:5432/devtrace"
    ai = next(c for c in report["checks"] if c["name"] == "ai_provider")
    # gpt-4o-mini has an announced provider shutdown (2027-01-14): surfaced as a warning, which still exits 0.
    assert ai["status"] == "warn" and "openai:gpt-4o-mini" in ai["detail"] and "shutdown" in ai["detail"]
    assert leaked(json.dumps(report)) == []
    assert diagnostics_main(["--skip-database"]) == 0  # the CLI prints the same report
    assert leaked(capsys.readouterr().out) == []


@pytest.mark.parametrize("scenario", ["unsafe_production", "invalid_metrics_token", "credentials_with_delimiters",
                                      "keyword_dsn"])
def test_diagnostics_failures_never_echo_secrets(isolated_settings, capsys, scenario):
    short_token = "canary-short-metrics"  # 20 characters: rejected by the 32-character minimum
    urls = {
        # Unencoded '@', '?' and '/' around the password: malformed, but the password must still not surface.
        "credentials_with_delimiters": f"postgresql+psycopg://{CANARY['DB_USER']}:{CANARY['DB_PASSWORD']}"
                                       "@?/x@db.example/devtrace",
        # libpq keyword form is not a URL; it must be withheld, not echoed.
        "keyword_dsn": f"host=db.example user={CANARY['DB_USER']} password={CANARY['DB_PASSWORD']}",
    }
    configure_all_secrets(isolated_settings, urls.get(scenario))
    if scenario == "unsafe_production":
        isolated_settings.setenv("APP_ENV", "production")
        isolated_settings.setenv("CORS_ORIGINS", "http://insecure.example")
    if scenario == "invalid_metrics_token":
        isolated_settings.setenv("METRICS_TOKEN", short_token)
    report = diagnostics(skip_database=True)
    text = json.dumps(report)
    configuration = report["checks"][0]
    if scenario == "unsafe_production":
        assert report["status"] == "fail" and configuration["status"] == "fail"
        assert "CORS_ORIGINS must list only https:// origins" in " ".join(configuration["errors"])
    elif scenario == "invalid_metrics_token":
        assert configuration["status"] == "fail" and "metrics_token" in configuration["detail"]
        assert short_token not in text
    elif scenario == "keyword_dsn":
        assert configuration["settings"]["database"] == "unparseable DATABASE_URL"
    assert leaked(text) == []
    diagnostics_main(["--skip-database"])
    assert leaked(capsys.readouterr().out) == []


@pytest.mark.parametrize("url,expected", [
    ("postgresql+psycopg://u:p%40ss@db:5432/app?password=q", "db:5432/app"),
    ("postgresql+psycopg:///app", "local socket/app"),
    ("host=db password=p", "unparseable DATABASE_URL"),
])
def test_database_target_reports_location_only(url, expected):
    assert database_target(url) == expected


@pytest.mark.postgres
def test_access_log_and_metrics_endpoint(env, caplog):  # noqa: F811
    api, settings = env.api, env.settings
    item = env.repository()
    secret_path = env.project + "/analysis-runs?token=sk-should-not-appear"
    with caplog.at_level(logging.INFO, logger="app.access"):
        api.get(secret_path, headers=env.headers["VIEWER"])
        api.get(item + "/files/src/customer-secret-name.ts", headers=env.headers["VIEWER"])
    logged = [r for r in caplog.records if r.name == "app.access"]
    assert logged and all(r.route.startswith("/") or r.route == "unmatched" for r in logged)
    text = " ".join(JsonFormatter().format(r) for r in logged)
    assert "sk-should-not-appear" not in text and "customer-secret-name" not in text
    assert "/api/v1/projects/{project_id}/analysis-runs" in text
    settings.metrics_token = None
    assert api.get("/metrics").status_code == 404
    settings.metrics_token = SecretStr(TOKEN)
    assert api.get("/metrics", headers={"Authorization": "Bearer wrong"}).status_code == 401
    response = api.get("/metrics", headers={"Authorization": "Bearer " + TOKEN})
    assert response.status_code == 200 and response.headers["cache-control"] == "no-store"
    body = response.text
    assert 'devtrace_http_requests_total{method="GET",route="/api/v1/projects/{project_id}/analysis-runs"' in body
    assert "devtrace_job_oldest_ready_seconds" in body and "devtrace_snapshots" in body
    # Phase 14: capacity gauges, labelled by role so no filesystem path is exposed.
    assert re.search(r"^devtrace_database_size_bytes [1-9]\d*$", body, re.M)
    assert re.search(r'^devtrace_storage_free_bytes\{area="snapshots"\} \d+$', body, re.M)
    assert str(settings.snapshot_storage_root) not in body
    assert TOKEN not in body and "sk-should-not-appear" not in body


@pytest.mark.postgres
def test_diagnostics_against_postgres(env, pg_engine, monkeypatch, tmp_path):  # noqa: F811
    with pg_engine.connect() as connection:  # the fixture isolates each test in its own schema
        schema = connection.exec_driver_sql("SHOW search_path").scalar()
    monkeypatch.setenv("DATABASE_URL", os.environ["TEST_DATABASE_URL"] + "?options=-csearch_path%3D" + schema)
    monkeypatch.setenv("SNAPSHOT_STORAGE_ROOT", str(tmp_path / "snapshots"))
    monkeypatch.setenv("ACQUISITION_TEMP_DIR", str(tmp_path / "tmp"))
    report = diagnostics()
    checks = {c["name"]: c for c in report["checks"]}
    assert checks["database"]["status"] == "pass", checks["database"]
    assert checks["migrations"]["status"] == "pass" and checks["migrations"]["current"] == checks["migrations"]["head"]
    assert checks["queue"]["status"] in {"pass", "warn"}
    assert "password" not in json.dumps(report).lower()


def test_diagnostics_fails_promptly_when_database_is_unreachable():
    """A supervisor preflight must exit with a failure, not stall, when PostgreSQL is down (Phase 10.5)."""
    import time
    from types import SimpleNamespace

    from app.diagnostics import database_checks
    started = time.monotonic()
    results = database_checks(SimpleNamespace(database_url="postgresql+psycopg://nobody:x@127.0.0.1:1/none"))
    assert [(r["name"], r["status"]) for r in results] == [("database", "fail")]
    assert "nobody" not in json.dumps(results)
    assert time.monotonic() - started < 60
