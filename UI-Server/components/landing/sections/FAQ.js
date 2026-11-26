// components/landing/sections/FAQ.js
//
// "Frequently Asked Questions" — searchable, category-tabbed accordion beside
// a 3D illustration brought to life with overlays: its browser card types out
// whichever question is open (or the current search), the answer row
// re-scans, and the "?" bubble flashes on every new question. All accents
// read the site theme tokens, so it follows the Brand Identity palette.

"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Reveal } from "../ui/Reveal";

const UI = "'Plus Jakarta Sans', 'Inter', -apple-system, sans-serif";
const ACCENT = "var(--c-main)";
const tint = (a) => `rgba(var(--c-main-rgb), ${a})`;

// ─── Icons ────────────────────────────────────────────────────────────────
const Svg = ({ size = 18, children, sw = 1.8 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, display: "block" }} aria-hidden="true">{children}</svg>
);
const I = {
  search: (p) => <Svg {...p}><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4.2-4.2" /></Svg>,
  arrow: (p) => <Svg {...p}><path d="M5 12h14M13 6l6 6-6 6" /></Svg>,
  grid: (p) => <Svg {...p}><rect x="4" y="4" width="6.5" height="6.5" rx="1.5" /><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5" /><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5" /><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5" /></Svg>,
  cube: (p) => <Svg {...p}><path d="M12 2.8l8 4.6v9.2l-8 4.6-8-4.6V7.4l8-4.6z" /><path d="M4 7.4l8 4.6 8-4.6M12 12v9.2" /></Svg>,
  card: (p) => <Svg {...p}><rect x="3" y="5.5" width="18" height="13" rx="2.5" /><path d="M3 10h18M7 15h4" /></Svg>,
  code: (p) => <Svg {...p}><path d="M8.5 8L4 12l4.5 4M15.5 8L20 12l-4.5 4" /></Svg>,
  user: (p) => <Svg {...p}><circle cx="12" cy="8.5" r="4" /><path d="M4.5 20.5a7.5 7.5 0 0115 0" /></Svg>,
  shield: (p) => <Svg {...p}><path d="M12 2.8l7.5 3.2V11c0 5-3.2 8.4-7.5 10-4.3-1.6-7.5-5-7.5-10V6l7.5-3.2z" /></Svg>,
  rocket: (p) => <Svg {...p}><path d="M5 15c-1.5 1.5-2 5-2 5s3.5-.5 5-2" /><path d="M9 15l-3-3c1.5-4.5 5.5-8.5 13-9 -.5 7.5-4.5 11.5-9 13z" /><circle cx="14.5" cy="9.5" r="1.8" /></Svg>,
  users: (p) => <Svg {...p}><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0113 0" /><path d="M16 4.5a3.5 3.5 0 010 7M21.5 20a6.5 6.5 0 00-4-6" /></Svg>,
  globe: (p) => <Svg {...p}><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z" /></Svg>,
  db: (p) => <Svg {...p}><ellipse cx="12" cy="6" rx="7.5" ry="3" /><path d="M4.5 6v12c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3V6M4.5 12c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3" /></Svg>,
  lock: (p) => <Svg {...p}><rect x="4.5" y="10.5" width="15" height="10" rx="2" /><path d="M8 10.5V7.5a4 4 0 018 0v3" /></Svg>,
  refresh: (p) => <Svg {...p}><path d="M20 12a8 8 0 11-2.3-5.7M20 4v4.5h-4.5" /></Svg>,
  chev: (p) => <Svg {...p}><path d="M6 9l6 6 6-6" /></Svg>,
  headset: (p) => <Svg {...p}><path d="M4 14v-2a8 8 0 0116 0v2" /><rect x="3" y="13" width="4" height="6" rx="1.5" /><rect x="17" y="13" width="4" height="6" rx="1.5" /><path d="M19 19c0 1.5-2 2.5-5 2.5" /></Svg>,
  x: (p) => <Svg {...p}><path d="M6 6l12 12M18 6L6 18" /></Svg>,
};

