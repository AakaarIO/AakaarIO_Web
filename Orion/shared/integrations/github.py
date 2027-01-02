"""GitHub App client: connect an account, then work with issues and boards.

Connecting uses GitHub's sign-in page rather than the install redirect, whose
`installation_id` GitHub itself warns can be spoofed. The person's own token is
used once, to list the installations and repositories *they* can reach, and is
then thrown away. Everything after that uses a one-hour installation token the
app signs for, held in memory only.
"""

from __future__ import annotations

import base64
import binascii
import re
import time
from datetime import UTC, datetime
from typing import Any
from urllib.parse import quote, urlencode

import httpx
import jwt

from shared.auth_rbac.keys import token_key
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
    method: str,
    url: str,
    token: str,
    what: str,
    *,
    json: object = None,
    params: Any = None,
    accept: str = "application/vnd.github+json",
) -> Any:
    headers = {
        "Accept": accept,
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
            {"iat": now - 60, "exp": now + 540, "iss": s.github_client_id},
            token_key(key, "RS256"),
            algorithm="RS256",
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


# ── reading, for Nova ─────────────────────────────────────────────────────
# Read-only, and everything is cut to a size a model can use.
MAX_FILE = 20_000
_SECRET = re.compile(
    r"(^|/)(\.env(\..+)?|id_(rsa|dsa|ecdsa|ed25519)|[^/]+\.(pem|key|p12|pfx|jks))$", re.I
)


def web_url() -> str:
    return get_settings().github_web_url.rstrip("/")


def board_page(account: str, account_type: str, number: int) -> str:
    return f"{'orgs' if account_type == 'Organization' else 'users'}/{account}/projects/{number}"


def _who(user: dict[str, Any] | None) -> str | None:
    return (user or {}).get("login")


async def activity(installation_id: int, repo: str, since: datetime) -> dict[str, Any]:
    iso = since.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    commits = await _act(
        installation_id, "GET", f"/repos/{repo}/commits", "read the commits",
        params={"since": iso, "per_page": 50},
    )  # fmt: skip
    pulls = await _act(
        installation_id, "GET", f"/repos/{repo}/pulls", "read the pull requests",
        params={"state": "all", "sort": "updated", "direction": "desc", "per_page": 50},
    )  # fmt: skip

    def pull(p: dict[str, Any]) -> dict[str, Any]:
        return {
            "number": p["number"], "title": p["title"], "by": _who(p.get("user")),
            "url": p["html_url"], "draft": bool(p.get("draft")), "merged": p.get("merged_at"),
            "opened": p["created_at"],
        }  # fmt: skip

    return {
        "commits": [
            {
                "message": c["commit"]["message"].splitlines()[0][:200]
                if c["commit"]["message"]
                else "",
                "by": _who(c.get("author")) or (c["commit"].get("author") or {}).get("name"),
                "at": (c["commit"].get("author") or {}).get("date"),
                "url": c["html_url"],
            }
            for c in commits
        ],
        "merged_pull_requests": [pull(p) for p in pulls if (p.get("merged_at") or "") >= iso],
        "open_pull_requests": [pull(p) for p in pulls if p["state"] == "open"][:25],
    }


async def issues(installation_id: int, repo: str, state: str, label: str) -> list[dict[str, Any]]:
    rows = await _act(
        installation_id, "GET", f"/repos/{repo}/issues", "read the issues",
        params={"state": state, "per_page": 40, **({"labels": label} if label else {})},
    )  # fmt: skip
    return [
        {
            "number": r["number"], "title": r["title"], "state": r["state"], "url": r["html_url"],
            "by": _who(r.get("user")), "assigned_to": [_who(a) for a in r.get("assignees") or []],
            "labels": [x["name"] for x in r.get("labels") or [] if isinstance(x, dict)],
            "opened": r["created_at"], "text": (r.get("body") or "")[:400],
        }
        for r in rows
        if "pull_request" not in r
    ]  # fmt: skip


async def search_code(installation_id: int, repo: str, text: str) -> list[dict[str, Any]]:
    # Quoted, so words can't turn into qualifiers such as repo:someone/else.
    words = re.sub(r'["\\]', " ", text).strip()[:150]
    if not words:
        return []
    got = await _act(
        installation_id, "GET", "/search/code", "search the code",
        params={"q": f'"{words}" repo:{repo}', "per_page": 12},
        accept="application/vnd.github.text-match+json",
    )  # fmt: skip
    return [
        {
            "path": i["path"],
            "url": i["html_url"],
            "snippets": [m["fragment"][:500] for m in (i.get("text_matches") or [])[:2]],
        }
        for i in got.get("items") or []
        if str((i.get("repository") or {}).get("full_name", "")).lower() == repo.lower()
        and not _SECRET.search(i["path"])
    ]


async def read_path(installation_id: int, repo: str, path: str) -> dict[str, Any]:
    parts = [p for p in path.strip().split("/") if p]
    if any(p in (".", "..") for p in parts):  # would climb out of this repository
        raise GithubError("That isn't a path inside the repository")
    clean = "/".join(parts)
    if _SECRET.search(clean):
        raise GithubError("Nova doesn't open files that usually hold secrets")
    got = await _act(
        installation_id, "GET", f"/repos/{repo}/contents/{quote(clean)}", "open that path"
    )
    if isinstance(got, list):
        return {
            "folder": clean or "/",
            "entries": [f"{e['name']}/" if e["type"] == "dir" else e["name"] for e in got[:200]],
        }
    if got.get("encoding") != "base64":
        raise GithubError("That file is too large to read")
    try:
        text = base64.b64decode(got.get("content") or "").decode("utf-8")
    except (binascii.Error, UnicodeDecodeError) as exc:
        raise GithubError("That file isn't text") from exc
    return {
        "file": clean, "url": got["html_url"], "text": text[:MAX_FILE],
        "cut_short": len(text) > MAX_FILE,
    }  # fmt: skip


def _plain(value: Any) -> str | None:
    """A field's value as text; GitHub wraps some of them ({"name": {"raw": …}})."""
    while isinstance(value, dict):
        value = value.get("name") or value.get("raw") or value.get("title")
    return str(value) if value is not None else None


async def board_items(
    installation_id: int, account: str, account_type: str, board: int
) -> list[dict[str, Any]]:
    base = f"{_boards_path(account, account_type)}/{board}"
    what = "read the project board"
    fields = await _act(installation_id, "GET", f"{base}/fields", what, params={"per_page": 100})
    wanted = [f for f in fields if f.get("name") in ("Title", "Status")]
    rows = await _act(
        installation_id, "GET", f"{base}/items", what,
        params={"per_page": 100, **({"fields": ",".join(str(f["id"]) for f in wanted)} if wanted else {})},
    )  # fmt: skip
    out = []
    for r in rows:
        if r.get("archived_at"):
            continue
        content = r.get("content") or {}
        have = {f.get("name"): _plain(f.get("value")) for f in r.get("fields") or []}
        url = content.get("html_url") or ""
        found = re.match(re.escape(web_url()) + r"/([^/]+/[^/]+)/", url)
        out.append(
            {
                "title": content.get("title") or have.get("Title") or "Untitled",
                "status": have.get("Status"),
                "type": r.get("content_type"),
                "state": content.get("state"),
                "url": url or None,
                # None only for a draft, which belongs to no repository
                "repository": found[1]
                if found
                else (None if r.get("content_type") == "DraftIssue" else "?"),
            }
        )
    return out


# ── tracking: commits, branches, pull requests, issues ────────────────────
# Rows in the shape ORION stores (see apps/crm_api/services/github_track.py).
# Lists are paged and capped, so a huge repository costs a bounded number of calls.
MAX_ROWS = 300


def _at(value: Any) -> datetime | None:
    if not value:
        return None
    return datetime.fromisoformat(str(value).replace("Z", "+00:00")).astimezone(UTC)


def _first_line(message: str | None) -> str:
    return (message or "").strip().splitlines()[0][:300] if (message or "").strip() else ""


async def _act_pages(
    installation_id: int, path: str, what: str, params: dict[str, Any], cap: int
) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    per = min(100, cap)
    for page in range(1, cap // per + 2):
        rows = await _act(
            installation_id, "GET", path, what, params={**params, "per_page": per, "page": page}
        )
        if not isinstance(rows, list):
            break
        out += rows
        if len(rows) < per or len(out) >= cap:
            break
    return out[:cap]


def commit_row(c: dict[str, Any], branch: str | None = None) -> dict[str, Any]:
    """From the REST API (`/commits`) or a push event's `commits[]`."""
    inner = c.get("commit") or {}
    message = str((inner or c).get("message") or "")
    author = (inner.get("author") if inner else c.get("author")) or {}
    login = _who(c.get("author")) if inner else (c.get("author") or {}).get("username")
    return {
        "sha": str(c.get("sha") or c.get("id")),
        "author_login": (login or None) and str(login)[:100],
        "author_name": (str(author.get("name") or "")[:200]) or None,
        "title": _first_line(message),
        "message": message[:10_000],
        "committed_at": _at(author.get("date") or c.get("timestamp")),
        "url": str(c.get("html_url") or c.get("url") or "")[:400],
        "branch": branch,
    }


def pull_row(p: dict[str, Any]) -> dict[str, Any]:
    state = "merged" if p.get("merged_at") or p.get("merged") else str(p["state"])
    return {
        "number": int(p["number"]),
        "title": str(p.get("title") or "")[:300],
        "state": state,
        "draft": bool(p.get("draft")),
        "author": _who(p.get("user")),
        "head": str((p.get("head") or {}).get("ref") or "")[:255] or None,
        "base": str((p.get("base") or {}).get("ref") or "")[:255] or None,
        "url": str(p.get("html_url") or "")[:400],
        "opened_at": _at(p.get("created_at")),
        "changed_at": _at(p.get("updated_at")) or datetime.now(UTC),
        "merged_at": _at(p.get("merged_at")),
        "closed_at": _at(p.get("closed_at")),
        "body": str(p.get("body") or "")[:4000],  # read for task links, not stored
    }


def issue_row(i: dict[str, Any]) -> dict[str, Any]:
    return {
        "number": int(i["number"]),
        "title": str(i.get("title") or "")[:300],
        "state": str(i.get("state") or "open"),
        "author": _who(i.get("user")),
        "assignees": [a["login"] for a in i.get("assignees") or [] if a and a.get("login")],
        "labels": [
            x["name"] for x in i.get("labels") or [] if isinstance(x, dict) and x.get("name")
        ],
        "url": str(i.get("html_url") or "")[:400],
        "opened_at": _at(i.get("created_at")),
        "changed_at": _at(i.get("updated_at")) or datetime.now(UTC),
        "closed_at": _at(i.get("closed_at")),
    }


async def default_branch(installation_id: int, repo: str) -> str:
    got = await _act(installation_id, "GET", f"/repos/{repo}", "read the repository")
    return str(got.get("default_branch") or "main")


async def recent_commits(
    installation_id: int, repo: str, branch: str, since: datetime, cap: int = MAX_ROWS
) -> list[dict[str, Any]]:
    iso = since.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    rows = await _act_pages(
        installation_id, f"/repos/{repo}/commits", "read the commits",
        {"sha": branch, "since": iso}, cap,
    )  # fmt: skip
    return [commit_row(c, branch) for c in rows]


async def all_branches(
    installation_id: int, repo: str, cap: int = MAX_ROWS
) -> tuple[list[dict[str, Any]], bool]:
    """The branches, and whether that's all of them (not cut at `cap`)."""
    rows = await _act_pages(
        installation_id, f"/repos/{repo}/branches", "read the branches", {}, cap
    )
    return [
        {
            "name": str(b["name"])[:255],
            "head_sha": str((b.get("commit") or {}).get("sha") or "")[:40] or None,
            "protected": bool(b.get("protected")),
        }
        for b in rows
    ], len(rows) < cap


async def recent_pulls(installation_id: int, repo: str, cap: int = 200) -> list[dict[str, Any]]:
    rows = await _act_pages(
        installation_id, f"/repos/{repo}/pulls", "read the pull requests",
        {"state": "all", "sort": "updated", "direction": "desc"}, cap,
    )  # fmt: skip
    return [pull_row(p) for p in rows]


async def recent_issues(
    installation_id: int, repo: str, since: datetime | None = None, cap: int = MAX_ROWS
) -> list[dict[str, Any]]:
    params: dict[str, Any] = {"state": "all", "sort": "updated", "direction": "desc"}
    if since is not None:
        params["since"] = since.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    rows = await _act_pages(
        installation_id, f"/repos/{repo}/issues", "read the issues", params, cap
    )
    return [issue_row(i) for i in rows if "pull_request" not in i]


__all__ = [
    "MAX_ROWS",
    "GithubError",
    "NotConfiguredError",
    "activity",
    "add_to_board",
    "all_branches",
    "authorize_url",
    "board_items",
    "board_page",
    "boards",
    "client",
    "commit_row",
    "configured",
    "create_issue",
    "default_branch",
    "exchange_code",
    "find_issue",
    "get_issue",
    "install_url",
    "issue",
    "issue_row",
    "issues",
    "my_installations",
    "my_repositories",
    "pull_row",
    "read_path",
    "recent_commits",
    "recent_issues",
    "recent_pulls",
    "search_code",
    "update_issue",
    "web_url",
]
