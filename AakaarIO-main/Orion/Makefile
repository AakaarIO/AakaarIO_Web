# ORION backend. Run `make help` for the full list.
#
# On Windows these targets assume Git Bash (or WSL). PY resolves to the repo
# virtualenv so no `activate` step is needed.

COMPOSE := docker compose -f infrastructure/docker-compose.yml
PY      := .venv/Scripts/python
ifeq ($(OS),)
PY      := .venv/bin/python
endif
SRC     := shared apps/crm_api apps/databelt_api workers tests alembic

.DEFAULT_GOAL := help
.PHONY: help venv install up down logs ps migrate makemigration downgrade \
        bootstrap test test-unit test-integration lint fmt typecheck check \
        run-crm run-databelt worker worker-beat clean

help: ## Show this help
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) \
	  | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-18s\033[0m %s\n", $$1, $$2}'

# ── environment ─────────────────────────────────────────────────────────────

venv: ## Create the Python 3.12 virtualenv
	py -3.12 -m venv .venv 2>/dev/null || python3.12 -m venv .venv

install: ## Install runtime + dev dependencies
	$(PY) -m pip install --upgrade pip
	$(PY) -m pip install -e ".[dev]"

# ── dev stack ───────────────────────────────────────────────────────────────

up: ## Start postgres, redis and minio
	$(COMPOSE) up -d
	@echo "postgres :5432  redis :6379  minio :9000 (console :9001)"

down: ## Stop the stack (volumes preserved)
	$(COMPOSE) down

logs: ## Tail stack logs
	$(COMPOSE) logs -f

ps: ## Show stack status
	$(COMPOSE) ps

# ── database ────────────────────────────────────────────────────────────────

migrate: ## Apply all migrations
	$(PY) -m alembic upgrade head

makemigration: ## Autogenerate a revision: make makemigration m="add leads"
	$(PY) -m alembic revision --autogenerate -m "$(m)"

downgrade: ## Roll back one revision
	$(PY) -m alembic downgrade -1

bootstrap: ## Create a workspace + admin: make bootstrap ws="Acme" email=a@b.c password=...
	$(PY) -m shared.bootstrap --workspace "$(ws)" --email "$(email)" --password "$(password)"

# ── tests ───────────────────────────────────────────────────────────────────

test: ## Run the whole suite
	$(PY) -m pytest -q

test-unit: ## Unit tests only (no database needed)
	$(PY) -m pytest tests/unit -q

test-integration: ## Integration tests (needs ORION_TEST_DATABASE_URL)
	$(PY) -m pytest tests/integration -q

# ── quality gates ───────────────────────────────────────────────────────────

lint: ## ruff + black --check
	$(PY) -m ruff check $(SRC)
	$(PY) -m black --check $(SRC)

fmt: ## Auto-fix lint and formatting
	$(PY) -m ruff check --fix $(SRC)
	$(PY) -m black $(SRC)

typecheck: ## mypy (strict)
	$(PY) -m mypy shared apps/crm_api apps/databelt_api workers

check: lint typecheck test ## Everything CI runs

# ── services ────────────────────────────────────────────────────────────────

run-crm: ## Start the CRM API on :8000
	$(PY) -m uvicorn apps.crm_api.main:app --reload --port 8000

run-databelt: ## Start the Data Belt API on :8001
	$(PY) -m uvicorn apps.databelt_api.main:app --reload --port 8001

worker: ## Start a Celery worker
	$(PY) -m celery -A shared.queue.celery_app:celery_app worker --loglevel=info

worker-beat: ## Start Celery Beat (schedules the lakehouse compaction sweep)
	$(PY) -m celery -A shared.queue.celery_app:celery_app beat --loglevel=info

clean: ## Remove caches and build artifacts
	rm -rf .pytest_cache .mypy_cache .ruff_cache **/__pycache__ *.egg-info
