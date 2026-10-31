"""Phase 9's monitoring acceptance criterion: `/metrics` on both services
returns Prometheus-format output that scrapes cleanly — proven directly,
no infrastructure needed (metrics are in-process), by hitting real routes
on both real FastAPI apps and parsing the response with Prometheus's own
official text-format parser.
"""

from __future__ import annotations

import pytest
from httpx import ASGITransport, AsyncClient
from prometheus_client.parser import text_string_to_metric_families


async def _hit_metrics(app: object) -> str:
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:  # type: ignore[arg-type]
        await client.get("/health")
        response = await client.get("/metrics")
        assert response.status_code == 200
        return response.text


@pytest.mark.parametrize("app_module", ["apps.databelt_api.main", "apps.crm_api.main"])
async def test_metrics_endpoint_scrapes_cleanly(app_module: str) -> None:
    from importlib import import_module

    app = import_module(app_module).app
    text = await _hit_metrics(app)

    families = list(text_string_to_metric_families(text))
    names = {f.name for f in families}

    assert "orion_http_requests" in names
    assert "orion_http_request_duration_seconds" in names


def _health_count(text: str) -> float:
    """Total successful /health requests across every series.

    Summing rather than taking the first match: both apps publish into the
    same process-global registry, so once another test has hit /health on the
    other service there are several matching series and their order in a
    scrape is not guaranteed — comparing `matches[0]` before and after could
    read two different ones.
    """
    families = {f.name: f for f in text_string_to_metric_families(text)}
    return sum(
        s.value
        for s in families["orion_http_requests"].samples
        if s.labels.get("path") == "/health" and s.labels.get("status") == "200"
    )


async def test_metrics_reflect_real_request_counts() -> None:
    """The shared Prometheus registry is a real process-global singleton
    (matching production, where one process serves every request), so
    this asserts the *increase* from three new requests rather than an
    absolute value — other tests in the same session may have already
    hit `/health` on this same app."""
    from apps.databelt_api.main import app

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        before = _health_count((await client.get("/metrics")).text)
        for _ in range(3):
            await client.get("/health")
        after = _health_count((await client.get("/metrics")).text)

    assert after - before == 3
