#!/usr/bin/env bash
set -euo pipefail

# Zero-friction deploy script for Verndly API on Linode (Docker Compose).
# Run from the repository root on your Linode VPS:
#   ./deploy/linode-deploy.sh

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

if [[ ! -f apps/api/.env ]]; then
  echo "ERROR: apps/api/.env is missing. Copy apps/api/.env.example and fill in production secrets first."
  exit 1
fi

echo "==> Pulling latest main..."
git fetch origin main
git checkout main
git pull --ff-only origin main

echo "==> Building @vendly/api Docker image..."
docker compose build api

echo "==> Starting / updating services..."
docker compose up -d --remove-orphans

echo "==> Waiting for API healthcheck on http://127.0.0.1:1000/ ..."
for i in $(seq 1 30); do
  if curl -fsS http://127.0.0.1:1000/ >/dev/null 2>&1; then
    echo "==> Verndly API is healthy!"
    docker compose ps
    docker image prune -f >/dev/null 2>&1 || true
    exit 0
  fi
  sleep 2
done

echo "ERROR: Verndly API did not become healthy in time. Recent logs:"
docker compose logs --tail=80 api
exit 1
