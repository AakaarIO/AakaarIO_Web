// components/landing/sections/StartBuilding.js
//
// "Start building for free today" — closing CTA over a glowing planet
// horizon. An orbit arc carries four waypoints (Ideas, Build, Deploy, Scale);
// a comet runs along it and each waypoint lights up as the comet passes, so
// the journey reads left to right. All glow colours follow the site theme.

"use client";

import React, { useEffect, useRef, useState } from "react";
import { Reveal } from "../ui/Reveal";

const UI = "'Plus Jakarta Sans', 'Inter', -apple-system, sans-serif";
const HEAD = "'Sora', 'Plus Jakarta Sans', sans-serif";
const ACCENT = "var(--c-main)";
const tint = (a) => `rgba(var(--c-main-rgb), ${a})`;

// Scene geometry in a 1000 × 260 box (stretched to the section width).
const VB_W = 1000;
const VB_H = 260;
const orbitY = (x) => 90 + 0.00072 * (x - 500) ** 2; // the thin orbit arc
const horizonY = (x) => 205 + 0.00058 * (x - 500) ** 2; // the planet's rim
const WAYPOINTS = [
  { label: "Ideas", x: 75 },
  { label: "Build", x: 180 },
  { label: "Deploy", x: 805 },
  { label: "Scale", x: 933 },
];
const COMET_FROM = 20;
const COMET_TO = 980;
const COMET_MS = 5600;

const curvePath = (fn, from = 0, to = VB_W, steps = 60) =>
  "M" + Array.from({ length: steps + 1 }, (_, i) => {
    const x = from + ((to - from) * i) / steps;
    return `${x.toFixed(1)} ${fn(x).toFixed(1)}`;
  }).join(" L");

const pct = (x, y) => ({ left: `${(x / VB_W) * 100}%`, top: `${(y / VB_H) * 100}%` });

