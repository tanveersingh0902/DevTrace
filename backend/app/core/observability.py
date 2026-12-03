"""Phase 9.5 observability: correlation context, bounded HTTP metrics and queue gauges.

Nothing here records request bodies, query strings, raw paths, repository content, tokens or
provider output. HTTP series are keyed by the matched route *template*, so cardinality is
bounded by the API surface rather than by user input.
"""
from __future__ import annotations

import threading
from contextvars import ContextVar

from sqlalchemy import func, select
from sqlalchemy.orm import Session

job_id_context: ContextVar[str | None] = ContextVar("job_id", default=None)
worker_id_context: ContextVar[str | None] = ContextVar("worker_id", default=None)

BUCKETS = (0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1.0, 2.5, 5.0, 10.0)
MAX_SERIES = 2000


class HttpMetrics:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self.requests: dict[tuple[str, str, str], int] = {}
        self.latency: dict[tuple[str, str], list[float]] = {}  # bucket counts + [sum, count]

    def observe(self, method: str, route: str, status: int, seconds: float) -> None:
        key = (method, route, str(status))
        with self._lock:
            if key not in self.requests and len(self.requests) >= MAX_SERIES:
                key = (method, "other", str(status))
            self.requests[key] = self.requests.get(key, 0) + 1
            bucket = self.latency.setdefault((method, key[1]), [0.0] * (len(BUCKETS) + 2))
            for i, bound in enumerate(BUCKETS):
                if seconds <= bound:
                    bucket[i] += 1
            bucket[-2] += seconds
            bucket[-1] += 1

    def render(self) -> list[str]:
        lines = ["# HELP devtrace_http_requests_total HTTP requests by route template and status.",
                 "# TYPE devtrace_http_requests_total counter"]
        with self._lock:
            for (method, route, status), count in sorted(self.requests.items()):
                lines.append(f'devtrace_http_requests_total{{method="{method}",route="{_esc(route)}",status="{status}"}} {count}')
            lines += ["# HELP devtrace_http_request_duration_seconds Request latency by route template.",
                      "# TYPE devtrace_http_request_duration_seconds histogram"]
            for (method, route), bucket in sorted(self.latency.items()):
                labels = f'method="{method}",route="{_esc(route)}"'
                for bound, count in zip(BUCKETS, bucket):
                    lines.append(f'devtrace_http_request_duration_seconds_bucket{{{labels},le="{bound}"}} {int(count)}')
                lines.append(f'devtrace_http_request_duration_seconds_bucket{{{labels},le="+Inf"}} {int(bucket[-1])}')
                lines.append(f"devtrace_http_request_duration_seconds_sum{{{labels}}} {bucket[-2]:.6f}")
                lines.append(f"devtrace_http_request_duration_seconds_count{{{labels}}} {int(bucket[-1])}")
        return lines


def _esc(value: str) -> str:
    return value.replace("\\", "\\\\").replace('"', '\\"').replace("\n", " ")


def queue_metrics(db: Session) -> list[str]:
    """Durable state shared by API and worker processes, read from PostgreSQL."""
    from app.models import Job, RepositorySnapshot
    from app.models.ai import AIMessage

    lines = ["# HELP devtrace_jobs Jobs by kind and status.", "# TYPE devtrace_jobs gauge"]
    for kind, status, count in db.execute(select(Job.kind, Job.status, func.count()).group_by(Job.kind, Job.status)
                                          .order_by(Job.kind, Job.status)):
        lines.append(f'devtrace_jobs{{kind="{kind}",status="{status}"}} {count}')
    oldest = db.scalar(select(func.extract("epoch", func.now() - func.min(Job.available_at)))
                       .where(Job.status == "QUEUED", Job.available_at <= func.now()))
    expired = db.scalar(select(func.count()).select_from(Job).where(
        Job.status == "RUNNING", Job.lease_expires_at < func.now()))
    lines += ["# HELP devtrace_job_oldest_ready_seconds Age of the oldest claimable job (0 when none).",
              "# TYPE devtrace_job_oldest_ready_seconds gauge",
              f"devtrace_job_oldest_ready_seconds {float(oldest or 0):.1f}",
              "# HELP devtrace_job_expired_leases Running jobs whose lease expired (awaiting recovery).",
              "# TYPE devtrace_job_expired_leases gauge", f"devtrace_job_expired_leases {expired}",
              "# HELP devtrace_ai_messages AI messages by status.", "# TYPE devtrace_ai_messages gauge"]
    for status, count in db.execute(select(AIMessage.status, func.count()).group_by(AIMessage.status)
                                    .order_by(AIMessage.status)):
        lines.append(f'devtrace_ai_messages{{status="{status}"}} {count}')
    snapshots = db.scalar(select(func.count()).select_from(RepositorySnapshot))
    lines += ["# HELP devtrace_snapshots Immutable repository snapshots.", "# TYPE devtrace_snapshots gauge",
              f"devtrace_snapshots {snapshots}"]
    return lines


http_metrics = HttpMetrics()


def storage_metrics(settings, db: Session) -> list[str]:
    """Phase 14: capacity gauges for alerting. Volumes are labelled by role, never by filesystem path."""
    import shutil
    from pathlib import Path

    from sqlalchemy import text

    lines = ["# HELP devtrace_storage_free_bytes Free bytes on the volume holding each storage area.",
             "# TYPE devtrace_storage_free_bytes gauge"]
    totals = ["# HELP devtrace_storage_total_bytes Size of the volume holding each storage area.",
              "# TYPE devtrace_storage_total_bytes gauge"]
    for area, root in (("snapshots", settings.snapshot_storage_root), ("acquisition", settings.acquisition_temp_dir)):
        root = Path(root).absolute()
        while not root.exists() and root != root.parent:
            root = root.parent  # not created yet: the volume it will live on is what fills up
        try:
            usage = shutil.disk_usage(root)
        except OSError:
            continue  # unreadable: diagnostics reports it, and the missing series is itself alertable
        lines.append(f'devtrace_storage_free_bytes{{area="{area}"}} {usage.free}')
        totals.append(f'devtrace_storage_total_bytes{{area="{area}"}} {usage.total}')
    size = db.scalar(text("SELECT pg_database_size(current_database())"))
    return lines + totals + ["# HELP devtrace_database_size_bytes Size of the application database.",
                             "# TYPE devtrace_database_size_bytes gauge", f"devtrace_database_size_bytes {size}"]
