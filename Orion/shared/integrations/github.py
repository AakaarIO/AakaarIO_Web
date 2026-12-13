"""GitHub App client: connect an account, then work with issues and boards.

Connecting uses GitHub's sign-in page rather than the install redirect, whose
`installation_id` GitHub itself warns can be spoofed. The person's own token is
used once, to list the installations and repositories *they* can reach, and is
then thrown away. Everything after that uses a one-hour installation token the
app signs for, held in memory only.
"""

from __future__ import annotations

import time
from datetime import UTC, datetime
from typing import Any
from urllib.parse import urlencode

import httpx
import jwt

from shared.config.settings import get_settings

API_VERSION = "2026-03-10"
TIMEOUT = 15.0
_tokens: dict[int, tuple[str, float]] = {}


class NotConfiguredError(Exception):
    """This server has no GitHub App set up."""


class GithubError(Exception):
    """GitHub said no. `retry` is true when trying later might work."""

    def __init__(self, message: str, *, retry: bool = False, status: int = 0) -> None:
        super().__init__(message)
        self.retry, self.status = retry, status
        self.got: dict[str, Any] | None = None  # what had already worked


def configured() -> bool:
    s = get_settings()
    return bool(
        s.github_client_id
        and s.github_client_secret.get_secret_value()
        and s.github_private_key.get_secret_value()
        and s.github_app_slug
    )


def _require() -> None:
    if not configured():
        raise NotConfiguredError("GitHub isn't set up on this server yet")


def client() -> httpx.AsyncClient:  # replaced in tests
    return httpx.AsyncClient(timeout=TIMEOUT, follow_redirects=True)


def _explain(status: int, what: str) -> str:
    return {
        401: "GitHub no longer accepts ORION's access. Connect GitHub again",
        403: f"GitHub didn't allow ORION to {what}. Check the app's permissions",
        404: f"GitHub couldn't find what ORION needed to {what}. The repository may have been removed from the app",
        410: "Issues are turned off for this repository on GitHub",
        422: f"GitHub wouldn't accept the request to {what}",
    }.get(status, f"GitHub couldn't {what} just now")


async def _send(
    method: str, url: str, token: str, what: str, *, json: object = None, params: Any = None
) -> Any:
    headers = {
        "Accept": "application/vnd.github+json",
        "Authorization": f"Bearer {token}",
        "X-GitHub-Api-Version": API_VERSION,
        "User-Agent": "ORION",
    }
    if not url.startswith("http"):
        url = get_settings().github_api_url.rstrip("/") + url
    try:
        async with client() as http:
            r = await http.request(method, url, headers=headers, json=json, params=params)
    except httpx.HTTPError as exc:
        raise GithubError("GitHub couldn't be reached", retry=True) from exc
    if r.is_success or r.status_code == 304:
        return r.json() if r.content else {}
    limited = r.status_code == 429 or (
        r.status_code == 403
        and (r.headers.get("x-ratelimit-remaining") == "0" or "retry-after" in r.headers)
    )
    if limited:
        raise GithubError("GitHub asked ORION to slow down", retry=True, status=r.status_code)
    raise GithubError(
        _explain(r.status_code, what), retry=r.status_code >= 500, status=r.status_code
    )


async def _pages(path: str, token: str, what: str, key: str) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for page in range(1, 11):  # up to 1,000
        got = await _send("GET", path, token, what, params={"per_page": 100, "page": page})
        rows = got[key]
        out += rows
        if len(rows) < 100:
            break
    return out


# ── connecting ────────────────────────────────────────────────────────────
def authorize_url(state: str, redirect_uri: str) -> str:
    _require()
    s = get_settings()
    query = urlencode(
        {"client_id": s.github_client_id, "redirect_uri": redirect_uri, "state": state}
    )
    return f"{s.github_web_url.rstrip('/')}/login/oauth/authorize?{query}"


def install_url() -> str:
    s = get_settings()
    return f"{s.github_web_url.rstrip('/')}/apps/{s.github_app_slug}/installations/new"


async def exchange_code(code: str, redirect_uri: str) -> str:
    """The person's own short-lived token. Use it, then forget it."""
    _require()
    s = get_settings()
    try:
        async with client() as http:
            r = await http.post(
                f"{s.github_web_url.rstrip('/')}/login/oauth/access_token",
                headers={"Accept": "application/json"},
                data={
                    "client_id": s.github_client_id,
                    "client_secret": s.github_client_secret.get_secret_value(),
                    "code": code,
                    "redirect_uri": redirect_uri,
                },
            )
    except httpx.HTTPError as exc:
        raise GithubError("GitHub couldn't be reached", retry=True) from exc
    token = r.json().get("access_token") if r.is_success else None
    if not token:
        raise GithubError("GitHub didn't complete the sign-in. Please try again")
    return str(token)


