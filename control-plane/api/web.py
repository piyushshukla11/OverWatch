"""Serve the built web app from the control plane, on the same origin as the API."""

from __future__ import annotations

import os
from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

_DEFAULT_WEB_DIR = Path(__file__).resolve().parents[2] / "frontend" / "web" / "dist"
_HEADERS = {
    "Content-Security-Policy": (
        "default-src 'self'; img-src 'self' blob: data:; "
        "style-src 'self' 'unsafe-inline'; connect-src 'self' ws: wss:; "
        "object-src 'none'; base-uri 'self'; frame-ancestors 'none'"
    ),
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
}


def mount_web_app(app: FastAPI, web_dir: Path | None = None) -> bool:
    """Add the web app routes when a build exists; return whether it did."""
    root = web_dir or Path(os.environ.get("OVERWATCH_WEB_DIR") or _DEFAULT_WEB_DIR)
    if not (root / "index.html").is_file():
        return False

    def serve(name: str):
        def route() -> FileResponse:
            return FileResponse(root / name, headers=_HEADERS)

        return route

    app.get("/", include_in_schema=False)(serve("index.html"))
    for name in ("icon.svg", "manifest.webmanifest"):
        if (root / name).is_file():
            app.get(f"/{name}", include_in_schema=False)(serve(name))
    app.mount("/assets", StaticFiles(directory=root / "assets", check_dir=False))
    return True
