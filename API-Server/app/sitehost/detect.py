# app/sitehost/detect.py
#
# What kind of project is this, and what does deploying it require?
#
# detect(files) returns a Plan. `mode` says how it must run:
#   static    files are served as they are (HTML/CSS/JS)
#   build     a build command produces static files (Vite, CRA, Next export)
#   runtime   needs a running server process (Next SSR, Express, Python, …)
#
# Only static and build are supported today. A project that needs a runtime is
# reported as such — never treated as static just to "make it deploy" — with
# `supported=False` and a reason the user can act on.
#
# Detection reads files only; it never executes anything from the project.

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from typing import Mapping, Optional

SERVER_DEPS = {"express", "fastify", "koa", "hapi", "@hapi/hapi", "@nestjs/core", "restify", "hono", "socket.io", "apollo-server", "@apollo/server"}
LOCKFILES = {"package-lock.json": "npm", "pnpm-lock.yaml": "pnpm", "yarn.lock": "yarn", "bun.lockb": "bun"}


@dataclass
class Plan:
    framework: str
    mode: str  # static | build | runtime
    supported: bool = True
    reason: str = ""  # human explanation (always set when unsupported)
    build_command: Optional[list[str]] = None  # run after install
    output_dir: str = "."  # relative to the project root (`root`)
    spa: bool = False  # serve index.html for unknown extension-less paths
    package_manager: str = "npm"
    root: str = ""  # sub-directory the project lives in ("" = upload root)
    # Full argv overrides from the project's build settings (projectcfg.py).
    build_argv: Optional[list[str]] = None
    install_argv: Optional[list[str]] = None
    notes: list[str] = field(default_factory=list)

    def public(self) -> dict:
        return {
            "framework": self.framework, "mode": self.mode, "supported": self.supported, "reason": self.reason,
            "output_dir": self.output_dir, "spa": self.spa, "package_manager": self.package_manager, "notes": self.notes,
        }


def _pkg(files: Mapping[str, bytes], prefix: str) -> Optional[dict]:
    raw = files.get(f"{prefix}package.json")
    if raw is None:
        return None
    try:
        data = json.loads(raw.decode("utf-8"))
        return data if isinstance(data, dict) else None
    except (UnicodeDecodeError, json.JSONDecodeError):
        return None


def _has(files: Mapping[str, bytes], prefix: str, *names: str) -> bool:
    return any(f"{prefix}{n}" in files for n in names)


def _text(files: Mapping[str, bytes], path: str) -> str:
    try:
        return files.get(path, b"").decode("utf-8", "replace")
    except Exception:  # noqa: BLE001
        return ""


def _manager(files: Mapping[str, bytes], prefix: str) -> str:
    for lock, name in LOCKFILES.items():
        if f"{prefix}{lock}" in files:
            return name
    return "npm"


def _root(files: Mapping[str, bytes]) -> str:
    """The project directory: the upload root, or the one folder that holds it."""
    markers = ("package.json", "index.html", "requirements.txt", "pyproject.toml", "Dockerfile")
    if any(m in files for m in markers):
        return ""
    tops = {p.split("/", 1)[0] for p in files if "/" in p}
    if len(tops) == 1:
        top = next(iter(tops))
        if any(f"{top}/{m}" in files for m in markers):
            return f"{top}/"
    return ""


def detect(files: Mapping[str, bytes]) -> Plan:
    root = _root(files)
    pkg = _pkg(files, root)
    notes: list[str] = []
    if root:
        notes.append(f"Project found in “{root.rstrip('/')}”.")

    # Several services side by side (frontend + backend) — a full-stack monorepo.
    if root == "" and any(p.startswith(("server/", "backend/", "api/")) for p in files) and pkg:
        notes.append("Backend code found next to the frontend.")

    if pkg:
        deps = {**(pkg.get("dependencies") or {}), **(pkg.get("devDependencies") or {})}
        scripts = pkg.get("scripts") or {}
        manager = _manager(files, root)

        if "next" in deps:
            cfg = next((_text(files, f"{root}{n}") for n in ("next.config.js", "next.config.mjs", "next.config.ts", "next.config.cjs") if f"{root}{n}" in files), "")
            if re.search(r"output\s*:\s*['\"]export['\"]", cfg):
                return Plan("nextjs-static", "build", build_command=["run", "build"], output_dir="out", package_manager=manager, root=root, notes=notes)
            full = _has(files, root, "prisma/schema.prisma") or any(p.startswith((f"{root}server/", f"{root}backend/")) for p in files)
            why = "This is a Next.js app that runs on a server (it isn't configured for static export)"
            if full:
                why += ", with a backend and database"
            return Plan(
                "nextjs", "runtime", supported=False, package_manager=manager, root=root, notes=notes,
                reason=why + ". Hosting server-side apps needs the application runtime, which isn't available yet. "
                "To deploy it now as a static site, add `output: 'export'` to next.config and remove server-only features.",
            )
        if "vite" in deps:
            return Plan("vite", "build", build_command=["run", "build"], output_dir="dist", spa=True, package_manager=manager, root=root, notes=notes)
        if "react-scripts" in deps:
            return Plan("create-react-app", "build", build_command=["run", "build"], output_dir="build", spa=True, package_manager=manager, root=root, notes=notes)
        if SERVER_DEPS & set(deps) or "server/index.ts" in files or (scripts.get("start") and "build" not in scripts and not _has(files, root, "index.html")):
            which = sorted(SERVER_DEPS & set(deps))
            return Plan(
                "node-server", "runtime", supported=False, package_manager=manager, root=root, notes=notes,
                reason=f"This is a Node.js server{f' ({which[0]})' if which else ''}. Hosting backend services needs the application runtime, which isn't available yet.",
            )
        if _has(files, root, "index.html"):
            # package.json beside a hand-written index.html: nothing to build.
            return Plan("static", "static", output_dir=".", package_manager=manager, root=root, notes=notes + ["package.json ignored — no build framework detected."])
        return Plan(
            "node", "runtime", supported=False, package_manager=manager, root=root, notes=notes,
            reason="This is a Node.js project, but no frontend build (Vite, Create React App, Next static export) or index.html was found, so there's nothing static to publish.",
        )

    if _has(files, root, "requirements.txt", "pyproject.toml", "Pipfile", "manage.py"):
        return Plan(
            "python", "runtime", supported=False, root=root, notes=notes,
            reason="This is a Python project. Hosting backend services needs the application runtime, which isn't available yet.",
        )
    if _has(files, root, "Dockerfile", "docker-compose.yml", "compose.yaml"):
        return Plan(
            "container", "runtime", supported=False, root=root, notes=notes,
            reason="This project is containerised. Running containers needs the application runtime, which isn't available yet.",
        )
    if _has(files, root, "index.html"):
        return Plan("static", "static", output_dir=".", root=root, notes=notes)

    htmls = sorted(p for p in files if p.endswith(".html"))
    return Plan(
        "unknown", "static", supported=False, root=root, notes=notes,
        reason=("There's no index.html at the top of the project" + (f" (found {htmls[0]} instead)" if htmls else "") + " and no recognised framework, so there's nothing to publish."),
    )
