#!/usr/bin/env bash
# Starts the Ulticause Graph app in this console.
# Usage: ./start.sh [--mock] [--pglite] [port]   (default port 3000)
#   --mock    offline mock instead of Claude
#   --pglite  in-process PGlite database (./.data/pglite) instead of Docker Postgres
set -euo pipefail

cd "$(dirname "$0")/ulticause-graph"

# Node lives in ~/.local/node on this machine.
if [ -d "$HOME/.local/node/bin" ]; then
  export PATH="$HOME/.local/node/bin:$PATH"
fi
if ! command -v npm >/dev/null; then
  echo "npm not found. Install Node.js 20+ first." >&2
  exit 1
fi

USE_DOCKER=1
PORT=3000
for arg in "$@"; do
  case "$arg" in
    --mock) export LLM_PROVIDER=mock ;;
    --pglite) USE_DOCKER=0 ;;
    *) PORT="$arg" ;;
  esac
done

if [ "$USE_DOCKER" = 1 ]; then
  if ! command -v docker >/dev/null; then
    echo "Docker not found. Install it, or run './start.sh --pglite'." >&2
    exit 1
  fi
  echo "Starting Postgres (Docker)..."
  docker compose up -d --wait >/dev/null
  export DATABASE_URL="postgres://ulticause:ulticause@localhost:5432/ulticause"
else
  export DATABASE_URL="pglite:./.data/pglite"
fi

if [ ! -d node_modules ]; then
  echo "Installing dependencies..."
  npm install
fi

# Migrates the database and loads the seed chains the first time; a no-op after.
npm run --silent seed

if [ "${LLM_PROVIDER:-}" != "mock" ] && command -v ant >/dev/null; then
  if ! ant auth status >/dev/null 2>&1; then
    echo "Note: Claude sign-in not found or expired. Run 'ant auth login' (or set ANTHROPIC_API_KEY),"
    echo "      or start with './start.sh --mock' to play offline."
  fi
fi

DB_NAME=$([ "$USE_DOCKER" = 1 ] && echo "Docker Postgres" || echo "PGlite")
echo "Starting on http://localhost:$PORT ($DB_NAME)  (Ctrl+C to stop)"
exec npm run dev -- --port "$PORT"