// ─── Content ──────────────────────────────────────────────────────────────
const CATEGORIES = [
  { id: "general", label: "General", icon: I.grid },
  { id: "product", label: "Product", icon: I.cube },
  { id: "billing", label: "Billing", icon: I.card },
  { id: "technical", label: "Technical", icon: I.code },
  { id: "account", label: "Account", icon: I.user },
  { id: "security", label: "Security", icon: I.shield },
];

const FAQS = {
  general: [
    { icon: I.cube, q: "What exactly is AakaarIO?", a: "AakaarIO is an AI-powered platform that helps you build, deploy, and manage production-ready software from idea to live. It generates the complete frontend, backend, database, authentication, and deployment setup using AI agents." },
    { icon: I.code, q: "Do I need to know how to code?", a: "Not at all. If you can describe your business in a sentence, you can build with AakaarIO. Developers can still open the generated code, edit it, and extend it whenever they want." },
    { icon: I.rocket, q: "How is this different from other website builders?", a: "Most builders stop at a front page. AakaarIO generates a real full-stack application — pages, APIs, database, auth, forms and analytics — and deploys it for you, all in one place." },
    { icon: I.card, q: "Can I use my own domain name?", a: "Yes. Connect any custom domain in a couple of clicks and we provision and renew the SSL certificate automatically." },
    { icon: I.users, q: "What if I decide to leave the platform?", a: "You're never locked in. Export your full source code and all of your data at any time and host it wherever you like." },
    { icon: I.shield, q: "Is my data and code secure?", a: "Yes. Everything is encrypted in transit and at rest, projects are isolated from each other, and you control exactly who on your team can access what." },
  ],
  product: [
    { icon: I.cube, q: "What can I build with AakaarIO?", a: "Business websites, SaaS dashboards, internal tools, booking systems, portfolios, landing pages with forms — anything that needs a UI, a backend and a database." },
    { icon: I.refresh, q: "Can I keep editing my app after it's generated?", a: "Absolutely. Describe changes in plain language, tweak the design visually, or edit the code directly. Every change is versioned so you can roll back." },
    { icon: I.db, q: "Does every app come with a database?", a: "Yes. A secure database is created automatically for each project, with tables generated from what your app needs." },
    { icon: I.globe, q: "Are the sites mobile friendly and fast?", a: "Every app is responsive by default and optimised for fast loading and good SEO out of the box." },
  ],
  billing: [
    { icon: I.card, q: "Is there a free plan?", a: "Yes. You can start building for free and upgrade only when you need more projects, custom domains or team features." },
    { icon: I.refresh, q: "Can I change or cancel my plan anytime?", a: "You can upgrade, downgrade or cancel whenever you like. Changes apply from your next billing cycle, with no cancellation fees." },
    { icon: I.globe, q: "Which payment methods do you accept?", a: "All major credit and debit cards. Annual plans and invoicing are available for teams." },
    { icon: I.users, q: "Do you offer discounts for startups or students?", a: "Yes — reach out to our team with a little about your project and we'll share the current programmes." },
  ],
  technical: [
    { icon: I.code, q: "Which tech stack does AakaarIO generate?", a: "Modern, widely used tools: React / Next.js with Tailwind on the frontend, Node.js or Python services on the backend, and Postgres, MongoDB or Redis for data." },
    { icon: I.globe, q: "Where are apps hosted?", a: "On managed cloud infrastructure with automatic scaling, SSL and CI/CD. You can also export and deploy to your own cloud." },
    { icon: I.db, q: "Can I connect third-party APIs and services?", a: "Yes. The Connect agent integrates payments, email, auth providers, GitHub, Slack and 100+ other services." },
    { icon: I.refresh, q: "Do you have version control?", a: "Every generation and edit is versioned. Sync to GitHub to use your usual branches and pull-request workflow." },
  ],
  account: [
    { icon: I.user, q: "How do I create an account?", a: "Sign up with your email or a supported sign-in provider — it takes under a minute and no credit card is required." },
    { icon: I.users, q: "Can I invite my team?", a: "Yes. Invite teammates, assign roles, and control access per project." },
    { icon: I.lock, q: "I forgot my password — what do I do?", a: "Use “Forgot password” on the sign-in page and we'll email you a secure reset link." },
    { icon: I.x, q: "How do I delete my account?", a: "You can delete your account from settings. We recommend exporting your projects first — deletion is permanent." },
  ],
  security: [
    { icon: I.shield, q: "Is my data and code secure?", a: "Yes. Data is encrypted in transit and at rest, projects are isolated, and infrastructure is monitored around the clock." },
    { icon: I.lock, q: "Do you support SSO and role-based access?", a: "Team plans include SSO and role-based access control so you decide exactly who can view, edit or deploy." },
    { icon: I.db, q: "Who owns the code and data?", a: "You do. Everything you build and every record your app collects belongs to you and can be exported at any time." },
    { icon: I.refresh, q: "Do you back up my projects?", a: "Projects and databases are backed up automatically, and version history lets you restore earlier states." },
  ],
};

