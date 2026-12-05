"""Deployment files must give the control plane everything it reads at runtime."""

from pathlib import Path

import yaml

REPO_ROOT = Path(__file__).resolve().parents[2]


def test_control_plane_image_copies_runtime_configuration():
    dockerfile = (REPO_ROOT / "control-plane" / "Dockerfile").read_text()
    for source in ("policy.yaml", "profiles/", "prompts/"):
        assert f"COPY {source}" in dockerfile


def test_compose_passes_llm_settings_and_no_session_proxy():
    compose = yaml.safe_load((REPO_ROOT / "docker-compose.yml").read_text())
    env = dict(
        item.split("=", 1)
        for item in compose["services"]["control-plane"]["environment"]
    )
    assert {"LLM_API_KEY", "LLM_MODEL", "PUBLIC_BASE_URL"} <= env.keys()
    assert not {"HTTP_PROXY", "HTTPS_PROXY"} & env.keys()


def test_control_plane_image_builds_and_ships_the_web_app():
    dockerfile = (REPO_ROOT / "control-plane" / "Dockerfile").read_text()

    assert "npm run build" in dockerfile
    assert "COPY --from=web /web/dist ./frontend/web/dist" in dockerfile
