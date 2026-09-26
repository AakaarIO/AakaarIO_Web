// components/sections/GenerationWorkflow.js
//
// Rebuilt to match the reference: a 7-step agent pipeline (Idea → Live
// Product) connected by arrows and a "Maintain & Improve" loop-back, a
// 5-column feature strip, and a "Powered by a Modern Stack" tech-logo strip.
// Replaces the previous orbital/circle diagram entirely.

"use client";

import React, { useEffect, useState } from "react";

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
const IconStack = (p) => <><ellipse cx="12" cy="6" rx="7.5" ry="3" /><path d="M4.5 6v5.4c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3V6" /><path d="M4.5 11.4v5.4c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3v-5.4" /></>;
const IconLink = (p) => <Svg {...p}><path d="M9.5 14.5l5-5" /><path d="M8 17.2l-1.6 1.6a3.6 3.6 0 01-5.1-5.1L4.9 11a3.6 3.6 0 015.1 0" /><path d="M16 6.8l1.6-1.6a3.6 3.6 0 015.1 5.1L19.1 13a3.6 3.6 0 01-5.1 0" /></Svg>;
const IconCloudUp = (p) => <Svg {...p}><path d="M17.5 19a4.5 4.5 0 00.5-8.97A6.5 6.5 0 005.2 11.2A3.9 3.9 0 006 19h4.5" /><path d="M12 21v-7M9.2 16.8L12 14l2.8 2.8" /></Svg>;
const IconCube = (p) => <Svg {...p}><path d="M12 2.5l8.5 4.9v9.2L12 21.5l-8.5-4.9V7.4L12 2.5z" /><path d="M3.5 7.4L12 12.3l8.5-4.9M12 12.3v9.2" /></Svg>;
const IconBolt = (p) => <Svg {...p} fill="currentColor" stroke="none"><path d="M13 2.2L4.4 13.6h5.3L8.6 21.8 17.6 10h-5.3l.7-7.8z" /></Svg>;
const IconBars = (p) => <Svg {...p}><path d="M6 20V11M12 20V5M18 20v-7" /></Svg>;
const IconShield = (p) => <Svg {...p}><path d="M12 2.5l7.5 3.4V11c0 5-3.2 8.4-7.5 10-4.3-1.6-7.5-5-7.5-10V5.9L12 2.5z" /></Svg>;
const IconUsers = (p) => <Svg {...p}><path d="M15.5 19v-1.6a3.6 3.6 0 00-3.6-3.6H6.6A3.6 3.6 0 003 17.4V19" /><circle cx="9.6" cy="7.8" r="3.4" /><path d="M21 19v-1.6a3.6 3.6 0 00-2.6-3.46M15 4.2a3.4 3.4 0 010 6.8" /></Svg>;
const IconSparkle = (p) => <Svg {...p} fill="currentColor" stroke="none"><path d="M12 3l1.8 5.4L19 10l-5.2 1.6L12 17l-1.8-5.4L5 10l5.2-1.6L12 3z" /></Svg>;
const IconArrow = (p) => <Svg {...p}><path d="M4.5 12h13M12.5 6.5l6 5.5-6 5.5" /></Svg>;
const IconChevDown = (p) => <Svg {...p}><path d="M6 9l6 6 6-6" /></Svg>;

const STEPS = [
  { n: "01", icon: IconBulb, title: "Idea & Input", desc: "Describe your idea in natural language." },
  { n: "02", icon: IconBlueprint, title: "Plan & Blueprint", desc: "Generates requirements, architecture and roadmap." },
  { n: "03", icon: IconCode, title: "Frontend Agent", desc: "Creates modern, responsive UI." },
  { n: "04", icon: IconStack, title: "Backend Agent", desc: "Builds APIs, database and core logic." },
  { n: "05", icon: IconLink, title: "Connect Agent", desc: "Integrates APIs, services and third-party tools." },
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
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="10.3" stroke="rgba(255,255,255,0.85)" strokeWidth="1.15" /><text x="12" y="16.4" textAnchor="middle" fontSize="12" fontWeight="700" fill="#fff" fontFamily="system-ui, sans-serif">N</text></svg>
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
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path fill="#A78BFA" d="M13.5 2.5l3 3-4 4-3-3z" /><path fill="#F472B6" d="M17.5 6.5l3 3-4 4-3-3z" /><path fill="#38BDF8" d="M6.5 9.5l3 3-4 4-3-3z" /><path fill="#34D399" d="M10.5 13.5l3 3-4 4-3-3z" /></svg>
);

const STACK_GROUPS = [
  { label: "Frontend", items: [NextLogo, ReactLogo, TailwindLogo] },
  { label: "Backend", items: [NodeLogo, PythonLogo, RubyLogo] },
  { label: "Database", items: [PostgresLogo, MongoLogo, RedisLogo] },
  { label: "Cloud & Deploy", items: [AwsLogo, DockerLogo, VercelLogo] },
  { label: "Integrations", items: [SlackLogo, GithubLogo, IntegrationsLogo] },
];

