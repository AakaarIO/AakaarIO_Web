// components/landing/sections/JoinUs.js
//
// "Let's build the future. Join us now!" — the closing sitemap block above the
// footer: headline with an animated Ideas → Build → Deploy → Scale ticker, a
// brand column with socials, four link columns, a newsletter sign-up and the
// legal bar. Accents read the live theme tokens.

"use client";

import React, { useEffect, useRef, useState } from "react";
import { Reveal, SplitReveal } from "../ui/Reveal";
import { IconDiscord, IconLinkedIn, IconX, IconInstagram } from "../ui/Icons";
import { LogoMark } from "./Footer";

const UI = "'Plus Jakarta Sans', 'Inter', -apple-system, sans-serif";
const HEAD = "'Sora', 'Plus Jakarta Sans', sans-serif";
const ACCENT = "var(--c-main)";

const STAGES = ["Ideas", "Build", "Deploy", "Scale"];

const COLUMNS = [
  { title: "Product", links: ["Features", "Pricing", "Use cases", "Templates", "Roadmap"] },
  { title: "Company", links: ["Our story", "Careers", "Blog", "Media", "Contact us"] },
  { title: "Resources", links: ["Documentation", "Help center", "Community", "Status", "Changelog"] },
  { title: "Legal", links: ["Privacy Policy", "Terms of Service", "Community Guidelines", "Cookie Policy", "Sitemap"] },
];

const SOCIALS = [
  { name: "LinkedIn", href: "https://www.linkedin.com/company/aakaario", icon: <IconLinkedIn /> },
  { name: "X", href: "https://x.com/aakaario", icon: <IconX /> },
  { name: "Instagram", href: "https://www.instagram.com/aakaar.io/", icon: <IconInstagram /> },
  { name: "Discord", href: "#", icon: <IconDiscord /> },
];

const LEGAL_BAR = ["Sitemap", "Accessibility", "Cookies", "Preferences"];

