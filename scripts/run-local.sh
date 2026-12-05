#!/usr/bin/env bash
# Run OverWatch on the machine that runs Docker: builds the sandbox image if
# needed, starts the egress proxy, and serves the control plane.
#
#   scripts/run-local.sh          start (Ctrl+C stops the server and the proxy)
#
# Settings are read from .env in the repository root (created on first run).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
PROXY=overwatch-egress-proxy
SQUID_IMAGE=ubuntu/squid:5.2-22.04_beta
STATE="${OVERWATCH_STATE_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/overwatch}"

die() { echo "error: $*" >&2; exit 1; }
command -v docker >/dev/null || die "docker is not installed"
docker info >/dev/null 2>&1 || die "cannot reach the Docker daemon"
command -v python3 >/dev/null || die "python3 is not installed"

if [ ! -f .env ]; then
    umask 077
    token="$(python3 -c 'import secrets; print(secrets.token_urlsafe(32))')"
    printf 'APP_TOKEN=%s\nLLM_API_KEY=\nLLM_MODEL=\nPORT=8000\nPUBLIC_BASE_URL=http://localhost:8000\n' "$token" > .env
    echo "Created .env with a new APP_TOKEN. Set LLM_API_KEY and LLM_MODEL in it, then run again."
    exit 0
fi
set -a; . ./.env; set +a
[ -n "${APP_TOKEN:-}" ] || die "APP_TOKEN is empty in .env"
[ -n "${LLM_API_KEY:-}" ] || die "LLM_API_KEY is empty in .env"
[ -n "${LLM_MODEL:-}" ] || die "LLM_MODEL is empty in .env"

[ -x .venv/bin/python ] || python3 -m venv .venv
.venv/bin/python -c 'import control_plane.api.main' 2>/dev/null || .venv/bin/pip install -q -e .

IMAGE="$(sed -n 's/^image:[[:space:]]*\([^[:space:]#]*\).*/\1/p' profiles/coding.yaml)"
docker image inspect "$IMAGE" >/dev/null 2>&1 \
    || docker build -t "$IMAGE" -f images/base/Dockerfile .

WEB=frontend/web
if command -v npm >/dev/null; then
    if [ ! -f "$WEB/dist/index.html" ] \
        || [ -n "$(find "$WEB/src" "$WEB/index.html" "$WEB/package.json" -newer "$WEB/dist/index.html" -print -quit)" ]; then
        echo "Building the web app..."
        (cd "$WEB" && npm ci --no-audit --no-fund --silent && npm run build --silent)
    fi
else
    echo "warning: npm is not installed, so only the API will be served." >&2
fi

mkdir -p "$STATE/squid"
chmod 755 "$STATE" "$STATE/squid"
[ -f "$STATE/squid/sessions.conf" ] \
    || echo "# OverWatch session ACLs - no active sessions" > "$STATE/squid/sessions.conf"

docker container inspect "$PROXY" >/dev/null 2>&1 \
    && die "container $PROXY already exists (is Compose or another run active?)"
docker run -d --name "$PROXY" --entrypoint /entrypoint.sh \
    -v "$ROOT/infra/squid.conf:/etc/squid/squid.conf:ro" \
    -v "$ROOT/infra/entrypoint.sh:/entrypoint.sh:ro" \
    -v "$STATE/squid:/etc/squid/conf.d:ro" \
    "$SQUID_IMAGE" >/dev/null
trap 'docker rm -f "$PROXY" >/dev/null 2>&1 || true' EXIT

export DATABASE_URL="${DATABASE_URL:-sqlite:///$STATE/overwatch.db}"
export OVERWATCH_SQUID_ACL_PATH="$STATE/squid/sessions.conf"
echo "OverWatch is starting. Open this link to connect a browser (keep it private):"
echo "  ${PUBLIC_BASE_URL:-http://localhost:${PORT:-8000}}/#token=$APP_TOKEN"
.venv/bin/uvicorn control_plane.api.main:app \
    --host "${HOST:-127.0.0.1}" --port "${PORT:-8000}" --no-access-log
