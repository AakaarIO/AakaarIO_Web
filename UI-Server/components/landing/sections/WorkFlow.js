// components/sections/GenerationWorkflow.js
//
// Rebuilt to match the reference: a 7-step agent pipeline (Idea → Live
// Product) connected by arrows and a "Maintain & Improve" loop-back, a
// 5-column feature strip, and a "Powered by a Modern Stack" tech-logo strip.
// Replaces the previous orbital/circle diagram entirely.

"use client";

import React, { useEffect, useRef, useState } from "react";

const UI = "'Plus Jakarta Sans', 'Inter', -apple-system, sans-serif";

// ─── Icons ────────────────────────────────────────────────────────────────
const Svg = ({ size = 20, children, fill = "none", stroke = "currentColor", sw = 1.8 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill={fill} stroke={stroke} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, display: "block" }}>
    {children}
  </svg>
);

const IconBulb = (p) => <Svg {...p}><path d="M9 18h6M10 21h4" /><path d="M12 3a6 6 0 00-3.5 10.9c.6.4 1 1.1 1 1.9v.2h5v-.2c0-.8.4-1.5 1-1.9A6 6 0 0012 3z" /></Svg>;
const IconBlueprint = (p) => <Svg {...p}><path d="M6 2.5h8l4 4v14.5a1 1 0 01-1 1H6a1 1 0 01-1-1V3.5a1 1 0 011-1z" /><path d="M14 2.5V7h4.5" /><path d="M8.2 12h7.6M8.2 15.3h7.6M8.2 18.6h5" /></Svg>;
const IconCode = (p) => <Svg {...p}><path d="M8.5 8L4 12l4.5 4M15.5 8L20 12l-4.5 4M13.5 5l-3 14" /></Svg>;
const IconStack = (p) => <Svg {...p}><ellipse cx="12" cy="5.5" rx="7.5" ry="3" /><path d="M4.5 5.5v6.2c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3V5.5" /><path d="M4.5 11.7v6.2c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3v-6.2" /></Svg>;
const IconLink = (p) => <Svg {...p}><path d="M9.5 14.5l5-5" /><path d="M8 17.2l-1.6 1.6a3.6 3.6 0 01-5.1-5.1L4.9 11a3.6 3.6 0 015.1 0" /><path d="M16 6.8l1.6-1.6a3.6 3.6 0 015.1 5.1L19.1 13a3.6 3.6 0 01-5.1 0" /></Svg>;
const IconCloudUp = (p) => <Svg {...p}><path d="M17.5 19a4.5 4.5 0 00.5-8.97A6.5 6.5 0 005.2 11.2A3.9 3.9 0 006 19h4.5" /><path d="M12 21v-7M9.2 16.8L12 14l2.8 2.8" /></Svg>;
const IconCube = (p) => <Svg {...p}><path d="M12 2.5l8.5 4.9v9.2L12 21.5l-8.5-4.9V7.4L12 2.5z" /><path d="M3.5 7.4L12 12.3l8.5-4.9M12 12.3v9.2" /></Svg>;
const IconBolt = (p) => <Svg {...p} fill="currentColor" stroke="none"><path d="M13 2.2L4.4 13.6h5.3L8.6 21.8 17.6 10h-5.3l.7-7.8z" /></Svg>;
const IconBars = (p) => <Svg {...p}><path d="M6 20V11M12 20V5M18 20v-7" /></Svg>;
const IconShield = (p) => <Svg {...p}><path d="M12 2.5l7.5 3.4V11c0 5-3.2 8.4-7.5 10-4.3-1.6-7.5-5-7.5-10V5.9L12 2.5z" /></Svg>;
const IconUsers = (p) => <Svg {...p}><path d="M15.5 19v-1.6a3.6 3.6 0 00-3.6-3.6H6.6A3.6 3.6 0 003 17.4V19" /><circle cx="9.6" cy="7.8" r="3.4" /><path d="M21 19v-1.6a3.6 3.6 0 00-2.6-3.46M15 4.2a3.4 3.4 0 010 6.8" /></Svg>;
const IconSparkle = (p) => <Svg {...p} fill="currentColor" stroke="none"><path d="M12 3l1.8 5.4L19 10l-5.2 1.6L12 17l-1.8-5.4L5 10l5.2-1.6L12 3z" /></Svg>;
const IconArrow = (p) => <Svg {...p}><path d="M4.5 12h14M13 6.5l5.5 5.5-5.5 5.5" /></Svg>;

