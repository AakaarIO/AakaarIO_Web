# tests/conftest.py
# Adds API-Server root to Python path so imports work correctly
import sys
import os

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

# Tests are not a deployment: no production secret checks (app/core/config.py).
os.environ.setdefault("ENVIRONMENT", "test")
