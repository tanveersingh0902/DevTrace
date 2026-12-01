from __future__ import annotations

import logging
import re
import time
from contextlib import asynccontextmanager
from http import HTTPStatus
from typing import AsyncIterator
from uuid import uuid4
from app import __version__

from fastapi import FastAPI, HTTPException, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.system import router as system_router
from app.api.v1.router import router as v1_router
from app.core.config import Settings, get_settings
from app.core.database import database
from app.core.errors import ApplicationError
from app.core.logging import configure_logging
from app.core.observability import http_metrics
from app.core.request_id import request_id_context

logger = logging.getLogger(__name__)
access_logger = logging.getLogger("app.access")


def problem_response(
    request: Request,
    *,
    status_code: int,
    title: str,
    detail: str,
    code: str,
    errors: object | None = None,
    headers: dict[str, str] | None = None,
) -> JSONResponse:
    payload: dict[str, object] = {
        "type": f"https://devtrace.local/problems/{code}",
        "title": title,
        "status": status_code,
        "detail": detail,
        "code": code,
        "request_id": getattr(request.state, "request_id", None),
    }
    if errors is not None:
        payload["errors"] = errors
    return JSONResponse(
        status_code=status_code, content=payload,
        media_type="application/problem+json", headers=headers,
    )


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()
    configure_logging(settings.log_level)

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        logger.info("application started")
        # Origins are not secret. Logging them exposes a shell CORS_ORIGINS that overrides .env.
        logger.info("trusted browser origins: %s", ", ".join(settings.cors_origins))
        yield
        database.dispose()
        logger.info("application stopped")

    app = FastAPI(title=settings.app_name, version=__version__, lifespan=lifespan)
    app.state.settings = settings
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
        allow_headers=["Accept", "Content-Type", "Authorization", "X-CSRF-Protection", "Idempotency-Key", "X-Request-ID"],
    )

    @app.middleware("http")
    async def add_request_id(request: Request, call_next):
        supplied_id = request.headers.get("X-Request-ID", "")
        request_id = (
            supplied_id if re.fullmatch(r"[A-Za-z0-9._-]{1,128}", supplied_id) else str(uuid4())
        )
        token = request_id_context.set(request_id)
        request.state.request_id = request_id
        started = time.perf_counter()
        try:
            try:
                response = await call_next(request)
            except Exception as exc:
                # Handle before ServerErrorMiddleware re-raises to the ASGI logger.
                response = await handle_unexpected_error(request, exc)
            # Route templates only: raw paths can carry repository file names, queries can carry tokens.
            matched = getattr(request.scope.get("route"), "path", None)
            route = "unmatched" if matched is None else matched
            prefix = settings.api_v1_prefix
            if matched is not None and request.url.path.startswith(prefix) and not matched.startswith(prefix):
                route = prefix + matched  # the outermost include prefix is not part of route.path
            elapsed = time.perf_counter() - started
            http_metrics.observe(request.method, route, response.status_code, elapsed)
            access_logger.info("request completed", extra=dict(
                event="http_request", method=request.method, route=route, status=response.status_code,
                duration_ms=round(elapsed * 1000, 1)))
        finally:
            request_id_context.reset(token)
        response.headers["X-Request-ID"] = request_id
        if "/ai/" in request.url.path:
            response.headers["Cache-Control"] = "no-store"
        return response

    @app.exception_handler(HTTPException)
    async def handle_http_exception(request: Request, exc: HTTPException) -> JSONResponse:
        detail = exc.detail if isinstance(exc.detail, str) else "Request could not be completed."
        return problem_response(
            request,
            status_code=exc.status_code,
            title=HTTPStatus(exc.status_code).phrase,
            detail=detail,
            code="http_error",
            headers=exc.headers,
        )

    @app.exception_handler(ApplicationError)
    async def handle_application_error(request: Request, exc: ApplicationError) -> JSONResponse:
        return problem_response(
            request, status_code=exc.status_code, title=HTTPStatus(exc.status_code).phrase,
            detail=exc.detail, code=exc.code, headers=exc.headers,
        )

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(request: Request, exc: RequestValidationError) -> JSONResponse:
        return problem_response(
            request,
            status_code=HTTPStatus.UNPROCESSABLE_ENTITY,
            title="Validation error",
            detail="Request validation failed.",
            code="validation_error",
            # Pydantic errors contain raw input and sometimes non-serializable context.
            errors=[
                {"type": error["type"], "loc": error["loc"], "msg": "Invalid value."}
                for error in exc.errors()
            ],
        )

    @app.exception_handler(Exception)
    async def handle_unexpected_error(request: Request, exc: Exception) -> JSONResponse:
        # Exception strings/tracebacks can contain SQL parameters and submitted secrets.
        logger.error("unhandled request exception (%s)", type(exc).__name__)
        return problem_response(
            request,
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            title="Internal server error",
            detail="An unexpected error occurred.",
            code="internal_error",
        )

    app.include_router(system_router)
    app.include_router(v1_router, prefix=settings.api_v1_prefix)
    return app


app = create_app()
