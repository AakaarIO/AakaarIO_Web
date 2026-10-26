"""One shared Prometheus `CollectorRegistry` for the whole process —
imported by both API apps' `/metrics` endpoint (via `shared.api.create_app`)
and by worker task instrumentation (`shared.monitoring.celery_metrics`), so
a metric recorded from either surface is visible wherever this process's
registry is scraped.
"""

from __future__ import annotations

from prometheus_client import CollectorRegistry, Counter, Gauge, Histogram

REGISTRY = CollectorRegistry()

HTTP_REQUESTS_TOTAL = Counter(
    "orion_http_requests_total",
    "Total HTTP requests handled",
    ["service", "method", "path", "status"],
    registry=REGISTRY,
)

HTTP_REQUEST_DURATION_SECONDS = Histogram(
    "orion_http_request_duration_seconds",
    "HTTP request latency",
    ["service", "method", "path"],
    registry=REGISTRY,
)

HTTP_REQUEST_ERRORS_TOTAL = Counter(
    "orion_http_request_errors_total",
    "Total HTTP requests that returned a 5xx status",
    ["service", "method", "path"],
    registry=REGISTRY,
)

WORKER_TASKS_TOTAL = Counter(
    "orion_worker_tasks_total",
    "Total Celery tasks executed",
    ["task", "status"],
    registry=REGISTRY,
)

WORKER_TASK_DURATION_SECONDS = Histogram(
    "orion_worker_task_duration_seconds",
    "Celery task execution time",
    ["task"],
    registry=REGISTRY,
)

WORKER_HEALTH = Gauge(
    "orion_worker_up",
    "1 while this worker process is alive (set on process init)",
    ["hostname"],
    registry=REGISTRY,
)

QUEUE_DEPTH = Gauge(
    "orion_stream_queue_depth",
    "Unprocessed messages for a (topic, consumer group) pair, as of the last consume run",
    ["topic", "group"],
    registry=REGISTRY,
)

__all__ = [
    "HTTP_REQUESTS_TOTAL",
    "HTTP_REQUEST_DURATION_SECONDS",
    "HTTP_REQUEST_ERRORS_TOTAL",
    "QUEUE_DEPTH",
    "REGISTRY",
    "WORKER_HEALTH",
    "WORKER_TASKS_TOTAL",
    "WORKER_TASK_DURATION_SECONDS",
]
