# app/sitehost/gitdeploy.py
#
# Deploying from Git (GitHub): pick a repository and branch, deploy an exact
# commit, and deploy automatically on every push.
#
#   fetch(repo, ref)   resolves the branch / tag / SHA to a commit SHA, then
#                      downloads that commit's tarball (size-capped while
#                      streaming) and unpacks it in memory: regular files only,
#                      no links, no absolute or ".." paths, dependency folders
#                      and real .env files left out. The deployment records the
#                      SHA, so every release maps to one exact commit.
#   link               a project ↔ repository connection: production branch,
#                      whether other branches get preview deployments, an
#                      optional sub-folder (monorepos), an optional GitHub
#                      token (private repos), and a webhook secret.
#   webhook            POST /hooks/github/{link_id}. The body's HMAC-SHA256
#                      (X-Hub-Signature-256) must match the link's secret.
#                      A push to the production branch deploys to production;
#                      a push to another branch deploys to preview (if on).
#                      The idempotency key is the commit + environment, so
#                      GitHub's redeliveries never deploy twice.
#
# Webhooks need the API reachable from GitHub (a public URL); on localhost use
# "Deploy now" with a branch instead.

from __future__ import annotations

import base64
import hashlib
import hmac
import io
import re
import secrets
import tarfile
from typing import Optional

import httpx
from sqlmodel import Session, select

from app.sitehost import providers, vault
from app.sitehost.models import GitLink, iso
from app.sitehost.runtime import ctx

GH = "https://api.github.com"
REPO_RE = re.compile(r"^(?:https?://)?(?:www\.)?(?:github\.com/)?([A-Za-z0-9_.-]{1,100})/([A-Za-z0-9_.-]{1,100}?)(?:\.git)?/?\Z")
REF_RE = re.compile(r"^[A-Za-z0-9._/-]{1,200}\Z")
SKIP_DIRS = {"node_modules", ".git", ".next", ".svelte-kit", ".turbo", ".cache", "__pycache__", ".venv", "venv"}


class GitError(Exception):
    def __init__(self, code: str, message: str, status: int = 400):
        super().__init__(message)
        self.code, self.message, self.status = code, message, status


def _session() -> Session:
    return Session(ctx.engine)


def client(**kw) -> httpx.Client:
    """Swappable in tests (MockTransport)."""
    return httpx.Client(timeout=30.0, follow_redirects=True, **kw)


def parse_repo(value: str) -> str:
    m = REPO_RE.match((value or "").strip())
    if not m or m.group(2) in (".", ".."):
        raise GitError("INVALID_REPO", "Enter a GitHub repository like owner/name or https://github.com/owner/name.")
    return f"{m.group(1)}/{m.group(2)}"


def _clean_sub(sub: str) -> str:
    sub = (sub or "").strip().strip("/")
    if sub and (any(p in ("", ".", "..") for p in sub.split("/")) or not re.fullmatch(r"[A-Za-z0-9._@/-]+", sub)):
        raise GitError("INVALID_SUBDIR", "The folder must be a path inside the repository, like “apps/web”.")
    return sub


def _headers(token: Optional[str]) -> dict:
    h = {"Accept": "application/vnd.github+json", "User-Agent": "Aakaar-Deployer"}
    if token:
        h["Authorization"] = f"Bearer {token}"
    return h


def _gh_error(r: httpx.Response, repo: str) -> GitError:
    if r.status_code == 404:
        return GitError("REPO_NOT_FOUND", f"Couldn't find {repo} (or that branch). If it's private, connect a GitHub token with access to it.", 404)
    if r.status_code in (403, 429):
        return GitError("GITHUB_RATE_LIMITED", "GitHub's rate limit was reached — connect a GitHub token, or try again later.", 429)
    return GitError("GITHUB_ERROR", f"GitHub answered {r.status_code}.", 502)


def branches(repo: str, token: Optional[str] = None) -> list[dict]:
    repo = parse_repo(repo)
    with client() as c:
        try:
            info = c.get(f"{GH}/repos/{repo}", headers=_headers(token))
            if info.status_code != 200:
                raise _gh_error(info, repo)
            r = c.get(f"{GH}/repos/{repo}/branches", params={"per_page": 100}, headers=_headers(token))
        except httpx.HTTPError as e:
            raise GitError("GITHUB_UNREACHABLE", f"Couldn't reach GitHub ({type(e).__name__}).", 502) from None
    if r.status_code != 200:
        raise _gh_error(r, repo)
    default = info.json().get("default_branch")
    return [{"name": b["name"], "sha": b.get("commit", {}).get("sha"), "default": b["name"] == default} for b in r.json()]


