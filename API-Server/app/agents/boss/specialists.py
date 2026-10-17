# app/agents/boss/specialists.py
#
# The specialist agents as the Boss sees them: each takes a scoped task (plus
# targeted feedback on a retry) and returns a structured AgentResult and its
# files — never just "done".
#
#   blueprint  architecture + task plan (app/agents/blueprint, its own checks)
#   backend    API + data layer: TypeScript / Express / Prisma files
#   frontend   UI: one React component (GeneratedComponent), packaged by the
#              Boss into a static bundle the Deployer can serve
#
# `tests` in a result are counts of checks actually run on the agent's own
# output (syntax / structure), not claims made by the model.

from __future__ import annotations

import re
from typing import Literal, Optional

from pydantic import BaseModel, Field

from app.agents.blueprint.schemas import BlueprintJSON, PlanConstraints

AgentName = Literal["blueprint", "backend", "frontend"]


class TestCounts(BaseModel):
    passed: int = 0
    failed: int = 0
    not_run: list[str] = Field(default_factory=list)


class AgentResult(BaseModel):
    """The communication contract every specialist returns to the Boss."""

    taskId: str
    agent: AgentName
    status: Literal["completed", "failed"]
    summary: str
    changedFiles: list[str] = Field(default_factory=list)
    tests: TestCounts = Field(default_factory=TestCounts)
    dependencies: list[str] = Field(default_factory=list)  # e.g. "POST /api/auth/login"
    knownIssues: list[str] = Field(default_factory=list)
    needsBossReview: bool = True


# ── shared static checks (also used by the Boss's gate) ─────────────────────
def balanced(code: str) -> Optional[str]:
    """Bracket balance outside strings / comments. None when balanced, else why."""
    pairs = {")": "(", "]": "[", "}": "{"}
    stack: list[tuple[str, int]] = []
    i, n, line = 0, len(code), 1
    while i < n:
        c = code[i]
        if c == "\n":
            line += 1
        if code.startswith("//", i):
            j = code.find("\n", i)
            i = n if j < 0 else j
            continue
        if code.startswith("/*", i):
            j = code.find("*/", i + 2)
            line += code[i:j].count("\n") if j > 0 else 0
            i = n if j < 0 else j + 2
            continue
        if c in "'\"`":
            q, i = c, i + 1
            while i < n and code[i] != q:
                if code[i] == "\\":
                    i += 1
                elif code[i] == "\n":
                    line += 1
                    if q != "`":
                        break
                i += 1
            i += 1
            continue
        if c in "([{":
            stack.append((c, line))
        elif c in ")]}":
            if not stack or stack[-1][0] != pairs[c]:
                return f"unexpected “{c}” on line {line}"
            stack.pop()
        i += 1
    return f"“{stack[-1][0]}” opened on line {stack[-1][1]} is never closed" if stack else None


ROUTE_RX = re.compile(r"""\b(?:router|app|r|api|[a-zA-Z]+Router)\.(get|post|put|patch|delete)\(\s*['"`]([^'"`]+)['"`]""")
MOUNT_RX = re.compile(r"""\.use\(\s*['"`]([^'"`]+)['"`]\s*,""")
FETCH_RX = re.compile(r"""fetch\(\s*[`'"]((?:https?://[^/`'"]+)?/[^`'"?]*)""")
MODEL_RX = re.compile(r"^\s*model\s+(\w+)\s*\{", re.M)


def backend_routes(files: dict) -> list[tuple[str, str]]:
    """(METHOD, path) the backend implements, with router mount prefixes applied."""
    routes, mounts = [], {""}
    for code in files.values():
        mounts |= {m.rstrip("/") for m in MOUNT_RX.findall(code)}
    for code in files.values():
        for method, path in ROUTE_RX.findall(code):
            for m in mounts:
                routes.append((method.upper(), (m + ("" if path == "/" and m else path)) or "/"))
    return sorted(set(routes))


def frontend_calls(code: str) -> list[str]:
    return sorted({re.sub(r"^https?://[^/]+", "", p).replace("${", "{") for p in FETCH_RX.findall(code or "")})


# ── the runners ─────────────────────────────────────────────────────────────
def _feedback_block(feedback: Optional[str]) -> str:
    return f"\n\n--- CORRECTIONS REQUIRED (from the Boss's quality gate) ---\n{feedback}" if feedback else ""


