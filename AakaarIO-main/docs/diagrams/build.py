"""Builds the animated architecture diagrams in docs/diagrams/*.svg.

    python3 docs/diagrams/build.py

Plain SVG + CSS/SMIL animation: no scripts, no external fonts or images, so
GitHub renders (and animates) them inside the READMEs. Motion stops for
viewers who ask for reduced motion. Edit the data below, not the SVG files.
"""

from __future__ import annotations

from pathlib import Path
from xml.sax.saxutils import escape

OUT = Path(__file__).parent

BG, PANEL, LINE, TEXT, MUTED = "#0b0d12", "#141821", "#2a303c", "#e7e9ee", "#9aa3b2"
ORANGE, TEAL, VIOLET, GREEN, AMBER, ROSE = "#ff7a18", "#2dd4bf", "#a78bfa", "#4ade80", "#fbbf24", "#fb7185"

STYLE = f"""
<style>
  text {{ font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif; fill: {TEXT}; }}
  .h1 {{ font-size: 20px; font-weight: 700; }}
  .lead {{ font-size: 13px; fill: {MUTED}; }}
  .t {{ font-size: 14.5px; font-weight: 700; }}
  .s {{ font-size: 12px; fill: {MUTED}; }}
  .k {{ font-size: 10.5px; font-weight: 700; letter-spacing: .09em; }}
  .lbl {{ font-size: 11.5px; fill: {TEXT}; }}
  .sub {{ font-size: 10.5px; fill: {MUTED}; }}
  .num {{ font-size: 10.5px; font-weight: 700; fill: {BG}; }}
  .box {{ fill: {PANEL}; stroke: {LINE}; stroke-width: 1.2; }}
  .plan {{ stroke-dasharray: 5 5; }}
  .flow {{ fill: none; stroke-width: 1.8; stroke-dasharray: 7 7; animation: dash 1.1s linear infinite; }}
  .still {{ fill: none; stroke-width: 1.4; }}
  .life {{ stroke: {LINE}; stroke-width: 1.2; stroke-dasharray: 3 5; }}
  .pulse {{ animation: pulse 2.4s ease-in-out infinite; transform-box: fill-box; transform-origin: center; }}
  @keyframes dash {{ to {{ stroke-dashoffset: -14; }} }}
  @keyframes pulse {{ 0%, 100% {{ opacity: .55; }} 50% {{ opacity: 1; }} }}
  @media (prefers-reduced-motion: reduce) {{
    .flow, .pulse {{ animation: none; }}
    .dot {{ display: none; }}
  }}
</style>"""


def esc(s: str) -> str:
    return escape(s, {'"': "&quot;"})


def defs(colors: list[str]) -> str:
    marks = "".join(
        f'<marker id="a{c[1:]}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">'
        f'<path d="M0 0L10 5L0 10z" fill="{c}"/></marker>' for c in colors)
    return f"<defs>{marks}</defs>"


def svg(w: int, h: int, title: str, desc: str, body: str, colors: list[str]) -> str:
    return (f'<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 {w} {h}" '
            f'width="{w}" height="{h}" role="img" aria-labelledby="t d">'
            f'<title id="t">{esc(title)}</title><desc id="d">{esc(desc)}</desc>{STYLE}{defs(colors)}'
            f'<rect width="{w}" height="{h}" rx="18" fill="{BG}"/>{body}</svg>\n')


def heading(title: str, lead: str, x: int = 32) -> str:
    return f'<text class="h1" x="{x}" y="42">{esc(title)}</text><text class="lead" x="{x}" y="64">{esc(lead)}</text>'


def box(x, y, w, h, title, lines=(), accent=ORANGE, planned=False, kicker=None) -> str:
    cls = "box plan" if planned else "box"
    out = [f'<rect class="{cls}" x="{x}" y="{y}" width="{w}" height="{h}" rx="12"/>',
           f'<rect x="{x}" y="{y}" width="{w}" height="3.5" rx="1.75" fill="{accent}" opacity="{0.55 if planned else 1}"/>']
    ty = y + 24
    if kicker:
        out.append(f'<text class="k" x="{x + 14}" y="{ty}" fill="{accent}" style="fill:{accent}">{esc(kicker)}</text>')
        ty += 18
    out.append(f'<text class="t" x="{x + 14}" y="{ty}">{esc(title)}</text>')
    for i, line in enumerate(lines):
        out.append(f'<text class="s" x="{x + 14}" y="{ty + 19 + i * 17}">{esc(line)}</text>')
    return "".join(out)