// `accent` alternates the icon colour between orange and white, as in the
// reference design.
const STEPS = [
  { n: "01", icon: IconBulb, title: "Idea & Input", desc: "Describe your idea in natural language.", accent: true },
  { n: "02", icon: IconBlueprint, title: "Plan & Blueprint", desc: "Generates requirements, architecture and roadmap." },
  { n: "03", icon: IconCode, title: "Frontend Agent", desc: "Creates modern, responsive UI.", accent: true },
  { n: "04", icon: IconStack, title: "Backend Agent", desc: "Builds APIs, database and core logic." },
  { n: "05", icon: IconLink, title: "Connect Agent", desc: "Integrates APIs, services and third-party tools.", accent: true },
  { n: "06", icon: IconCloudUp, title: "Deploy Agent", desc: "Deploys, configures domain, SSL and CI/CD." },
  { n: "07", icon: IconCube, title: "Live Product", desc: "Your app is ready to scale.", live: true },
];

const FEATURES = [
  { icon: IconBolt, title: "Fast", desc: "From idea to deployed app in 60 seconds." },
  { icon: IconBars, title: "Scalable", desc: "Built for individual builders to large teams." },
  { icon: IconShield, title: "Secure", desc: "SSO, RBAC and enterprise-grade security." },
  { icon: IconUsers, title: "Collaborative", desc: "Teams, access control and versioning." },
  { icon: IconSparkle, title: "All-in-One", desc: "Replace multiple tools with a single platform." },
];

