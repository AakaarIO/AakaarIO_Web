#!/usr/bin/env bash
# Start AakaarIO + Orion and wait until http://localhost:8080 answers.
# First run (no secrets yet): runs the one-time setup automatically.
#   ./start.sh            start
#   ./start.sh --build    rebuild images after code changes, then start
set -euo pipefail
cd "$(dirname "$0")"
PLATFORM=Orion/infra/aakaario-platform

if ! docker info >/dev/null 2>&1; then
  echo "Docker is not running. Start it first (e.g. 'sudo systemctl start docker'), then run ./start.sh again." >&2
  exit 1
fi

if [ ! -f "$PLATFORM/.env" ]; then
  echo "First run: creating secrets, keys and databases (takes a few minutes)…"
  (cd "$PLATFORM" && ./setup.sh)
fi

if [ "${1:-}" = "--build" ]; then
  docker compose build
fi
docker compose up -d

printf "Waiting for http://localhost:8080 "
for _ in $(seq 1 90); do
  if curl -sf -o /dev/null http://localhost:8080/ && curl -sf -o /dev/null http://localhost:8080/api/status; then
    echo
    echo "Ready:  http://localhost:8080        (AakaarIO — sign in here)"
    echo "        http://localhost:8080/crm    (CRM, ORION plans)"
    echo "Demo logins: top of $PLATFORM/.env   |   Stop: ./stop.sh"
    exit 0
  fi
  printf "."
  sleep 2
done
echo
echo "The site did not come up in 3 minutes. See what failed with: docker compose ps   and   docker compose logs gateway" >&2
exit 1