export default function JoinUs({ isMobile: isMobileProp, onSubscribe }) {
  // Lay out by the block's own width: three columns when wide, stacked rows
  // on tablets, and two-up link columns on phones.
  const wrapRef = useRef(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!wrapRef.current) return;
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(wrapRef.current);
    return () => ro.disconnect();
  }, []);
  const isMobile = isMobileProp || (width > 0 && width < 640);
  const stacked = width > 0 && width < 1000;
  const [stage, setStage] = useState(STAGES.length - 1);
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState("idle"); // idle | error | done

  // Walk the Ideas → Scale ticker.
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => setStage((s) => (s + 1) % STAGES.length), 1600);
    return () => clearInterval(t);
  }, []);

  const subscribe = (e) => {
    e.preventDefault();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setStatus("error"); return; }
    // TODO: wire to the real newsletter endpoint; `onSubscribe` is the hook.
    onSubscribe?.(email.trim());
    setStatus("done");
    setEmail("");
  };

  const cols = stacked ? "1fr" : "minmax(0, 1.25fr) minmax(0, 3fr) minmax(0, 1.35fr)";

  return (
    <div ref={wrapRef} className="join-us" style={{ position: "relative", maxWidth: 1200, margin: "0 auto", padding: isMobile ? "72px 16px 8px" : "110px 24px 8px", fontFamily: UI }}>
      {/* ── Headline row ───────────────────────────────────────────── */}
      <Reveal>
        <span className="ju-dash" style={{ display: "block", width: 34, height: 2, borderRadius: 2, background: ACCENT, marginBottom: 22 }} />
      </Reveal>
      <div style={{ display: "flex", flexDirection: stacked ? "column" : "row", alignItems: stacked ? "flex-start" : "flex-end", justifyContent: "space-between", gap: 24 }}>
        <div>
          <SplitReveal text="Let’s build the future." highlight={["future."]} tag="h2" style={{ fontFamily: HEAD, fontWeight: 700, fontSize: isMobile ? "clamp(32px, calc(9 * var(--zvw)), 44px)" : "clamp(40px, calc(4.6 * var(--zvw)), 60px)", letterSpacing: "-0.035em", lineHeight: 1.1, color: "#fff", margin: 0 }} delay={0.05} />
          <SplitReveal text="Join us now !" tag="div" style={{ fontFamily: HEAD, fontWeight: 700, fontSize: isMobile ? "clamp(32px, calc(9 * var(--zvw)), 44px)" : "clamp(40px, calc(4.6 * var(--zvw)), 60px)", letterSpacing: "-0.035em", lineHeight: 1.1, color: "#fff", margin: 0 }} delay={0.2} />
        </div>
        <Reveal delay={0.3}>
          <div aria-label="Ideas, build, deploy, scale" style={{ display: "flex", alignItems: "center", gap: 10, fontSize: "calc(0.75rem / var(--landing-zoom, 1))", fontWeight: 600, paddingBottom: stacked ? 0 : 14, flexWrap: "wrap" }}>
            {STAGES.map((s, i) => (
              <React.Fragment key={s}>
                <span style={{ color: i === stage ? ACCENT : "rgba(255,255,255,0.55)", textShadow: i === stage ? "0 0 14px rgba(var(--c-main-rgb), 0.6)" : "none", transition: "color 0.4s ease, text-shadow 0.4s ease" }}>{s}</span>
                {i < STAGES.length - 1 && (
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke={i < stage ? ACCENT : "rgba(255,255,255,0.45)"} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ transition: "stroke 0.4s ease" }} aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
                )}
              </React.Fragment>
            ))}
          </div>
        </Reveal>
      </div>

      {/* Divider with a light sweeping along it */}
      <div className="ju-rule" style={{ position: "relative", height: 1, margin: isMobile ? "28px 0 36px" : "34px 0 44px", background: "rgba(255,255,255,0.1)", overflow: "hidden" }}>
        <span style={{ position: "absolute", left: 0, top: 0, width: 54, height: 1, background: ACCENT }} />
        <span className="ju-sweep" style={{ position: "absolute", top: 0, width: 160, height: 1, background: "transparent" }} />
      </div>

      {/* ── Columns ────────────────────────────────────────────────── */}
      <div style={{ display: "grid", gridTemplateColumns: cols, gap: isMobile ? 36 : 28, alignItems: "start" }}>
        {/* Brand */}
        <Reveal delay={0.05}>
          <a href="#top" aria-label="AakaarIO" className="ju-logo" style={{ display: "inline-flex", alignItems: "center", gap: 2, textDecoration: "none", fontFamily: HEAD, fontWeight: 700, fontSize: "1.875rem", letterSpacing: "-0.04em", color: "#fff", marginBottom: 16 }}>
            <LogoMark idPrefix="ju" />
            <span>akaar<span style={{ color: ACCENT }}>IO</span></span>
          </a>
          <p style={{ fontSize: "calc(0.84375rem / var(--landing-zoom, 1))", lineHeight: 1.6, color: "rgba(255,255,255,0.6)", margin: "0 0 22px", maxWidth: 260 }}>
            Empowering builders with AI to turn ideas into real products.
          </p>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            {SOCIALS.map((s) => (
              <a key={s.name} href={s.href} target={s.href.startsWith("http") ? "_blank" : undefined} rel="noreferrer" aria-label={s.name} className="ju-social" style={{ width: 38, height: 38, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", border: "1px solid rgba(255,255,255,0.14)", background: "rgba(255,255,255,0.02)" }}>
                <span style={{ display: "flex", transform: "scale(0.85)" }}>{s.icon}</span>
              </a>
            ))}
          </div>
        </Reveal>

        {/* Link columns */}
        <div style={{ display: "grid", gridTemplateColumns: isMobile ? "repeat(2, minmax(0, 1fr))" : "repeat(4, minmax(0, 1fr))", gap: isMobile ? 28 : 20 }}>
          {COLUMNS.map((c, ci) => (
            <Reveal key={c.title} delay={0.08 + ci * 0.06}>
              <div className="ju-col">
                <div style={{ fontSize: "calc(0.75rem / var(--landing-zoom, 1))", fontWeight: 700, color: "#fff" }}>{c.title}</div>
                <span className="ju-col-dash" style={{ display: "block", width: 16, height: 2, borderRadius: 2, background: ACCENT, margin: "10px 0 18px" }} />
                <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 11 }}>
                  {c.links.map((l) => (
                    <li key={l}><a href="#" className="ju-link" style={{ fontSize: "calc(0.84375rem / var(--landing-zoom, 1))", color: "rgba(255,255,255,0.62)", textDecoration: "none" }}>{l}</a></li>
                  ))}
                </ul>
              </div>
            </Reveal>
          ))}
        </div>

        {/* Newsletter */}
        <Reveal delay={0.3}>
          <div style={{ borderLeft: stacked ? "none" : "1px solid rgba(255,255,255,0.1)", paddingLeft: stacked ? 0 : 30, maxWidth: stacked ? 460 : "none" }}>
            <div style={{ fontSize: "calc(0.75rem / var(--landing-zoom, 1))", fontWeight: 700, color: "#fff", marginBottom: 16 }}>Stay updated</div>
            <p style={{ fontSize: "calc(0.84375rem / var(--landing-zoom, 1))", lineHeight: 1.6, color: "rgba(255,255,255,0.62)", margin: "0 0 20px" }}>
              Get the latest updates, features and community news from AakaarIO.
            </p>
            <form onSubmit={subscribe} noValidate style={{ display: "flex", gap: 8 }}>
              <label className="ju-input" style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 10, padding: "0 14px", height: 46, borderRadius: 12, background: "rgba(255,255,255,0.04)", border: `1px solid ${status === "error" ? "rgba(248,113,113,0.7)" : "rgba(255,255,255,0.12)"}` }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.6)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2.5" /><path d="M3.5 6.5l8.5 6 8.5-6" /></svg>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => { setEmail(e.target.value); if (status !== "idle") setStatus("idle"); }}
                  placeholder="Enter your email"
                  aria-label="Email address"
                  style={{ flex: 1, minWidth: 0, background: "transparent", border: "none", outline: "none", color: "#fff", fontSize: "calc(0.84375rem / var(--landing-zoom, 1))", fontFamily: UI }}
                />
              </label>
              <button type="submit" aria-label="Subscribe" className="ju-submit" style={{ width: 46, height: 46, borderRadius: 12, border: "none", cursor: "pointer", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", background: "var(--c-soft)", boxShadow: "0 8px 22px -6px rgba(var(--c-main-rgb), 0.7)" }}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
              </button>
            </form>
            <div role="status" aria-live="polite" style={{ minHeight: 20, marginTop: 8, fontSize: "calc(0.78125rem / var(--landing-zoom, 1))", color: status === "error" ? "#F87171" : ACCENT }}>
              {status === "error" && "Please enter a valid email address."}
              {status === "done" && "Thanks! You’re on the list."}
            </div>
          </div>
        </Reveal>
      </div>

      {/* ── Legal bar ──────────────────────────────────────────────── */}
      <div style={{ marginTop: isMobile ? 36 : 44, paddingTop: 22, borderTop: "1px solid rgba(255,255,255,0.08)", display: "flex", flexDirection: isMobile ? "column" : "row", alignItems: isMobile ? "flex-start" : "center", justifyContent: "space-between", gap: 14, fontSize: "calc(0.78125rem / var(--landing-zoom, 1))", color: "rgba(255,255,255,0.55)" }}>
        <span>© {new Date().getFullYear()} <span style={{ color: ACCENT, fontWeight: 600 }}>AakaarIO</span>. All rights reserved.</span>
        <nav aria-label="Legal" style={{ display: "flex", flexWrap: "wrap", alignItems: "center" }}>
          {LEGAL_BAR.map((l, i) => (
            <React.Fragment key={l}>
              {i > 0 && <span style={{ width: 1, height: 12, background: "rgba(255,255,255,0.18)", margin: "0 14px" }} />}
              <a href="#" className="ju-link" style={{ color: "rgba(255,255,255,0.55)", textDecoration: "none" }}>{l}</a>
            </React.Fragment>
          ))}
        </nav>
      </div>
    </div>
  );
}