def chip(x, y, w, label, color) -> str:
    return (f'<rect x="{x}" y="{y}" width="{w}" height="24" rx="7" fill="{color}" fill-opacity=".1" stroke="{color}" stroke-opacity=".45"/>'
            f'<text class="lbl" x="{x + 10}" y="{y + 16}">{esc(label)}</text>')


_ids = iter(range(10_000))


def edge(d, color, label=None, at=None, planned=False, dot=True, dur=2.6, begin=0.0, reverse=False) -> str:
    """A flowing connector; an optional dot travels along it (a request in flight)."""
    pid = f"p{next(_ids)}"
    dash = ' style="stroke-dasharray:3 6"' if planned else ""
    out = [f'<path id="{pid}" class="flow" d="{d}" stroke="{color}" stroke-opacity="{0.6 if planned else 0.85}" '
           f'marker-end="url(#a{color[1:]})"{dash}/>']
    if dot and not planned:
        kp = ' keyPoints="1;0" keyTimes="0;1" calcMode="linear"' if reverse else ""
        out.append(f'<circle class="dot" r="4" fill="{color}"><animateMotion dur="{dur}s" begin="{begin}s" repeatCount="indefinite"{kp}>'
                   f'<mpath href="#{pid}" xlink:href="#{pid}"/></animateMotion></circle>')
    if label and at:
        lx, ly = at
        for i, part in enumerate(label.split("\n")):
            out.append(f'<text class="{"lbl" if i == 0 else "sub"}" x="{lx}" y="{ly + i * 14}">{esc(part)}</text>')
    return "".join(out)


def legend(x, y, items) -> str:
    out, cx = [], x
    for kind, color, text in items:
        if kind == "line":
            out.append(f'<line class="flow" x1="{cx}" y1="{y}" x2="{cx + 26}" y2="{y}" stroke="{color}"/>')
        elif kind == "plan":
            out.append(f'<line x1="{cx}" y1="{y}" x2="{cx + 26}" y2="{y}" stroke="{color}" stroke-width="1.8" stroke-dasharray="3 6"/>')
        else:
            out.append(f'<circle cx="{cx + 13}" cy="{y}" r="4" fill="{color}"/>')
        out.append(f'<text class="s" x="{cx + 34}" y="{y + 4}">{esc(text)}</text>')
        cx += 46 + len(text) * 6.4
    return "".join(out)


