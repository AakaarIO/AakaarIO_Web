"""Signup must never show database errors to the caller (security review F16).

Run from the API-Server folder:  python -m pytest tests/test_signup_errors.py -q
"""
import os
import tempfile
from uuid import uuid4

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


def test_signup_and_login_accept_json_requests():
    email = f"json-{uuid4().hex}@example.com"
    password = "Correct#Horse1"
    signup = client.post(URL, json={"fullname": "JSON User", "email": email, "password": password})
    assert signup.status_code == 200

    login = client.post("/api/v1/app/user/auth/login", json={"email": email, "password": password})
    assert login.status_code == 200
    assert login.json().get("token")


def test_invalid_auth_request_does_not_echo_password():
    secret = "Never-return-this-password!"
    response = client.post(URL, json={"fullname": "Test User", "email": "not-an-email", "password": secret})
    assert response.status_code == 422
    assert response.json()["detail"]["message"] == "Provide a full name, a valid email address, and a password."
    assert secret not in response.text
