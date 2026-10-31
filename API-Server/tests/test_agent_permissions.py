"""Agent permission boundaries (QA phase 4). Miso — the Maintenance Specialist —
monitors, diagnoses and hands off to Bolt; the backend must refuse every
mutating tool when called as Miso, and Miso's code must have no other route to
production (no direct imports of deploy/hosting code, no calling tools as Bolt)."""
import ast
from pathlib import Path

import pytest

from app.maintenance import crew_tools

MISO = Path(__file__).resolve().parent.parent / "app" / "maintenance" / "miso.py"
MUTATING = [name for name, (_, _, mutates) in crew_tools.TOOLS.items() if mutates]


def test_there_are_mutating_tools_to_guard():
    assert {"deploy_preview", "deploy_production", "rollback_release"} <= set(MUTATING)


@pytest.mark.parametrize("tool", MUTATING + ["read_release_files", "analyze_files", "no_such_tool"])
def test_miso_is_refused_and_audited(tool, monkeypatch):
    seen = []
    monkeypatch.setattr(crew_tools, "audit", lambda event, *a, **k: seen.append((event, k.get("tool"))))
    with pytest.raises(crew_tools.ToolForbidden):
        crew_tools.call("miso", tool, project_id="p1")
    assert ("MAINT_TOOL_FORBIDDEN", tool) in seen


def test_an_unknown_agent_gets_nothing():
    assert not any(crew_tools.allowed("intruder", t) for t in crew_tools.TOOLS)
    with pytest.raises(crew_tools.ToolForbidden):
        crew_tools.call("intruder", "probe", "https://example.com")


def test_miso_toolbox_has_only_read_only_tools():
    tb = crew_tools.toolbox("miso")
    for tool in MUTATING:
        assert not hasattr(tb, tool), f"Miso's toolbox exposes {tool}"


def test_miso_code_has_no_side_door_to_production():
    tree = ast.parse(MISO.read_text(encoding="utf-8"))
    imported = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.ImportFrom) and node.module:
            imported |= {f"{node.module}.{a.name}" for a in node.names} | {node.module}
        elif isinstance(node, ast.Import):
            imported |= {a.name for a in node.names}
    forbidden = [m for m in imported if m.startswith(("app.sitehost", "app.api.deployments", "app.agents.boss")) or m.endswith((".repair", "engine"))]
    assert not forbidden, f"miso.py imports production code directly: {forbidden}"

    # every tool call Miso makes is as "miso"
    for node in ast.walk(tree):
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) and node.func.attr in ("call", "toolbox"):
            if isinstance(node.func.value, ast.Name) and node.func.value.id == "crew_tools" and node.args:
                first = node.args[0]
                assert isinstance(first, ast.Constant) and first.value == "miso", f"miso.py line {node.lineno} acts as {ast.unparse(first)}"
