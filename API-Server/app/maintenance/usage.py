# app/maintenance/usage.py
#
# API Usage & Cost Monitor.
#
# Where the numbers come from — nothing here is guessed from a public website:
#
#   application events   your services POST one event per outbound API call
#                        (provider, model, agent, environment, status, latency,
#                        tokens, retries, optional cost) to
#                        /maintenance/usage/{ingest_key}. No request or response
#                        bodies are accepted — only counts and metadata.
#   provider usage       OpenRouter's key endpoint (/api/v1/key) gives the
#                        CONFIRMED credit usage and limit for a key you connect.
#
# Costs, kept apart:
#   reported   the cost the event carried (from the provider's response)
#   estimated  tokens × the project's price table (per 1M tokens)
#   unpriced   AI calls with tokens but no price — counted, never costed
#
# Budgets (daily / monthly) are the user's own limits; provider quotas are
# confirmed limits — the UI labels which is which.

from __future__ import annotations

import bisect
import logging
import re
import statistics
import threading
import time
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Optional

from sqlmodel import select

from app.maintenance import netguard
from app.maintenance.components import F, Outcome, finding
from app.maintenance.models import MaintPrefs, MaintProject, MaintUsage, iso, utcnow
from app.maintenance import service as _svc  # module, not names: usage is imported while service may still be loading

log = logging.getLogger("aakaario.maintenance.usage")

LATENCY_BUCKETS = [50, 100, 200, 400, 800, 1600, 3200, 6400, 12800]  # upper bounds (ms); one overflow bucket after
MAX_EVENTS = 200
HOURLY_CAP = 200_000
# A small default price list (USD per 1M tokens: input, output) — users override
# or extend it on the component. Shown as "estimated"; verify against your bill.
DEFAULT_PRICES = {
    "gpt-4o": (2.50, 10.00), "gpt-4o-mini": (0.15, 0.60), "gpt-4.1": (2.00, 8.00), "gpt-4.1-mini": (0.40, 1.60),
    "claude-3-5-haiku": (0.80, 4.00), "claude-3-5-sonnet": (3.00, 15.00), "gemini-1.5-flash": (0.075, 0.30),
}
_quota: dict[str, list] = defaultdict(lambda: [0.0, 0])
_lock = threading.Lock()


def _minute(dt: datetime) -> datetime:
    return dt.replace(second=0, microsecond=0)


def _aware(dt):
    return dt.replace(tzinfo=timezone.utc) if dt is not None and dt.tzinfo is None else dt


def _clip(v, n=80) -> str:
    return re.sub(r"[^\w.\-:/@ ]", "", str(v or ""))[:n]


def parse_prices(lines) -> dict:
    """['gpt-4o: 2.5 / 10', 'my-model 1 2'] → {model: (in, out)} per 1M tokens."""
    out = dict(DEFAULT_PRICES)
    for line in lines or []:
        m = re.match(r"^\s*([\w.\-:/@]+)\s*[:=]?\s*([\d.]+)\s*[/ ,]\s*([\d.]+)\s*$", str(line))
        if not m:
            raise ValueError(f"“{line}” — use: model input-price output-price (USD per 1M tokens), e.g. gpt-4o-mini 0.15 0.60")
        out[m.group(1).lower()] = (float(m.group(2)), float(m.group(3)))
    return out


def price_for(model: str, prices: dict) -> Optional[tuple]:
    m = (model or "").lower()
    if m in prices:
        return prices[m]
    base = m.split("/")[-1]  # openrouter style "openai/gpt-4o"
    if base in prices:
        return prices[base]
    return next((p for k, p in sorted(prices.items(), key=lambda kv: -len(kv[0])) if base.startswith(k)), None)


def _prices_for_project(s, project_id: str) -> dict:
    from app.maintenance.models import MaintComponent

    comp = s.exec(select(MaintComponent).where(MaintComponent.project_id == project_id, MaintComponent.kind == "api_usage")).first()
    try:
        return parse_prices((comp.config or {}).get("prices") if comp else [])
    except ValueError:
        return dict(DEFAULT_PRICES)


