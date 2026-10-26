# tests/conftest.py
# Adds API-Server root to Python path so imports work correctly
import sys
import os

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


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
    "integration",
]