// Simplified brand-colour stand-ins, same approach as the tech marks used
// elsewhere on this page — not official logo artwork.
const NextLogo = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="10.3" fill="#000" stroke="rgba(255,255,255,0.85)" strokeWidth="1.15" /><text x="12" y="16.4" textAnchor="middle" fontSize="12" fontWeight="700" fill="#fff" fontFamily="system-ui, sans-serif">N</text></svg>
);
const ReactLogo = () => (
  <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#61DAFB" strokeWidth="1.15"><circle cx="12" cy="12" r="2" fill="#61DAFB" stroke="none" /><ellipse cx="12" cy="12" rx="10" ry="3.9" /><ellipse cx="12" cy="12" rx="10" ry="3.9" transform="rotate(60 12 12)" /><ellipse cx="12" cy="12" rx="10" ry="3.9" transform="rotate(120 12 12)" /></svg>
);
const TailwindLogo = () => (
  <svg width="19" height="14" viewBox="0 0 24 18" fill="#38BDF8"><path d="M12 0c-3.2 0-5.2 1.6-6 4.8 1.2-1.6 2.6-2.2 4.2-1.8.9.2 1.6.9 2.3 1.7C13.6 6 15 7.2 18 7.2c3.2 0 5.2-1.6 6-4.8-1.2 1.6-2.6 2.2-4.2 1.8-.9-.2-1.6-.9-2.3-1.7C16.4 1.2 15 0 12 0zM6 7.2C2.8 7.2.8 8.8 0 12c1.2-1.6 2.6-2.2 4.2-1.8.9.2 1.6.9 2.3 1.7C7.6 13.2 9 14.4 12 14.4c3.2 0 5.2-1.6 6-4.8-1.2 1.6-2.6 2.2-4.2 1.8-.9-.2-1.6-.9-2.3-1.7C10.4 8.4 9 7.2 6 7.2z" /></svg>
);
const NodeLogo = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M12 2.4l8.3 4.8v9.6L12 21.6 3.7 16.8V7.2L12 2.4z" stroke="#5FA04E" strokeWidth="1.3" /><text x="12" y="15.2" textAnchor="middle" fontSize="7.2" fontWeight="700" fill="#5FA04E" fontFamily="system-ui, sans-serif">JS</text></svg>
);
const PythonLogo = () => (
  <svg width="17" height="17" viewBox="0 0 24 24"><path fill="#3776AB" d="M11.9 2c-4 0-3.8 1.7-3.8 1.7v1.8h3.9v.6H6.4S4 5.8 4 9.9s2.1 4 2.1 4h1.3v-1.9S7.2 10 9.2 10h3.6s2 0 2-2V4S15 2 11.9 2zM9.8 3.1c.4 0 .7.3.7.7s-.3.7-.7.7-.7-.3-.7-.7.3-.7.7-.7z" /><path fill="#FFD43B" d="M12.1 22c4 0 3.8-1.7 3.8-1.7v-1.8h-3.9v-.6h5.6s2.4.3 2.4-3.8-2.1-4-2.1-4h-1.3v1.9s.2 2.1-1.8 2.1H11s-2 0-2 2V20s-.3 2 3.1 2zm2.1-1.1c-.4 0-.7-.3-.7-.7s.3-.7.7-.7.7.3.7.7-.3.7-.7.7z" /></svg>
);
const RubyLogo = () => (
  <svg width="16" height="16" viewBox="0 0 24 24"><path fill="#CC342D" d="M6 4l12-1.4L21 8 8.5 21 3 12.5 6 4z" /><path fill="#E0453E" d="M8.6 6.4L18 4.6l1.5 3.6-9 9.4-4.3-3.2 2.4-8z" /><path fill="#FFC824" d="M8.6 6.4l4.9 5-3.3 5.2-4.3-3.2 2.7-7z" /></svg>
);
const PostgresLogo = () => (
  <svg width="17" height="17" viewBox="0 0 24 24"><path fill="#336791" d="M9.6 4.3c4 0 6.9 2.6 6.9 6 0 1.5-.6 2.8-1.5 3.8v4.2c0 .5-.4.9-.9.9s-.9-.4-.9-.9v-3.1c-.6.2-1.3.3-2 .3h-.7v2.9c0 .5-.4.9-.9.9s-.9-.4-.9-.9v-3.2c-2.4-.8-4-2.9-4-5.3 0-3.2 2.4-5.6 4.9-5.6z" /><path fill="#336791" d="M15.9 13.6c1.2.7 1.9 1.9 1.9 3.3v1.6c0 .5-.4.9-.9.9s-.9-.4-.9-.9v-1.6c0-.7-.4-1.3-1-1.7l.9-1.6z" /><circle cx="7.4" cy="8.9" r="0.95" fill="#fff" /></svg>
);
const MongoLogo = () => (
  <svg width="14" height="18" viewBox="0 0 20 26"><path fill="#4FA94A" d="M10 0c2 4 6 9 6 15 0 5-3 8-6 10-3-2-6-5-6-10C4 9 8 4 10 0z" /><path fill="#3F9C35" d="M10 1v24" stroke="#3F9C35" strokeWidth="0.6" /></svg>
);
const RedisLogo = () => (
  <svg width="18" height="18" viewBox="0 0 24 24"><rect x="3" y="8" width="18" height="9" rx="2" fill="#DC382D" /><path fill="#fff" d="M6.5 12.2l2.6-1 2.6 1-2.6 1zM12.5 10.7l2.6-1 2.6 1-2.6 1zM9 14.5l2.6-1 2.6 1-2.6 1z" opacity="0.9" /></svg>
);
const AwsLogo = () => (
  <svg width="24" height="16" viewBox="0 0 52 34" fill="none"><text x="26" y="17" textAnchor="middle" fontSize="19" fontWeight="700" fill="#fff" fontFamily="system-ui, sans-serif">aws</text><path fill="#FF9900" d="M5.4 23.4c7 5.4 23.4 5.8 33.4-.6l2.4 2.4c-10.8 7.2-28.2 6.6-35.8-1.8z" /><path fill="#FF9900" d="M38.2 22.4l5.2-1.4-1.4 5.2z" /></svg>
);
const DockerLogo = () => (
  <svg width="20" height="16" viewBox="0 0 28 22" fill="#2496ED"><rect x="2" y="9" width="4" height="4" /><rect x="7" y="9" width="4" height="4" /><rect x="12" y="9" width="4" height="4" /><rect x="7" y="4" width="4" height="4" /><rect x="12" y="4" width="4" height="4" /><rect x="17" y="9" width="4" height="4" /><path d="M0 12c0 5 4.5 8 11 8 9 0 15-4.5 16.5-10.5.6.1 1.2.1 1.7-.1.6-.3 1-.9 1.2-1.6l.3-1.1-1.1-.4c-1-.4-2.1-.3-3 .2-.4-1.7-1.4-3-1.4-3l-.8-.6-.6.8s-1.1 1.4-.3 3.3c-.3.1-.7.2-1.4.2H1.2c-.4 1.6-.5 3.3-.2 4.8z" /></svg>
);
const VercelLogo = () => (
  <svg width="15" height="13" viewBox="0 0 24 22" fill="#fff"><path d="M12 0.5L23.5 21H0.5L12 0.5z" /></svg>
);
const SlackLogo = () => (
  <svg width="18" height="18" viewBox="0 0 24 24"><path fill="#36C5F0" d="M9 2a2 2 0 100 4h2V4a2 2 0 00-2-2z" /><path fill="#2EB67D" d="M2 15a2 2 0 104 0v-2H4a2 2 0 00-2 2z" /><path fill="#ECB22E" d="M15 22a2 2 0 100-4h-2v2a2 2 0 002 2z" /><path fill="#E01E5A" d="M22 9a2 2 0 10-4 0v2h2a2 2 0 002-2z" /><rect x="9" y="7" width="6" height="2" fill="#36C5F0" /><rect x="15" y="9" width="2" height="6" fill="#2EB67D" /><rect x="9" y="15" width="6" height="2" fill="#ECB22E" /><rect x="7" y="9" width="2" height="6" fill="#E01E5A" /></svg>
);
const GithubLogo = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="#fff"><path d="M12 1.5a10.5 10.5 0 00-3.3 20.5c.5.1.7-.2.7-.5v-1.9c-2.9.6-3.6-1.3-3.6-1.3-.5-1.2-1.2-1.6-1.2-1.6-1-.6.1-.6.1-.6 1 .1 1.6 1.1 1.6 1.1.9 1.6 2.4 1.1 3 .8.1-.7.4-1.1.7-1.4-2.3-.3-4.7-1.1-4.7-5.1 0-1.1.4-2 1.1-2.8-.1-.3-.5-1.4.1-2.9 0 0 .9-.3 3 1.1a10 10 0 015.3 0c2.1-1.4 3-1.1 3-1.1.6 1.5.2 2.6.1 2.9.7.8 1.1 1.7 1.1 2.8 0 4-2.4 4.8-4.7 5.1.4.3.7 1 .7 2v2.9c0 .3.2.6.7.5A10.5 10.5 0 0012 1.5z" /></svg>
);
const IntegrationsLogo = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M18 16.98h-5.99c-1.1 0-1.95.94-2.48 1.9A4 4 0 012 17c.01-.7.2-1.4.57-2" /><path d="M6 17l3.13-5.78c.53-.97.1-2.18-.5-3.1a4 4 0 116.89-4.06" /><path d="M12 6l3.13 5.73C15.66 12.7 16.9 13 18 13a4 4 0 010 8" /></svg>
);

