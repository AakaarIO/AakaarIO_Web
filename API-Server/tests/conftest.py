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


@pytest.fixture(autouse=True)
def _fixture_accounts_exist(request, monkeypatch):
    """Most tests sign tokens for made-up uids that have no `user` row.
    verify_token() rejects a token whose account is gone, so here an unknown
    uid counts as an account at version 0. Tests of that rule opt out with
    @pytest.mark.real_accounts."""
    if request.node.get_closest_marker("real_accounts"):
        return
    from app.core import jwt_utilities

    real = jwt_utilities.token_version
    monkeypatch.setattr(jwt_utilities, "token_version", lambda uid: (lambda v: 0 if v is None else v)(real(uid)))


def pytest_configure(config):
    config.addinivalue_line("markers", "real_accounts: use the real account lookup in verify_token")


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
