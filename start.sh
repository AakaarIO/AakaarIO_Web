#!/usr/bin/env bash
# Start AakaarIO + ORION with Docker and wait until the site answers.
#   ./start.sh            start (the first run also creates secrets and wiring)
#   ./start.sh --build    rebuild the images after code changes, then start
#   --no-gateway          leave the public gateway off and wait for the API instead
#                         (a server before DNS points at it: see deploy/ec2)
# Settings and secrets: ./.env (created here, never committed).
set -euo pipefail
cd "$(dirname "$0")"
ENV_FILE=.env
build=; no_gateway=
for arg in "$@"; do
  case "$arg" in
    --build) build=1 ;;
    --no-gateway) no_gateway=1 ;;
    *) echo "Unknown option: $arg" >&2; exit 1 ;;
  esac
done

if ! docker info >/dev/null 2>&1; then
  echo "Docker isn't running. Start it (e.g. 'sudo systemctl start docker') and run ./start.sh again." >&2
  exit 1
fi
command -v openssl >/dev/null || { echo "openssl is needed to create the secrets." >&2; exit 1; }

touch "$ENV_FILE"
chmod 600 "$ENV_FILE"
get() { grep -E "^$1=" "$ENV_FILE" | tail -1 | cut -d= -f2- | sed -e "s/^'//" -e "s/'$//" || true; }
put() { { grep -vE "^$1=" "$ENV_FILE" || true; printf "%s='%s'\n" "$1" "$2"; } > "$ENV_FILE.tmp" && mv "$ENV_FILE.tmp" "$ENV_FILE"; }
need() { [ -n "$(get "$1")" ] || put "$1" "$2"; }

first_run=
[ -n "$(get POSTGRES_PASSWORD)" ] || first_run=1
# Another port than 8080 (e.g. while the UI dev server uses it): PUBLIC_PORT=8090 in .env.
port="$(get PUBLIC_PORT)"
[ -z "$port" ] || need PUBLIC_URL "http://localhost:$port"

# ── secrets (kept on later runs) ─────────────────────────────────────────────
need POSTGRES_PASSWORD "$(openssl rand -hex 24)"
need AAKAARIO_SECRET_KEY "$(openssl rand -hex 48)"
need ORION_JWT_SECRET "$(openssl rand -hex 48)"
need ORION_VAULT_MASTER_KEY "$(openssl rand -base64 32)"
need METRICS_TOKEN "$(openssl rand -hex 32)"
need ORION_MAIL_SECRET "$(openssl rand -hex 32)"  # ORION -> AakaarIO mail relay
need ORION_S3_SECRET_KEY "$(openssl rand -hex 24)"
need ORION_ADMIN_EMAIL "admin@aakaario.test"
need ORION_ADMIN_PASSWORD "$(openssl rand -hex 12)"
if [ -z "$(get AAKAARIO_SSO_PRIVATE_KEY)" ]; then
  # Ed25519 pair: AakaarIO signs "Open CRM" sign-ins, ORION checks them.
  key="$(openssl genpkey -algorithm ed25519)"
  put AAKAARIO_SSO_PRIVATE_KEY "$(printf '%s' "$key" | awk 'BEGIN{ORS="\\n"} 1' | sed 's/\\n$//')"
  put ORION_AAKAARIO_SSO_PUBLIC_KEY "$(printf '%s' "$key" | openssl pkey -pubout | awk 'BEGIN{ORS="\\n"} 1' | sed 's/\\n$//')"
fi

