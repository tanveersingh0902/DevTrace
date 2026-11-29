"""Start an import worker: python -m app.workers [--drain] [--max-jobs N] [--worker-id ID]

Run any number of processes against the same database. Ctrl+C stops after the current
job. A second Ctrl+C exits immediately; the abandoned lease is recovered after expiry.
"""

import argparse
import logging
import signal
import threading

from app.core.config import get_settings
from app.core.database import database
from app.core.logging import configure_logging
from app.workers.runner import Worker, default_worker_id


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(prog="python -m app.workers")
    parser.add_argument("--drain", action="store_true", help="Exit when no job is claimable.")
    parser.add_argument("--max-jobs", type=int, help="Exit after this many jobs.")
    parser.add_argument("--worker-id", default=None, help="Stable lease owner label (max 128 characters).")
    args = parser.parse_args(argv)
    settings = get_settings()
    configure_logging(settings.log_level)
    worker_id = (args.worker_id or default_worker_id())[:128]
    stop = threading.Event()

    def interrupt(*_):
        if stop.is_set():
            raise KeyboardInterrupt
        logging.getLogger(__name__).info("stopping after the current job; press Ctrl+C again to abort")
        stop.set()

    signal.signal(signal.SIGINT, interrupt)
    if hasattr(signal, "SIGTERM"):
        signal.signal(signal.SIGTERM, interrupt)
    logging.getLogger(__name__).info("worker %s started", worker_id)
    try:
        Worker(settings, database.session_factory, worker_id).run(stop, drain=args.drain, max_jobs=args.max_jobs)
    except KeyboardInterrupt:
        return 130
    finally:
        database.dispose()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
