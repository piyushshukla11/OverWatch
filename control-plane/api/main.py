"""FastAPI main application for the Control Plane."""

from __future__ import annotations

import logging
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from functools import partial
from typing import Any

import anyio
from control_plane.api.approvals import router as approvals_router
from control_plane.api.audit import router as audit_router
from control_plane.api.connections import router as connections_router
from control_plane.api.deps import (
    ApiError,
    get_container_manager,
    get_session_factory,
)
from control_plane.api.devices import router as devices_router
from control_plane.api.profiles import router as profiles_router
from control_plane.api.sessions import router as sessions_router
from control_plane.api.stream import router as stream_router
from control_plane.api.web import mount_web_app
from control_plane.events.event_bus import EventBus
from control_plane.gateway.approval_manager import ApprovalManager
from control_plane.sessions.recovery import recover_interrupted_sessions
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

logger = logging.getLogger(__name__)


def _dependency(application: FastAPI, provider: Callable[..., Any]) -> Callable:
    return application.dependency_overrides.get(provider, provider)


@asynccontextmanager
async def lifespan(application: FastAPI) -> AsyncIterator[None]:
    """Close sessions a previous process left unfinished before serving requests."""
    try:
        factory = _dependency(application, get_session_factory)()
        event_bus = EventBus(factory)
        closed = await anyio.to_thread.run_sync(
            partial(
                recover_interrupted_sessions,
                session_factory=factory,
                container_manager=_dependency(application, get_container_manager)(),
                event_bus=event_bus,
                approval_manager=ApprovalManager(
                    session_factory=factory, event_bus=event_bus
                ),
            )
        )
        if closed:
            logger.warning("Closed %d interrupted session(s).", len(closed))
    except Exception:
        logger.exception("Recovery of interrupted sessions failed.")
    yield


app = FastAPI(
    lifespan=lifespan,
    title="OverWatch Control Plane",
    description="MCP Pocket Computer control plane API",
    version="0.1.0",
)


@app.exception_handler(ApiError)
def handle_api_error(_request: Request, exc: ApiError) -> JSONResponse:
    """Render structured API errors as ``{"error": ErrorBody}``."""
    return JSONResponse(
        status_code=exc.status_code,
        content={"error": exc.body.model_dump()},
    )


@app.get("/health")
@app.get("/api/v1/health")
def health() -> dict[str, str]:
    """Health check endpoint."""
    return {"status": "ok"}


app.include_router(approvals_router)
app.include_router(audit_router)
app.include_router(connections_router)
app.include_router(devices_router)
app.include_router(profiles_router)
app.include_router(sessions_router)
app.include_router(stream_router)
mount_web_app(app)