# ── sequence diagrams: steps light up one after another, a dot carries each message ──
def sequence(name, title, lead, actors, steps, footer=None, w=1100, gap=50):
    n = len(steps)
    slot = 1.7
    total = (n + 2) * slot  # two empty slots at the end: the whole story stays visible for a moment
    top, head_h = 92, 54
    xs = [130 + i * (w - 260) / (len(actors) - 1) for i in range(len(actors))]
    y0 = top + head_h + 44
    h = y0 + n * gap + (44 if footer else 20)
    body = [heading(title, lead)]
    for x, (label, sub, color) in zip(xs, actors):
        body.append(f'<line class="life" x1="{x}" y1="{top + head_h}" x2="{x}" y2="{y0 + n * gap - 14}"/>')
        bw = 196
        body.append(f'<rect class="box" x="{x - bw / 2}" y="{top}" width="{bw}" height="{head_h}" rx="11"/>'
                    f'<rect x="{x - bw / 2}" y="{top}" width="{bw}" height="3.5" rx="1.75" fill="{color}"/>'
                    f'<text class="t" x="{x}" y="{top + 24}" text-anchor="middle">{esc(label)}</text>'
                    f'<text class="s" x="{x}" y="{top + 42}" text-anchor="middle">{esc(sub)}</text>')
    colors = set()
    for i, st in enumerate(steps):
        y = y0 + i * gap
        color = st.get("color", ORANGE)
        colors.add(color)
        a, b = i / (n + 2) * 1.0, (i + 0.75) / (n + 2)
        a = max(a, 0.001)
        on = f'<animate attributeName="opacity" dur="{total}s" repeatCount="indefinite" values=".28;.28;1;1" keyTimes="0;{a:.4f};{a + 0.012:.4f};1"/>'
        g = [f'<g opacity=".28">{on}']
        if "self" in st:
            x = xs[st["self"]]
            tw = max(len(st["label"]), len(st.get("sub", ""))) * 6.3 + 44
            side = 1 if x + 14 + tw < w - 10 else -1
            bx = x + 14 if side > 0 else x - 14 - tw
            g.append(f'<rect x="{bx}" y="{y - 17}" width="{tw}" height="{36 if st.get("sub") else 26}" rx="8" fill="{color}" fill-opacity=".1" stroke="{color}" stroke-opacity=".55"/>'
                     f'<circle cx="{bx + 15}" cy="{y - 4}" r="8.5" fill="{color}"/><text class="num" x="{bx + 15}" y="{y - 0.5}" text-anchor="middle">{i + 1}</text>'
                     f'<text class="lbl" x="{bx + 30}" y="{y}">{esc(st["label"])}</text>')
            if st.get("sub"):
                g.append(f'<text class="sub" x="{bx + 30}" y="{y + 14}">{esc(st["sub"])}</text>')
        else:
            x1, x2 = xs[st["from"]], xs[st["to"]]
            pid = f"s{name}{i}"
            dirn = 1 if x2 > x1 else -1
            g.append(f'<path id="{pid}" class="still" d="M{x1 + 6 * dirn} {y} L{x2 - 8 * dirn} {y}" stroke="{color}" '
                     f'marker-end="url(#a{color[1:]})"{' stroke-dasharray="5 5"' if st.get("dashed") else ""}/>')
            mid = (x1 + x2) / 2
            g.append(f'<circle cx="{mid - len(st["label"]) * 3.1 - 14}" cy="{y - 11}" r="8.5" fill="{color}"/>'
                     f'<text class="num" x="{mid - len(st["label"]) * 3.1 - 14}" y="{y - 7.5}" text-anchor="middle">{i + 1}</text>'
                     f'<text class="lbl" x="{mid}" y="{y - 7}" text-anchor="middle">{esc(st["label"])}</text>')
            if st.get("sub"):
                g.append(f'<text class="sub" x="{mid}" y="{y + 15}" text-anchor="middle">{esc(st["sub"])}</text>')
            g.append(f'<circle class="dot" r="4.5" fill="{color}" opacity="0"><animate attributeName="opacity" dur="{total}s" repeatCount="indefinite" '
                     f'values="0;0;1;1;0;0" keyTimes="0;{a:.4f};{a + 0.005:.4f};{b - 0.005:.4f};{b:.4f};1"/>'
                     f'<animateMotion dur="{total}s" repeatCount="indefinite" calcMode="linear" keyPoints="0;0;1;1" keyTimes="0;{a:.4f};{b:.4f};1">'
                     f'<mpath href="#{pid}" xlink:href="#{pid}"/></animateMotion></circle>')
        g.append("</g>")
        body.append("".join(g))
    if footer:
        body.append(f'<text class="s" x="32" y="{h - 22}">{esc(footer)}</text>')
    (OUT / f"{name}.svg").write_text(svg(w, int(h), title, lead, "".join(body), sorted(colors)))