def fetch(repo: str, ref: str, token: Optional[str] = None, subdir: str = "") -> tuple[dict[str, object], str]:
    """(files in the deploy API's format, commit sha) for repo@ref."""
    repo = parse_repo(repo)
    ref = (ref or "").strip()
    if not REF_RE.match(ref) or ".." in ref:
        raise GitError("INVALID_REF", "That branch, tag or commit name isn't valid.")
    sub = _clean_sub(subdir)
    cap = int(ctx.max_total_bytes * 1.5) + 1_000_000  # compressed archive budget
    with client() as c:
        try:
            r = c.get(f"{GH}/repos/{repo}/commits/{ref}", headers=_headers(token))
            if r.status_code != 200:
                raise _gh_error(r, repo)
            sha = r.json()["sha"]
            buf = io.BytesIO()
            with c.stream("GET", f"{GH}/repos/{repo}/tarball/{sha}", headers=_headers(token)) as resp:
                if resp.status_code != 200:
                    raise _gh_error(resp, repo)
                for chunk in resp.iter_bytes():
                    buf.write(chunk)
                    if buf.tell() > cap:
                        raise GitError("TOO_LARGE", f"The repository archive is larger than this server accepts ({ctx.max_total_bytes // 1024 // 1024} MB of site files).", 413)
        except httpx.HTTPError as e:
            raise GitError("GITHUB_UNREACHABLE", f"Couldn't reach GitHub ({type(e).__name__}).", 502) from None
    buf.seek(0)
    files: dict[str, object] = {}
    total = 0
    try:
        with tarfile.open(fileobj=buf, mode="r:*") as tar:
            top = None  # GitHub's "<owner>-<repo>-<sha>" folder; everything must be inside it
            for m in tar:
                if not m.isreg():
                    continue  # no links, devices or directories
                comps = m.name.split("/")
                if comps[0] in ("", ".", "..") or m.name.startswith("/"):
                    continue
                top = top or comps[0]
                parts = comps[1:]
                if comps[0] != top or not parts or any(p in ("", ".", "..") for p in parts):
                    continue
                rel = "/".join(parts)
                if sub:
                    if not rel.startswith(sub + "/"):
                        continue
                    rel = rel[len(sub) + 1:]
                if any(p in SKIP_DIRS for p in rel.split("/")[:-1]):
                    continue
                name = rel.rsplit("/", 1)[-1].lower()
                if (name == ".env" or name.startswith(".env.")) and not name.endswith((".example", ".sample", ".template")):
                    continue
                if m.size > ctx.max_file_bytes:
                    raise GitError("FILE_TOO_LARGE", f"{rel} is larger than {ctx.max_file_bytes // 1024 // 1024} MB.", 413)
                total += m.size
                if total > ctx.max_total_bytes or len(files) >= ctx.max_files:
                    raise GitError("TOO_LARGE", "The repository is larger than this server accepts — set a sub-folder, or deploy the built output instead.", 413)
                data = tar.extractfile(m).read()  # type: ignore[union-attr]
                try:
                    files[rel] = data.decode("utf-8")
                except UnicodeDecodeError:
                    files[rel] = {"b64": base64.b64encode(data).decode("ascii")}
    except tarfile.TarError:
        raise GitError("ARCHIVE_INVALID", "GitHub's archive for that commit couldn't be read.", 502) from None
    if not files:
        raise GitError("EMPTY", f"No files found{f' in {sub}' if sub else ''} at that commit.", 422)
    return files, sha


# ── links ────────────────────────────────────────────────────────────────────
def _link_public(link: GitLink) -> dict:
    return {
        "id": link.id, "repo": link.repo, "subdir": link.subdir, "production_branch": link.production_branch,
        "preview_branches": link.preview_branches, "account_id": link.account_id, "last_commit": link.last_commit,
        "webhook_path": f"/api/v1/app/sitehost/hooks/github/{link.id}", "created_at": iso(link.created_at),
    }


def get_link(owner: str, project_id: str) -> Optional[dict]:
    with _session() as s:
        link = s.exec(select(GitLink).where(GitLink.owner_uid == owner, GitLink.project_id == project_id)).first()
        return _link_public(link) if link else None