const STACK_GROUPS = [
  { label: "Frontend", items: [NextLogo, ReactLogo, TailwindLogo] },
  { label: "Backend", items: [NodeLogo, PythonLogo, RubyLogo] },
  { label: "Database", items: [PostgresLogo, MongoLogo, RedisLogo] },
  { label: "Cloud & Deploy", items: [AwsLogo, DockerLogo, VercelLogo] },
  { label: "Integrations", items: [SlackLogo, GithubLogo, IntegrationsLogo] },
];

const BG = "#0B0C0E";
const ORANGE = "var(--c-main)";
const CARD_GAP = 28; // horizontal gap between step cards — the arrows live in it
const DIVIDER = "rgba(255,255,255,0.08)";
const STEP_MS = 1500; // how long each lifecycle stage stays active
const LOOP = STEPS.length; // extra "Maintain & Improve" phase after the last step

// Tracks the rendered width of an element so the layout adapts to the space
// the section actually gets, not just the window size.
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

export default function GenerationWorkflow() {
  const [wrapRef, cw] = useWidth();
  const sectionRef = useRef(null);
  const [inView, setInView] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    setReducedMotion(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    const io = new IntersectionObserver(([e]) => {
      setInView(e.isIntersecting);
      if (e.isIntersecting) setRevealed(true);
    }, { threshold: 0.2 });
    if (sectionRef.current) io.observe(sectionRef.current);
    return () => io.disconnect();
  }, []);

  // Walk the lifecycle only while it's on screen and not being hovered.
  useEffect(() => {
    if (!inView || paused || reducedMotion) return;
    const t = setInterval(() => setActive((a) => (a + 1) % (LOOP + 1)), STEP_MS);
    return () => clearInterval(t);
  }, [inView, paused, reducedMotion]);

  // cw === 0 (pre-mount) reads as desktop, same reasoning used elsewhere on
  // this page: a narrow SSR default makes wide layouts flash in after mount.
  const wide = cw === 0 || cw >= 1040; // 7 cards in a row + loop bracket
  const narrow = cw > 0 && cw < 560;
  const featureRow = cw === 0 || cw >= 1080; // 5 features with dividers
  const stackRow = cw === 0 || cw >= 1120; // stack groups on a single line

  const hover = (i) => ({
    onMouseEnter: () => { setPaused(true); setActive(i); },
    onMouseLeave: () => setPaused(false),
  });
  const looping = active === LOOP;

  return (
    <section
      ref={sectionRef}
      style={{
        position: "relative",
        background: BG,
        padding: "clamp(56px, calc(7 * var(--zvw)), 88px) clamp(16px, calc(3 * var(--zvw)), 32px)",
        overflow: "hidden",
      }}
    >
      <div ref={wrapRef} style={{ maxWidth: 1400, margin: "0 auto" }}>
        {/* ── Header ─────────────────────────────────────────────────── */}
        <div style={{ textAlign: "center", marginBottom: "clamp(36px, calc(4.5 * var(--zvw)), 56px)" }}>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 10, border: "1px solid rgba(255,255,255,0.14)", borderRadius: 999, padding: "9px 20px", marginBottom: 20, background: "rgba(255,255,255,0.02)" }}>
            <span className="wf-pulse-dot" style={{ width: 8, height: 8, borderRadius: "50%", background: ORANGE, flexShrink: 0 }} />
            <span style={{ fontSize: 12, fontWeight: 600, letterSpacing: "0.2em", textTransform: "uppercase", color: "rgba(255,255,255,0.85)", fontFamily: UI }}>AI-Powered Development</span>
          </div>
          <h2 style={{ fontSize: "clamp(32px, calc(4.2 * var(--zvw)), 56px)", fontWeight: 800, letterSpacing: "-0.035em", lineHeight: 1.05, color: "#fff", margin: "0 0 14px", fontFamily: UI }}>
            Generation <span style={{ color: ORANGE }}>Workflow.</span>
          </h2>
          <p style={{ color: "rgba(255,255,255,0.62)", fontSize: "clamp(14px, calc(1.35 * var(--zvw)), 18px)", margin: 0, fontFamily: UI }}>
            From idea to a live, scalable product — powered by AI agents.
          </p>
        </div>

        {/* ── Step pipeline ──────────────────────────────────────────── */}
        {wide ? (
          <>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", columnGap: CARD_GAP, alignItems: "stretch" }}>
              {STEPS.map((s, i) => (
                <div key={s.n} style={{ position: "relative", ...revealStyle(revealed, i) }} {...hover(i)}>
                  <StepCard step={s} state={stepState(i, active)} />
                  {i < STEPS.length - 1 && (
                    <div style={{ position: "absolute", top: "50%", right: -CARD_GAP, width: CARD_GAP, transform: "translateY(-50%)", display: "flex", justifyContent: "center", color: ORANGE, pointerEvents: "none" }}>
                      <span
                        key={active === i + 1 ? `on-${active}` : "off"}
                        className={active === i + 1 ? "wf-arrow-hop" : undefined}
                        style={{ display: "flex", opacity: active > i ? 1 : 0.35, transition: "opacity 0.4s ease" }}
                      >
                        <IconArrow size={16} sw={1.8} />
                      </span>
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* Loop-back bracket — its ends sit exactly under the centres of
                the first and last card: with 7 equal columns and 6 fixed
                gaps, a column's half-width is (100% - 6·gap) / 14. During the
                loop phase a comet runs along it from Live Product back to 01. */}
            <div style={{ position: "relative", height: 52, marginTop: 2 }} aria-hidden="true">
              <div
                style={{
                  position: "absolute",
                  top: 4,
                  bottom: 0,
                  left: `calc((100% - ${6 * CARD_GAP}px) / 14)`,
                  right: `calc((100% - ${6 * CARD_GAP}px) / 14)`,
                  borderStyle: "none solid solid solid",
                  borderWidth: 1.5,
                  borderColor: `rgba(var(--c-main-rgb), ${looping ? 0.95 : 0.5})`,
                  borderRadius: "0 0 18px 18px",
                  transition: "border-color 0.4s ease",
                }}
              >
                <span style={{ ...dotStyle, left: -4.5 }} />
                <span style={{ ...dotStyle, right: -4.5 }} />
                {looping && <span key={`comet-${active}`} className="wf-comet" style={{ animationDuration: `${STEP_MS}ms` }} />}
              </div>
            </div>
            <div style={{ textAlign: "center", marginTop: -21, marginBottom: "clamp(36px, calc(4 * var(--zvw)), 48px)" }}>
              <MaintainPill glowing={looping} />
              <p style={{ color: "rgba(255,255,255,0.6)", fontSize: 13, margin: "10px 0 0", fontFamily: UI }}>
                AI agents monitor, fix issues and optimize performance.
              </p>
            </div>
          </>
        ) : (
          // Below the width a 7-across row + arrows can read cleanly, cards
          // wrap into a plain grid instead — arrows between wrapped rows
          // would point at the wrong neighbour, so they're dropped rather
          // than mis-rendered.
          <>
            <div style={{ display: "grid", gridTemplateColumns: narrow ? "1fr" : "repeat(auto-fill, minmax(200px, 1fr))", gap: 20, marginBottom: 32 }}>
              {STEPS.map((s, i) => (
                <div key={s.n} style={revealStyle(revealed, i)} {...hover(i)}>
                  <StepCard step={s} state={stepState(i, active)} />
                </div>
              ))}
            </div>
            <div style={{ textAlign: "center", marginBottom: 36 }}>
              <MaintainPill glowing={looping} />
              <p style={{ color: "rgba(255,255,255,0.6)", fontSize: 13, margin: "10px 0 0", fontFamily: UI }}>
                AI agents monitor, fix issues and optimize performance.
              </p>
            </div>
          </>
        )}

        {/* ── Feature strip ──────────────────────────────────────────── */}
        <div style={{ ...stripStyle, padding: featureRow ? "22px 0" : "22px 18px", marginBottom: 16 }}>
          <div style={{ display: "grid", gridTemplateColumns: featureRow ? "repeat(5, minmax(0, 1fr))" : narrow ? "1fr" : "repeat(2, minmax(0, 1fr))", gap: featureRow ? 0 : 20 }}>
            {FEATURES.map((f, i) => {
              const Icon = f.icon;
              return (
                <div
                  key={f.title}
                  className="wf-feature"
                  style={{
                    display: "flex", alignItems: "center", gap: 14, minWidth: 0,
                    padding: featureRow ? "0 clamp(14px, calc(1.6 * var(--zvw)), 24px)" : 0,
                    borderLeft: featureRow && i > 0 ? `1px solid ${DIVIDER}` : "none",
                  }}
                >
                  <span style={{ ...tileStyle, width: 48, height: 48, color: ORANGE }}>
                    <Icon size={22} />
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 15, fontWeight: 600, color: "#fff", marginBottom: 4, fontFamily: UI }}>{f.title}</div>
                    <div style={{ fontSize: 12.5, color: "rgba(255,255,255,0.6)", lineHeight: 1.5, fontFamily: UI }}>{f.desc}</div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* ── Modern stack strip ─────────────────────────────────────── */}
        <div style={{ ...stripStyle, padding: stackRow ? "22px 28px" : "22px 18px" }}>
          <div
            style={
              stackRow
                ? { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16 }
                : { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(156px, 1fr))", gap: 20 }
            }
          >
            <div style={{ fontSize: 16, fontWeight: 600, color: "#fff", lineHeight: 1.4, flexShrink: 0, fontFamily: UI, gridColumn: stackRow ? undefined : "1 / -1" }}>
              Powered by a{stackRow ? <br /> : " "}Modern Stack
            </div>
            {STACK_GROUPS.map((g) => (
              <React.Fragment key={g.label}>
                {stackRow && <VDivider />}
                <div style={{ flexShrink: 0 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 500, color: "rgba(255,255,255,0.75)", marginBottom: 10, fontFamily: UI }}>{g.label}</div>
                  <div style={{ display: "flex", gap: 8 }}>
                    {g.items.map((Logo, i) => (
                      <div key={i} className="wf-stack-icon" style={{ width: 42, height: 42, borderRadius: 11, display: "flex", alignItems: "center", justifyContent: "center", background: "linear-gradient(160deg, #17181c, #0f1013)", border: "1px solid rgba(255,255,255,0.09)" }}>
                        <span style={{ display: "flex", transform: "scale(1.3)" }}><Logo /></span>
                      </div>
                    ))}
                  </div>
                </div>
              </React.Fragment>
            ))}
            {stackRow && <VDivider />}
            <div style={{ fontSize: 13, color: "rgba(255,255,255,0.6)", fontFamily: UI, flexShrink: 0, alignSelf: stackRow ? "center" : "end" }}>and 100+ more</div>
          </div>
        </div>
      </div>
    </section>
  );
}

// "done" = already passed this lap, "active" = current stage.
function stepState(i, active) {
  if (i === active) return "active";
  if (i < active) return "done";
  return "idle";
}

// Staggered fade-up the first time the section scrolls into view.
function revealStyle(revealed, i) {
  return {
    opacity: revealed ? 1 : 0,
    transform: revealed ? "none" : "translateY(18px)",
    transition: `opacity 0.6s ease ${i * 80}ms, transform 0.6s ease ${i * 80}ms`,
  };
}

const dotStyle = {
  position: "absolute", top: -4, width: 8, height: 8, borderRadius: "50%",
  background: ORANGE, boxShadow: "0 0 8px rgba(var(--c-main-rgb), 0.9)",
};

const stripStyle = {
  border: `1px solid ${DIVIDER}`,
  borderRadius: 16,
  background: "linear-gradient(180deg, rgba(255,255,255,0.025), rgba(255,255,255,0.008))",
};

// Dark icon tile with a faint inner highlight, used by step cards and the
// feature strip.
const tileStyle = {
  borderRadius: 12,
  flexShrink: 0,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  background: "linear-gradient(150deg, #1d1e22, #121316)",
  border: "1px solid rgba(255,255,255,0.08)",
  boxShadow: "inset 0 1px 0 rgba(255,255,255,0.06), 0 6px 18px rgba(0,0,0,0.35)",
  transition: "background 0.4s ease, border-color 0.4s ease, color 0.4s ease, box-shadow 0.4s ease",
};

function VDivider() {
  return <span style={{ width: 1, alignSelf: "stretch", minHeight: 56, background: DIVIDER, flexShrink: 0 }} />;
}

function MaintainPill({ glowing }) {
  return (
    <div
      className={glowing ? "wf-pill-glow" : undefined}
      style={{ position: "relative", display: "inline-flex", alignItems: "center", gap: 8, padding: "9px 22px", borderRadius: 999, background: "linear-gradient(180deg, #3a1a06, #1e0e04)", border: "1px solid rgba(var(--c-main-rgb), 0.8)", boxShadow: "0 0 20px rgba(var(--c-main-rgb), 0.22)", whiteSpace: "nowrap" }}
    >
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={ORANGE} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className={glowing ? "wf-spin" : undefined} aria-hidden="true">
        <path d="M20 12a8 8 0 11-2.34-5.66M20 4v4.5h-4.5" />
      </svg>
      <span style={{ fontSize: 14, fontWeight: 600, color: "#fff", fontFamily: UI }}>Maintain &amp; Improve</span>
    </div>
  );
}

function StepCard({ step, state }) {
  const Icon = step.icon;
  const live = step.live;
  const isActive = state === "active";
  const lit = live || isActive;
  return (
    <div
      className="wf-step"
      style={{
        position: "relative", height: "100%", boxSizing: "border-box",
        padding: "22px clamp(12px, calc(1.2 * var(--zvw)), 18px) 20px", borderRadius: 14,
        border: `1px solid ${isActive ? ORANGE : live ? "rgba(var(--c-main-rgb), 0.7)" : "rgba(255,255,255,0.09)"}`,
        background: lit
          ? "linear-gradient(170deg, rgba(var(--c-main-rgb), 0.2), rgba(120,40,0,0.1) 70%)"
          : "linear-gradient(180deg, rgba(255,255,255,0.035), rgba(255,255,255,0.012))",
        boxShadow: isActive
          ? "0 0 36px rgba(var(--c-main-rgb), 0.28), inset 0 0 24px rgba(var(--c-main-rgb), 0.1)"
          : live ? "0 0 28px rgba(var(--c-main-rgb), 0.12)" : "none",
        transform: isActive ? "translateY(-4px)" : "none",
        transition: "border-color 0.4s ease, background 0.4s ease, box-shadow 0.4s ease, transform 0.4s ease",
        overflow: "visible",
      }}
    >
      {/* Step number punched into the top border */}
      <span style={{ position: "absolute", top: -9, left: 14, fontSize: 12, fontWeight: 500, lineHeight: "18px", color: lit || state === "done" ? ORANGE : "rgba(255,255,255,0.85)", background: BG, padding: "0 6px", fontFamily: UI, transition: "color 0.4s ease" }}>{step.n}</span>
      <span
        style={{
          ...tileStyle,
          width: 48, height: 48, marginBottom: 16,
          ...(lit && {
            background: "linear-gradient(150deg, rgba(var(--c-main-rgb), 0.3), rgba(var(--c-main-rgb), 0.12))",
            border: "1px solid rgba(255,138,51,0.5)",
            boxShadow: isActive ? "0 0 18px rgba(var(--c-main-rgb), 0.45)" : tileStyle.boxShadow,
          }),
          color: lit || step.accent || state === "done" ? ORANGE : "#fff",
        }}
      >
        <Icon size={22} sw={1.7} />
      </span>
      <div style={{ fontSize: "clamp(13.5px, calc(1.05 * var(--zvw)), 15px)", fontWeight: 600, color: "#fff", marginBottom: 6, fontFamily: UI }}>{step.title}</div>
      <div style={{ fontSize: "clamp(12px, calc(0.9 * var(--zvw)), 13px)", color: lit ? "rgba(255,255,255,0.75)" : "rgba(255,255,255,0.6)", lineHeight: 1.5, fontFamily: UI }}>{step.desc}</div>

      {/* Progress bar showing how long this stage stays active */}
      {isActive && (
        <span style={{ position: "absolute", left: 14, right: 14, bottom: 8, height: 2, borderRadius: 2, background: "rgba(255,255,255,0.08)", overflow: "hidden" }}>
          <span className="wf-fill" style={{ animationDuration: `${STEP_MS}ms` }} />
        </span>
      )}
    </div>
  );
}
