#!/bin/bash
# Creates the disposable database the integration suite migrates from scratch.
# Runs once, on first container start.
set -euo pipefail

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<-EOSQL
    CREATE DATABASE orion_test OWNER $POSTGRES_USER;
EOSQL
