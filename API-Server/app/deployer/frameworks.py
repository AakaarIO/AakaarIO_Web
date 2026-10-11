"""Pure build planning; shell commands are only executed inside sandbox containers."""

from dataclasses import dataclass
import json
import shlex

from .contracts import BuildConfig


@dataclass
class BuildPlan:
    framework: str
    image: str
    build: str
    start: list[str]
    port: int


def service_source(files, config: BuildConfig):
    """Select a self-contained service without exposing sibling sources to its build."""
    if config.root_directory == ".":
        return files
    prefix = config.root_directory + "/"
    scoped = {
        name[len(prefix) :]: value
        for name, value in files.items()
        if name.startswith(prefix)
    }
    if not scoped:
        raise ValueError("Service root directory contains no source files")
    return scoped


def plan(files, config: BuildConfig, settings):
    files = service_source(files, config)
    if "Dockerfile" in files:
        raise ValueError(
            "Custom Dockerfiles require a dedicated build-provider adapter"
        )
    package = json.loads(files.get("package.json", "{}"))
    if not isinstance(package, dict):
        raise ValueError("package.json must be an object")
    deps = {**package.get("dependencies", {}), **package.get("devDependencies", {})}
    kind = config.framework
    if kind == "auto":
        kind = (
            "next"
            if "next" in deps
            else "vite"
            if "vite" in deps
            else "node"
            if package
            else "python"
            if "requirements.txt" in files
            else "static"
        )
    build, image = [], settings.node_image
    if kind in {"next", "vite", "node"}:
        if not package or "package-lock.json" not in files:
            raise ValueError(
                "Node applications require package.json and package-lock.json for npm ci"
            )
        if (
            "build" not in package.get("scripts", {})
            and kind in {"next", "vite"}
            and not config.build_command
        ):
            raise ValueError("This framework requires a build script or build_command")
        build.append("npm ci --no-fund --no-audit")
        build.append(
            config.build_command
            or ("npm run build" if "build" in package.get("scripts", {}) else "true")
        )
    if kind == "static":
        if "index.html" not in files:
            raise ValueError("Static sites require index.html")
        image = settings.python_image
        start = [
            "python",
            "-m",
            "http.server",
            str(config.port),
            "--bind",
            "0.0.0.0",
            "--directory",
            "/workspace",
        ]
    elif kind == "vite" or (kind == "next" and config.next_output == "static"):
        # Our fixed static server is placed outside customer source and included in the artifact.
        output = (
            "out"
            if kind == "next" and config.output_directory == "dist"
            else config.output_directory
        )
        build.append("test -f " + shlex.quote(output + "/index.html"))
        start = [
            "node",
            "/opt/aakaar-static.cjs",
            output,
            str(config.port),
        ]
    elif kind in {"next", "node"}:
        command = config.start_command or (
            f"npx --no-install next start -H 0.0.0.0 -p {config.port}"
            if kind == "next"
            else "npm start"
        )
        if (
            kind == "node"
            and not config.start_command
            and "start" not in package.get("scripts", {})
        ):
            raise ValueError("Node services require a start script or start_command")
        start = ["sh", "-lc", command]
    elif kind == "python":
        image = settings.python_image
        if "requirements.txt" not in files or not config.start_command:
            raise ValueError(
                "Python services require hashed requirements.txt and an explicit start_command"
            )
        build.append(
            "python -m venv /workspace/.venv && /workspace/.venv/bin/pip install --require-hashes -r requirements.txt"
        )
        build.append(config.build_command or "true")
        start = [
            "sh",
            "-lc",
            ". /workspace/.venv/bin/activate && exec " + config.start_command,
        ]
    else:
        raise ValueError("Unsupported framework")
    if kind == "static" and config.build_command:
        raise ValueError(
            "Static source does not accept build commands; select a framework"
        )
    if config.test_command:
        build.append(config.test_command)
    return BuildPlan(
        kind, image, "set -eu\n" + "\n".join(build or ["true"]), start, config.port
    )
