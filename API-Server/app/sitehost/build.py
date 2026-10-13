# app/sitehost/build.py
#
# Running a project's build.
#
# A build runs the project's own scripts (and its dependencies' install
# scripts) — i.e. untrusted code. It therefore goes through a `Sandbox`.
#
# The only sandbox implemented today is LocalProcessSandbox: an ordinary
# subprocess of this server. It is NOT a security boundary — the build can do
# anything this server's user can. Because of that, builds are refused unless
# SITEHOST_ALLOW_LOCAL_BUILDS is set, which should only be done on a machine
# where every project is trusted (your own laptop). A container sandbox
# (rootless, no network except the package registry, CPU/memory/pids limits,
# read-only root, tmpfs scratch) is the adapter needed before real tenants.
#
# What LocalProcessSandbox does do, to limit accidents:
#   • a scrubbed environment — none of the server's variables (SECRET_KEY,
#     API keys, DB URLs) reach the build; only PATH and what npm/node need
#   • a throwaway HOME and npm config files, so the user's ~/.npmrc registry
#     tokens aren't read
#   • dependency lifecycle scripts are not run (--ignore-scripts)
#   • a wall-clock timeout, an output cap, and cancellation
#   • the whole process tree is killed, not just the parent
#   • no console window on Windows

from __future__ import annotations

import os
import shutil
import signal
import subprocess
import threading
import time
from pathlib import Path
from typing import Callable, Optional, Protocol

from app.sitehost.detect import Plan

LogFn = Callable[[str, str], None]  # (stream, line)