export default function StartBuilding({ isMobile, onEarlyAccess, onSeeBuilds }) {
  const cometRef = useRef(null);
  const [lit, setLit] = useState(-1); // index of the last waypoint the comet passed

  // Comet along the orbit; waypoints light as it passes them.
  useEffect(() => {
    const el = cometRef.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setLit(WAYPOINTS.length - 1);
      el.style.opacity = "0";
      return;
    }
    let raf;
    let lastLit = -2;
    const t0 = performance.now();
    const tick = (now) => {
      const p = ((now - t0) % COMET_MS) / COMET_MS;
      const x = COMET_FROM + (COMET_TO - COMET_FROM) * p;
      const y = orbitY(x);
      el.style.left = `${(x / VB_W) * 100}%`;
      el.style.top = `${(y / VB_H) * 100}%`;
      el.style.opacity = String(Math.min(1, p / 0.06, (1 - p) / 0.06));
      let idx = -1;
      WAYPOINTS.forEach((w, i) => { if (x >= w.x - 4) idx = i; });
      if (idx !== lastLit) { lastLit = idx; setLit(idx); }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const sceneH = isMobile ? 190 : 260;

  return (
    <div id="contact-cta" className="sb-wrap" style={{ position: "relative", overflow: "hidden", fontFamily: UI }}>
      {/* ── Copy ───────────────────────────────────────────────────── */}
      <div style={{ position: "relative", zIndex: 2, maxWidth: 720, margin: "0 auto", padding: isMobile ? "64px 16px 0" : "96px 24px 0", textAlign: "center" }}>
        <Reveal>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 10, padding: "9px 20px", borderRadius: 999, border: "1px solid rgba(255,255,255,0.12)", background: "rgba(255,255,255,0.03)", fontSize: 13, color: "rgba(255,255,255,0.85)", marginBottom: isMobile ? 26 : 32 }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={ACCENT} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2.5" /><path d="M3.5 6.5l8.5 6 8.5-6" /></svg>
            Still not answered? We read every email.
          </div>
        </Reveal>
        <Reveal delay={0.1}>
          <h2 style={{ fontFamily: HEAD, fontWeight: 700, fontSize: isMobile ? "clamp(38px, calc(11 * var(--zvw)), 52px)" : "clamp(48px, calc(5.6 * var(--zvw)), 76px)", lineHeight: 1.08, letterSpacing: "-0.04em", color: "#fff", margin: "0 0 22px" }}>
            Start building<br />
            <span className="sb-accent" style={{ color: ACCENT }}>for free</span> today
          </h2>
        </Reveal>
        <Reveal delay={0.2}>
          <p style={{ fontSize: isMobile ? 14.5 : 16, lineHeight: 1.65, color: "rgba(255,255,255,0.6)", maxWidth: 520, margin: "0 auto 34px" }}>
            Your next software product starts with one sentence. Aakaario handles the backend, the database, the deployment, and the security while you focus on what only you can build.
          </p>
        </Reveal>
        <Reveal delay={0.3}>
          <div style={{ display: "flex", justifyContent: "center", gap: 14, flexWrap: "wrap" }}>
            <button type="button" onClick={onEarlyAccess} className="sb-primary" style={{ display: "inline-flex", alignItems: "center", gap: 10, padding: "15px 34px", borderRadius: 999, border: "none", cursor: "pointer", color: "#fff", fontSize: 14, fontWeight: 600, fontFamily: UI, background: "linear-gradient(180deg, var(--c-soft), var(--c-deep))", boxShadow: `0 12px 30px -8px ${tint(0.7)}, inset 0 1px 0 rgba(255,255,255,0.25)`, position: "relative", overflow: "hidden" }}>
              Get Early Access
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
            </button>
            <button type="button" onClick={onSeeBuilds || onEarlyAccess} className="sb-ghost" style={{ padding: "15px 30px", borderRadius: 999, cursor: "pointer", color: "#fff", fontSize: 14, fontWeight: 600, fontFamily: UI, background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.18)" }}>
              See What It Builds
            </button>
          </div>
        </Reveal>
      </div>

      {/* ── Planet horizon + orbit ─────────────────────────────────── */}
      <div
        aria-hidden="true"
        style={{
          position: "relative", height: sceneH + 60, marginTop: isMobile ? 24 : 12,
          // Dissolve the planet and its glow into the next section instead of
          // letting the container clip them on a hard edge.
          WebkitMaskImage: "linear-gradient(180deg, #000 0%, #000 68%, rgba(0,0,0,0.5) 85%, transparent 100%)",
          maskImage: "linear-gradient(180deg, #000 0%, #000 68%, rgba(0,0,0,0.5) 85%, transparent 100%)",
        }}
      >
        <div style={{ position: "absolute", left: 0, right: 0, top: 0, height: sceneH }}>
        <svg viewBox={`0 0 ${VB_W} ${VB_H}`} preserveAspectRatio="none" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", overflow: "visible" }}>
          <defs>
            <linearGradient id="sb-rim" x1="0" x2="1">
              <stop offset="0" style={{ stopColor: "var(--c-main)", stopOpacity: 0 }} />
              <stop offset="0.5" style={{ stopColor: "var(--c-light)", stopOpacity: 1 }} />
              <stop offset="1" style={{ stopColor: "var(--c-main)", stopOpacity: 0 }} />
            </linearGradient>
            <linearGradient id="sb-orbit" x1="0" x2="1">
              <stop offset="0" style={{ stopColor: "var(--c-main)", stopOpacity: 0.05 }} />
              <stop offset="0.5" style={{ stopColor: "#ffffff", stopOpacity: 0.1 }} />
              <stop offset="1" style={{ stopColor: "var(--c-main)", stopOpacity: 0.05 }} />
            </linearGradient>
            <linearGradient id="sb-planet" x1="0" y1="0" x2="0" y2="1" gradientUnits="objectBoundingBox">
              <stop offset="0" stopColor="#15110E" />
              <stop offset="1" stopColor="#0B0C0E" />
            </linearGradient>
            <filter id="sb-blur" x="-20%" y="-200%" width="140%" height="500%"><feGaussianBlur stdDeviation="8" /></filter>
          </defs>

          {/* Orbit arc */}
          <path d={curvePath(orbitY)} fill="none" stroke="url(#sb-orbit)" strokeWidth="1.2" vectorEffect="non-scaling-stroke" />

          {/* Planet body and glowing rim */}
          <path d={`${curvePath(horizonY, 0, VB_W)} L${VB_W} ${VB_H + 140} L0 ${VB_H + 140} Z`} fill="url(#sb-planet)" />
          <path className="sb-breathe" d={curvePath(horizonY, 60, 940)} fill="none" stroke="url(#sb-rim)" strokeWidth="14" filter="url(#sb-blur)" />
          <path d={curvePath(horizonY, 60, 940)} fill="none" stroke="url(#sb-rim)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        </svg>

        {/* Atmosphere glow above the rim */}
        <div className="sb-breathe" style={{ position: "absolute", left: "15%", right: "15%", top: `${(170 / VB_H) * 100}%`, height: "60%", borderRadius: "50%", background: `radial-gradient(closest-side, ${tint(0.35)}, transparent)`, filter: "blur(18px)" }} />

        {/* Waypoints: dot on the orbit, stem up to a label pill */}
        {WAYPOINTS.map((w, i) => {
          const on = i <= lit;
          const current = i === lit;
          const y = orbitY(w.x);
          const hideLabel = isMobile && (i === 1 || i === 2);
          return (
            <div key={w.label} style={{ position: "absolute", ...pct(w.x, y), transform: "translate(-50%, -50%)" }}>
              {!hideLabel && (
                <div style={{ position: "absolute", left: "50%", bottom: "50%", transform: "translateX(-50%)", display: "flex", flexDirection: "column", alignItems: "center" }}>
                  <span style={{ padding: "5px 12px", borderRadius: 999, whiteSpace: "nowrap", fontSize: 10, fontWeight: 600, letterSpacing: "0.18em", textTransform: "uppercase", color: current ? "#fff" : on ? "rgba(255,255,255,0.85)" : "rgba(255,255,255,0.6)", background: current ? tint(0.18) : "rgba(12,12,14,0.9)", border: `1px solid ${current ? tint(0.7) : "rgba(255,255,255,0.14)"}`, boxShadow: current ? `0 0 18px ${tint(0.4)}` : "none", transition: "all 0.4s ease" }}>{w.label}</span>
                  <span style={{ width: 1, height: isMobile ? 22 : 34, background: `linear-gradient(${on ? tint(0.7) : "rgba(255,255,255,0.25)"}, rgba(255,255,255,0.05))`, transition: "background 0.4s ease" }} />
                </div>
              )}
              <span key={current ? `ping-${lit}` : "idle"} className={current ? "sb-ping" : undefined} style={{ display: "block", width: 8, height: 8, borderRadius: "50%", background: on ? ACCENT : "rgba(255,255,255,0.35)", boxShadow: on ? `0 0 10px 2px ${tint(0.8)}` : "none", transition: "background 0.4s ease, box-shadow 0.4s ease" }} />
            </div>
          );
        })}

        {/* Comet */}
        <span ref={cometRef} style={{ position: "absolute", left: 0, top: 0, width: 10, height: 10, marginLeft: -5, marginTop: -5, borderRadius: "50%", background: "#fff", boxShadow: `0 0 12px 4px ${tint(0.9)}, 0 0 30px 10px ${tint(0.4)}`, opacity: 0, pointerEvents: "none" }} />
        </div>
      </div>
    </div>
  );
}