def _allowed(key: str, n: int) -> bool:
    now = time.monotonic()
    with _lock:
        start, used = _quota[key]
        if now - start > 3600:
            _quota[key] = [now, 0]
            used = 0
        if used + n > HOURLY_CAP:
            return False
        _quota[key][1] = used + n
    return True


def ingest(key: str, payload: dict) -> dict:
    """Aggregate a batch of usage events into minute buckets."""
    events = payload.get("events") if isinstance(payload, dict) else None
    if not isinstance(events, list) or not events:
        raise _svc.MaintError("INVALID", "Expected {events: [{provider, model, status, latency_ms, input_tokens, output_tokens, …}]}.")
    events = events[:MAX_EVENTS]
    with _svc.session() as s:
        proj = s.exec(select(MaintProject).where(MaintProject.ingest_key == key)).first()
        if not proj:
            raise _svc.MaintError("NOT_FOUND", "Unknown key.", 404)
        if not _allowed(key, len(events)):
            raise _svc.MaintError("RATE_LIMITED", "Too many usage events this hour.", 429)
        prices = _prices_for_project(s, proj.id)
        now = utcnow()
        rows: dict[tuple, MaintUsage] = {}
        accepted = 0
        for e in events:
            if not isinstance(e, dict):
                continue
            try:
                ts = datetime.fromisoformat(str(e["ts"]).replace("Z", "+00:00")) if e.get("ts") else now
            except ValueError:
                ts = now
            ts = _aware(ts)
            if ts > now + timedelta(minutes=5) or ts < now - timedelta(days=2):
                continue  # clock skew / late replays: ignore rather than distort history
            k = (_minute(ts), _clip(e.get("provider")).lower(), _clip(e.get("model"), 120).lower(), _clip(e.get("agent")), _clip(e.get("environment") or e.get("env"), 30).lower())
            row = rows.get(k)
            if row is None:
                row = s.exec(select(MaintUsage).where(MaintUsage.project_id == proj.id, MaintUsage.minute == k[0], MaintUsage.provider == k[1], MaintUsage.model == k[2], MaintUsage.agent == k[3], MaintUsage.env == k[4])).first()
                row = row or MaintUsage(project_id=proj.id, minute=k[0], provider=k[1], model=k[2], agent=k[3], env=k[4], latency_hist=[0] * (len(LATENCY_BUCKETS) + 1))
                rows[k] = row
            status = int(e.get("status") or 0)
            row.requests += 1
            row.errors_4xx += 1 if 400 <= status < 500 and status != 429 else 0
            row.errors_5xx += 1 if status >= 500 else 0
            row.rate_limited += 1 if status == 429 else 0
            row.timeouts += 1 if e.get("timeout") else 0
            row.retries += max(0, min(int(e.get("retries") or 0), 50))
            it, ot, ct = (max(0, int(e.get(f) or 0)) for f in ("input_tokens", "output_tokens", "cached_tokens"))
            row.input_tokens, row.output_tokens, row.cached_tokens = row.input_tokens + it, row.output_tokens + ot, row.cached_tokens + ct
            if e.get("cost_usd") is not None:
                row.cost_reported += max(0.0, float(e["cost_usd"]))
            elif it or ot:
                p = price_for(k[2], prices)
                if p:
                    row.cost_estimated += (it * p[0] + ot * p[1]) / 1_000_000
                else:
                    row.unpriced_requests += 1
            if e.get("latency_ms") is not None:
                ms = max(0, int(e["latency_ms"]))
                row.latency_sum += ms
                hist = list(row.latency_hist or [0] * (len(LATENCY_BUCKETS) + 1))
                hist[bisect.bisect_left(LATENCY_BUCKETS, ms)] += 1
                row.latency_hist = hist
            accepted += 1
        for row in rows.values():
            s.add(row)
        s.commit()
    return {"accepted": accepted}


def _pct(hist: list, q: float) -> Optional[int]:
    total = sum(hist)
    if not total:
        return None
    target, run = q * total, 0
    for i, n in enumerate(hist):
        run += n
        if run >= target:
            return LATENCY_BUCKETS[i] if i < len(LATENCY_BUCKETS) else LATENCY_BUCKETS[-1] * 2
    return None


