#!/usr/bin/env bash
# Is the deployed site really up? Exits non-zero on the first failure.
#   smoke.sh https://aakaario.com        through the public address
#   smoke.sh --internal                  before DNS points here (no gateway yet)
set -uo pipefail
cd "$(dirname "$0")/../.."
fail=0
check() { # name want got
  if [ "$2" = "$3" ]; then echo "ok    $1"; else echo "FAIL  $1: wanted $2, got $3"; fail=1; fi
}
# A worker can crash in a loop while every page still answers.
check_services() {
  local crashing=''
  for _ in 1 2 3 4 5 6; do
    sleep 5
    crashing="$crashing$(docker compose ps --status restarting --format '{{.Service}} ')"
  done
  check "no service is crash-looping" "" "$crashing"
}

if [ "${1:-}" = "--internal" ]; then
  code="$(docker compose exec -T aakaario-api /app/.venv/bin/python -c \
    "import urllib.request as u; print(u.urlopen('http://127.0.0.1:8000/api/status', timeout=5).status)" 2>/dev/null | tr -d '\r')"
  check "API answers" 200 "$code"
  check "API runs in production" production "$(docker compose exec -T aakaario-api printenv ENVIRONMENT | tr -d '\r')"
  check "ORION runs in production" production "$(docker compose exec -T crm-api printenv ORION_ENVIRONMENT | tr -d '\r')"
  docker compose run --rm --no-deps -T gateway caddy validate --config /etc/caddy/Prod.Caddyfile --adapter caddyfile >/dev/null 2>&1
  check "gateway config is valid" 0 "$?"
  check "web app is in the gateway image" yes "$(docker compose run --rm --no-deps -T gateway sh -c 'test -f /srv/aakaario/index.html && echo yes' | tr -d '\r')"
  check_services
  exit "$fail"
fi

url="${1:?usage: smoke.sh <public url> | --internal}"
host="${url#https://}"
code() { curl -s -o /dev/null -m 20 -w '%{http_code}' "$1"; }
check "home page" 200 "$(code "$url/")"
check "API status" 200 "$(code "$url/api/status")"
check "sign-in page" 200 "$(code "$url/login")"
check "CRM" 200 "$(curl -s -L -o /dev/null -m 20 -w '%{http_code}' "$url/crm")"
check "ORION on its subdomain" 200 "$(curl -s -L -o /dev/null -m 20 -w '%{http_code}' "https://orion.$host/")"
check "API docs stay off" 404 "$(code "$url/api/docs")"
check "metrics stay off" 404 "$(code "$url/metrics")"
check "http redirects to https" "$url/" "$(curl -s -o /dev/null -m 20 -w '%{redirect_url}' "http://$host/")"
check "www redirects to the apex" "$url/" "$(curl -s -o /dev/null -m 20 -w '%{redirect_url}' "https://www.$host/")"
check_services
exit "$fail"