# ── 1. the platform today ─────────────────────────────────────────────────
def architecture():
    b = [heading("AakaarIO platform architecture", "How a request moves through the system today. Solid = running, dashed = the next step for scale.")]
    b.append(f'<rect x="178" y="92" width="912" height="282" rx="16" fill="{ORANGE}" fill-opacity=".035" stroke="{ORANGE}" stroke-opacity=".18"/>'
             f'<text class="k" x="194" y="112" style="fill:{ORANGE}">AAKAARIO</text>')
    b.append(f'<rect x="178" y="392" width="912" height="226" rx="16" fill="{TEAL}" fill-opacity=".035" stroke="{TEAL}" stroke-opacity=".18"/>'
             f'<text class="k" x="194" y="412" style="fill:{TEAL}">ORION CRM  ·  Orion/</text>')
    b.append(box(24, 250, 130, 100, "Users", ["Browser", "builders, teams"], accent=TEXT))
    b.append(f'<rect class="box plan" x="160" y="140" width="10" height="420" rx="5" style="fill:{AMBER};fill-opacity:.12;stroke:{AMBER}"/>'
             f'<text class="s" transform="translate(152 548) rotate(-90)">Edge proxy · TLS · one domain (planned)</text>')
    b.append(box(200, 126, 180, 96, "UI-Server", ["Next.js static export", "served from a CDN"], ORANGE))
    b.append(box(420, 126, 300, 232, "API-Server", ["FastAPI · SQLModel · stateless"], ORANGE))
    for i, (label, color) in enumerate([("Auth · 2FA · JWT", ORANGE), ("Agents: Boss · Blueprint · BE · FE", ORANGE),
                                        ("Billing · credits · Razorpay", GREEN), ("Deployer · Site Host", VIOLET),
                                        ("Maintenance · SEO", VIOLET), ("ORION bridge · SSO signer", TEAL)]):
        b.append(chip(434, 182 + i * 28, 272, label, color))
    b.append(box(760, 126, 150, 82, "AakaarIO DB", ["SQLite in dev", "Postgres for prod"], VIOLET))
    b.append(box(760, 226, 150, 132, "Workers", ["claim jobs by lease", "Site Host deploys", "Maintenance checks", "Boss runs: threads"], VIOLET))
    b.append(box(942, 126, 136, 232, "External", ["Gemini · LLMs", "Razorpay (webhooks)", "Cloudflare DNS", "Docker hosts", "gVisor sandbox", "SMTP email"], GREEN))
    b.append(box(200, 448, 180, 96, "ORION web", ["Next.js (server)", "CRM · Data Belt UI"], TEAL))
    b.append(box(420, 430, 300, 170, "ORION APIs", ["crm_api · databelt_api (FastAPI)"], TEAL))
    for i, label in enumerate(["/auth/sso/aakaario: verify, provision", "Pipelines · warehouse · lakehouse", "Automation · Nova AI"]):
        b.append(chip(434, 484 + i * 30, 272, label, TEAL))
    b.append(box(760, 430, 150, 170, "ORION data", ["Postgres 17 + pgvector", "Redis", "MinIO / S3"], VIOLET))
    b.append(box(942, 430, 136, 170, "Celery", ["pipeline worker", "webhook worker", "streaming worker"], TEAL))
    b.append(edge("M154 285 C178 285 178 174 198 174", TEXT, dur=2.2))
    b.append(edge("M380 174 L418 174", ORANGE, "JSON", (382, 166), dur=1.6, begin=0.4))
    b.append(edge("M720 166 L758 166", VIOLET, dur=1.8))
    b.append(edge("M835 210 L835 224", VIOLET, dot=False))
    b.append(edge("M910 150 L940 150", GREEN, dur=2.0, begin=0.6))
    b.append(edge("M940 217 L722 217", GREEN, dur=2.4, begin=1.2))
    b.append(edge("M154 320 C178 320 178 496 198 496", TEXT, dur=2.6, begin=1.0))
    b.append(edge("M380 496 L418 496", TEAL, dur=1.6, begin=0.3))
    b.append(edge("M720 500 L758 500", VIOLET, dur=1.8, begin=0.5))
    b.append(edge("M910 520 L940 520", TEAL, dur=2.0, begin=0.9))
    b.append(edge("M570 358 L570 428", TEAL, "signed hand-off\nEd25519 · 60 s · via the browser", (580, 386), dur=1.9))
    b.append(legend(32, 650, [("line", ORANGE, "request / data flow"), ("dot", TEAL, "a message in flight"),
                              ("plan", AMBER, "planned"), ("dot", VIOLET, "state & workers"), ("dot", GREEN, "third-party")]))
    (OUT / "architecture.svg").write_text(svg(1100, 676, "AakaarIO platform architecture", "UI, API, workers, databases, ORION CRM and external services.",
                                              "".join(b), [TEXT, ORANGE, TEAL, VIOLET, GREEN]))


