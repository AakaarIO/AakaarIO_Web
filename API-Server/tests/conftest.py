# tests/conftest.py
# Adds API-Server root to Python path so imports work correctly
import sys
import os

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

# Tests are not a deployment: no production secret checks (app/core/config.py).
os.environ.setdefault("ENVIRONMENT", "test")
# The suite never touches a developer's real database: anything that reaches
# the global engine (app.models.engine) gets a throwaway SQLite file instead.
# Set before any app module is imported; .env does not override it.
import tempfile  # noqa: E402

os.environ["DATABASE_URI"] = "sqlite:///" + os.path.join(tempfile.mkdtemp(prefix="aakaario-tests-"), "test.db")
os.environ.setdefault("APP_ENV", "test")


import pytest  # noqa: E402


@pytest.fixture(scope="session", autouse=True)
def _schema():
    """The throwaway database gets the real schema, through the migrations."""
    from app.core.migrate import migrate

    migrate()


# Standalone check scripts: they run their checks when imported and end with
# sys.exit, so pytest must not collect them. Run one directly instead:
#   uv run python tests/test_security_regressions.py
collect_ignore = [
    "test_blueprint_agent.py",
    "test_blueprint_units.py",
    "test_boss_pipeline.py",
    "test_followup_questions.py",
    "test_frontend_agent.py",
    "test_security_regressions.py",
    "test_ai_guardrails.py",
    "test_ui_generation_compare.py",
    "test_ui_prompt_quality.py",
    "integration",
]
