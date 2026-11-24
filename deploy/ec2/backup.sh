#!/usr/bin/env bash
# Dump every database to ~/aakaario-backups and keep the newest 14.
# Daily from cron, and before every deploy. These stay on this server's disk:
# copy them elsewhere to survive losing the server.
set -euo pipefail
cd "$(dirname "$0")/../.."
out="$HOME/aakaario-backups"
mkdir -p "$out"
chmod 700 "$out"
file="$out/aakaario-$(date -u +%Y%m%d-%H%M%S).sql.gz"
docker compose exec -T postgres pg_dumpall -U platform | gzip > "$file.tmp"
gzip -t "$file.tmp"
mv "$file.tmp" "$file"
chmod 600 "$file"
ls -1t "$out"/aakaario-*.sql.gz | tail -n +15 | xargs -r rm -f
echo "Backup: $file"
