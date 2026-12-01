"""Operator preflight and diagnostics: python -m app.diagnostics [--skip-database]

Validates configuration without printing secrets, then checks PostgreSQL connectivity, the
migration revision, storage directories, the durable queue and the AI provider setting.
Exit code 0 when every check passes or warns, 1 when any check fails. Output is JSON.
"""
import argparse
import json
import os
import shutil
import sys
import tempfile
from pathlib import Path

from pydantic import ValidationError

def alembic_ini() -> Path:
    """Source checkout first (editable installs), then the working directory; ALEMBIC_CONFIG overrides."""
    candidates = [Path(os.environ["ALEMBIC_CONFIG"])] if os.environ.get("ALEMBIC_CONFIG") else []
    candidates += [Path(__file__).resolve().parents[1] / "alembic.ini", Path.cwd() / "alembic.ini",
                   Path.cwd() / "backend" / "alembic.ini"]
    return next((c for c in candidates if c.is_file()), candidates[0])


def check(name, status, detail, **data):
    return dict(name=name, status=status, detail=detail, **data)


def database_target(url: str) -> str:
    """Host, port and database name only. User, password and query parameters are never reported."""
    from sqlalchemy.engine import make_url
    try:
        parsed = make_url(url)
    except Exception:  # noqa: BLE001 - e.g. a libpq keyword string; never echo it, it may hold a password
        return "unparseable DATABASE_URL"
    port = f":{parsed.port}" if parsed.port else ""
    return f"{parsed.host or 'local socket'}{port}/{parsed.database or ''}"


def settings_check():
    from app.core.config import Settings
    try:
        settings = Settings()
    except ValidationError as exc:
        # Field names and messages only; hide_input_in_errors keeps values out.
        fields = sorted({".".join(map(str, e["loc"])) or "settings" for e in exc.errors()})
        return None, check("configuration", "fail", "Settings are invalid: " + ", ".join(fields),
                           errors=[e["msg"] for e in exc.errors()][:10])
    warnings = []
    if settings.jwt_signing_secret is None:
        warnings.append("JWT_SIGNING_SECRET is not set (sign-in disabled)")
    if settings.app_env.lower() != "production":
        warnings.append(f"APP_ENV is '{settings.app_env}' (production safety checks are not enforced)")
    if settings.metrics_token is None:
        warnings.append("METRICS_TOKEN is not set (/metrics disabled)")
    summary = dict(app_env=settings.app_env, cors_origins=settings.cors_origins, log_level=settings.log_level,
                   ai_provider=settings.ai_provider, jwt_secret_configured=settings.jwt_signing_secret is not None,
                   database=database_target(settings.database_url))
    return settings, check("configuration", "warn" if warnings else "pass",
                           "; ".join(warnings) or "Settings are valid", settings=summary)


def database_checks(settings):
    from alembic.config import Config
    from alembic.script import ScriptDirectory
    from sqlalchemy import create_engine, text

    from app.core.observability import queue_metrics
    # Bounded so an unreachable database fails the preflight promptly instead of stalling a supervisor restart.
    engine = create_engine(settings.database_url, hide_parameters=True, pool_pre_ping=True,
                           connect_args={"connect_timeout": 10})
    results = []
    try:
        with engine.connect() as connection:
            version = connection.scalar(text("SHOW server_version"))
            results.append(check("database", "pass", f"PostgreSQL {version} reachable"))
            current = connection.scalar(text("SELECT version_num FROM alembic_version"))
            head = ScriptDirectory.from_config(Config(str(alembic_ini()))).get_current_head()
            results.append(check("migrations", "pass" if current == head else "fail",
                                 "Schema is at head" if current == head else
                                 "Run `alembic upgrade head` before starting the API and workers",
                                 current=current, head=head))
            from sqlalchemy.orm import Session
            with Session(bind=connection) as db:
                gauges = {}
                for line in queue_metrics(db):
                    if line.startswith(("devtrace_job_oldest_ready_seconds", "devtrace_job_expired_leases")):
                        name, value = line.rsplit(" ", 1)
                        gauges[name] = float(value)
            stale = gauges.get("devtrace_job_oldest_ready_seconds", 0) > 600
            results.append(check("queue", "warn" if stale or gauges.get("devtrace_job_expired_leases") else "pass",
                                 "Jobs have waited over 10 minutes: is a worker running?" if stale else
                                 "Queue is healthy", **gauges))
    except Exception as exc:  # noqa: BLE001 - report the class only; messages can contain DSNs.
        results.append(check("database", "fail", f"Database check failed ({type(exc).__name__})"))
    finally:
        engine.dispose()
    return results


def storage_checks(settings):
    results = []
    for name, root in (("snapshot_storage", settings.snapshot_storage_root),
                       ("acquisition_temp", settings.acquisition_temp_dir)):
        try:
            root.mkdir(parents=True, exist_ok=True)
            with tempfile.NamedTemporaryFile(dir=root, prefix=".diag-"):
                pass
            free = shutil.disk_usage(root).free / 2**30
            status = "warn" if free < 2 else "pass"
            results.append(check(name, status, f"{root} is writable; {free:.1f} GiB free", free_gib=round(free, 1)))
        except OSError as exc:
            results.append(check(name, "fail", f"{root} is not writable ({type(exc).__name__})"))
    return results


def ai_check(settings):
    from app.ai import models
    from app.ai.service import unavailable
    reason = unavailable(settings)
    if not settings.ai_enabled_providers:
        return check("ai_provider", "pass", "AI is disabled; the explorer works without it")
    if reason:
        return check("ai_provider", "fail", f"AI is not usable: {reason}")
    specs = models.registry(settings)
    usable = [s.key for s in specs if models.unavailable_reason(settings, s) is None]
    retiring = [s.key for s in specs if s.key in usable and s.shutdown]
    default = models.default(settings)
    message = (f"default model {default.key}; {len(usable)} model(s) available; "
               "run `python -m app.ai.smoke --all` for live probes")
    if retiring:
        return check("ai_provider", "warn", message + "; announced shutdowns: " + ", ".join(retiring),
                     models=usable)
    return check("ai_provider", "pass", message, models=usable)


def run(skip_database=False):
    settings, configuration = settings_check()
    results = [configuration]
    if settings is not None:
        results += storage_checks(settings) + [ai_check(settings)]
        if not skip_database:
            results += database_checks(settings)
    status = "fail" if any(r["status"] == "fail" for r in results) else \
        "warn" if any(r["status"] == "warn" for r in results) else "pass"
    return dict(status=status, python=sys.version.split()[0], platform=sys.platform, pid=os.getpid(), checks=results)


def main(argv=None):
    parser = argparse.ArgumentParser(prog="python -m app.diagnostics", description=__doc__)
    parser.add_argument("--skip-database", action="store_true", help="Only validate configuration and storage.")
    args = parser.parse_args(argv)
    report = run(args.skip_database)
    print(json.dumps(report, indent=2, default=str))
    return 1 if report["status"] == "fail" else 0


if __name__ == "__main__":
    raise SystemExit(main())
