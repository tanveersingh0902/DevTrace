import re

from sqlalchemy.exc import SQLAlchemyError

from app.acquisition.contracts import AcquisitionError
from app.core.errors import ApplicationError

CODE = re.compile(r"[a-z_]{1,64}")


class JobInterrupted(Exception):
    """Raised at a checkpoint. Never a subclass of errors the archive reader translates."""


class JobCancelled(JobInterrupted):
    pass


class LeaseLost(JobInterrupted):
    """Another worker or the recovery sweep now owns this job. Stop without writing."""


class JobTimeout(Exception):
    pass


class WorkerError(Exception):
    def __init__(self, code: str, retryable: bool = False):
        super().__init__(code)
        self.code = code
        self.retryable = retryable


def classify(exc: BaseException) -> tuple[str, bool]:
    """Map an exception to a stable public code and retry decision. Messages are never stored."""
    if isinstance(exc, (AcquisitionError, WorkerError)):
        code, retryable = exc.code, exc.retryable
    elif isinstance(exc, ApplicationError):
        code, retryable = {
            403: ("access_revoked", False), 404: ("source_unavailable", False),
            408: ("upload_timeout", True), 413: ("source_limit", False),
        }.get(exc.status_code, (exc.code, False))
    elif isinstance(exc, JobTimeout):
        code, retryable = "job_timeout", True
    elif isinstance(exc, SQLAlchemyError):
        code, retryable = "database_unavailable", True
    elif isinstance(exc, OSError):
        code, retryable = "storage_failure", True
    else:
        code, retryable = "internal_error", True
    return (code, retryable) if CODE.fullmatch(code) else ("internal_error", retryable)
