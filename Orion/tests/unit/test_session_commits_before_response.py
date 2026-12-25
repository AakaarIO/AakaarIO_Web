"""Every route commits its database session before the response is sent (BUG-006).

FastAPI's default "request" scope runs a `yield` dependency's cleanup — the
session's commit — after the response has gone out. A client that re-read
straight away then saw the old data, and a failed commit was reported as
success. The test client waits for the whole request, so it can't catch a
regression; this walks every route's dependencies instead.
"""

from __future__ import annotations

from collections.abc import Iterator

import pytest
from fastapi.dependencies.models import Dependant
from fastapi.routing import APIRoute
from starlette.routing import Mount

from shared.db.session import get_session


def _session_deps(dependant: Dependant) -> Iterator[Dependant]:
    for dep in dependant.dependencies:
        if dep.call is get_session:
            yield dep
        yield from _session_deps(dep)


def _routes(routes: list) -> Iterator[APIRoute]:
    """Every served route: plain ones, those of included routers (FastAPI wraps
    them and builds the served route, with its real dependencies, lazily),
    and those of mounted apps. Matched by shape, not private class names.

    An included router hands out its routes in one of two shapes, by FastAPI
    version: ready-built (`effective_route_contexts`, which also builds the
    ones it keeps lazy until a request matches), or as candidates to walk."""
    for route in routes:
        if hasattr(route, "dependant"):
            yield route
        elif hasattr(route, "effective_route_contexts"):
            yield from _routes(list(route.effective_route_contexts()))
        elif hasattr(route, "effective_candidates"):
            yield from _routes(route.effective_candidates())
        elif isinstance(route, Mount):
            yield from _routes(getattr(route.app, "routes", None) or route.routes or [])


@pytest.mark.parametrize("module", ["apps.crm_api.main", "apps.databelt_api.main"])
def test_every_route_commits_before_responding(module: str) -> None:
    app = __import__(module, fromlist=["app"]).app
    checked, wrong = 0, []
    for route in _routes(app.routes):
        for dep in _session_deps(route.dependant):
            checked += 1
            if dep.scope != "function":
                methods = sorted(getattr(route, "methods", None) or [])
                wrong.append(f"{methods} {getattr(route, 'path', '?')}")
    assert checked > 0, "no route uses get_session — the check found nothing to check"
    assert not wrong, f'declare Depends(get_session, scope="function") in: {sorted(set(wrong))}'
