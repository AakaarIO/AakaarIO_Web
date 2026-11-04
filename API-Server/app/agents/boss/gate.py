# app/agents/boss/gate.py
#
# The Boss's quality gate. An agent saying "completed" is not evidence — the
# Boss inspects the actual files against the blueprint and the acceptance
# criteria. Every check names the agent RESPONSIBLE for a failure, so the fix
# goes to the right specialist: a frontend that calls an endpoint the backend
# never implemented is the backend's failure, not the frontend's.
#
#   agent_results       each specialist reported success
#   backend_scope /     each agent wrote only inside its own scope (ownership —
#   frontend_scope      no agent overwrites another's work)
#   backend_structure   TypeScript / JSON files are structurally sound
#   backend_schema      a Prisma model for every blueprint table
#   backend_contract    every blueprint endpoint is implemented
#   frontend_component  a usable GeneratedComponent
#   frontend_contract   the UI only calls endpoints in the contract
#   security            no secrets in any file
#   bundle_preflight    the deployable bundle passes the Deployer's pre-flight
#   acceptance          the UI covers the main entities            (advisory)
#   typescript_compile  needs a TypeScript toolchain — reported "not run"
#
# BLOCKING failures stop the release; ADVISORY ones are reported. Nothing is
# ever marked passed without having run.

from __future__ import annotations

import html
import re
from typing import Optional

from .specialists import backend_routes, balanced, frontend_calls

REACT = "18.3.1"
BABEL = "7.25.6"
TAILWIND = "4.0.0"


def _norm(path: str) -> str:
    p = re.sub(r"\{[^}]*\}|:[A-Za-z_]\w*|\$\{[^}]*\}", "*", (path or "/").strip().lower())
    p = re.sub(r"/+", "/", p).rstrip("/") or "/"
    return p


def _same(a: str, b: str) -> bool:
    """Same endpoint, allowing for an /api or /api/v1 mount prefix on either side."""
    a, b = _norm(a), _norm(b)

    def strip(p: str) -> str:
        return re.sub(r"^/api(/v\d+)?(?=/|$)", "", p) or "/"

    return a == b or strip(a) == strip(b)


def bundle(component: str, app_name: str) -> dict:
    """The Frontend agent's component as a static site the Deployer can serve."""
    title = html.escape(app_name or "App")[:80]
    html_content = f"""<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>{title}</title>
    <script src="https://unpkg.com/react@{REACT}/umd/react.production.min.js" crossorigin></script>
    <script src="https://unpkg.com/react-dom@{REACT}/umd/react-dom.production.min.js" crossorigin></script>
    <script src="https://unpkg.com/@babel/standalone@{BABEL}/babel.min.js"></script>
    <script src="https://unpkg.com/@tailwindcss/browser@{TAILWIND}"></script>
  </head>
  <body>
    <div id="root"></div>
    <script type="text/babel" data-presets="react" src="app.jsx"></script>
  </body>
</html>
"""
    app = ("const { useState, useEffect, useMemo, useRef, useCallback, useReducer } = React;\n\n"
           f"{component.strip()}\n\nReactDOM.createRoot(document.getElementById('root')).render(<GeneratedComponent />);\n")
    return {"index.html": html_content, "app.jsx": app}


def _check(key, label, status, detail="", responsible=None, severity="BLOCKING", fix=""):
    return {"key": key, "label": label, "status": status, "severity": severity, "responsible": responsible, "detail": str(detail)[:600], "fix_instruction": fix[:600]}