def _sum(rows) -> dict:
    hist = [0] * (len(LATENCY_BUCKETS) + 1)
    t = defaultdict(float)
    for r in rows:
        for f in ("requests", "errors_4xx", "errors_5xx", "rate_limited", "timeouts", "retries", "input_tokens", "output_tokens", "cached_tokens", "unpriced_requests", "latency_sum"):
            t[f] += getattr(r, f)
        t["cost_reported"] += r.cost_reported
        t["cost_estimated"] += r.cost_estimated
        for i, n in enumerate(r.latency_hist or []):
            if i < len(hist):
                hist[i] += n
    req = int(t["requests"])
    errs = int(t["errors_4xx"] + t["errors_5xx"] + t["rate_limited"] + t["timeouts"])
    timed = sum(hist)
    return {
        "requests": req, "errors_4xx": int(t["errors_4xx"]), "errors_5xx": int(t["errors_5xx"]), "rate_limited": int(t["rate_limited"]),
        "timeouts": int(t["timeouts"]), "retries": int(t["retries"]), "error_rate_pct": round(100 * errs / req, 2) if req else None,
        "input_tokens": int(t["input_tokens"]), "output_tokens": int(t["output_tokens"]), "cached_tokens": int(t["cached_tokens"]),
        "cost_reported": round(t["cost_reported"], 4), "cost_estimated": round(t["cost_estimated"], 4), "unpriced_requests": int(t["unpriced_requests"]),
        "avg_ms": int(t["latency_sum"] / timed) if timed else None, "p50_ms": _pct(hist, 0.5), "p95_ms": _pct(hist, 0.95), "p99_ms": _pct(hist, 0.99),
    }


def get_prefs(project_id: str) -> MaintPrefs:
    with _svc.session() as s:
        p = s.get(MaintPrefs, project_id)
        return MaintPrefs.model_validate(p.model_dump()) if p else MaintPrefs(project_id=project_id)


def save_prefs(project_id: str, **fields) -> MaintPrefs:
    with _svc.session() as s:
        p = s.get(MaintPrefs, project_id) or MaintPrefs(project_id=project_id)
        for k, v in fields.items():
            setattr(p, k, v)
        p.updated_at = utcnow()
        s.add(p)
        s.commit()
        s.refresh(p)
        return MaintPrefs.model_validate(p.model_dump())


def set_budgets(a, daily: Optional[float], monthly: Optional[float]) -> dict:
    a.need("change_policies")
    budgets = {"daily_usd": None if daily in (None, "") else max(0.0, float(daily)), "monthly_usd": None if monthly in (None, "") else max(0.0, float(monthly))}
    save_prefs(a.project.id, budgets=budgets)
    from app.maintenance.service import log_activity

    log_activity(a.project.id, "settings", f"API budgets set: daily {budgets['daily_usd'] or '—'} USD, monthly {budgets['monthly_usd'] or '—'} USD", a.actor)
    return budgets


RANGES = {"1h": (timedelta(hours=1), 60), "24h": (timedelta(hours=24), 3600), "7d": (timedelta(days=7), 6 * 3600), "30d": (timedelta(days=30), 86400)}


def provider_quota(cfg: dict, secrets: dict) -> Optional[dict]:
    """OpenRouter's confirmed usage / limit for the connected key (None when not connected)."""
    key = secrets.get("openrouter_key")
    if not key:
        return None
    f = netguard.fetch("https://openrouter.ai/api/v1/key", headers={"Authorization": f"Bearer {key}"}, timeout=10, max_bytes=64 * 1024)
    if not f.ok_transport or f.status != 200:
        return {"provider": "openrouter", "ok": False, "error": f.error or ("The key was rejected." if f.status in (401, 403) else f"HTTP {f.status}")}
    import json

    d = (json.loads(f.text()) or {}).get("data") or {}
    limit = d.get("limit")
    return {
        "provider": "openrouter", "ok": True, "confirmed": True, "label": d.get("label"), "usage_usd": d.get("usage"),
        "limit_usd": limit, "remaining_usd": d.get("limit_remaining", (limit - d.get("usage", 0)) if limit is not None else None),
        "free_tier": d.get("is_free_tier"), "rate_limit": d.get("rate_limit"), "checked_at": iso(utcnow()),
    }


