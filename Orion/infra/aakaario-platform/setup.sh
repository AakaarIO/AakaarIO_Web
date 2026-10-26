#!/usr/bin/env bash
# First-run setup for the integrated AakaarIO + Orion stack.
#   ./setup.sh [admin-email]
# Generates every secret (nothing is hard-coded), the Ed25519 SSO keypair,
# starts the stack, runs migrations, wires Orion to AakaarIO, and writes the
# resulting keys into .env. Safe to re-run: existing secrets are kept.
set -euo pipefail
cd "$(dirname "$0")"
ADMIN_EMAIL="${1:-ops@localhost.test}"
ENV_FILE=.env
touch "$ENV_FILE"
chmod 600 "$ENV_FILE"

get() { grep -E "^$1=" "$ENV_FILE" | tail -1 | cut -d= -f2- || true; }
put() { grep -vE "^$1=" "$ENV_FILE" > "$ENV_FILE.tmp" || true; echo "$1=$2" >> "$ENV_FILE.tmp"; mv "$ENV_FILE.tmp" "$ENV_FILE"; }
rand() { python3 -c "import secrets; print(secrets.token_urlsafe($1))"; }

[ -n "$(get POSTGRES_PASSWORD)" ] || put POSTGRES_PASSWORD "$(rand 24)"
[ -n "$(get ORION_JWT_SECRET)" ] || put ORION_JWT_SECRET "$(rand 48)"
[ -n "$(get AAKAARIO_SECRET_KEY)" ] || put AAKAARIO_SECRET_KEY "$(rand 48)"
[ -n "$(get METRICS_TOKEN)" ] || put METRICS_TOKEN "$(rand 32)"
[ -n "$(get ORION_VAULT_MASTER_KEY)" ] || put ORION_VAULT_MASTER_KEY "$(python3 -c 'import base64,os; print(base64.b64encode(os.urandom(32)).decode())')"
# No Razorpay keys yet -> demo checkout locally (labelled; no money moves).
[ -n "$(get RAZORPAY_KEY_ID)" ] || [ -n "$(get BILLING_DEMO_MODE)" ] || put BILLING_DEMO_MODE true
ADMIN_PASSWORD="$(get ORION_ADMIN_PASSWORD)"
[ -n "$ADMIN_PASSWORD" ] || { ADMIN_PASSWORD="$(rand 18)"; put ORION_ADMIN_PASSWORD "$ADMIN_PASSWORD"; }

if [ -z "$(get AAKAARIO_SSO_PRIVATE_KEY)" ]; then
  python3 - >> "$ENV_FILE" <<'PY'
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
k = Ed25519PrivateKey.generate()
priv = k.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()).decode()
pub = k.public_key().public_bytes(serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo).decode()
one = lambda pem: pem.strip().replace("\n", "\\n")
print(f'AAKAARIO_SSO_PRIVATE_KEY="{one(priv)}"')
print(f'ORION_AAKAARIO_SSO_PUBLIC_KEY="{one(pub)}"')
PY
fi

docker compose build
docker compose up -d postgres redis
docker compose run --rm orion-migrate
docker compose run --rm aakaario-migrate

echo "Wiring Orion to AakaarIO..."
OUT="$(docker compose run --rm -T databelt-api python -m shared.integrations.aakaario_setup \
  --admin-email "$ADMIN_EMAIL" --admin-password "$ADMIN_PASSWORD" \
  --webhook-url http://aakaario-api:8100/api/v1/app/orion/webhooks)"
for key in ORION_AAKAARIO_WORKSPACE_ID ORION_INGEST_API_KEY ORION_WEBHOOK_SECRET; do
  value="$(printf '%s\n' "$OUT" | grep -E "^$key=" | cut -d= -f2-)"
  [ -n "$value" ] && put "$key" "$value"
done

docker compose up -d
echo
echo "AakaarIO + CRM: ${PUBLIC_URL:-http://localhost:8080}  (CRM at /crm for ORION plans; demo logins are at the top of .env)"
echo "Internal CRM workspace admin: $ADMIN_EMAIL (password in .env: ORION_ADMIN_PASSWORD)"
