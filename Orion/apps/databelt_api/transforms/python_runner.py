"""Python transform engine.

`config["code"]` must define a top-level `transform(records)` function
returning a list of record dicts. Executed via `exec()` with a restricted
`__builtins__` — no `__import__`, `open`, `eval`, `exec`, `compile`,
`globals`/`locals`, or file/network access — inside this worker process,
the same containment level `quality.checks.check_custom_sql` uses for
user-authored SQL (global_rule 7: the worker process is the isolation
boundary; nothing here reaches outside it).

This is language-level restriction, not OS-level sandboxing (no per-job
container/seccomp profile) — flagged explicitly in PHASE_SUMMARY.md as a
later hardening item, not silently assumed to be bulletproof.
"""

from __future__ import annotations

from typing import Any

from apps.databelt_api.transforms.base import TransformError, TransformResult, TransformRunner

_ALLOWED_BUILTINS = (
    "abs",
    "all",
    "any",
    "bool",
    "dict",
    "enumerate",
    "float",
    "int",
    "isinstance",
    "len",
    "list",
    "max",
    "min",
    "range",
    "reversed",
    "round",
    "set",
    "sorted",
    "str",
    "sum",
    "tuple",
    "zip",
)


def _safe_builtins() -> dict[str, Any]:
    import builtins

    return {name: getattr(builtins, name) for name in _ALLOWED_BUILTINS}


DISABLED = (
    "Python transforms are switched off: tenant Python can't be contained inside the worker "
    "process (a restricted __builtins__ is escapable). Use the SQL or Polars engine."
)


class PythonTransformRunner(TransformRunner):
    def run(self, records: list[dict[str, Any]], *, config: dict[str, Any]) -> TransformResult:
        # Security review F1: object-graph tricks (().__class__.__base__.__subclasses__())
        # reach the real builtins from inside this exec, i.e. code execution on the
        # worker, which holds DB/vault/JWT credentials. Until an isolated runner
        # (network-less container / microVM) exists, the engine refuses to run.
        raise TransformError(DISABLED)

    def _unsafe_in_process_run(self, records: list[dict[str, Any]], *, config: dict[str, Any]) -> TransformResult:  # pragma: no cover - kept for an isolated runner to reuse
        code = config.get("code")
        if not code:
            raise TransformError("python transform requires config['code']")

        scope: dict[str, Any] = {"__builtins__": _safe_builtins()}
        try:
            exec(compile(code, "<pipeline-transform>", "exec"), scope)
        except Exception as exc:
            raise TransformError(f"invalid Python transform: {exc}") from exc

        transform_fn = scope.get("transform")
        if not callable(transform_fn):
            raise TransformError("python transform must define a `transform(records)` function")

        try:
            result = transform_fn(list(records))
        except Exception as exc:
            raise TransformError(f"python transform raised: {exc}") from exc

        if not isinstance(result, list) or not all(isinstance(row, dict) for row in result):
            raise TransformError("python transform must return a list of record dicts")

        return TransformResult(records=result)


__all__ = ["PythonTransformRunner"]