def save_link(owner: str, project_id: str, data: dict) -> dict:
    repo = parse_repo(data.get("repo", ""))
    branch = (data.get("production_branch") or "main").strip()
    if not REF_RE.match(branch):
        raise GitError("INVALID_REF", "That branch name isn't valid.")
    account_id = data.get("account_id") or None
    token = providers.token_for(owner, account_id, "github") if account_id else None
    branches(repo, token)  # proves the repository is reachable with these credentials
    with _session() as s:
        link = s.exec(select(GitLink).where(GitLink.owner_uid == owner, GitLink.project_id == project_id)).first()
        new_secret = None
        if not link:
            new_secret = secrets.token_urlsafe(32)
            link = GitLink(owner_uid=owner, project_id=project_id, repo=repo, hook_secret_enc=vault.seal(new_secret))
        link.repo, link.production_branch = repo, branch
        link.preview_branches = bool(data.get("preview_branches", True))
        link.subdir = _clean_sub(data.get("subdir", ""))
        link.account_id = account_id
        link.project_name = (data.get("project_name") or link.project_name or repo.split("/")[1])[:80]
        s.add(link)
        s.commit()
        s.refresh(link)
        out = _link_public(link)
    if new_secret:
        out["webhook_secret"] = new_secret  # shown once
    return out


def remove_link(owner: str, project_id: str) -> None:
    with _session() as s:
        link = s.exec(select(GitLink).where(GitLink.owner_uid == owner, GitLink.project_id == project_id)).first()
        if not link:
            raise GitError("NOT_FOUND", "This project isn't connected to a repository.", 404)
        s.delete(link)
        s.commit()


def deploy(owner: str, project_id: str, ref: Optional[str] = None, env: Optional[str] = None, actor: str = "USER", idem: Optional[str] = None):
    """Deploy repo@ref of the project's link. Returns (deployment, created)."""
    from app.sitehost import engine

    with _session() as s:
        link = s.exec(select(GitLink).where(GitLink.owner_uid == owner, GitLink.project_id == project_id)).first()
        if not link:
            raise GitError("NOT_LINKED", "Connect a repository to this project first.", 409)
        link = GitLink.model_validate(link.model_dump())
    ref = ref or link.production_branch
    env = env or ("production" if ref == link.production_branch else "preview")
    token = providers.token_for(owner, link.account_id, "github") if link.account_id else None
    files, sha = fetch(link.repo, ref, token, link.subdir)
    dep, created = engine.create_deployment(
        owner, project_id, link.project_name or link.repo.split("/")[1], env, files,
        commit=sha[:40], idempotency_key=idem or f"git-{project_id}-{sha[:40]}-{env}"[:80], actor=actor,
    )
    with _session() as s:
        row = s.get(GitLink, link.id)
        if row:
            row.last_commit = sha
            s.add(row)
            s.commit()
    return dep, created, {"ref": ref, "sha": sha, "env": env}


def handle_webhook(link_id: str, body: bytes, signature: str, event: str) -> dict:
    """Verify and act on a GitHub webhook delivery."""
    with _session() as s:
        link = s.get(GitLink, link_id)
        if not link:
            raise GitError("NOT_FOUND", "Unknown webhook.", 404)
        link = GitLink.model_validate(link.model_dump())
    secret = vault.open_(link.hook_secret_enc)
    expected = "sha256=" + hmac.new(secret.encode("utf-8"), body, hashlib.sha256).hexdigest()
    if not signature or not hmac.compare_digest(expected, signature.strip()):
        raise GitError("BAD_SIGNATURE", "The webhook signature doesn't match.", 401)
    if event == "ping":
        return {"ok": True, "event": "ping"}
    if event != "push":
        return {"ok": True, "ignored": event}
    import json

    try:
        payload = json.loads(body)
    except ValueError:
        raise GitError("BAD_PAYLOAD", "The webhook body isn't JSON.") from None
    ref = str(payload.get("ref", ""))
    sha = str(payload.get("after", ""))
    if not ref.startswith("refs/heads/") or payload.get("deleted") or not re.fullmatch(r"[0-9a-f]{40}", sha):
        return {"ok": True, "ignored": "not a branch update"}
    branch = ref[len("refs/heads/"):]
    if branch == link.production_branch:
        env = "production"
    elif link.preview_branches:
        env = "preview"
    else:
        return {"ok": True, "ignored": f"pushes to {branch} aren't deployed"}
    dep, created, info = deploy(link.owner_uid, link.project_id, ref=sha, env=env, actor="GIT", idem=f"git-{link.project_id}-{sha}-{env}"[:80])
    return {"ok": True, "deployment_id": dep.id, "created": created, "env": env, "branch": branch, "sha": sha}