# Optional keys a developer already has for the local API (models, mail,
# Google sign-in, Razorpay test mode) are reused once, on the first run.
if [ -n "$first_run" ] && [ -f API-Server/.env ]; then
  for k in GEMINI_API_KEY OPENROUTER_API_KEY ARIX_MODEL SMTP_HOST SMTP_PORT SMTP_USER SMTP_PASSWORD \
           GOOGLE_CLIENT_ID GOOGLE_CLIENT_SECRET RAZORPAY_KEY_ID RAZORPAY_KEY_SECRET RAZORPAY_WEBHOOK_SECRET SALES_EMAIL; do
    v="$(grep -E "^$k=" API-Server/.env | tail -1 | cut -d= -f2- | tr -d '\r' | sed -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//" || true)"
    [ -n "$v" ] && [ -z "$(get "$k")" ] && put "$k" "$v"
  done
  case "$(get RAZORPAY_KEY_ID)" in rzp_live_*) put RAZORPAY_KEY_ID ""; put RAZORPAY_KEY_SECRET ""
    echo "Skipped the live Razorpay key: local Docker runs in test mode." ;; esac
fi

if [ -n "$first_run" ] || [ -n "$build" ]; then
  echo "Building images (the first time takes a few minutes)…"
  # On a small server (under 4 GB of memory, like production) build one
  # image at a time: building them all at once runs two Next.js builds and
  # the Python installs side by side, which exhausts memory and stalls the
  # machine. Image-only services (postgres, redis) build nothing.
  mem_kb="$(awk '/^MemTotal:/ {print $2}' /proc/meminfo 2>/dev/null || true)"
  if [ -n "$mem_kb" ] && [ "$mem_kb" -lt 4000000 ]; then
    for service in $(docker compose config --services); do
      docker compose build "$service"
    done
  else
    docker compose build
  fi
fi

# ── wire ORION to AakaarIO (once) ────────────────────────────────────────────
if [ -z "$(get ORION_INGEST_API_KEY)" ]; then
  echo "Connecting ORION to AakaarIO…"
  docker compose up -d postgres redis
  docker compose run --rm orion-migrate >/dev/null
  out="$(docker compose run --rm -T --no-deps databelt-api python -m shared.integrations.aakaario_setup \
        --admin-email "$(get ORION_ADMIN_EMAIL)" --admin-password "$(get ORION_ADMIN_PASSWORD)")"
  for k in ORION_AAKAARIO_WORKSPACE_ID ORION_INGEST_API_KEY; do
    v="$(printf '%s\n' "$out" | grep -E "^$k=" | cut -d= -f2-)"
    [ -n "$v" ] && put "$k" "$v"
  done
  [ -n "$(get ORION_INGEST_API_KEY)" ] || { echo "Wiring ORION failed:" >&2; printf '%s\n' "$out" >&2; exit 1; }
fi

if [ -n "$no_gateway" ]; then
  docker compose up -d --scale gateway=0
  printf "Waiting for the API "
  for _ in $(seq 1 90); do
    if docker compose exec -T aakaario-api /app/.venv/bin/python -c \
      "import urllib.request as u; u.urlopen('http://127.0.0.1:8000/api/status', timeout=4)" >/dev/null 2>&1; then
      echo " up"
      exit 0
    fi
    printf "."
    sleep 2
  done
  echo
  echo "Not up after 3 minutes. See: docker compose logs aakaario-api" >&2
  exit 1
fi

docker compose up -d

url="$(get PUBLIC_URL)"; url="${url:-http://localhost:8080}"
printf "Waiting for %s " "$url"
for _ in $(seq 1 90); do
  if curl -sf -o /dev/null "$url/" && curl -sf -o /dev/null "$url/api/status"; then
    echo
    echo "Ready:  $url            AakaarIO (sign up or sign in here)"
    echo "        $url/crm        ORION CRM (AakaarIO's sign-ups arrive as leads)"
    echo "        CRM admin login: $(get ORION_ADMIN_EMAIL), password ORION_ADMIN_PASSWORD in ./.env"
    echo "Logs: docker compose logs -f aakaario-api   |   Stop: ./stop.sh"
    exit 0
  fi
  printf "."
  sleep 2
done
echo
echo "Not up after 3 minutes. See: docker compose ps   and   docker compose logs aakaario-api gateway" >&2
exit 1