class BuildError(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


class Sandbox(Protocol):
    def run(self, argv: list[str], cwd: Path, env: dict[str, str], timeout_s: int, on_line: Callable[[str], None], should_cancel: Callable[[], bool], log_cap_bytes: int) -> int:
        """Run argv in cwd, streaming output lines to on_line. Returns the exit code."""


def _kill_tree(proc: subprocess.Popen) -> None:
    try:
        if os.name == "nt":
            subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"], capture_output=True, creationflags=subprocess.CREATE_NO_WINDOW, timeout=15)
        else:
            os.killpg(os.getpgid(proc.pid), signal.SIGKILL)
    except Exception:  # noqa: BLE001 — already gone
        try:
            proc.kill()
        except Exception:  # noqa: BLE001
            pass


class LocalProcessSandbox:
    """Plain subprocess. See the module docstring: not a security boundary."""

    def run(self, argv, cwd, env, timeout_s, on_line, should_cancel, log_cap_bytes):
        resolved = shutil.which(argv[0], path=env.get("PATH", ""))
        if not resolved:
            raise BuildError("PACKAGE_MANAGER_MISSING", f"“{argv[0]}” wasn't found on the build server (is Node.js installed?).")
        argv = [resolved, *argv[1:]]
        kwargs: dict = {}
        if os.name == "nt":
            kwargs["creationflags"] = subprocess.CREATE_NO_WINDOW | subprocess.CREATE_NEW_PROCESS_GROUP
        else:
            kwargs["start_new_session"] = True
        proc = subprocess.Popen(
            argv, cwd=str(cwd), env=env, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, **kwargs
        )
        state = {"timed_out": False, "cancelled": False, "capped": False}
        written = 0

        def watchdog():
            deadline = time.monotonic() + timeout_s
            while proc.poll() is None:
                if time.monotonic() > deadline:
                    state["timed_out"] = True
                    _kill_tree(proc)
                    return
                if should_cancel():
                    state["cancelled"] = True
                    _kill_tree(proc)
                    return
                time.sleep(0.2)

        t = threading.Thread(target=watchdog, daemon=True)
        t.start()
        assert proc.stdout is not None
        for raw in iter(proc.stdout.readline, b""):
            line = raw.decode("utf-8", "replace").rstrip("\r\n")
            written += len(raw)
            if written > log_cap_bytes:
                if not state["capped"]:
                    state["capped"] = True
                    on_line(f"… output truncated after {log_cap_bytes // 1024} KB")
                    _kill_tree(proc)
                continue
            on_line(line)
        code = proc.wait()
        t.join(timeout=1)
        if state["timed_out"]:
            raise BuildError("BUILD_TIMEOUT", f"The build ran for more than {timeout_s} seconds and was stopped.")
        if state["cancelled"]:
            raise BuildError("CANCELLED", "The build was cancelled.")
        if state["capped"]:
            raise BuildError("BUILD_OUTPUT_TOO_LARGE", "The build printed more output than allowed and was stopped.")
        return code


def _scrubbed_env(home: Path, cache: Path) -> dict[str, str]:
    """The only environment a build sees."""
    env = {
        "PATH": os.environ.get("PATH", ""),
        "HOME": str(home),
        "USERPROFILE": str(home),
        "LOCALAPPDATA": str(home / "AppData" / "Local"),
        "TMPDIR": str(home / "tmp"),
        "TEMP": str(home / "tmp"),
        "TMP": str(home / "tmp"),
        "CI": "1",
        "NODE_ENV": "production",
        "npm_config_cache": str(cache),
        "npm_config_userconfig": str(home / ".npmrc"),
        "npm_config_globalconfig": str(home / ".npmrc-global"),
        "npm_config_update_notifier": "false",
        "NEXT_TELEMETRY_DISABLED": "1",
        "ASTRO_TELEMETRY_DISABLED": "1",
        "VITE_CJS_IGNORE_WARNING": "true",
    }
    # APPDATA is passed through on Windows: npm resolves some of its own
    # modules through the APPDATA npm folder and crashes at start-up ("Class
    # extends value undefined") if it points somewhere else. npm's config files
    # are still redirected above, so no registry tokens are read through it.
    for key in ("SystemRoot", "SYSTEMROOT", "COMSPEC", "PATHEXT", "windir", "NUMBER_OF_PROCESSORS", "PROCESSOR_ARCHITECTURE", "APPDATA"):
        if key in os.environ:
            env[key] = os.environ[key]
    (home / "AppData" / "Local").mkdir(parents=True, exist_ok=True)
    (home / "tmp").mkdir(parents=True, exist_ok=True)
    cache.mkdir(parents=True, exist_ok=True)
    return env


def _install_command(manager: str, has_lock: bool) -> list[str]:
    if manager == "npm":
        return ["npm", "ci" if has_lock else "install", "--ignore-scripts", "--no-audit", "--no-fund"]
    if manager == "pnpm":
        return ["pnpm", "install", "--frozen-lockfile" if has_lock else "--no-frozen-lockfile", "--ignore-scripts"]
    if manager == "yarn":
        return ["yarn", "install", "--frozen-lockfile", "--ignore-scripts"] if has_lock else ["yarn", "install", "--ignore-scripts"]
    raise BuildError("PACKAGE_MANAGER_UNSUPPORTED", f"The package manager “{manager}” isn't supported yet (npm, pnpm and yarn are).")


def run_build(
    plan: Plan,
    workdir: Path,
    scratch: Path,
    *,
    ctx,
    log: LogFn,
    should_cancel: Callable[[], bool],
    sandbox: Optional[Sandbox] = None,
    extra_env: Optional[dict[str, str]] = None,
) -> None:
    """Install dependencies and run the build in `workdir` (the project root).

    `extra_env` = the project's environment variables (projectcfg.build_env);
    reserved names were refused when they were saved.
    """
    if not ctx.allow_local_builds and sandbox is None and getattr(ctx, "sandbox", None) is None:
        raise BuildError(
            "BUILD_SANDBOX_UNAVAILABLE",
            "This project needs a build step, but this server has no isolated build environment yet, so it won't run project code. "
            "Static sites (a folder with index.html) deploy without a build. "
            "On a machine where you trust every project, set SITEHOST_ALLOW_LOCAL_BUILDS=true to enable builds.",
        )
    sandbox = sandbox or getattr(ctx, "sandbox", None) or LocalProcessSandbox()
    manager = plan.package_manager
    env = _scrubbed_env(scratch / "home", ctx.data_dir / ".cache" / manager)
    for k, v in (extra_env or {}).items():
        env.setdefault(k, v)  # the engine's own variables always win
    lock = {"npm": "package-lock.json", "pnpm": "pnpm-lock.yaml", "yarn": "yarn.lock"}.get(manager, "")
    has_lock = bool(lock) and (workdir / lock).exists()

    install = plan.install_argv or _install_command(manager, has_lock)
    build = plan.build_argv or [manager, *(plan.build_command or ["run", "build"])]
    steps = [("install", install), ("build", build)]
    for name, argv in steps:
        log("build", f"$ {' '.join(argv)}")
        started = time.monotonic()
        code = sandbox.run(argv, workdir, env, ctx.build_timeout_s, lambda line: log("build", line), should_cancel, ctx.build_log_cap_bytes)
        took = time.monotonic() - started
        if code != 0:
            raise BuildError("BUILD_FAILED" if name == "build" else "INSTALL_FAILED", f"“{name}” failed with exit code {code}. See the log above.")
        log("system", f"{name} finished in {took:.1f}s")
