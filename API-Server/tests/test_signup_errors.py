"""Signup must never show database errors to the caller (security review F16).

Run from the API-Server folder:  python -m pytest tests/test_signup_errors.py -q
"""
import os
import tempfile

os.environ.setdefault("GEMINI_API_KEY", "dummy")
os.environ["DATABASE_URI"] = f"sqlite:///{os.path.join(tempfile.mkdtemp(), 'signup.db')}"

from fastapi.testclient import TestClient

from app.cai import app

client = TestClient(app, base_url="http://localhost", raise_server_exceptions=False)
URL = "/api/v1/app/user/auth/signup"
FORM = {"fullname": "Test User", "email": "signup-test@example.com", "password": "Correct#Horse1"}


def test_duplicate_email_gets_a_clear_message_and_no_sql():
    first = client.post(URL, data=FORM)
    assert first.status_code == 200

    again = client.post(URL, data=FORM)
    assert again.status_code == 409
    text = again.text.lower()
    assert "already exists" in text
    for leak in ("sqlite", "integrityerror", "insert into", "pbkdf2", "parameters"):
        assert leak not in text, f"signup response leaks '{leak}'"