async def run_blueprint(task_id: str, project_id: str, user_id: str, requirement: str, feedback: Optional[str]) -> tuple[AgentResult, dict, Optional[BlueprintJSON]]:
    from app.agents.blueprint.agent import run_blueprint_agent

    bp, _ = await run_blueprint_agent(requirement + _feedback_block(feedback), project_id=project_id, task_id=task_id, user_id=user_id, plan_config=PlanConstraints(), persist=False)
    dump = bp.model_dump(mode="json")
    return AgentResult(
        taskId=task_id, agent="blueprint", status="completed",
        summary=f"{bp.app_name}: {len(bp.db_tables)} tables, {len(bp.api_endpoints)} endpoints, {len(bp.pages)} pages",
        changedFiles=["blueprint.json"], dependencies=[f"{e.method} {e.path}" for e in bp.api_endpoints],
    ), {"blueprint.json": __import__("json").dumps(dump, indent=2)}, bp


def brief(bp: dict, requirement: str) -> str:
    tables = "; ".join(f"{t['name']}({', '.join(c['name'] for c in t.get('columns', [])[:8])})" for t in bp.get("db_tables", [])[:12])
    endpoints = ", ".join(f"{e['method']} {e['path']}" for e in bp.get("api_endpoints", [])[:30])
    return (f"{bp.get('description', requirement)}\nApp: {bp.get('app_name', 'App')}\nSystem type: {bp.get('system_type', 'CRUD_APP')}\n"
            f"Tables: {tables}\nAPI contract (implement / call EXACTLY these): {endpoints}")


async def run_backend(task_id: str, bp: dict, requirement: str, feedback: Optional[str]) -> tuple[AgentResult, dict]:
    from app.agents.boss.orchestrator import _backend_niche_for
    from app.core.backend_gen.backend_code_parser import parse_backend_files
    from app.core.backend_gen.backend_guide_reader import read_section
    from app.core.backend_gen.backend_prompt_builder import build_backend_prompt
    from app.core.frontend_gen import gemini_client

    niche = _backend_niche_for(bp)
    prompt = build_backend_prompt(description=brief(bp, requirement) + _feedback_block(feedback), niche=niche, guide_section=read_section(niche))
    files = {f["filename"]: f["code"] for f in parse_backend_files(await gemini_client.call_gemini(prompt, agent="backend_gen"))}
    passed = failed = 0
    issues = []
    for path, code in files.items():
        if path.endswith((".ts", ".json")):
            why = balanced(code)
            if why:
                failed += 1
                issues.append(f"{path}: {why}")
            else:
                passed += 1
    routes = backend_routes(files)
    return AgentResult(
        taskId=task_id, agent="backend", status="completed" if files else "failed",
        summary=f"{len(files)} files, {len(routes)} routes" if files else "No files could be parsed from the model's answer",
        changedFiles=sorted(files), tests=TestCounts(passed=passed, failed=failed, not_run=["TypeScript compile (no TypeScript toolchain on this server)"]),
        dependencies=[f"{m} {p}" for m, p in routes], knownIssues=issues,
    ), files


async def run_frontend(task_id: str, bp: dict, requirement: str, feedback: Optional[str], theme: str = "light") -> tuple[AgentResult, dict]:
    from app.agents.boss.orchestrator import _frontend_niche_for
    from app.core.frontend_gen import gemini_client
    from app.core.frontend_gen.code_parser import parse_gemini_response
    from app.core.frontend_gen.design_guide_reader import read_section
    from app.core.frontend_gen.prompt_builder import build_prompt

    niche = _frontend_niche_for(bp)
    prompt = build_prompt(description=brief(bp, requirement) + _feedback_block(feedback), niche=niche, design_section=read_section(niche), theme=theme)
    code, valid = parse_gemini_response(await gemini_client.call_gemini(prompt, agent="frontend_gen"))
    files = {"frontend/GeneratedComponent.jsx": code} if code else {}
    issues = []
    if code and not valid:
        issues.append("The component is too short or isn't named GeneratedComponent.")
    why = balanced(code) if code else "no code"
    if why:
        issues.append(f"GeneratedComponent.jsx: {why}")
    return AgentResult(
        taskId=task_id, agent="frontend", status="completed" if code else "failed",
        summary=f"React component, {len(code or '')} characters" if code else "No component could be extracted from the model's answer",
        changedFiles=sorted(files), tests=TestCounts(passed=int(bool(code and valid)) + int(bool(code and not why)), failed=int(bool(code) and not valid) + int(bool(why))),
        dependencies=frontend_calls(code or ""), knownIssues=issues,
    ), files