# ── 2. where it's going: the scaled-out shape ─────────────────────────────
def target():
    b = [heading("Target architecture for scale", "Every box can run more copies. State lives only in Postgres, Redis and object storage, never in a server process.")]
    b.append(box(24, 250, 120, 90, "Users", ["web · mobile"], accent=TEXT))
    b.append(box(176, 110, 160, 86, "CDN", ["UI-Server static", "assets, cached"], ORANGE))
    b.append(box(176, 236, 160, 118, "Edge proxy", ["TLS · WAF · one domain", "/api → API", "/crm → ORION"], AMBER))
    for i in range(3):
        b.append(f'<rect class="box pulse" x="{378 + i * 10}" y="{120 + i * 10}" width="220" height="150" rx="12" style="animation-delay:{i * 0.4}s"/>')
    b.append(box(398, 140, 220, 150, "API replicas × N", ["stateless FastAPI", "JWT auth, no sticky sessions", "rate limits in Redis", "uvicorn --proxy-headers"], ORANGE))
    for i in range(3):
        b.append(f'<rect class="box pulse" x="{378 + i * 10}" y="{320 + i * 10}" width="220" height="134" rx="12" style="animation-delay:{0.2 + i * 0.4}s"/>')
    b.append(box(398, 340, 220, 134, "Workers × N", ["claim jobs with leases", "deploys · checks · Boss runs", "emails · reminders · renewals"], VIOLET))
    b.append(box(662, 110, 200, 106, "Postgres", ["primary + read replica", "PgBouncer pool", "Alembic migrations"], VIOLET))
    b.append(box(662, 236, 200, 92, "Redis", ["rate limits · SSO jti", "short caches"], ROSE))
    b.append(box(662, 348, 200, 92, "Object storage", ["build artifacts · uploads", "S3 / R2, versioned"], VIOLET))
    b.append(box(662, 460, 200, 92, "Observability", ["logs · metrics · traces", "alerts on job age, 5xx"], GREEN))
    b.append(box(904, 110, 172, 160, "ORION", ["own services", "own Postgres", "Celery + Redis", "joined by SSO only"], TEAL))
    b.append(box(904, 290, 172, 120, "Providers", ["Razorpay · LLMs", "Cloudflare · Docker"], GREEN))
    b.append(edge("M144 280 C160 280 160 153 174 153", TEXT, dur=2.2))
    b.append(edge("M144 300 L174 300", TEXT, dur=1.6, begin=0.5))
    b.append(edge("M336 280 L396 215", AMBER, dur=1.8, begin=0.3))
    b.append(edge("M618 180 L660 160", VIOLET, dur=1.6, begin=0.2))
    b.append(edge("M618 230 L660 275", ROSE, dur=1.8, begin=0.7))
    b.append(edge("M508 290 L508 338", VIOLET, "enqueue\n(same txn)", (516, 312), dur=1.5))
    b.append(edge("M618 400 C640 400 640 170 660 175", VIOLET, dur=2.4, begin=0.9))
    b.append(edge("M618 430 L660 400", VIOLET, dur=1.9, begin=0.4))
    b.append(edge("M862 160 L902 170", TEAL, "SSO", (868, 152), dur=2.0, begin=1.1))
    b.append(edge("M618 462 C640 600 1000 600 990 412", GREEN, "calls out to providers", (744, 584), dur=3.2, begin=0.6))
    b.append(legend(32, 630, [("line", ORANGE, "traffic"), ("dot", VIOLET, "jobs & data"), ("dot", ROSE, "shared counters"),
                              ("dot", TEAL, "ORION"), ("dot", GREEN, "providers")]))
    (OUT / "target-architecture.svg").write_text(svg(1100, 660, "Target architecture for scale",
                                                     "Stateless API and worker replicas around Postgres, Redis and object storage.",
                                                     "".join(b), [TEXT, AMBER, VIOLET, ROSE, TEAL, GREEN, ORANGE]))


def purchase():
    sequence(
        "purchase-flow", "Purchase → entitlement (Razorpay)",
        "Plans, add-ons, renewals and credits all take this path. The server sets every price and grants only after Razorpay confirms.",
        [("Browser", "/pricing · Checkout.js", TEXT), ("API-Server", "billing/checkout.py", ORANGE),
         ("Razorpay", "test or live keys", GREEN), ("Database", "billing_* tables", VIOLET)],
        [
            {"from": 0, "to": 1, "label": "POST /checkout/plan · /orders · /credits", "sub": "ids and quantities only, never prices"},
            {"from": 1, "to": 3, "label": "price on the server, billing_orders row (created)", "sub": "GST 18%, paise, cart key reuses a pending order", "color": VIOLET},
            {"from": 1, "to": 2, "label": "create Razorpay order for our amount", "sub": "amount and currency checked on return", "color": GREEN},
            {"from": 1, "to": 0, "label": "order id + public key id", "sub": "Checkout.js opens: UPI first, AakaarIO logo"},
            {"from": 0, "to": 2, "label": "customer pays (UPI · card · netbanking)", "sub": "card and UPI data never reach our servers", "color": GREEN},
            {"from": 0, "to": 1, "label": "POST /checkout/verify (HMAC signature)", "sub": "strict id formats, signature checked first"},
            {"from": 1, "to": 2, "label": "re-fetch the payment from Razorpay", "sub": "order, amount, currency, captured: the browser is not trusted", "color": GREEN},
            {"from": 2, "to": 1, "label": "webhook payment.captured (signed)", "sub": "safety net if the tab closes · event id de-duplicated · 502 ⇒ retry", "color": GREEN, "dashed": True},
            {"from": 1, "to": 3, "label": "_fulfil(): created → paid, exactly once", "sub": "plan term + credits · add-ons · audit event", "color": VIOLET},
        ],
        footer="Verify and webhook can arrive in either order: both call the same _fulfil(), and its status transition lets only the first one grant.")