BILLED_EVERY = timedelta(hours=1)  # billing APIs update slowly; don't poll them every check


def _month_start(now: datetime) -> datetime:
    return now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)


def _billed_openai(key: str, now: datetime) -> dict:
    """OpenAI organization Costs API (admin key): month-to-date billed cost, USD."""
    import json
    from urllib.parse import urlencode

    start = _month_start(now)
    url = "https://api.openai.com/v1/organization/costs?" + urlencode({"start_time": int(start.timestamp()), "bucket_width": "1d", "limit": 31})
    f = netguard.fetch(url, headers={"Authorization": f"Bearer {key}"}, timeout=15, max_bytes=512 * 1024)
    if not f.ok_transport or f.status != 200:
        return {"provider": "openai", "ok": False, "error": f.error or ("The admin key was rejected." if f.status in (401, 403) else f"HTTP {f.status}")}
    month = today = 0.0
    day0 = int(now.replace(hour=0, minute=0, second=0, microsecond=0).timestamp())
    for b in (json.loads(f.text()) or {}).get("data") or []:
        amt = sum(float((r.get("amount") or {}).get("value") or 0) for r in b.get("results") or [])
        month += amt
        if int(b.get("start_time") or 0) >= day0:
            today += amt
    return {"provider": "openai", "ok": True, "confirmed": True, "month_usd": round(month, 4), "today_usd": round(today, 4), "checked_at": iso(now)}


def _billed_anthropic(key: str, now: datetime) -> dict:
    """Anthropic Admin API cost report: month-to-date cost. Amounts are cents (decimal strings)."""
    import json
    from urllib.parse import urlencode

    start = _month_start(now)
    url = "https://api.anthropic.com/v1/organizations/cost_report?" + urlencode({"starting_at": start.strftime("%Y-%m-%dT%H:%M:%SZ"), "bucket_width": "1d", "limit": 31})
    f = netguard.fetch(url, headers={"x-api-key": key, "anthropic-version": "2023-06-01"}, timeout=15, max_bytes=512 * 1024)
    if not f.ok_transport or f.status != 200:
        return {"provider": "anthropic", "ok": False, "error": f.error or ("The admin key was rejected." if f.status in (401, 403) else f"HTTP {f.status}")}
    month = today = 0.0
    day0 = now.strftime("%Y-%m-%d")
    for b in (json.loads(f.text()) or {}).get("data") or []:
        amt = sum(float(r.get("amount") or 0) for r in b.get("results") or [] if (r.get("currency") or "USD").upper() == "USD") / 100
        month += amt
        if str(b.get("starting_at", "")).startswith(day0):
            today += amt
    return {"provider": "anthropic", "ok": True, "confirmed": True, "month_usd": round(month, 4), "today_usd": round(today, 4), "checked_at": iso(now)}


def provider_billed(secrets: dict, previous: Optional[list] = None) -> list:
    """Billed (provider-confirmed) spend for each connected admin key; cached for an hour."""
    now = utcnow()
    prev = {b["provider"]: b for b in (previous or []) if isinstance(b, dict)}
    out = []
    for name, secret, fn in (("openai", "openai_admin_key", _billed_openai), ("anthropic", "anthropic_admin_key", _billed_anthropic)):
        key = secrets.get(secret)
        if not key:
            continue
        old = prev.get(name)
        if old and old.get("ok") and old.get("checked_at") and now - datetime.fromisoformat(old["checked_at"].replace("Z", "+00:00")) < BILLED_EVERY:
            out.append(old)
            continue
        try:
            out.append(fn(key, now))
        except Exception as e:  # noqa: BLE001
            out.append({"provider": name, "ok": False, "error": type(e).__name__})
    return out


