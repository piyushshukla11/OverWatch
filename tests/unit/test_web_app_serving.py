"""The control plane serves the built web app and nothing outside it."""

from control_plane.api.web import mount_web_app
from fastapi import FastAPI
from fastapi.testclient import TestClient


def test_built_app_is_served_with_a_content_security_policy(tmp_path):
    (tmp_path / "assets").mkdir()
    (tmp_path / "assets" / "app.js").write_text("//")
    (tmp_path / "index.html").write_text("<title>OverWatch</title>")
    (tmp_path.parent / "secret").write_text("no")
    app = FastAPI()

    assert mount_web_app(app, tmp_path) is True
    client = TestClient(app)
    page = client.get("/")
    assert "OverWatch" in page.text
    assert "default-src 'self'" in page.headers["content-security-policy"]
    assert client.get("/assets/app.js").status_code == 200
    assert client.get("/assets/..%2f..%2fsecret").status_code == 404


def test_missing_build_adds_no_routes(tmp_path):
    app = FastAPI()
    before = len(app.routes)

    assert mount_web_app(app, tmp_path) is False
    assert len(app.routes) == before
