from __future__ import annotations

import json
import logging
from datetime import datetime, timezone

from app.core.request_id import get_request_id

# Structured fields callers may attach with `extra=`; anything else is ignored, never serialized.
FIELDS = ("event", "method", "route", "status", "duration_ms", "kind", "outcome", "attempt", "code", "job_id")


class JsonFormatter(logging.Formatter):
    """Small structured formatter that preserves correlation without source content."""

    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, object] = {
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
        }
        if request_id := get_request_id():
            payload["request_id"] = request_id
        from app.core.observability import job_id_context, worker_id_context
        if job_id := job_id_context.get():
            payload["job_id"] = job_id
        if worker_id := worker_id_context.get():
            payload["worker_id"] = worker_id
        for name in FIELDS:
            if name in record.__dict__:
                payload[name] = record.__dict__[name]
        return json.dumps(payload, default=str)


def configure_logging(level: str) -> None:
    handler = logging.StreamHandler()
    handler.setFormatter(JsonFormatter())
    root_logger = logging.getLogger()
    root_logger.handlers.clear()
    root_logger.addHandler(handler)
    root_logger.setLevel(level.upper())