def summary(project_id: str, rng: str = "24h") -> dict:
    span, bucket = RANGES.get(rng, RANGES["24h"])
    now = utcnow()
    since = now - span
    with _svc.session() as s:
        rows = s.exec(select(MaintUsage).where(MaintUsage.project_id == project_id, MaintUsage.minute >= since)).all()
        month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        day_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
        month = s.exec(select(MaintUsage).where(MaintUsage.project_id == project_id, MaintUsage.minute >= month_start)).all()
        ever = s.exec(select(MaintUsage.id).where(MaintUsage.project_id == project_id)).first()
        from app.maintenance.models import MaintComponent

        comp = s.exec(select(MaintComponent).where(MaintComponent.project_id == project_id, MaintComponent.kind == "api_usage")).first()
        quota = (comp.config or {}).get("_quota") if comp else None
        billed = (comp.config or {}).get("_billed") if comp else None
    total = _sum(rows)
    series: dict[int, list] = defaultdict(list)
    for r in rows:
        series[int((_aware(r.minute) - since).total_seconds() // bucket)].append(r)
    points = []
    n_buckets = int(span.total_seconds() // bucket)
    for i in range(n_buckets):
        b = _sum(series.get(i, []))
        points.append({"at": iso(since + timedelta(seconds=(i + 1) * bucket)), "requests": b["requests"], "errors": (b["errors_4xx"] + b["errors_5xx"] + b["rate_limited"] + b["timeouts"]),
                       "cost": round(b["cost_reported"] + b["cost_estimated"], 4), "p95_ms": b["p95_ms"]})

    def group(field):
        g = defaultdict(list)
        for r in rows:
            g[getattr(r, field) or "—"].append(r)
        out = []
        for k, rs in g.items():
            t = _sum(rs)
            out.append({"key": k, **{f: t[f] for f in ("requests", "error_rate_pct", "rate_limited", "input_tokens", "output_tokens", "cost_reported", "cost_estimated", "p95_ms")}})
        return sorted(out, key=lambda x: -x["requests"])[:20]

    mt, today = _sum(month), _sum([r for r in month if _aware(r.minute) >= day_start])
    spend_month = mt["cost_reported"] + mt["cost_estimated"]
    elapsed_days = max((now - month_start).total_seconds() / 86400, 1 / 24)
    days_in_month = ((month_start + timedelta(days=32)).replace(day=1) - month_start).days
    budgets = get_prefs(project_id).budgets or {}
    return {
        "range": rng, "connected": ever is not None, "totals": total, "series": points,
        "by_provider": group("provider"), "by_model": group("model"), "by_agent": group("agent"), "by_env": group("env"),
        "today": {"spend": round(today["cost_reported"] + today["cost_estimated"], 4), "requests": today["requests"]},
        "month": {"spend": round(spend_month, 4), "reported": mt["cost_reported"], "estimated": mt["cost_estimated"], "requests": mt["requests"],
                  "forecast": round(spend_month / elapsed_days * days_in_month, 2) if spend_month else 0.0},
        "budgets": {"daily_usd": budgets.get("daily_usd"), "monthly_usd": budgets.get("monthly_usd"), "kind": "configured by you"},
        "provider_quota": quota,
        "provider_billed": billed or [],
    }


def evaluate(project, comp, cfg, secrets) -> Outcome:
    """The api_usage component: budgets, forecast, spikes, errors, 429s, runaway agents, provider quota."""
    window = timedelta(seconds=max(comp.interval_s, 60))
    now = utcnow()
    with _svc.session() as s:
        recent = s.exec(select(MaintUsage).where(MaintUsage.project_id == project.id, MaintUsage.minute >= now - window)).all()
        day = s.exec(select(MaintUsage).where(MaintUsage.project_id == project.id, MaintUsage.minute >= now - timedelta(hours=24))).all()
        any_row = s.exec(select(MaintUsage.id).where(MaintUsage.project_id == project.id)).first()
    quota = None
    try:
        quota = provider_quota(cfg, secrets)
    except Exception as e:  # noqa: BLE001
        quota = {"provider": "openrouter", "ok": False, "error": type(e).__name__}
    billed = provider_billed(secrets, (comp.config or {}).get("_billed"))
    if quota is not None or billed:
        with _svc.session() as s:
            from app.maintenance.models import MaintComponent

            row = s.get(MaintComponent, comp.id)
            row.config = {**(row.config or {}), **({"_quota": quota} if quota is not None else {}), **({"_billed": billed} if billed else {})}
            s.add(row)
            s.commit()
    if any_row is None and not (quota and quota.get("ok")) and not any(b.get("ok") for b in billed):
        return Outcome(False, "Waiting for usage data — send usage events or connect a provider key.", pending=True)
    w = _sum(recent)
    findings = []
    # budgets (user-configured) and forecast
    sm = summary(project.id, "24h")
    budgets = sm["budgets"]
    warn = cfg.get("warn_pct", 80) / 100
    for label, spend, limit in (("Daily", sm["today"]["spend"], budgets.get("daily_usd")), ("Monthly", sm["month"]["spend"], budgets.get("monthly_usd"))):
        if limit:
            if spend >= limit:
                findings.append(finding(f"usage:budget:{label.lower()}", "cost", "critical", f"{label} API budget exceeded: ${spend:.2f} of ${limit:.2f}", "Includes estimated costs where providers don't report them.", label))
            elif spend >= warn * limit:
                findings.append(finding(f"usage:budget:{label.lower()}", "cost", "warning", f"{label} API spend at {spend / limit:.0%} of budget (${spend:.2f} / ${limit:.2f})", "Approaching the limit you set.", label))
    if budgets.get("monthly_usd") and sm["month"]["forecast"] > budgets["monthly_usd"] and sm["month"]["spend"] < budgets["monthly_usd"]:
        findings.append(finding("usage:forecast", "cost", "warning", f"Month-end forecast ${sm['month']['forecast']:.2f} is over the ${budgets['monthly_usd']:.2f} budget", "Linear forecast from this month's spend so far.", "monthly"))
    # spike vs the previous 24 h (per window)
    per = defaultdict(int)
    win_s = window.total_seconds()
    for r in day:
        per[int((now - _aware(r.minute)).total_seconds() // win_s)] += r.requests
    history = [per.get(i, 0) for i in range(1, int(86400 // win_s))]
    base = statistics.median(history) if len([h for h in history if h]) >= 3 else None
    if base and w["requests"] > max(cfg.get("spike_factor", 3.0) * base, base + 20):
        findings.append(finding("usage:spike", "cost", "warning", f"API requests spiked: {w['requests']} this window (usually ~{int(base)})", "Compared with the median of the last 24 hours.", "requests"))
    if w["requests"] and w["error_rate_pct"] is not None and w["error_rate_pct"] >= cfg.get("error_rate_pct", 5.0) and w["requests"] >= 10:
        findings.append(finding("usage:errors", "api", "critical" if w["error_rate_pct"] >= 25 else "warning", f"API error rate {w['error_rate_pct']}% ({w['requests']} calls)",
                                f"4xx {w['errors_4xx']} · 5xx {w['errors_5xx']} · rate-limited {w['rate_limited']} · timeouts {w['timeouts']}", "errors"))
    if w["rate_limited"] >= cfg.get("rate_limit_threshold", 10):
        findings.append(finding("usage:429", "api", "warning", f"{w['rate_limited']} rate-limited calls (HTTP 429)", "You're hitting a provider's rate limit — add backoff or raise the limit.", "429"))
    # runaway agent: one agent far above the per-minute ceiling
    per_agent = defaultdict(int)
    for r in recent:
        if r.agent:
            per_agent[r.agent] += r.requests
    minutes = max(win_s / 60, 1)
    for agent, n in per_agent.items():
        if n / minutes > cfg.get("runaway_rpm", 120):
            findings.append(finding(f"usage:runaway:{agent}", "cost", "critical", f"Agent “{agent}” is calling APIs {int(n / minutes)}×/min — possible runaway loop", f"{n} calls this window; the ceiling is {cfg.get('runaway_rpm', 120)}/min.", agent))
    if quota and quota.get("ok") and quota.get("limit_usd"):
        left = quota.get("remaining_usd") or 0
        if left <= (1 - warn) * quota["limit_usd"]:
            findings.append(finding("usage:quota", "cost", "critical" if left <= 0.05 * quota["limit_usd"] else "warning", f"OpenRouter credit nearly used: ${left:.2f} of ${quota['limit_usd']:.2f} left", "Confirmed by the provider.", "openrouter"))
    elif quota and not quota.get("ok"):
        findings.append(finding("usage:provider", "api", "warning", "Can't read provider usage", quota.get("error", ""), "openrouter"))
    # provider-confirmed (billed) spend against the monthly budget
    billed_month = sum(b["month_usd"] for b in billed if b.get("ok"))
    if budgets.get("monthly_usd") and billed_month >= budgets["monthly_usd"]:
        findings.append(finding("usage:billed:monthly", "cost", "critical", f"Billed AI spend this month ${billed_month:.2f} is over the ${budgets['monthly_usd']:.2f} budget",
                                "Confirmed by the providers' billing APIs: " + ", ".join(f"{b['provider']} ${b['month_usd']:.2f}" for b in billed if b.get("ok")), "billed"))
    for b in billed:
        if not b.get("ok"):
            findings.append(finding(f"usage:provider:{b['provider']}", "api", "warning", f"Can't read {b['provider'].capitalize()} billing", b.get("error", ""), b["provider"]))
    if w["unpriced_requests"]:
        findings.append(finding("usage:unpriced", "cost", "info", f"{w['unpriced_requests']} AI calls have no price", "Add the model to the price table to estimate their cost.", "prices"))
    spend = w["cost_reported"] + w["cost_estimated"]
    bad = [f for f in findings if f["severity"] != "info"]
    return Outcome(not bad, f"{w['requests']} calls · ${spend:.3f} · p95 {w['p95_ms'] or '—'} ms this window", None, w["p95_ms"], {"window": w, "quota": quota, "billed": billed}, findings)


COMPONENT = {
    "waiting": "Waiting for usage events or a provider key",
    "name": "API usage & cost", "category": "cost", "available": True, "types": None, "telemetry": True,
    "purpose": "Requests, errors, 429s, latency, tokens and spend across your API providers, with budgets, forecasts, spike and runaway-agent alerts.",
    "interval": 300, "min_interval": 60, "fail_threshold": 1, "recover_threshold": 1,
    "fields": [
        F("warn_pct", "int", 80, "Warn at % of budget", min=10, max=100),
        F("spike_factor", "float", 3.0, "Spike when requests exceed usual ×", min=1.5, max=50),
        F("error_rate_pct", "float", 5.0, "Alert at error rate (%)", min=0.5, max=100),
        F("rate_limit_threshold", "int", 10, "Alert at 429s per interval", min=1, max=100000),
        F("runaway_rpm", "int", 120, "Runaway agent above (calls / min)", min=5, max=100000),
        F("prices", "list", [], "Price table (USD per 1M tokens)", "model input output — e.g. gpt-4o-mini 0.15 0.60 (adds to / overrides the built-in list)", max=60),
        F("openrouter_key", "secret", None, "OpenRouter key (optional)", "Reads your confirmed credit usage and limit; stored encrypted"),
        F("openai_admin_key", "secret", None, "OpenAI admin key (optional)", "Reads billed cost from the organization Costs API (read-only use); stored encrypted"),
        F("anthropic_admin_key", "secret", None, "Anthropic admin key (optional)", "Reads billed cost from the Admin API cost report (read-only use); stored encrypted"),
    ],
    "check": None,
}


def _validate(cfg):
    from app.maintenance.components import ConfigError

    try:
        parse_prices(cfg.get("prices") or [])
    except ValueError as e:
        raise ConfigError(str(e)) from None


COMPONENT["validate"] = _validate


# register in the component registry
from app.maintenance import components as _reg  # noqa: E402

_reg.REGISTRY["api_usage"] = COMPONENT
