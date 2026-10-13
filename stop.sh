#!/usr/bin/env bash
# Stop AakaarIO + Orion. Accounts and data are kept for the next ./start.sh.
set -euo pipefail
cd "$(dirname "$0")"
docker compose down
echo "Stopped. Start again with ./start.sh"
