# app/maintenance/telemetry.py
#
# Signals pushed TO Maintenance IO:
#
#   browser snippet   <script src=".../maintenance/sdk.js?key=…" defer> on the
#                     monitored site reports JavaScript errors, failed requests
#                     (5xx / network), assets that failed to load, and Core Web
#                     Vitals (LCP, CLS, INP-ish, TTFB) — with route and release.
#   commerce events   your store's backend POSTs order_ok / order_failed /
#                     payment_failed / checkout_error events (same endpoint).
#
# The ingest key is write-only and public (like other error trackers' DSNs):
# it can only add counted events to its own project. Payloads are size-capped,
# per-key rate-limited, and aggregated by fingerprint — raw events aren't kept,
# so it can't be used to store data, and messages are truncated.

from __future__ import annotations

import hashlib
import re
import threading
import time
from collections import defaultdict

from sqlmodel import func, select

from app.maintenance.models import MaintProject, MaintSignal, utcnow
from app.maintenance.service import MaintError, session

KINDS = {"js_error", "resource_error", "request_failed", "vital", "order_ok", "order_failed", "payment_failed", "checkout_error"}
VITALS = {"LCP", "CLS", "INP", "TTFB", "FCP"}
MAX_EVENTS = 50
HOURLY_CAP = 20000
MAX_SIGNAL_ROWS = 5000  # distinct signals kept per project; the key is public, so this bounds the table
_counts: dict[str, list] = defaultdict(lambda: [0.0, 0])
_lock = threading.Lock()


def _normalise(msg: str) -> str:
    """Group the same error: drop numbers, ids and URLs' query strings."""
    msg = re.sub(r"\?[^\s'\"]*", "", msg)
    msg = re.sub(r"\b[0-9a-f]{8,}\b", "<id>", msg, flags=re.I)
    return re.sub(r"\d+", "<n>", msg)[:300]


def _allowed(key: str, n: int) -> bool:
    now = time.monotonic()
    with _lock:
        start, used = _counts[key]
        if now - start > 3600:
            _counts[key] = [now, 0]
            start, used = now, 0
        if used + n > HOURLY_CAP:
            return False
        _counts[key][1] = used + n
    return True


def ingest(key: str, payload: dict) -> dict:
    if not isinstance(payload, dict):
        raise MaintError("INVALID", "Expected a JSON object.")
    events = payload.get("events")
    if not isinstance(events, list) or not events:
        raise MaintError("INVALID", "Expected {events: [...]}.")
    events = events[:MAX_EVENTS]
    with session() as s:
        proj = s.exec(select(MaintProject).where(MaintProject.ingest_key == key)).first()
        if not proj:
            raise MaintError("NOT_FOUND", "Unknown key.", 404)
        if not _allowed(key, len(events)):
            raise MaintError("RATE_LIMITED", "Too many events this hour.", 429)
        release = str(payload.get("release") or "")[:60]
        accepted = 0
        now = utcnow()
        rows_now = s.exec(select(func.count()).select_from(MaintSignal).where(MaintSignal.project_id == proj.id)).one()
        for e in events:
            if not isinstance(e, dict) or e.get("type") not in KINDS:
                continue
            kind = e["type"]
            route = str(e.get("route") or "")[:200]
            msg = str(e.get("message") or e.get("name") or kind)[:500]
            value = None
            if kind == "vital":
                if msg not in VITALS:
                    continue
                try:
                    value = float(e.get("value"))
                except (TypeError, ValueError):
                    continue
                fp_src = f"vital|{msg}"
            else:
                fp_src = f"{kind}|{_normalise(msg)}|{route if kind != 'order_ok' else ''}"
            fp = hashlib.sha1(fp_src.encode()).hexdigest()[:24]
            row = s.exec(select(MaintSignal).where(MaintSignal.project_id == proj.id, MaintSignal.fingerprint == fp)).first()
            if not row:
                if rows_now >= MAX_SIGNAL_ROWS:
                    continue  # a new kind of event, but the project is full — known ones keep counting
                rows_now += 1
                row = MaintSignal(project_id=proj.id, fingerprint=fp, kind=kind, message=msg, route=route, release=release, first_seen=now)
            row.count += 1
            row.window_count += 1
            row.last_seen = now
            if value is not None:
                row.value = value if row.value is None else round(0.7 * row.value + 0.3 * value, 3)  # smoothed
            if release:
                row.release = release
            s.add(row)
            accepted += 1
        s.commit()
    return {"accepted": accepted}


