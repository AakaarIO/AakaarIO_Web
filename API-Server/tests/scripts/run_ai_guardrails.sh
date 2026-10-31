#!/usr/bin/env bash
# Runs the guardrail/prompt-cache suite and the two existing suites it must not break.
# No network. No API key.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"

if [[ -x "$ROOT/.venv/bin/python" ]]; then
  PY="$ROOT/.venv/bin/python"
else
  PY="${PYTHON:-python3}"
fi

echo "Using $PY"
"$PY" tests/test_ai_guardrails.py
"$PY" tests/test_frontend_agent.py
"$PY" tests/test_blueprint_units.py
echo "All guardrail test scripts passed."
