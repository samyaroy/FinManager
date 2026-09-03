#!/usr/bin/env bash
set -Eeuo pipefail

PROJECT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$PROJECT_DIR"

for dependency in docker node npm make; do
  if ! command -v "$dependency" >/dev/null 2>&1; then
    printf 'Missing required command: %s\n' "$dependency" >&2
    exit 1
  fi
done

if ! docker compose version >/dev/null 2>&1; then
  printf 'Docker Compose v2 is required (docker compose).\n' >&2
  exit 1
fi

if [[ ! -d frontend/node_modules ]]; then
  printf 'Installing frontend dependencies...\n'
  npm --prefix frontend ci
fi

printf 'Starting PostgreSQL, Redis, and FastAPI; applying migrations...\n'
make api-up

printf 'Loading deterministic demo data...\n'
make seed-demo-docker

printf '\nSuper Money is starting:\n'
printf '  Frontend: http://localhost:5173\n'
printf '  FastAPI:  http://localhost:8000\n'
printf '  OpenAPI:  http://localhost:8000/docs\n'
printf '\nPress Ctrl-C to stop Vite. Run `make api-down` to stop Docker services.\n\n'

VITE_API_URL="http://localhost:8000" npm --prefix frontend run dev