async def my_installations(user_token: str) -> list[dict[str, Any]]:
    slug = get_settings().github_app_slug
    rows = await _pages("/user/installations", user_token, "list your accounts", "installations")
    return [
        {
            "id": i["id"],
            "account": (i["account"] or {}).get("login") or (i["account"] or {}).get("slug") or "",
            "account_type": i.get("target_type") or "User",
        }
        for i in rows
        if i.get("app_slug") == slug and not i.get("suspended_at")
    ]


async def my_repositories(user_token: str, installation_id: int) -> list[dict[str, Any]]:
    """Repositories in the installation that *this person* can write to."""
    rows = await _pages(
        f"/user/installations/{int(installation_id)}/repositories",
        user_token,
        "list your repositories",
        "repositories",
    )
    return sorted(
        (
            {"id": r["id"], "name": r["full_name"], "private": bool(r.get("private"))}
            for r in rows
            if (r.get("permissions") or {}).get("push") and not r.get("archived")
        ),
        key=lambda r: str(r["name"]).lower(),
    )


# ── acting as the app ─────────────────────────────────────────────────────
async def _token(installation_id: int) -> str:
    _require()
    held = _tokens.get(installation_id)
    if held and held[1] > time.time():
        return held[0]
    s, now = get_settings(), int(time.time())
    key = s.github_private_key.get_secret_value().replace("\\n", "\n")
    try:
        app = jwt.encode(
            {"iat": now - 60, "exp": now + 540, "iss": s.github_client_id}, key, algorithm="RS256"
        )
    except (ValueError, TypeError, jwt.PyJWTError) as exc:
        raise NotConfiguredError("The GitHub App's private key on this server isn't valid") from exc
    got = await _send(
        "POST", f"/app/installations/{installation_id}/access_tokens", app, "open your account"
    )
    _tokens[installation_id] = (str(got["token"]), time.time() + 50 * 60)  # they last an hour
    return str(got["token"])


async def _act(installation_id: int, method: str, path: str, what: str, **kw: Any) -> Any:
    try:
        return await _send(method, path, await _token(installation_id), what, **kw)
    except GithubError as exc:
        if exc.status == 401:  # revoked early: sign for a new one, once
            _tokens.pop(installation_id, None)
            return await _send(method, path, await _token(installation_id), what, **kw)
        raise


def _boards_path(account: str, account_type: str) -> str:
    return f"/{'orgs' if account_type == 'Organization' else 'users'}/{account}/projectsV2"


async def boards(installation_id: int, account: str, account_type: str) -> list[dict[str, Any]]:
    rows = await _act(
        installation_id,
        "GET",
        _boards_path(account, account_type),
        "see your project boards",
        params={"per_page": 100},
    )
    return [
        {"number": b["number"], "title": b["title"]} for b in rows if b.get("state") != "closed"
    ]


async def add_to_board(
    installation_id: int, account: str, account_type: str, board: int, issue_id: int
) -> None:
    await _act(
        installation_id,
        "POST",
        f"{_boards_path(account, account_type)}/{board}/items",
        "add to the project board",
        json={"type": "Issue", "id": issue_id},
    )


def issue(data: dict[str, Any]) -> dict[str, Any]:
    """The parts of an issue ORION keeps."""
    return {
        "number": int(data["number"]),
        "id": int(data["id"]),
        "url": str(data["html_url"]),
        "state": str(data["state"]),
        "at": datetime.fromisoformat(str(data["updated_at"]).replace("Z", "+00:00")).astimezone(
            UTC
        ),
    }


async def create_issue(
    installation_id: int, repo: str, *, title: str, body: str, labels: list[str]
) -> dict[str, Any]:
    return issue(
        await _act(
            installation_id,
            "POST",
            f"/repos/{repo}/issues",
            "create the issue",
            json={"title": title, "body": body, "labels": labels},
        )
    )


async def find_issue(installation_id: int, repo: str, marker: str) -> dict[str, Any] | None:
    """An issue ORION already made, if an earlier attempt got that far."""
    rows = await _act(
        installation_id,
        "GET",
        f"/repos/{repo}/issues",
        "check for the issue",
        params={"state": "all", "sort": "created", "direction": "desc", "per_page": 100},
    )
    return next((issue(r) for r in rows if marker in (r.get("body") or "")), None)


async def get_issue(installation_id: int, repo: str, number: int) -> dict[str, Any]:
    return issue(
        await _act(installation_id, "GET", f"/repos/{repo}/issues/{number}", "read the issue")
    )


async def update_issue(
    installation_id: int, repo: str, number: int, fields: dict[str, Any]
) -> dict[str, Any]:
    return issue(
        await _act(
            installation_id,
            "PATCH",
            f"/repos/{repo}/issues/{number}",
            "update the issue",
            json=fields,
        )
    )


__all__ = [
    "GithubError",
    "NotConfiguredError",
    "add_to_board",
    "authorize_url",
    "boards",
    "client",
    "configured",
    "create_issue",
    "exchange_code",
    "find_issue",
    "get_issue",
    "install_url",
    "issue",
    "my_installations",
    "my_repositories",
    "update_issue",
]