// ─── Section ──────────────────────────────────────────────────────────────
export default function FAQ({ isMobile, onContact }) {
  const [cat, setCat] = useState("general");
  const [open, setOpen] = useState(0);
  const [query, setQuery] = useState("");
  const [bumpKey, setBumpKey] = useState(0);
  const [wrapRef, width] = useWidth();
  const stacked = (width > 0 && width < 900) || isMobile;

  const q = query.trim().toLowerCase();
  const items = useMemo(() => {
    if (!q) return FAQS[cat].map((it) => ({ ...it }));
    return Object.entries(FAQS).flatMap(([c, list]) =>
      list.filter((it) => (it.q + " " + it.a).toLowerCase().includes(q)).map((it) => ({ ...it, cat: c }))
    ).filter((it, i, arr) => arr.findIndex((o) => o.q === it.q) === i);
  }, [cat, q]);

  const toggle = (i) => { setOpen((o) => (o === i ? -1 : i)); setBumpKey((k) => k + 1); };
  const selectCat = (id) => { setCat(id); setQuery(""); setOpen(0); setBumpKey((k) => k + 1); };
  const onSearch = (v) => { setQuery(v); setOpen(v.trim() ? 0 : open); };

  // What the illustration's browser card "types": the search, else the open question.
  const screenText = q ? query : items[open]?.q || "How can we help?";

  const contact = () => {
    if (onContact) return onContact();
    document.getElementById("contact-cta")?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  return (
    <div ref={wrapRef} style={{ maxWidth: 1180, margin: "0 auto", padding: isMobile ? "72px 16px 40px" : "120px 24px 40px", fontFamily: UI }}>
      {/* ── Header ─────────────────────────────────────────────────── */}
      <Reveal style={{ textAlign: "center", marginBottom: 26 }}>
        <h2 style={{ fontSize: isMobile ? "clamp(30px, calc(8.5 * var(--zvw)), 40px)" : "clamp(38px, calc(4.2 * var(--zvw)), 54px)", fontWeight: 800, letterSpacing: "-0.035em", lineHeight: 1.08, color: "#fff", margin: "0 0 14px" }}>
          Frequently Asked <span style={{ color: ACCENT, transition: "color 0.6s ease" }}>Questions</span>
        </h2>
        <p style={{ color: "rgba(255,255,255,0.58)", fontSize: isMobile ? "calc(0.875rem / var(--landing-zoom, 1))" : "calc(0.96875rem / var(--landing-zoom, 1))", lineHeight: 1.6, margin: 0 }}>
          Find quick answers to common questions about AakaarIO.<br />
          Can&rsquo;t find what you&rsquo;re looking for? We&rsquo;re here to help.
        </p>
      </Reveal>

      {/* ── Search ─────────────────────────────────────────────────── */}
      <Reveal delay={0.08}>
        <form
          role="search"
          onSubmit={(e) => { e.preventDefault(); setBumpKey((k) => k + 1); }}
          className="faq-search"
          style={{ maxWidth: 620, margin: "0 auto 22px", display: "flex", alignItems: "center", gap: 12, padding: "7px 7px 7px 18px", borderRadius: 999, background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 10px 30px rgba(0,0,0,0.35)" }}
        >
          <span style={{ color: "rgba(255,255,255,0.6)", display: "flex" }}><I.search size={17} /></span>
          <input
            value={query}
            onChange={(e) => onSearch(e.target.value)}
            placeholder="Search questions, topics or keywords..."
            aria-label="Search questions"
            style={{ flex: 1, minWidth: 0, background: "transparent", border: "none", outline: "none", color: "#fff", fontSize: "calc(0.84375rem / var(--landing-zoom, 1))", fontFamily: UI }}
          />
          {query && (
            <button type="button" onClick={() => onSearch("")} aria-label="Clear search" style={{ background: "none", border: "none", color: "rgba(255,255,255,0.5)", cursor: "pointer", display: "flex", padding: 4 }}>
              <I.x size={15} />
            </button>
          )}
          <button type="submit" aria-label="Search" className="faq-send" style={{ width: 36, height: 36, borderRadius: "50%", border: "none", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", background: `var(--c-soft)`, boxShadow: `0 0 20px ${tint(0.45)}`, flexShrink: 0 }}>
            <I.arrow size={16} />
          </button>
        </form>
      </Reveal>

      {/* ── Category tabs ──────────────────────────────────────────── */}
      <Reveal delay={0.14}>
        <div className="faq-tabs" style={{ display: "flex", justifyContent: stacked ? "flex-start" : "center", gap: 10, overflowX: "auto", padding: "4px 2px 6px", marginBottom: isMobile ? 26 : 34, scrollbarWidth: "none" }}>
          {CATEGORIES.map(({ id, label, icon: Icon }) => {
            const on = !q && cat === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => selectCat(id)}
                aria-pressed={on}
                className="faq-tab"
                style={{ flexShrink: 0, display: "inline-flex", alignItems: "center", gap: 9, padding: "10px 22px", minWidth: isMobile ? 0 : 118, justifyContent: "center", borderRadius: 12, cursor: "pointer", fontSize: "calc(0.8125rem / var(--landing-zoom, 1))", fontWeight: 500, fontFamily: UI, color: on ? "#fff" : "rgba(255,255,255,0.75)", background: on ? tint(0.14) : "rgba(255,255,255,0.03)", border: `1px solid ${on ? tint(0.7) : "rgba(255,255,255,0.08)"}`, boxShadow: on ? `0 0 22px ${tint(0.22)}, inset 0 0 12px ${tint(0.12)}` : "none" }}
              >
                <span style={{ color: on ? ACCENT : "currentColor", display: "flex" }}><Icon size={16} /></span>
                {label}
              </button>
            );
          })}
        </div>
      </Reveal>

      {/* ── Illustration + accordion ───────────────────────────────── */}
      <div style={{ display: "grid", gridTemplateColumns: stacked ? "1fr" : "minmax(0, 1.12fr) minmax(0, 1fr)", gap: stacked ? 20 : 28, alignItems: "center" }}>
        <Reveal delay={0.1} from="left">
          <FaqIllustration text={screenText} hold={!!q} bumpKey={bumpKey} compact={stacked} />
        </Reveal>

        <div>
          {q && (
            <div style={{ fontSize: "calc(0.78125rem / var(--landing-zoom, 1))", color: "rgba(255,255,255,0.55)", marginBottom: 10 }}>
              {items.length ? `${items.length} result${items.length > 1 ? "s" : ""} for “${query.trim()}”` : `No results for “${query.trim()}”`}
            </div>
          )}
          <div key={q ? "search" : cat} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {items.map((it, i) => (
              <FaqItem key={it.q} item={it} index={i} open={open === i} onToggle={() => toggle(i)} query={q} category={q ? CATEGORIES.find((c) => c.id === it.cat)?.label : null} />
            ))}
            {!items.length && (
              <div style={{ padding: "26px 20px", borderRadius: 14, border: "1px dashed rgba(255,255,255,0.14)", color: "rgba(255,255,255,0.6)", fontSize: "calc(0.84375rem / var(--landing-zoom, 1))", textAlign: "center" }}>
                We couldn&rsquo;t find that one. Try another keyword, or ask our team directly below.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ── Support bar ────────────────────────────────────────────── */}
      <Reveal delay={0.1}>
        <div style={{ marginTop: isMobile ? 28 : 36, display: "flex", flexDirection: isMobile ? "column" : "row", alignItems: isMobile ? "flex-start" : "center", gap: 16, padding: isMobile ? "18px 18px" : "18px 22px", borderRadius: 18, background: "transparent", border: "1px solid rgba(255,255,255,0.08)" }}>
          <span className="faq-support-icon" style={{ width: 46, height: 46, borderRadius: 14, display: "flex", alignItems: "center", justifyContent: "center", color: ACCENT, background: tint(0.12), border: `1px solid ${tint(0.3)}`, flexShrink: 0 }}>
            <I.headset size={22} />
          </span>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: "calc(0.9375rem / var(--landing-zoom, 1))", fontWeight: 600, color: "#fff" }}>Still have questions?</div>
            <div style={{ fontSize: "calc(0.8125rem / var(--landing-zoom, 1))", color: "rgba(255,255,255,0.55)", marginTop: 3 }}>Our support team is here to help you 24/7.</div>
          </div>
          <button type="button" onClick={contact} className="faq-cta" style={{ display: "inline-flex", alignItems: "center", gap: 10, padding: "13px 24px", borderRadius: 12, border: "none", cursor: "pointer", color: "#fff", fontSize: "calc(0.875rem / var(--landing-zoom, 1))", fontWeight: 600, fontFamily: UI, background: `var(--c-soft)`, boxShadow: `0 10px 26px -8px ${tint(0.65)}` }}>
            Contact Support <I.arrow size={16} />
          </button>
        </div>
      </Reveal>
    </div>
  );
}

function useWidth() {
  const ref = useRef(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

// Wraps search matches in a highlight.
function Highlight({ text, query }) {
  if (!query) return text;
  const i = text.toLowerCase().indexOf(query);
  if (i < 0) return text;
  return <>{text.slice(0, i)}<mark style={{ background: tint(0.25), color: "#fff", borderRadius: 3, padding: "0 1px" }}>{text.slice(i, i + query.length)}</mark>{text.slice(i + query.length)}</>;
}

function FaqItem({ item, index, open, onToggle, query, category }) {
  const Icon = item.icon;
  const id = `faq-${index}-${item.q.length}`;
  return (
    <div
      className="faq-item"
      style={{ animationDelay: `${index * 55}ms`, borderRadius: 14, background: open ? tint(0.07) : "rgba(255,255,255,0.025)", border: `1px solid ${open ? tint(0.35) : "rgba(255,255,255,0.08)"}`, boxShadow: open ? `0 10px 30px -12px ${tint(0.35)}` : "none", transition: "background 0.35s ease, border-color 0.35s ease, box-shadow 0.35s ease" }}
    >
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={id}
        style={{ width: "100%", display: "flex", alignItems: "center", gap: 14, padding: "12px 16px", background: "none", border: "none", cursor: "pointer", textAlign: "left", color: "#fff", fontFamily: UI }}
      >
        <span style={{ width: 34, height: 34, borderRadius: 10, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, color: open ? ACCENT : "rgba(255,255,255,0.85)", background: open ? tint(0.12) : "rgba(255,255,255,0.05)", border: `1px solid ${open ? tint(0.3) : "rgba(255,255,255,0.08)"}`, transition: "all 0.35s ease" }}>
          <Icon size={16} />
        </span>
        <span style={{ flex: 1, minWidth: 0 }}>
          {category && <span style={{ display: "block", fontSize: "calc(0.75rem / var(--landing-zoom, 1))", fontWeight: 600, color: ACCENT, marginBottom: 2 }}>{category}</span>}
          <span style={{ fontSize: "calc(0.875rem / var(--landing-zoom, 1))", fontWeight: 500 }}><Highlight text={item.q} query={query} /></span>
        </span>
        <span style={{ display: "flex", color: open ? ACCENT : "rgba(255,255,255,0.7)", transform: open ? "rotate(180deg)" : "none", transition: "transform 0.35s ease, color 0.35s ease" }}>
          <I.chev size={18} />
        </span>
      </button>
      <div id={id} role="region" style={{ display: "grid", gridTemplateRows: open ? "1fr" : "0fr", transition: "grid-template-rows 0.4s cubic-bezier(0.22, 1, 0.36, 1)" }}>
        <div style={{ overflow: "hidden" }}>
          <p style={{ margin: 0, padding: "2px 18px 16px 64px", fontSize: "calc(0.84375rem / var(--landing-zoom, 1))", lineHeight: 1.65, color: "rgba(255,255,255,0.62)", opacity: open ? 1 : 0, transform: open ? "none" : "translateY(-4px)", transition: "opacity 0.35s ease 0.05s, transform 0.35s ease 0.05s" }}>
            <Highlight text={item.a} query={query} />
          </p>
        </div>
      </div>
    </div>
  );
}

// ─── Illustration ─────────────────────────────────────────────────────────
// The 3D illustration (public/assets/faq-illustration.webp, 1536×1024,
// transparent) brought to life with overlays placed in the image's own
// coordinates: the browser card's search bar types the open question (or
// the live search), glows pulse on the bulb / Q badge / laptop, the stars
// twinkle, the "?" bubble flashes on every new question, and the whole piece
// floats and tilts toward the cursor.
const IMG = "/assets/faq-illustration.webp";
// Only the orange parts of the artwork (ring, glows, card rims, Q badge,
// laptop logo, books, "?"), cut out of IMG. It sits exactly on top and is
// hue-rotated by --c-hue-shift, so the illustration follows the site theme.
const IMG_ACCENT = "/assets/faq-illustration-accent.webp";
const IMG_W = 1536;
const IMG_H = 1024;
const at = (x, y) => ({ left: `${(x / IMG_W) * 100}%`, top: `${(y / IMG_H) * 100}%` });

// The painted orbit ring, fitted in image pixels (centre, radii, tilt).
const ORBIT = { cx: 790, cy: 478, rx: 688, ry: 126, rot: 14 };
function orbitPoint(deg) {
  const t = (ORBIT.rot * Math.PI) / 180;
  const a = (deg * Math.PI) / 180;
  return [
    ORBIT.cx + ORBIT.rx * Math.cos(a) * Math.cos(t) - ORBIT.ry * Math.sin(a) * Math.sin(t),
    ORBIT.cy + ORBIT.rx * Math.cos(a) * Math.sin(t) + ORBIT.ry * Math.sin(a) * Math.cos(t),
  ];
}
// Comets only run where the ring is visible in front of the scene: the
// right-hand sweep past the laptop, and the far-left bend. Each travels its
// arc for 60% of the cycle, then rests hidden.
const COMETS = [
  { from: -18, to: 72, offset: 0 },
  { from: 150, to: 222, offset: 0.5 },
];
const COMET_CYCLE = 3200; // ms
const TAIL = [22, 15, 10, 7]; // head → tail radii

function OrbitComets() {
  const refs = useRef([]);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf;
    const t0 = performance.now();
    const tick = (now) => {
      COMETS.forEach((c, ci) => {
        TAIL.forEach((_, ti) => {
          const el = refs.current[ci * TAIL.length + ti];
          if (!el) return;
          const phase = (((now - t0) / COMET_CYCLE + c.offset - ti * 0.02) % 1 + 1) % 1;
          const p = Math.min(phase / 0.6, 1);
          const [x, y] = orbitPoint(c.from + (c.to - c.from) * p);
          const fade = phase > 0.6 ? 0 : Math.min(p / 0.12, 1, (1 - p) / 0.15);
          el.setAttribute("cx", x.toFixed(1));
          el.setAttribute("cy", y.toFixed(1));
          el.setAttribute("opacity", (fade * (1 - ti * 0.22)).toFixed(3));
        });
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <svg viewBox={`0 0 ${IMG_W} ${IMG_H}`} className="faq-comets" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", overflow: "visible", pointerEvents: "none", mixBlendMode: "screen" }}>
      <defs>
        <radialGradient id="faq-comet-grad">
          <stop offset="0" stopColor="#fff" />
          <stop offset="0.3" stopColor="var(--c-light)" />
          <stop offset="1" stopColor="var(--c-main)" stopOpacity="0" />
        </radialGradient>
      </defs>
      {COMETS.flatMap((c, ci) =>
        TAIL.map((r, ti) => (
          <circle key={`${ci}-${ti}`} ref={(el) => (refs.current[ci * TAIL.length + ti] = el)} r={r} cx="0" cy="0" fill="url(#faq-comet-grad)" opacity="0" />
        ))
      )}
    </svg>
  );
}

// Sample searches the card keeps typing while the visitor is just browsing.
const IDLE_QUERIES = [
  "How do I connect a custom domain?",
  "Can I export my source code?",
  "Is there a free plan?",
  "How secure is my data?",
  "Which tech stack is generated?",
  "Can I invite my team?",
];

function FaqIllustration({ text, hold, bumpKey, compact }) {
  const [typed, setTyped] = useState("");
  const [tilt, setTilt] = useState({ x: 0, y: 0 });

  // Typewriter loop: type `text` (the open question / live search), hold,
  // erase, then cycle through sample queries. While the visitor is searching
  // (`hold`), the typed query just stays put.
  useEffect(() => {
    if (hold) { setTyped(text); return; } // mirror live search keystrokes as-is
    const queue = [text, ...IDLE_QUERIES.filter((q) => q !== text)];
    let qi = 0, i = 0, deleting = false, timer;
    setTyped("");
    const step = () => {
      const target = queue[qi % queue.length];
      if (!deleting) {
        i += 1;
        setTyped(target.slice(0, i));
        if (i >= target.length) {
          deleting = true;
          timer = setTimeout(step, 1800);
          return;
        }
        timer = setTimeout(step, 38 + Math.random() * 40);
      } else {
        i -= 1;
        setTyped(target.slice(0, i));
        if (i <= 0) {
          deleting = false;
          qi += 1;
          timer = setTimeout(step, 350);
          return;
        }
        timer = setTimeout(step, 18);
      }
    };
    timer = setTimeout(step, 200);
    return () => clearTimeout(timer);
  }, [text, hold]);

  const glow = (x, y, size, alpha, cls, extra = {}) => (
    <span
      className={cls}
      style={{ position: "absolute", ...at(x, y), width: `${size}%`, aspectRatio: "1", transform: "translate(-50%, -50%)", borderRadius: "50%", background: `transparent`, mixBlendMode: "screen", pointerEvents: "none", ...extra }}
    />
  );

  return (
    <div
      aria-hidden="true"
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        setTilt({ x: ((e.clientX - r.left) / r.width - 0.5) * 2, y: ((e.clientY - r.top) / r.height - 0.5) * 2 });
      }}
      onPointerLeave={() => setTilt({ x: 0, y: 0 })}
      style={{ position: "relative", width: "100%", maxWidth: compact ? 520 : "none", margin: "0 auto", perspective: 1000 }}
    >
      {/* Brand-coloured floor glow behind the scene */}
      <div style={{ position: "absolute", left: "12%", right: "12%", top: "30%", bottom: "0%", borderRadius: "50%", background: `transparent`,}} />

      <div
        style={{ position: "relative", transform: `rotateX(${-tilt.y * 4}deg) rotateY(${tilt.x * 5}deg)`, transition: "transform 0.4s cubic-bezier(0.22, 1, 0.36, 1)", transformStyle: "preserve-3d" }}
      >
        <div className="faq-img-float" style={{ position: "relative", aspectRatio: `${IMG_W} / ${IMG_H}`, containerType: "inline-size" }}>
          <img loading="lazy" decoding="async" src={IMG} alt="" draggable={false} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "contain", userSelect: "none" }} />
          <img loading="lazy" decoding="async" src={IMG_ACCENT} alt="" draggable={false} className="brand-tinted" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "contain", userSelect: "none" }} />

          {/* Light comets racing along the orbit ring */}
          <OrbitComets />

          {/* Pulsing light on the bulb, the Q badge and the laptop logo */}
          {glow(400, 232, 20, "rgba(255, 200, 70, 0.55)", "faq-pulse")}
          {glow(645, 285, 11, tint(0.6), "faq-pulse", { animationDelay: "-0.8s" })}
          {glow(855, 610, 15, tint(0.45), "faq-pulse", { animationDelay: "-1.6s" })}

          {/* "?" bubble flashes on every new question */}
          <span key={`q-${bumpKey}`} className="faq-flash" style={{ position: "absolute", ...at(1255, 258), width: "18%", aspectRatio: "1", transform: "translate(-50%, -50%)", borderRadius: "50%", background: `transparent`, mixBlendMode: "screen", pointerEvents: "none" }} />

          {/* Twinkling stars on top of the painted ones */}
          {[[420, 404, 0], [1057, 590, 0.7], [1342, 500, 1.4], [240, 150, 2], [1450, 330, 0.4]].map(([x, y, d], i) => (
            <svg key={i} viewBox="0 0 24 24" className="faq-twinkle-img" style={{ position: "absolute", ...at(x, y), width: i < 3 ? "3.2%" : "2%", transform: "translate(-50%, -50%)", animationDelay: `${d}s`, overflow: "visible", pointerEvents: "none" }}>
              <path d="M12 0l2.6 9.4L24 12l-9.4 2.6L12 24l-2.6-9.4L0 12l9.4-2.6z" fill="#FFE2A6" />
            </svg>
          ))}

          {/* Typed query in the card's search bar (the card is tilted ~8°) */}
          <div style={{ position: "absolute", ...at(682, 190), width: "22%", transform: "translateY(-50%) rotate(7.9deg)", transformOrigin: "left center", display: "flex", alignItems: "center", fontSize: compact ? "2.3cqw" : "2cqw", fontWeight: 500, color: "rgba(255,255,255,0.88)", whiteSpace: "nowrap", overflow: "hidden", fontFamily: UI, pointerEvents: "none" }}>
            <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{typed}</span>
            <span className="faq-caret" style={{ display: "inline-block", width: "0.12em", height: "1.1em", background: ACCENT, marginLeft: "0.15em", flexShrink: 0 }} />
          </div>

          {/* Answer lines re-draw beside the "A" badge for each question */}
          <div key={`a-${text}`} style={{ position: "absolute", ...at(772, 395), width: "14.5%", transform: "rotate(7.9deg)", transformOrigin: "left top", pointerEvents: "none" }}>
            <span className="faq-scan" style={{ display: "block", height: "0.55cqw", borderRadius: 4, background: tint(0.9), boxShadow: `0 0 10px ${tint(0.8)}` }} />
          </div>
        </div>
      </div>
    </div>
  );
}
