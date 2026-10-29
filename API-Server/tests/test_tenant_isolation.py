"""Cross-tenant and anonymous-access sweep of the whole API (QA phase 3).

Runs tests/security/tenant_sweep.py in its own process (it points the app at a
throwaway SQLite file before importing it, so real data is never touched).
User A creates resources in every module; user B — and then nobody at all —
calls every operation that takes an id in its path with A's ids.
"""
import os
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

# Site Host project ids are per-owner names: B asking for "alice-site" sees B's own
# (empty) project of that name, never A's. Those answers must stay empty.
OWN_NAMESPACE = re.compile(r"^2xx FOR B: \w+ /sitehost/projects/[^/]+/")
EMPTY = re.compile(r'(\[\]|null|"environments":\{\}|"root_dir":"")')
# Opening sharing on a canvas project id gives the caller a room of their own
# (its id is derived from caller + project id, app/api/canvas_sync.py), never
# A's — tests/test_canvas_ws.py proves B's room and key don't reach A's.
OWN_CANVAS_ROOM = re.compile(r'^2xx FOR B: POST /canvas/[^/]+/share 200 \{"projectId":"[^"]+","roomId":"r[0-9a-f]{40}","key":')

PUBLIC = {
    "GET /api/status", "GET /api/v1/app/design/health", "GET /api/v1/app/backend/niches", "GET /api/v1/app/agents/status",
    "GET /api/v1/app/blueprint/health", "GET /api/v1/app/catalog/templates", "GET /api/v1/app/catalog/assets",
    "GET /api/v1/app/catalog/facets", "GET /api/v1/app/pricing/book", "GET /api/v1/app/boss/workflow",
}


def test_no_cross_tenant_or_anonymous_access():
    env = {**os.environ, "PYTHONIOENCODING": "utf-8"}
    env.pop("DATABASE_URI", None)
    out = subprocess.run([sys.executable, str(ROOT / "tests" / "security" / "tenant_sweep.py")], cwd=ROOT,
                         capture_output=True, text=True, env=env, timeout=900).stdout
    lines = out.splitlines()
    tried = next(int(m.group(1)) for line in lines if (m := re.match(r"B tried (\d+) operations", line)))
    assert tried > 150, f"the sweep only reached {tried} operations — resources weren't created"

    leaks = [line for line in lines if line.startswith("2xx FOR B:") and not (OWN_NAMESPACE.match(line) and EMPTY.search(line))
             and not OWN_CANVAS_ROOM.match(line)]
    assert not leaks, "user B got a 2xx on user A's resources:\n" + "\n".join(leaks)

    anon = {line.removeprefix("ANON 2xx: ").strip() for line in lines if line.startswith("ANON 2xx:")}
    assert anon <= PUBLIC, f"operations answering without sign-in that aren't meant to be public: {sorted(anon - PUBLIC)}"