def run_gate(bp: dict, results: dict, files: dict) -> dict:
    """results: agent -> AgentResult dict · files: agent -> {path: text}. Returns the gate verdict."""
    checks = []
    be, fe = files.get("backend") or {}, files.get("frontend") or {}
    endpoints = [(e["method"].upper(), e["path"]) for e in bp.get("api_endpoints", [])]

    bad = [a for a in ("backend", "frontend") if (results.get(a) or {}).get("status") != "completed"]
    checks.append(_check("agent_results", "Agent results", "failed" if bad else "passed",
                         "; ".join(f"{a}: {(results.get(a) or {}).get('summary', 'no result')}" for a in bad) or "Backend and frontend returned structured results",
                         bad[0] if bad else None, fix="Return complete files in the required format."))

    # ownership: an agent writes only inside its own scope (it can't overwrite another agent's work)
    be_out = [p for p in be if p.startswith("frontend/")]
    fe_out = [p for p in fe if not p.startswith("frontend/")]
    checks.append(_check("backend_scope", "Scope (backend)", "failed" if be_out else "passed", f"Wrote outside its scope: {', '.join(be_out[:5])}" if be_out else "Only backend files",
                         "backend", fix="Write backend files only — frontend/** belongs to the Frontend agent."))
    checks.append(_check("frontend_scope", "Scope (frontend)", "failed" if fe_out else "passed", f"Wrote outside frontend/: {', '.join(fe_out[:5])}" if fe_out else "Only frontend/** files",
                         "frontend", fix="Write only under frontend/ — everything else belongs to the Backend agent."))

    # backend
    broken = [(p, balanced(c)) for p, c in be.items() if p.endswith((".ts", ".json"))]
    broken = [(p, w) for p, w in broken if w]
    checks.append(_check("backend_structure", "Backend structure", "failed" if broken or not be else "passed",
                         "; ".join(f"{p}: {w}" for p, w in broken[:5]) or (f"{len(be)} files structurally sound" if be else "No backend files"),
                         "backend", fix="Fix the unbalanced brackets / quotes in: " + ", ".join(p for p, _ in broken[:5]) if broken else "Generate the backend files."))
    schema = next((c for p, c in be.items() if p.endswith(".prisma")), None)
    if schema is None:
        checks.append(_check("backend_schema", "Database schema", "failed", "No prisma/schema.prisma file", "backend", fix="Add prisma/schema.prisma with a model for every table in the blueprint."))
    else:
        models = {m.lower() for m in re.findall(r"^\s*model\s+(\w+)\s*\{", schema, re.M)}
        want = [(t.get("entity") or t["name"]) for t in bp.get("db_tables", [])]
        missing = [w for w in want if w.lower().replace("_", "") not in {m.replace("_", "") for m in models} and w.lower().rstrip("s") not in {m.rstrip("s") for m in models}]
        checks.append(_check("backend_schema", "Database schema", "failed" if missing else "passed",
                             f"Missing Prisma models: {', '.join(missing)}" if missing else f"{len(models)} Prisma models cover the {len(want)} tables",
                             "backend", fix=f"Add Prisma models for: {', '.join(missing)} (columns as in the blueprint)."))
    routes = backend_routes(be)
    missing_ep = [f"{m} {p}" for m, p in endpoints if not any(rm == m and _same(rp, p) for rm, rp in routes)]
    checks.append(_check("backend_contract", "API contract (backend)", "failed" if missing_ep else "passed",
                         f"Not implemented: {', '.join(missing_ep[:8])}{' …' if len(missing_ep) > 8 else ''}" if missing_ep else f"All {len(endpoints)} contract endpoints implemented",
                         "backend", fix="Implement exactly these endpoints (same method and path, mounted so the full path matches): " + ", ".join(missing_ep[:20])))

    # frontend
    comp = fe.get("frontend/GeneratedComponent.jsx") or ""
    why = balanced(comp) if comp else "no component"
    ok_comp = bool(comp) and "GeneratedComponent" in comp and len(comp) >= 200 and not why
    checks.append(_check("frontend_component", "Frontend component", "passed" if ok_comp else "failed",
                         "GeneratedComponent is structurally sound" if ok_comp else ((why or "too short to be a complete component") if comp else "No component") + ("" if "GeneratedComponent" in comp else " · not named GeneratedComponent"),
                         "frontend", fix="Return one complete `function GeneratedComponent()` with balanced brackets, no imports and no export."))
    calls = frontend_calls(comp)
    not_in_contract = [c for c in calls if not any(_same(c, p) for _, p in endpoints)]
    contract_but_missing = [c for c in calls if c not in not_in_contract and not any(_same(c, rp) for _, rp in routes)]
    if not_in_contract:
        checks.append(_check("frontend_contract", "API contract (frontend)", "failed", f"Calls endpoints that aren't in the contract: {', '.join(not_in_contract)}", "frontend",
                             fix="Only call these endpoints: " + ", ".join(f"{m} {p}" for m, p in endpoints[:20])))
    elif contract_but_missing:
        checks.append(_check("frontend_contract", "API contract (frontend)", "failed", f"The UI calls {', '.join(contract_but_missing)} — in the contract, but the backend doesn't implement it", "backend",
                             fix="Implement the endpoints the UI depends on: " + ", ".join(contract_but_missing)))
    else:
        checks.append(_check("frontend_contract", "API contract (frontend)", "passed", f"{len(calls)} API call(s), all in the contract" if calls else "The UI makes no API calls (static data)"))

    # security: secrets anywhere (env files are expected to be examples only)
    from app.sitehost import scan as scanner

    owners = {}
    blob = {}
    for agent, fs in (("backend", be), ("frontend", fe)):
        for p, c in fs.items():
            blob[p] = (c or "").encode("utf-8")
            owners[p] = agent
    findings = [f for f in scanner.scan(blob) if f.sample != "not scanned"]
    envs = [p for p in blob if scanner.is_env_file(p) and not p.endswith((".example", ".sample"))]
    checks.append(_check("security", "Security (secrets)", "failed" if findings else "passed",
                         "; ".join(str(f) for f in findings[:4]) or "No secrets found in any file", owners.get(findings[0].path) if findings else None,
                         fix="Remove the hard-coded secret(s); read them from environment variables and ship only a .env.example."))
    if envs:
        checks.append(_check("env_files", "Environment files", "failed", f"{', '.join(envs)} would hold real secrets", owners.get(envs[0]), severity="ADVISORY",
                             fix="Rename to .env.example with placeholder values."))

    # the deployable bundle
    if ok_comp:
        from app.sitehost import engine as site

        an = site.analyze(bundle(comp, bp.get("app_name", "App")))
        checks.append(_check("bundle_preflight", "Deployable bundle", "passed" if an.get("ok") else "failed",
                             "Deployer.io pre-flight passed (static site)" if an.get("ok") else "; ".join(b["message"] for b in an.get("blockers", [])), "frontend",
                             fix="Keep the component self-contained: no imports, no external modules."))
    else:
        checks.append(_check("bundle_preflight", "Deployable bundle", "not_run", "Needs a valid component first", "frontend", severity="BLOCKING"))

    # acceptance (advisory)
    ents = [e for e in {(t.get("entity") or t["name"]) for t in bp.get("db_tables", [])} if e]
    missing_ui = [e for e in ents if comp and e.lower().rstrip("s") not in comp.lower()]
    checks.append(_check("acceptance", "Acceptance (UI covers entities)", "failed" if missing_ui else ("passed" if comp else "not_run"),
                         f"The UI never mentions: {', '.join(missing_ui)}" if missing_ui else f"The UI covers {len(ents)} entities", "frontend", severity="ADVISORY",
                         fix=f"Show the {', '.join(missing_ui)} data in the UI."))
    checks.append(_check("typescript_compile", "TypeScript compile", "not_run", "No TypeScript toolchain on this server — run `tsc --noEmit` in CI", "backend", severity="ADVISORY"))

    blocking = [c for c in checks if c["severity"] == "BLOCKING" and c["status"] != "passed"]
    responsible = sorted({c["responsible"] for c in blocking if c["responsible"]})
    return {"passed": not blocking, "checks": checks, "responsible": responsible,
            "feedback": {a: [c for c in blocking if c["responsible"] == a] for a in responsible}}


def render_feedback(failures: list) -> Optional[str]:
    if not failures:
        return None
    return "\n".join(f"- [{c['label']}] {c['detail']}\n  FIX: {c['fix_instruction'] or 'Make this check pass.'}" for c in failures)