def snippet(key: str, api_base: str) -> str:
    """The browser SDK (vanilla JS, ~2 KB, no dependencies)."""
    endpoint = f"{api_base}/api/v1/app/maintenance/ingest/{key}"
    return """/* AakaarIO Maintenance IO browser monitor */
(function () {
  if (window.__aakaarMIO) return; window.__aakaarMIO = 1;
  var EP = %s, q = [], t = null, sent = 0, release = (document.currentScript && document.currentScript.getAttribute('data-release')) || '';
  function route() { return location.pathname; }
  function push(e) { if (sent > 300) return; e.route = e.route || route(); q.push(e); if (!t) t = setTimeout(flush, 4000); }
  function flush() {
    t = null; if (!q.length) return; var body = JSON.stringify({ release: release, events: q.splice(0, 50) }); sent += 1;
    try { if (navigator.sendBeacon && navigator.sendBeacon(EP, new Blob([body], { type: 'text/plain' }))) return; } catch (x) {}
    try { fetch(EP, { method: 'POST', body: body, keepalive: true, mode: 'no-cors', headers: { 'Content-Type': 'text/plain' } }); } catch (x) {}
  }
  window.addEventListener('error', function (ev) {
    var el = ev.target;
    if (el && el !== window && (el.src || el.href)) { push({ type: 'resource_error', message: (el.tagName || '') + ' ' + (el.src || el.href) }); return; }
    push({ type: 'js_error', message: (ev.message || 'Error') + (ev.filename ? ' @ ' + ev.filename.split('/').pop() + ':' + ev.lineno : '') });
  }, true);
  window.addEventListener('unhandledrejection', function (ev) { var r = ev.reason; push({ type: 'js_error', message: 'Unhandled rejection: ' + ((r && (r.message || r)) + '').slice(0, 300) }); });
  if (window.fetch) {
    var of = window.fetch;
    window.fetch = function (input, init) {
      var u = (typeof input === 'string' ? input : (input && input.url) || '');
      if (u.indexOf(EP) === 0) return of.apply(this, arguments);
      return of.apply(this, arguments).then(function (res) { if (res.status >= 500) push({ type: 'request_failed', message: res.status + ' ' + u.split('?')[0] }); return res; },
        function (err) { push({ type: 'request_failed', message: 'network ' + u.split('?')[0] }); throw err; });
    };
  }
  var lcp = 0, cls = 0;
  try {
    new PerformanceObserver(function (l) { var e = l.getEntries().pop(); if (e) lcp = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
    new PerformanceObserver(function (l) { l.getEntries().forEach(function (e) { if (!e.hadRecentInput) cls += e.value; }); }).observe({ type: 'layout-shift', buffered: true });
  } catch (x) {}
  addEventListener('visibilitychange', function () {
    if (document.visibilityState !== 'hidden') return;
    if (lcp) push({ type: 'vital', message: 'LCP', value: Math.round(lcp) });
    push({ type: 'vital', message: 'CLS', value: Math.round(cls * 1000) / 1000 });
    var nav = performance.getEntriesByType && performance.getEntriesByType('navigation')[0];
    if (nav) push({ type: 'vital', message: 'TTFB', value: Math.round(nav.responseStart) });
    flush();
  });
})();
""" % ('"' + endpoint.replace('"', "") + '"')
