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
// Each stage is a small world on the orbit; it grows a little and lights up
// as the comet reaches it.
const WAYPOINTS = [
  { label: "Ideas", x: 130, r: 7, kind: "moon" },
  { label: "Build", x: 380, r: 9, kind: "planet" },
  { label: "Deploy", x: 620, r: 9, kind: "planet" },
  { label: "Scale", x: 870, r: 11, kind: "ringed" },
];
const COMET_FROM = 40;
const COMET_TO = 960;
const TRAIL_LEN = 170; // viewBox units of glowing trail behind the comet
const orbitSlope = (x) => 2 * 0.00072 * (x - 500);

const curvePath = (fn, from = 0, to = VB_W, steps = 60) =>
  "M" + Array.from({ length: steps + 1 }, (_, i) => {
    const x = from + ((to - from) * i) / steps;
    return `${x.toFixed(1)} ${fn(x).toFixed(1)}`;
  }).join(" L");

const pct = (x, y) => ({ left: `${(x / VB_W) * 100}%`, top: `${(y / VB_H) * 100}%` });

export default function StartBuilding({ isMobile, onEarlyAccess, onSeeBuilds }) {
  const cometRef = useRef(null);
  const [lit, setLit] = useState(-1); // index of the last waypoint the comet passed

  // The comet follows scroll: it crosses the orbit as the section moves up
  // the screen (read from layout each frame, which also works with the
  // page's transform-based smooth scroll). The loop only runs while the
  // scene is on screen. Reduced motion: no comet, every stage lit.
  const sceneRef = useRef(null);
  const trailRef = useRef(null);
  const trailGradRef = useRef(null);
  useEffect(() => {
    const el = cometRef.current;
    const scene = sceneRef.current;
    if (!el || !scene) return undefined;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setLit(WAYPOINTS.length - 1);
      el.style.opacity = "0";
      if (trailRef.current) trailRef.current.style.opacity = "0";
      return undefined;
    }
    let raf = 0;
    let visible = false;
    let lastLit = -2;
    let shown = 0; // eased progress, so the comet glides rather than jumps
    const tick = () => {
      raf = 0;
      if (!visible) return;
      const r = scene.getBoundingClientRect();
      const vh = window.innerHeight || 1;
      const target = Math.min(1, Math.max(0, (vh * 0.95 - r.top) / (vh * 0.75)));
      const prev = shown;
      shown += (target - shown) * 0.08;
      // settled: skip all writes until the target moves again
      if (Math.abs(shown - prev) < 0.0002 && lastLit !== -2) { raf = requestAnimationFrame(tick); return; }
      const x = COMET_FROM + (COMET_TO - COMET_FROM) * shown;
      const y = orbitY(x);
      // transform + opacity only (compositor), no left/top layout
      const w = scene.clientWidth / VB_W;
      const hgt = scene.firstElementChild.clientHeight / VB_H;
      const px = x * w, py = y * hgt;
      const op = String(Math.min(1, shown / 0.04));
      el.style.transform = `translate3d(${px - 5}px, ${py - 5}px, 0)`;
      el.style.opacity = op;
      const ang = Math.atan2(orbitSlope(x) * hgt, w);
      void ang;
      if (trailRef.current) {
        const from = Math.max(COMET_FROM, x - TRAIL_LEN);
        trailRef.current.setAttribute("d", x - from > 1 ? curvePath(orbitY, from, x, 24) : "");
        trailRef.current.style.opacity = op;
        const g = trailGradRef.current;
        if (g) { g.setAttribute("x1", String(from)); g.setAttribute("x2", String(x)); }
      }
      let idx = -1;
      WAYPOINTS.forEach((wp, i) => { if (x >= wp.x - 6) idx = i; });
      if (idx !== lastLit) { lastLit = idx; setLit(idx); }
      raf = requestAnimationFrame(tick);
    };
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      if (visible && !raf) raf = requestAnimationFrame(tick);
    });
    io.observe(scene);
    return () => { io.disconnect(); cancelAnimationFrame(raf); };
  }, []);

  const sceneH = isMobile ? 190 : 260;

  return (
    <div id="contact-cta" className="sb-wrap" style={{ position: "relative", overflow: "hidden", fontFamily: UI }}>
      {/* ── Copy ───────────────────────────────────────────────────── */}
      <div style={{ position: "relative", zIndex: 2, maxWidth: 720, margin: "0 auto", padding: isMobile ? "64px 16px 0" : "96px 24px 0", textAlign: "center" }}>
        <Reveal>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 10, padding: "9px 20px", borderRadius: 999, border: "1px solid rgba(255,255,255,0.12)", background: "rgba(255,255,255,0.03)", fontSize: "calc(0.8125rem / var(--landing-zoom, 1))", color: "rgba(255,255,255,0.85)", marginBottom: isMobile ? 26 : 32 }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={ACCENT} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2.5" /><path d="M3.5 6.5l8.5 6 8.5-6" /></svg>
            Still not answered? We read every email.
          </div>
        </Reveal>
        <Reveal delay={0.1}>
          <h2 data-split style={{ fontFamily: HEAD, fontWeight: 700, fontSize: isMobile ? "clamp(38px, calc(11 * var(--zvw)), 52px)" : "clamp(48px, calc(5.6 * var(--zvw)), 76px)", lineHeight: 1.08, letterSpacing: "-0.04em", color: "#fff", margin: "0 0 22px" }}>
            Start building<br />
            <span className="sb-accent" style={{ color: ACCENT }}>for free</span> today
          </h2>
        </Reveal>
        <Reveal delay={0.2}>
          <p style={{ fontSize: isMobile ? "calc(0.90625rem / var(--landing-zoom, 1))" : 16, lineHeight: 1.65, color: "rgba(255,255,255,0.6)", maxWidth: 520, margin: "0 auto 34px" }}>
            Your next software product starts with one sentence. Aakaario handles the backend, the database, the deployment, and the security while you focus on what only you can build.
          </p>
        </Reveal>
        <Reveal delay={0.3}>
          <div style={{ display: "flex", justifyContent: "center", gap: 14, flexWrap: "wrap" }}>
            <button type="button" onClick={onEarlyAccess} className="sb-primary" data-magnetic style={{ display: "inline-flex", alignItems: "center", gap: 10, padding: "15px 34px", borderRadius: 999, border: "none", cursor: "pointer", color: "#fff", fontSize: "calc(0.875rem / var(--landing-zoom, 1))", fontWeight: 600, fontFamily: UI, background: "var(--c-main)", boxShadow: `0 12px 30px -8px ${tint(0.7)}, inset 0 1px 0 rgba(255,255,255,0.25)`, position: "relative", overflow: "hidden" }}>
              Get Early Access
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
            </button>
            <button type="button" onClick={onSeeBuilds || onEarlyAccess} className="sb-ghost" data-magnetic style={{ padding: "15px 30px", borderRadius: 999, cursor: "pointer", color: "#fff", fontSize: "calc(0.875rem / var(--landing-zoom, 1))", fontWeight: 600, fontFamily: UI, background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.18)" }}>
              See What It Builds
            </button>
          </div>
        </Reveal>
      </div>

      {/* ── Planet horizon + orbit ─────────────────────────────────── */}
      <div
        ref={sceneRef}
        role="img"
        aria-label="From idea to build, deploy and scale"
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
            <linearGradient id="sb-orbit" x1="0" x2="1">
              <stop offset="0" style={{ stopColor: "var(--c-main)", stopOpacity: 0.05 }} />
              <stop offset="0.5" style={{ stopColor: "var(--c-main)", stopOpacity: 0.45 }} />
              <stop offset="1" style={{ stopColor: "var(--c-main)", stopOpacity: 0.05 }} />
            </linearGradient>
          </defs>

          {/* Orbit arc */}
          <path data-draw d={curvePath(orbitY)} fill="none" stroke="url(#sb-orbit)" strokeWidth="1.4" vectorEffect="non-scaling-stroke" />
          <path d={curvePath((x) => orbitY(x) + 26)} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="1" strokeDasharray="2 8" vectorEffect="non-scaling-stroke" />
          {/* The part of the orbit the comet has already travelled glows */}
          {/* Comet trail: follows the comet exactly and fades out behind it */}
          <linearGradient id="sb-trail" ref={trailGradRef} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" style={{ stopColor: "var(--c-main)", stopOpacity: 0 }} />
            <stop offset="0.7" style={{ stopColor: "var(--c-main)", stopOpacity: 0.45 }} />
            <stop offset="1" style={{ stopColor: "#fff", stopOpacity: 0.95 }} />
          </linearGradient>
          <path ref={trailRef} d="" fill="none" stroke="url(#sb-trail)" strokeWidth="2.2" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        </svg>

        {/* Stages: a small world on the orbit with its label above */}
        {WAYPOINTS.map((w, i) => {
          const on = i <= lit;
          const current = i === lit;
          const y = orbitY(w.x);
          const size = (isMobile ? 1.6 : 2.2) * w.r;
          return (
            <div key={w.label} style={{ position: "absolute", ...pct(w.x, y), transform: "translate(-50%, -50%)" }}>
              <div style={{ position: "absolute", left: "50%", bottom: `calc(50% + ${size / 2 + 6}px)`, transform: "translateX(-50%)", display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
                <span style={{ fontSize: 12, fontWeight: 600, letterSpacing: "0.04em", textTransform: "uppercase", whiteSpace: "nowrap", color: on ? "#fff" : "rgba(255,255,255,0.55)", textShadow: current ? `0 0 14px ${tint(0.8)}` : "none", transition: "color 0.5s ease" }}>{w.label}</span>
                <span style={{ width: 1, height: isMobile ? 14 : 22, background: on ? tint(0.6) : "rgba(255,255,255,0.18)", transition: "background 0.5s ease" }} />
              </div>
              <span
                key={current ? `ping-${lit}` : "idle"}
                className={current ? "sb-ping" : undefined}
                style={{
                  position: "relative", display: "block", width: size, height: size, borderRadius: "50%",
                  background: on
                    ? `radial-gradient(circle at 35% 30%, #fff 0%, var(--c-light) 22%, var(--c-main) 55%, var(--c-deep) 100%)`
                    : "radial-gradient(circle at 35% 30%, rgba(255,255,255,0.55), rgba(255,255,255,0.12) 60%, rgba(255,255,255,0.04))",
                  boxShadow: "inset -2px -2px 4px rgba(0,0,0,0.45)",
                  transform: current ? "scale(1.15)" : "scale(1)",
                  transition: "transform 0.5s ease",
                }}
              >
                {/* glow: fixed shadow, only its opacity changes */}
                <span style={{ position: "absolute", inset: 0, borderRadius: "50%", boxShadow: `0 0 22px 5px ${tint(0.5)}`, opacity: current ? 1 : on ? 0.45 : 0, transition: "opacity 0.5s ease" }} />
                {w.kind === "ringed" && (
                  <span style={{ position: "absolute", left: "50%", top: "50%", width: size * 1.9, height: size * 0.55, transform: "translate(-50%, -50%) rotate(-18deg)", borderRadius: "50%", border: `1.5px solid ${on ? tint(0.75) : "rgba(255,255,255,0.3)"}`, transition: "border-color 0.5s ease" }} />
                )}
              </span>
            </div>
          );
        })}

        {/* Comet tail (rotated to the orbit's tangent) */}
        {/* Comet */}
        <span ref={cometRef} style={{ position: "absolute", left: 0, top: 0, width: 10, height: 10, willChange: "transform, opacity", borderRadius: "50%", background: "#fff", boxShadow: `0 0 12px 4px ${tint(0.9)}, 0 0 30px 10px ${tint(0.4)}`, opacity: 0, pointerEvents: "none" }} />
        </div>
      </div>
    </div>
  );
}
