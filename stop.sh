#!/usr/bin/env bash
# Stop AakaarIO + ORION. Accounts, projects and data are kept for ./start.sh.
#   ./stop.sh            stop
#   ./stop.sh --wipe     stop and DELETE all data (databases, hosted sites)
set -euo pipefail
cd "$(dirname "$0")"
if [ "${1:-}" = "--wipe" ]; then
  read -r -p "Delete every account, project and hosted site in Docker? Type 'wipe': " answer
  [ "$answer" = "wipe" ] || { echo "Nothing deleted."; exit 1; }
  docker compose down -v
  # The wiring keys point at the deleted databases; start.sh makes new ones.
  sed -i -E '/^(ORION_INGEST_API_KEY|ORION_AAKAARIO_WORKSPACE_ID)=/d' .env 2>/dev/null || true
  echo "Stopped and wiped. ./start.sh starts fresh."
else
  docker compose down
  echo "Stopped. Start again with ./start.sh"
fi
