"""Supervise the native parser independently of the worker and its lease thread."""
import multiprocessing
import time
from contextlib import contextmanager

import psutil

from app.analysis.engine import extract
from app.workers.errors import WorkerError


def serve(pipe, extractor=extract):
    with pipe:
        pipe.send((None, None))  # Signal that interpreter and grammar imports have finished.
        while True:
            try:
                args = pipe.recv()
            except EOFError:
                return
            try:
                pipe.send((None, extractor(*args)))
            except WorkerError as exc:
                pipe.send((exc.code, None))


@contextmanager
def parser_process(limits, checkpoint, extractor=extract):
    context = multiprocessing.get_context("spawn")
    pipe, child = context.Pipe()
    process = context.Process(target=serve, args=(child, extractor), daemon=True)
    process.start()
    child.close()
    try:
        monitor = psutil.Process(process.pid)

        # perf_counter, not monotonic: on Windows, Python 3.11's monotonic clock ticks every 15.6 ms, so a short
        # deadline could be missed when the reply arrives within one tick (Phase 15).
        def receive(deadline, timeout_code):
            while True:
                checkpoint()
                if time.perf_counter() >= deadline:
                    raise WorkerError(timeout_code)
                if not process.is_alive():
                    raise WorkerError("parser_unavailable", retryable=True)
                if monitor.memory_info().rss > limits["memory_mb"] * 1024**2:
                    raise WorkerError("analysis_memory_limit")
                if pipe.poll(0.02):
                    code, result = pipe.recv()
                    if code:
                        raise WorkerError(code)
                    return result

        ready = False

        def parse(*args):
            nonlocal ready
            if not ready:
                # Windows spawns a fresh interpreter. Supervise startup separately from
                # parsing so its cost is not charged to the first source file.
                receive(time.perf_counter() + 30, "parser_unavailable")
                ready = True
            deadline = time.perf_counter() + limits["parse_seconds"]
            pipe.send(args)
            return receive(deadline, "analysis_parse_timeout")

        yield parse
    finally:
        pipe.close()
        if process.is_alive():
            process.terminate()
        process.join()
        process.close()
