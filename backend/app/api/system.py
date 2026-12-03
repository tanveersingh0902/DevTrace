import hmac

from fastapi import APIRouter, Depends, Request, status
from fastapi.responses import PlainTextResponse

from sqlalchemy.orm import Session

from app.api.deps import Database, get_database
from app.core.database import get_db
from app.core.errors import ApplicationError

router = APIRouter(tags=["system"])


@router.get("/health", status_code=status.HTTP_200_OK)
def health() -> dict[str, str]:
    """Liveness probe: the HTTP application process is accepting requests."""

    return {"status": "ok"}


@router.get("/ready")
def ready(database: Database = Depends(get_database)) -> dict[str, str]:
    """Readiness probe: verifies a real SQLAlchemy PostgreSQL connection."""

    if not database.check_connection():
        from fastapi import HTTPException

        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Database is unavailable.",
        )
    return {"status": "ready"}


@router.get("/metrics", include_in_schema=False)
def metrics(request: Request, db: Session = Depends(get_db)) -> PlainTextResponse:
    """Prometheus text exposition. Disabled (404) unless METRICS_TOKEN is configured."""
    from app.core.observability import http_metrics, queue_metrics, storage_metrics

    token = request.app.state.settings.metrics_token
    supplied = request.headers.get("authorization", "")
    if token is None:
        raise ApplicationError(404, "not_found", "Not found.")
    expected = "Bearer " + token.get_secret_value()
    if not hmac.compare_digest(supplied.encode(), expected.encode()):
        raise ApplicationError(401, "metrics_unauthorized", "Metrics require the operator token.",
                               headers={"WWW-Authenticate": "Bearer"})
    lines = http_metrics.render() + queue_metrics(db) + storage_metrics(request.app.state.settings, db)
    return PlainTextResponse("\n".join(lines) + "\n", media_type="text/plain; version=0.0.4",
                             headers={"Cache-Control": "no-store"})
