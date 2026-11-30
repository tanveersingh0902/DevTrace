"""Phase 9.5/9.7: structured logs, metrics, diagnostics and production configuration safety."""
import json
import logging
import os

import pytest
from pydantic import SecretStr, ValidationError

from app.core.config import Settings
from app.core.logging import JsonFormatter
from app.core.observability import HttpMetrics, MAX_SERIES, job_id_context, worker_id_context
from app.diagnostics import run as diagnostics
from test_jobs import archive, env  # noqa: F401  (pytest fixture)

TOKEN = "m" * 40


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
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    with pytest.raises(ValidationError) as exc:
        Settings(_env_file=None, APP_ENV="production", **fields)
    assert problem in str(exc.value)
    assert "s" * 40 not in str(exc.value)


def test_production_accepts_safe_configuration():
    settings = Settings(_env_file=None, APP_ENV="production", jwt_signing_secret="s" * 40,
                        CORS_ORIGINS="https://app.example", DATABASE_URL="postgresql+psycopg://svc:x@db/devtrace")
    assert settings.app_env == "production"


def test_diagnostics_without_database_reports_configuration(monkeypatch, tmp_path):
    monkeypatch.setenv("SNAPSHOT_STORAGE_ROOT", str(tmp_path / "snapshots"))
    monkeypatch.setenv("ACQUISITION_TEMP_DIR", str(tmp_path / "tmp"))
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("CORS_ORIGINS", "http://insecure.example")
    report = diagnostics(skip_database=True)
    assert report["status"] == "fail" and report["checks"][0]["name"] == "configuration"
    monkeypatch.setenv("APP_ENV", "development")
    report = diagnostics(skip_database=True)
    names = {c["name"]: c["status"] for c in report["checks"]}
    assert names["snapshot_storage"] == "pass" and names["acquisition_temp"] == "pass"
    assert "secret" not in json.dumps(report).lower().replace("jwt_secret_configured", "")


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
