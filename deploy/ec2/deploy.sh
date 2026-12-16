#!/usr/bin/env bash
# Deploy on the server, from /opt/aakaario.
#   deploy.sh                  the newest origin/main
#   deploy.sh <commit>         that commit (what GitHub Actions passes)
#   deploy.sh --rollback       back to the previously deployed commit
#   deploy.sh --before-dns     first deploy: everything except the public gateway
# Backs up the databases first. If the new version fails its checks, the code
# goes back to the previous commit by itself; the database is left as it is
# (migrations only add), and backups are in ~/aakaario-backups.
#
# All the work is in main(): `git checkout` can replace this file while it runs.
set -euo pipefail

main() {
  cd "$(dirname "$(readlink -f "$0")")/../.."
  exec 9>"$HOME/.aakaario-deploy.lock"
  flock -n 9 || { echo "Another deploy is running." >&2; exit 1; }
  local state="$HOME/.aakaario-deployed" arg="${1:-}" target before_dns='' previous
  grep -qE "^AAKAARIO_ENVIRONMENT='?production" .env \
    || { echo "./.env isn't production: see deploy/ec2/env.production.example" >&2; exit 1; }

  git fetch --quiet origin
  case "$arg" in
    --rollback) [ -s "$state.previous" ] || { echo "No previous deploy recorded." >&2; exit 1; }
                target="$(cat "$state.previous")" ;;
    --before-dns) before_dns=1; target="$(git rev-parse origin/main)" ;;
    "") target="$(git rev-parse origin/main)" ;;
    *) target="$(git rev-parse --verify "$arg^{commit}")" ;;
  esac
  previous="$(cat "$state" 2>/dev/null || true)"

  [ -z "$(docker compose ps -q postgres 2>/dev/null)" ] || deploy/ec2/backup.sh
  echo "Deploying $target (was: ${previous:-nothing})"
  git checkout --quiet --detach "$target"

  if [ -n "$before_dns" ]; then
    ./start.sh --build --no-gateway
    deploy/ec2/smoke.sh --internal
    echo "Ready for the DNS switch. Afterwards run: deploy/ec2/deploy.sh"
  elif ./start.sh --build && reload_gateway "$previous" "$target" && deploy/ec2/smoke.sh "$(public_url)"; then
    :
  else
    echo "Deploy of $target FAILED." >&2
    if [ -n "$previous" ] && [ "$previous" != "$target" ]; then
      echo "Going back to $previous" >&2
      git checkout --quiet --detach "$previous"
      ./start.sh --build && reload_gateway "$target" "$previous" && deploy/ec2/smoke.sh "$(public_url)" \
        || echo "The previous version failed its checks too: see docker compose logs" >&2
    fi
    exit 1
  fi

  if [ "$previous" != "$target" ]; then
    [ -z "$previous" ] || echo "$previous" > "$state.previous"
    echo "$target" > "$state"
  fi
  install_backup_cron
  echo "Deployed $target"
}

# The production Caddyfile is bind-mounted, so compose doesn't see it change,
# and git replaces the file, so the running container keeps the old copy.
# Recreate the gateway whenever it changed (a second or two of downtime).
reload_gateway() {
  if [ -z "$1" ] || ! git diff --quiet "$1" "$2" -- deploy/ec2/Caddyfile; then
    echo "Caddyfile changed: recreating the gateway"
    docker compose up -d --force-recreate --no-deps gateway
    # Caddy takes a few seconds to load its config and certificates: the
    # smoke test must not run before it answers again.
    local url; url="$(public_url)"
    for _ in $(seq 1 30); do
      curl -sf -o /dev/null -m 5 "$url/" && return 0
      sleep 2
    done
    echo "The gateway didn't answer within a minute" >&2
  fi
}

public_url() { grep -E '^PUBLIC_URL=' .env | tail -1 | cut -d= -f2- | sed -e "s/^'//" -e "s/'$//"; }

install_backup_cron() {
  local line="17 2 * * * $PWD/deploy/ec2/backup.sh >> $HOME/aakaario-backup.log 2>&1"
  (crontab -l 2>/dev/null | grep -vF deploy/ec2/backup.sh || true; echo "$line") | crontab -
}

main "$@"
exit