export default function GenerationWorkflow() {
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const onResize = () => setWidth(window.innerWidth);
    onResize();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // width === 0 (pre-mount) reads as desktop rather than mobile, same
  // reasoning used elsewhere on this page: treating the SSR/pre-hydration
  // default as narrow makes wide layouts flash into place after mount.
  const isMobile = width > 0 && width < 700;
  const isTablet = width > 0 && width < 1120;

  return (
    <section
      style={{
        position: "relative",
        background: "#0D0E11",
        padding: isMobile ? "56px 16px" : "88px 20px",
        overflow: "hidden",
      }}
    >
      <div style={{ maxWidth: 1200, margin: "0 auto" }}>
        {/* ── Header ─────────────────────────────────────────────────── */}
        <div style={{ textAlign: "center", marginBottom: isMobile ? 36 : 52 }}>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 9, border: "1px solid rgba(255,255,255,0.14)", borderRadius: 999, padding: "7px 18px", marginBottom: 20, background: "rgba(255,255,255,0.02)" }}>
            <span style={{ width: 7, height: 7, borderRadius: "50%", background: "#ff6a00", flexShrink: 0 }} />
            <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.16em", textTransform: "uppercase", color: "rgba(255,255,255,0.7)", fontFamily: UI }}>AI-Powered Development</span>
          </div>
          <h2 style={{ fontSize: isMobile ? "clamp(30px,8vw,40px)" : "clamp(38px,4.4vw,54px)", fontWeight: 800, letterSpacing: "-0.03em", color: "#fff", margin: "0 0 14px", fontFamily: UI }}>
            Generation <span style={{ color: "#ff6a00" }}>Workflow.</span>
          </h2>
          <p style={{ color: "rgba(255,255,255,0.48)", fontSize: isMobile ? 13.5 : 15.5, margin: 0, fontFamily: UI }}>
            From idea to a live, scalable product — powered by AI agents.
          </p>
        </div>

        {/* ── Step pipeline ──────────────────────────────────────────── */}
        {isTablet ? (
          // Below the width a 7-across row + arrows can read cleanly, cards
          // wrap into a plain grid instead — arrows between wrapped rows
          // would point at the wrong neighbour, so they're dropped rather
          // than mis-rendered.
          <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "repeat(auto-fit, minmax(220px, 1fr))", gap: 14, marginBottom: isMobile ? 32 : 44 }}>
            {STEPS.map((s) => <StepCard key={s.n} step={s} isMobile={isMobile} />)}
          </div>
        ) : (
          <div style={{ marginBottom: 0 }}>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr auto 1fr auto 1fr auto 1fr auto 1fr auto 1fr auto 1fr",
                alignItems: "stretch",
                gap: 0,
                marginBottom: 26,
              }}
            >
              {STEPS.map((s, i) => (
                <React.Fragment key={s.n}>
                  <div style={{ padding: "0 6px" }}><StepCard step={s} isMobile={false} /></div>
                  {i < STEPS.length - 1 && (
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", color: "#ff6a00", padding: "0 2px" }}>
                      <IconArrow size={16} />
                    </div>
                  )}
                </React.Fragment>
              ))}
            </div>

            {/* Loop-back connector — a decorative bracket under the first and
                last card, not measured against their exact centres via JS:
                this is an ambient background flourish, and the row's outer
                cards already sit close to its own edges, so a viewBox-scaled
                path lands close enough without adding a ResizeObserver. */}
            <div style={{ position: "relative", marginBottom: 10 }}>
              <svg viewBox="0 0 1200 92" preserveAspectRatio="none" style={{ display: "block", width: "100%", height: 92 }} aria-hidden="true">
                <path
                  d="M60,0 L60,52 Q60,72 80,72 L1120,72 Q1140,72 1140,52 L1140,0"
                  fill="none" stroke="rgba(255,106,0,0.55)" strokeWidth="1.5"
                />
                <circle cx="60" cy="4" r="4" fill="#ff6a00" />
                <circle cx="1140" cy="4" r="4" fill="#ff6a00" />
              </svg>
              <div style={{ position: "absolute", left: "50%", bottom: 4, transform: "translateX(-50%)", display: "inline-flex", alignItems: "center", padding: "8px 20px", borderRadius: 999, background: "#1a1006", border: "1px solid rgba(255,106,0,0.5)", whiteSpace: "nowrap" }}>
                <span style={{ fontSize: 13, fontWeight: 700, color: "#ff9d52", fontFamily: UI }}>Maintain &amp; Improve</span>
              </div>
            </div>
            <p style={{ textAlign: "center", color: "rgba(255,255,255,0.4)", fontSize: 12.5, marginTop: 4, marginBottom: 44, fontFamily: UI }}>
              AI agents monitor, fix issues and optimize performance.
            </p>
          </div>
        )}
        {isTablet && (
          <div style={{ textAlign: "center", marginBottom: isMobile ? 32 : 44 }}>
            <div style={{ display: "inline-flex", alignItems: "center", padding: "8px 20px", borderRadius: 999, background: "#1a1006", border: "1px solid rgba(255,106,0,0.5)", marginBottom: 10 }}>
              <span style={{ fontSize: 13, fontWeight: 700, color: "#ff9d52", fontFamily: UI }}>Maintain &amp; Improve</span>
            </div>
            <p style={{ color: "rgba(255,255,255,0.4)", fontSize: 12.5, margin: 0, fontFamily: UI }}>
              AI agents monitor, fix issues and optimize performance.
            </p>
          </div>
        )}

        {/* ── Feature strip ──────────────────────────────────────────── */}
        <div style={{ border: "1px solid #24272B", borderRadius: 16, background: "rgba(255,255,255,0.015)", padding: isMobile ? "22px 16px" : "28px 30px", marginBottom: 20 }}>
          <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr 1fr" : "repeat(5, 1fr)", gap: isMobile ? 20 : 16 }}>
            {FEATURES.map((f) => {
              const Icon = f.icon;
              return (
                <div key={f.title} className="wf-feature" style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
                  <span style={{ width: 40, height: 40, borderRadius: 11, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", background: "linear-gradient(145deg, rgba(255,106,0,0.20), rgba(255,106,0,0.06))", border: "1px solid rgba(255,106,0,0.3)", color: "#ff8f36" }}>
                    <Icon size={18} />
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 700, color: "#fff", marginBottom: 3, fontFamily: UI }}>{f.title}</div>
                    <div style={{ fontSize: 11.5, color: "rgba(255,255,255,0.45)", lineHeight: 1.4, fontFamily: UI }}>{f.desc}</div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* ── Modern stack strip ─────────────────────────────────────── */}
        <div style={{ border: "1px solid #24272B", borderRadius: 16, background: "rgba(255,255,255,0.015)", padding: isMobile ? "22px 16px" : "26px 30px" }}>
          <div style={{ display: "flex", flexDirection: isMobile ? "column" : "row", alignItems: isMobile ? "flex-start" : "center", gap: isMobile ? 22 : 30, flexWrap: "wrap" }}>
            <div style={{ fontSize: 15, fontWeight: 700, color: "#fff", lineHeight: 1.3, flexShrink: 0, fontFamily: UI, minWidth: isMobile ? "auto" : 130 }}>
              Powered by a<br />Modern Stack
            </div>
            {STACK_GROUPS.map((g) => (
              <div key={g.label} style={{ flexShrink: 0 }}>
                <div style={{ fontSize: 11, fontWeight: 600, color: "rgba(255,255,255,0.4)", marginBottom: 9, fontFamily: UI }}>{g.label}</div>
                <div style={{ display: "flex", gap: 7 }}>
                  {g.items.map((Logo, i) => (
                    <div key={i} className="wf-stack-icon" style={{ width: 38, height: 38, borderRadius: 10, display: "flex", alignItems: "center", justifyContent: "center", background: "#16181C", border: "1px solid #24272B" }}>
                      <Logo />
                    </div>
                  ))}
                </div>
              </div>
            ))}
            <div style={{ fontSize: 12, color: "rgba(255,255,255,0.35)", fontFamily: UI, flexShrink: 0 }}>and 100+ more</div>
          </div>
        </div>
      </div>
    </section>
  );
}

function StepCard({ step, isMobile }) {
  const Icon = step.icon;
  return (
    <div
      className="wf-step"
      style={{
        position: "relative", height: "100%", boxSizing: "border-box",
        padding: isMobile ? "16px 14px" : "18px 16px", borderRadius: 16,
        border: step.live ? "1px solid rgba(255,106,0,0.55)" : "1px solid #24272B",
        background: step.live ? "rgba(255,106,0,0.10)" : "rgba(255,255,255,0.015)",
      }}
    >
      <span style={{ position: "absolute", top: -11, left: 16, fontSize: 11, fontWeight: 700, color: "rgba(255,255,255,0.4)", background: "#0D0E11", padding: "0 4px", fontFamily: UI }}>{step.n}</span>
      <span
        style={{
          width: 40, height: 40, borderRadius: 11, display: "flex", alignItems: "center", justifyContent: "center", marginBottom: 14,
          background: step.live ? "linear-gradient(145deg, #ff8f36, #e35100)" : "rgba(255,255,255,0.05)",
          border: step.live ? "1px solid rgba(255,255,255,0.2)" : "1px solid rgba(255,255,255,0.08)",
          color: step.live ? "#fff" : "rgba(255,255,255,0.75)",
        }}
      >
        <Icon size={18} />
      </span>
      <div style={{ fontSize: 14, fontWeight: 700, color: "#fff", marginBottom: 5, fontFamily: UI }}>{step.title}</div>
      <div style={{ fontSize: 11.5, color: "rgba(255,255,255,0.45)", lineHeight: 1.45, fontFamily: UI }}>{step.desc}</div>
    </div>
  );
}
