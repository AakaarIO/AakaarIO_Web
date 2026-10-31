# ORION backend tests

## Layout

| Suite | Needs a database? | What it covers |
|---|---|---|
| `tests/unit` | No | Run state machine, password hashing, JWT issue/verify, audit redaction |
| `tests/integration` | **Yes** | Repository workspace enforcement, Run lifecycle + audit trail, auth/RBAC over HTTP |

## Running

```bash
# Unit suite — no setup needed.
.venv/Scripts/python -m pytest tests/unit -q

# Integration suite — needs PostgreSQL.
export ORION_TEST_DATABASE_URL="postgresql+asyncpg://orion:orion_local@localhost:5432/orion_test"
.venv/Scripts/python -m pytest tests/integration -q

# Everything.
.venv/Scripts/python -m pytest -q
```

Without `ORION_TEST_DATABASE_URL` the integration tests **skip** rather than
fail, so the unit suite stays runnable anywhere.

## Getting a database

With Docker:

```bash
docker compose -f infrastructure/docker-compose.yml up -d postgres
# Creates both `orion` and `orion_test` on first start.
```

Without Docker, against an existing PostgreSQL:

```sql
CREATE DATABASE orion_test;
```

> **The test database is disposable.** The suite runs `alembic downgrade base`
> then `alembic upgrade head` against it on every session — that is how the
> "migrations apply cleanly to a fresh database" gate is enforced
> automatically. Never point `ORION_TEST_DATABASE_URL` at anything you care
> about.

## Isolation model

The schema is migrated once per session. Each test then runs inside a
transaction that is rolled back afterwards, with the session joined via
`join_transaction_mode="create_savepoint"` so application code can call
`session.commit()` exactly as it does in production without leaking state
between tests.

## Quality gates

```bash
.venv/Scripts/python -m ruff check shared apps/crm_api apps/databelt_api tests alembic
.venv/Scripts/python -m black --check shared apps/crm_api apps/databelt_api tests alembic
.venv/Scripts/python -m mypy shared apps/crm_api apps/databelt_api
```