def sso():
    sequence(
        "orion-sso", "AakaarIO → ORION single sign-on",
        "One click on the ORION orb. No second password: ORION trusts AakaarIO's signature, never a shared secret.",
        [("Browser", "AakaarIO tab", TEXT), ("AakaarIO API", "app/api/orion.py", ORANGE),
         ("ORION web", "/sso page", TEAL), ("ORION crm_api", "aakaario_sso.py", TEAL), ("ORION DB", "Postgres", VIOLET)],
        [
            {"from": 0, "to": 1, "label": "POST /api/v1/app/orion/sso", "sub": "AakaarIO session (JWT)"},
            {"self": 1, "label": "plan includes CRM? Max · Enterprise · Ecosystem", "sub": "else 402 UPGRADE_REQUIRED", "color": ORANGE},
            {"self": 1, "label": "sign Ed25519 token: sub, email, plan, jti", "sub": "expires in 60 s, private key never leaves AakaarIO", "color": ORANGE},
            {"from": 1, "to": 0, "label": "redirect to ORION /sso#token=…", "sub": "in the URL fragment: never sent to servers or logs"},
            {"from": 0, "to": 2, "label": "open ORION /sso", "sub": "page reads the fragment, then clears it", "color": TEAL},
            {"from": 2, "to": 3, "label": "POST /api/v1/auth/sso/aakaario", "sub": "{ token }", "color": TEAL},
            {"self": 3, "label": "verify with the PUBLIC key", "sub": "iss / aud · exp · jti used once (Redis)", "color": TEAL},
            {"from": 3, "to": 4, "label": "find or create workspace + user", "sub": "external_ref aakaario:user:<uid> · no password", "color": VIOLET},
            {"from": 3, "to": 2, "label": "ORION access + refresh tokens", "sub": "user lands in their CRM workspace", "color": TEAL},
        ],
        footer="Leaked ORION data can't mint AakaarIO logins: ORION holds only the public key. A replayed or expired token is refused.")


def jobs():
    sequence(
        "job-leases", "Durable background jobs (leases)",
        "Work is a database row that workers claim. Already used by Site Host deploys and Maintenance checks; Boss runs and repairs move here next.",
        [("API-Server", "records the job", ORANGE), ("Jobs table", "Postgres", VIOLET), ("Worker A", "any machine", TEAL), ("Worker B", "any machine", TEAL)],
        [
            {"from": 0, "to": 1, "label": "INSERT job (QUEUED)", "sub": "in the same transaction as the change that needs it", "color": VIOLET},
            {"from": 2, "to": 1, "label": "claim: UPDATE … SET lease = A WHERE lease is free", "sub": "1 row → A owns it", "color": TEAL},
            {"from": 3, "to": 1, "label": "same claim from B", "sub": "0 rows → a job never runs twice", "color": ROSE, "dashed": True},
            {"from": 2, "to": 1, "label": "heartbeat: renew the lease every lease/3 s", "sub": "progress and attempts are visible", "color": TEAL},
            {"self": 2, "label": "Worker A crashes or the machine restarts", "sub": "the job is not lost", "color": ROSE},
            {"self": 1, "label": "lease expires → job is claimable again", "sub": "reaper: retry up to MAX_ATTEMPTS, else FAILED", "color": VIOLET},
            {"from": 3, "to": 1, "label": "B claims it (attempt 2)", "sub": "side effects are idempotent by design", "color": TEAL},
            {"from": 3, "to": 1, "label": "DONE + result + audit event", "sub": "SIGTERM: finish jobs in hand, stop claiming", "color": GREEN},
        ],
        footer="Postgres does the locking, so scaling out is starting another worker. No extra queue service is needed until volume demands one.")


if __name__ == "__main__":
    architecture()
    target()
    purchase()
    sso()
    jobs()
    print("wrote", ", ".join(sorted(p.name for p in OUT.glob("*.svg"))))
