# app/sitehost/projectcfg.py
#
# A project's own configuration, set by its owner:
#
#   Build settings   root directory, install / build command, output directory.
#                    They override what detect() guessed. Commands are argv
#                    lists (never run through a shell) and must start with a
#                    known tool, so a setting can't smuggle in `; rm -rf`.
#
#   Environment      variables per environment (preview / staging / production,
#   variables        or "all"), encrypted at rest (vault.py). They're passed to
#                    the BUILD only — a static site has no server to read them
#                    at runtime, so frameworks inline the public ones (VITE_*,
#                    NEXT_PUBLIC_* …) at build time. Variables marked secret
#                    are never shown again, are redacted from build logs, and
#                    a build whose output contains a secret's value is
#                    refused — so a server key can't leak into a public bundle.

from __future__ import annotations

import re
import shlex
from typing import Optional

from sqlmodel import Session, select

from app.sitehost import vault
from app.sitehost.models import ENVIRONMENTS, EnvVar, ProjectSettings, utcnow, iso
from app.sitehost.runtime import ctx

ENV_SCOPES = ("all", *ENVIRONMENTS)
KEY_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]{0,63}\Z")
# The build environment is built by the engine; these can't be overridden.
RESERVED = {"PATH", "HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "TEMP", "TMP", "TMPDIR", "SYSTEMROOT", "COMSPEC", "PATHEXT", "NODE_OPTIONS", "NPM_CONFIG_CACHE", "NPM_CONFIG_USERCONFIG", "CI"}
MAX_VARS = 100
MAX_VALUE = 32 * 1024
TOOLS = {"npm", "pnpm", "yarn", "npx", "node", "bun"}
PUBLIC_PREFIXES = ("VITE_", "NEXT_PUBLIC_", "REACT_APP_", "PUBLIC_", "NUXT_PUBLIC_", "GATSBY_")


class ConfigError(Exception):
    def __init__(self, code: str, message: str, status: int = 400):
        super().__init__(message)
        self.code, self.message, self.status = code, message, status


def _session() -> Session:
    return Session(ctx.engine)


# ── build settings ───────────────────────────────────────────────────────────
def _rel_dir(value: str, label: str) -> str:
    v = (value or "").strip().replace("\\", "/").strip("/")
    if not v:
        return ""
    if v.startswith(("/", "~")) or ":" in v or any(p in ("..", "") for p in v.split("/")) or len(v) > 200:
        raise ConfigError("INVALID_SETTING", f"{label} must be a folder inside the project, like “dist” or “apps/web”.")
    if not re.fullmatch(r"[A-Za-z0-9._@/-]+", v):
        raise ConfigError("INVALID_SETTING", f"{label} can only use letters, numbers and . _ - / @.")
    return v


def parse_command(value: str, label: str) -> list[str]:
    """'npm run build:prod' → ['npm', 'run', 'build:prod']; refuses shells and unknown tools."""
    v = (value or "").strip()
    if not v:
        return []
    if len(v) > 300 or re.search(r"[;&|`$<>\n\r]", v):
        raise ConfigError("INVALID_SETTING", f"{label} must be a single command (no ; & | ` $ < > — it isn't run through a shell).")
    try:
        argv = shlex.split(v, posix=True)
    except ValueError:
        raise ConfigError("INVALID_SETTING", f"{label} has unbalanced quotes.") from None
    if not argv or argv[0] not in TOOLS:
        raise ConfigError("INVALID_SETTING", f"{label} must start with one of: {', '.join(sorted(TOOLS))}.")
    return argv


def get_settings(owner: str, project_id: str) -> dict:
    with _session() as s:
        row = s.exec(select(ProjectSettings).where(ProjectSettings.owner_uid == owner, ProjectSettings.project_id == project_id)).first()
    if not row:
        return {"root_dir": "", "install_command": "", "build_command": "", "output_dir": "", "updated_at": None}
    return {"root_dir": row.root_dir, "install_command": row.install_command, "build_command": row.build_command, "output_dir": row.output_dir, "updated_at": iso(row.updated_at)}


def save_settings(owner: str, project_id: str, data: dict) -> dict:
    clean = {
        "root_dir": _rel_dir(data.get("root_dir", ""), "Root directory"),
        "output_dir": _rel_dir(data.get("output_dir", ""), "Output directory"),
        "install_command": " ".join(shlex.quote(a) for a in parse_command(data.get("install_command", ""), "Install command")),
        "build_command": " ".join(shlex.quote(a) for a in parse_command(data.get("build_command", ""), "Build command")),
    }
    with _session() as s:
        row = s.exec(select(ProjectSettings).where(ProjectSettings.owner_uid == owner, ProjectSettings.project_id == project_id)).first()
        row = row or ProjectSettings(owner_uid=owner, project_id=project_id)
        for k, v in clean.items():
            setattr(row, k, v)
        row.updated_at = utcnow()
        s.add(row)
        s.commit()
    return get_settings(owner, project_id)


def plan_for(files, owner: str, project_id: str):
    """detect(), honouring the owner's build settings. Returns (plan, notes)."""
    from app.sitehost.detect import detect

    cfg = get_settings(owner, project_id)
    notes: list[str] = []
    if cfg["root_dir"]:
        root = cfg["root_dir"] + "/"
        sub = {p[len(root):]: v for p, v in files.items() if p.startswith(root)}
        if not sub:
            raise ConfigError("ROOT_NOT_FOUND", f"The root directory “{cfg['root_dir']}” isn't in this upload.")
        plan = detect(sub)
        plan.root = root + plan.root
        notes.append(f"Root directory (from settings): {cfg['root_dir']}")
    else:
        plan = detect(files)
    if cfg["build_command"]:
        plan.build_argv = parse_command(cfg["build_command"], "Build command")
        if plan.mode == "static":  # a plain folder the owner wants built
            plan.mode = "build"
            plan.framework = "custom"
        if not plan.supported and plan.mode != "runtime":
            plan.supported, plan.reason = True, ""
        notes.append(f"Build command (from settings): {' '.join(plan.build_argv)}")
    if cfg["install_command"]:
        plan.install_argv = parse_command(cfg["install_command"], "Install command")
        notes.append(f"Install command (from settings): {' '.join(plan.install_argv)}")
    if cfg["output_dir"]:
        plan.output_dir = cfg["output_dir"]
        notes.append(f"Output directory (from settings): {cfg['output_dir']}")
    return plan, notes


# ── environment variables ───────────────────────────────────────────────────
def _public(row: EnvVar, value: Optional[str] = None) -> dict:
    out = {"id": row.id, "key": row.key, "env": row.env, "secret": row.secret, "updated_at": iso(row.updated_at)}
    if row.secret:
        out["value"] = None
        out["preview"] = vault.mask(value) if value is not None else "••••••••"
    else:
        out["value"] = value
    return out


def list_vars(owner: str, project_id: str) -> list[dict]:
    with _session() as s:
        rows = s.exec(select(EnvVar).where(EnvVar.owner_uid == owner, EnvVar.project_id == project_id).order_by(EnvVar.key, EnvVar.env)).all()  # type: ignore[arg-type]
        out = []
        for r in rows:
            try:
                value = vault.open_(r.value_enc)
            except vault.VaultError:
                value = None
            out.append(_public(r, value))
    return out


def set_var(owner: str, project_id: str, key: str, value: str, env: str = "all", secret: Optional[bool] = None) -> dict:
    key = (key or "").strip()
    if not KEY_RE.match(key):
        raise ConfigError("INVALID_KEY", "Names use letters, numbers and _, and can't start with a number (e.g. API_URL).")
    if key.upper() in RESERVED:
        raise ConfigError("RESERVED_KEY", f"{key} is set by the build environment and can't be changed.")
    if env not in ENV_SCOPES:
        raise ConfigError("INVALID_ENV", f"Environment must be one of: {', '.join(ENV_SCOPES)}.")
    if len(value or "") > MAX_VALUE:
        raise ConfigError("VALUE_TOO_LARGE", "Values can be up to 32 KB.")
    if secret is None:
        secret = not key.upper().startswith(PUBLIC_PREFIXES)
    try:
        sealed = vault.seal(value or "")
    except vault.VaultError as e:
        raise ConfigError("VAULT_UNAVAILABLE", str(e), 503) from None
    with _session() as s:
        row = s.exec(select(EnvVar).where(EnvVar.owner_uid == owner, EnvVar.project_id == project_id, EnvVar.env == env, EnvVar.key == key)).first()
        if not row:
            count = len(s.exec(select(EnvVar.id).where(EnvVar.owner_uid == owner, EnvVar.project_id == project_id)).all())
            if count >= MAX_VARS:
                raise ConfigError("TOO_MANY_VARS", f"A project can have up to {MAX_VARS} variables.", 409)
            row = EnvVar(owner_uid=owner, project_id=project_id, env=env, key=key, value_enc=sealed, secret=bool(secret))
        else:
            row.value_enc, row.secret, row.updated_at = sealed, bool(secret), utcnow()
        s.add(row)
        s.commit()
        s.refresh(row)
        return _public(row, value or "")


def delete_var(owner: str, project_id: str, var_id: int) -> None:
    with _session() as s:
        row = s.get(EnvVar, var_id)
        if not row or row.owner_uid != owner or row.project_id != project_id:
            raise ConfigError("NOT_FOUND", "Variable not found.", 404)
        s.delete(row)
        s.commit()


def build_env(owner: str, project_id: str, env: str) -> tuple[dict[str, str], list[str]]:
    """Variables for a build in `env` (specific beats "all") and the secret values to redact."""
    with _session() as s:
        rows = s.exec(select(EnvVar).where(EnvVar.owner_uid == owner, EnvVar.project_id == project_id, EnvVar.env.in_(["all", env]))).all()  # type: ignore[attr-defined]
    values: dict[str, str] = {}
    secrets: list[str] = []
    for r in sorted(rows, key=lambda r: 0 if r.env == "all" else 1):  # environment-specific last → wins
        v = vault.open_(r.value_enc)
        values[r.key] = v
        if r.secret and len(v) >= 6:
            secrets.append(v)
    return values, secrets


def redactor(secrets: list[str]):
    """line → line with every secret value replaced (longest first)."""
    ordered = sorted(set(secrets), key=len, reverse=True)

    def redact(line: str) -> str:
        for v in ordered:
            if v in line:
                line = line.replace(v, "[secret]")
        return line

    return redact
