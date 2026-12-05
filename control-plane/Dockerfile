FROM node:24-slim AS web
WORKDIR /web
COPY frontend/web/package.json frontend/web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/web/ ./
RUN npm run build

FROM python:3.12-slim

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    && rm -rf /var/lib/apt/lists/*

RUN mkdir -p /app/data

COPY pyproject.toml README.md alembic.ini ./
COPY alembic/ ./alembic/
COPY control-plane/ ./control-plane/
COPY policy.yaml ./
COPY profiles/ ./profiles/
COPY prompts/ ./prompts/
COPY --from=web /web/dist ./frontend/web/dist

RUN pip install --no-cache-dir -e .

EXPOSE 8000

CMD ["uvicorn", "control_plane.api.main:app", "--host", "0.0.0.0", "--port", "8000", "--no-access-log"]
