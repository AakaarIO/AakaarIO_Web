// components/landing/sections/BrandGenerator.js
//
// "Bring your brand to life" — an interactive brand-identity demo: a palette
// builder (primary/secondary swatches, colour-harmony generation, presets) on
// the left, and a live logo canvas on the right whose construction lines
// draw in, whose mark assembles piece by piece, and which re-renders in the
// selected palette colour whenever a new logo is "generated".

"use client";

import React, { useEffect, useRef, useState } from "react";
import { Reveal, SplitReveal } from "../ui/Reveal";

const UI = "'Plus Jakarta Sans', 'Inter', -apple-system, sans-serif";
const ORANGE = "var(--c-main)"; // follows the live site theme
const GEN_MS = 1400; // length of one "generating" pass

// ─── Colour helpers ───────────────────────────────────────────────────────
function hslToHex(h, s, l) {
  h = ((h % 360) + 360) % 360; s /= 100; l /= 100;
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1))))).toString(16).padStart(2, "0");
  return `#${f(0)}${f(8)}${f(4)}`.toUpperCase();
}
function hexToRgb(hex) {
  const n = parseInt(hex.replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function hexToHue(hex) {
  const [r, g, b] = hexToRgb(hex).map((v) => v / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (!d) return 0;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return Math.round(h * 60 + 360) % 360;
}
function mix(hex, target, amt) {
  const a = hexToRgb(hex), b = hexToRgb(target);
  return "#" + a.map((v, i) => Math.round(v + (b[i] - v) * amt).toString(16).padStart(2, "0")).join("").toUpperCase();
}
function luminance(hex) {
  const [r, g, b] = hexToRgb(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

const NEUTRALS = ["#0B0B0D", "#1F1F23", "#F5F6F8"];

// Re-themes the whole landing page: every section reads its accent from these
// tokens on <html> (see "Live brand theme" in globals.css).
function applySiteTheme(primary) {
  const tokens = {
    main: primary,
    dark: mix(primary, "#000000", 0.12),
    light: mix(primary, "#FFFFFF", 0.45),
    soft: mix(primary, "#FFFFFF", 0.22),
    deep: mix(primary, "#000000", 0.18),
  };
  const root = document.documentElement.style;
  Object.entries(tokens).forEach(([k, hex]) => {
    root.setProperty(`--c-${k}`, hex);
    root.setProperty(`--c-${k}-rgb`, hexToRgb(hex).join(", "));
  });
  // Raster art (hero dashboard) is baked in orange (~24°); rotate it to match.
  let shift = hexToHue(primary) - 24;
  if (shift > 180) shift -= 360;
  if (shift < -180) shift += 360;
  root.setProperty("--c-hue-shift", `${shift}deg`);
}

function secondaryFor(primary, harmony) {
  const h = hexToHue(primary);
  switch (harmony) {
    case "Analogous": return [hslToHex(h - 20, 100, 82), hslToHex(h + 12, 100, 70), hslToHex(h + 28, 100, 62), hslToHex(h + 45, 100, 68)];
    case "Complementary": return [hslToHex(h, 100, 88), hslToHex(h, 100, 70), hslToHex(h + 180, 70, 55), hslToHex(h + 180, 70, 78)];
    default: return [hslToHex(h, 100, 90), hslToHex(h, 100, 77), hslToHex(h, 100, 62), hslToHex(h + 18, 100, 70)];
  }
}

const PRESETS = [
  { name: "Sunset Orange", primary: "#FF6A00", harmony: "Monochrome", secondary: ["#FFE5CC", "#FFC78A", "#FF9A3D", "#FFD166"] },
  { name: "Electric Blue", primary: "#2563EB", harmony: "Analogous" },
  { name: "Emerald", primary: "#10B981", harmony: "Monochrome" },
  { name: "Royal Violet", primary: "#7C3AED", harmony: "Complementary" },
  { name: "Rose", primary: "#F43F5E", harmony: "Analogous" },
];
const presetPalette = (p) => ({ primary: [p.primary, ...NEUTRALS], secondary: p.secondary || secondaryFor(p.primary, p.harmony), harmony: p.harmony });

const PROMPTS = [
  "A modern geometric logo for a tech brand, minimal, clean, using orange and black...",
  "A bold hexagon mark for a cloud infrastructure startup, confident and solid...",
  "An orbit-inspired emblem for a space analytics company, calm and precise...",
  "A fast, forward-moving chevron icon for a logistics platform...",
  "A friendly lettermark for a design studio, geometric and playful...",
];

// ─── Icons ────────────────────────────────────────────────────────────────
const Svg = ({ size = 16, children, sw = 1.8, fill = "none", ...rest }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill={fill} stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, display: "block" }} {...rest}>{children}</svg>
);
const IPalette = (p) => <Svg {...p}><path d="M12 3a9 9 0 100 18c1 0 1.6-.8 1.6-1.6 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-.9.7-1.6 1.6-1.6H16a5 5 0 005-5c0-4-4-7.4-9-7.4z" /><circle cx="7.5" cy="11" r="1.2" fill="currentColor" /><circle cx="10.5" cy="7" r="1.2" fill="currentColor" /><circle cx="15" cy="7.5" r="1.2" fill="currentColor" /></Svg>;
const ICube = (p) => <Svg {...p}><path d="M12 2.8l8 4.6v9.2l-8 4.6-8-4.6V7.4l8-4.6z" /><path d="M4 7.4l8 4.6 8-4.6M12 12v9.2" /></Svg>;
const IChevron = (p) => <Svg {...p}><path d="M6 9l6 6 6-6" /></Svg>;
const ISparkle = (p) => <Svg {...p} fill="currentColor" sw={0}><path d="M12 2l2.2 6.6L21 11l-6.8 2.4L12 20l-2.2-6.6L3 11l6.8-2.4L12 2z" /></Svg>;
const IPlus = (p) => <Svg {...p}><path d="M12 5v14M5 12h14" /></Svg>;
const ICheck = (p) => <Svg {...p} sw={3}><path d="M5 12.5l4.5 4.5L19 7.5" /></Svg>;
const IMono = (p) => <Svg {...p}><circle cx="12" cy="12" r="8.5" /><path d="M12 3.5a8.5 8.5 0 010 17z" fill="currentColor" /></Svg>;
const IAnalog = (p) => <Svg {...p}><circle cx="9" cy="12" r="6" /><circle cx="15" cy="12" r="6" /></Svg>;
const IComp = (p) => <Svg {...p}><circle cx="8.5" cy="12" r="5.5" /><circle cx="15.5" cy="12" r="5.5" /><path d="M12 7.6a5.5 5.5 0 010 8.8 5.5 5.5 0 010-8.8z" fill="currentColor" /></Svg>;
const IPencil = (p) => <Svg {...p}><path d="M4 20h4L19 9a2.8 2.8 0 00-4-4L4 16v4z" /><path d="M13.5 6.5l4 4" /></Svg>;
const IArrow = (p) => <Svg {...p}><path d="M5 12h14M13 6l6 6-6 6" /></Svg>;
const IDownload = (p) => <Svg {...p}><path d="M12 4v11M7 10.5l5 5 5-5M5 20h14" /></Svg>;
const IExpand = (p) => <Svg {...p}><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></Svg>;
const ITarget = (p) => <Svg {...p}><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="4.5" /><circle cx="12" cy="12" r="1" fill="currentColor" /></Svg>;
const IImage = (p) => <Svg {...p}><rect x="3.5" y="4.5" width="17" height="15" rx="2.5" /><circle cx="9" cy="10" r="1.6" /><path d="M20.5 16l-5-5-9 8.5" /></Svg>;
const IContrast = (p) => <Svg {...p}><circle cx="12" cy="12" r="8.5" /><path d="M12 3.5a8.5 8.5 0 000 17z" fill="currentColor" /></Svg>;

const HARMONIES = [
  { name: "Monochrome", icon: IMono },
  { name: "Analogous", icon: IAnalog },
  { name: "Complementary", icon: IComp },
  { name: "Custom", icon: IPalette },
];

// ─── Logo marks (200×200 space). Each piece is animated in on generate. ────
const piece = (i) => ({ className: "bi-piece", style: { animationDelay: `${120 + i * 110}ms` } });

const MARKS = {
  Geometric: (c) => (
    <>
      {/* right leg → folded crossbar tucked under → left leg on top */}
      <polygon {...piece(0)} points="86,20 114,20 178,178 144,178" fill={`url(#bi-dark)`} />
      <polygon {...piece(1)} points="78,118 122,118 131,142 69,142" fill={c.shadow} />
      <polygon {...piece(2)} points="122,118 131,142 140,118" fill={c.dark} opacity="0.9" />
      <polygon {...piece(3)} points="86,20 114,20 56,178 22,178" fill={`url(#bi-light)`} />
    </>
  ),
  Minimal: (c) => (
    <>
      <circle {...piece(0)} cx="100" cy="100" r="72" fill="none" stroke={`url(#bi-light)`} strokeWidth="22" />
      <path {...piece(1)} d="M100 28a72 72 0 0172 72" fill="none" stroke={c.dark} strokeWidth="22" />
      <circle {...piece(2)} cx="100" cy="100" r="24" fill={c.base} />
      <circle {...piece(3)} cx="158" cy="44" r="12" fill={c.light} />
    </>
  ),
  Line: (c) => (
    <>
      <path {...piece(0)} d="M28 58l52 42-52 42" fill="none" stroke={c.light} strokeWidth="20" strokeLinecap="round" strokeLinejoin="round" />
      <path {...piece(1)} d="M74 58l52 42-52 42" fill="none" stroke={c.base} strokeWidth="20" strokeLinecap="round" strokeLinejoin="round" />
      <path {...piece(2)} d="M120 58l52 42-52 42" fill="none" stroke={c.dark} strokeWidth="20" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  "3D": (c) => (
    <>
      <polygon {...piece(0)} points="100,20 170,60 100,100 30,60" fill={c.light} />
      <polygon {...piece(1)} points="30,60 100,100 100,180 30,140" fill={c.base} />
      <polygon {...piece(2)} points="170,60 170,140 100,180 100,100" fill={c.dark} />
      <polygon {...piece(3)} points="100,64 124,78 100,92 76,78" fill={c.shadow} opacity="0.5" />
    </>
  ),
};
const STYLES = Object.keys(MARKS);
const FORMATS = ["Logo", "Icon", "Wordmark"];
const BACKGROUNDS = ["Dark", "Light", "Gradient"];

function markForPrompt(prompt, fallback) {
  const p = prompt.toLowerCase();
  if (/hex|cube|block|3d|solid/.test(p)) return "3D";
  if (/orbit|circle|ring|space|round/.test(p)) return "Minimal";
  if (/chevron|arrow|fast|speed|forward|logistic/.test(p)) return "Line";
  if (/letter|geometric|triangle|tech/.test(p)) return "Geometric";
  return fallback;
}

// ─── Section ──────────────────────────────────────────────────────────────
export default function BrandGenerator({ isMobile }) {
  const [palette, setPalette] = useState(() => presetPalette(PRESETS[0]));
  const [selected, setSelected] = useState(0); // index into primary colours
  const [paletteKey, setPaletteKey] = useState(0); // bumps to replay swatch animation
  const [genPalette, setGenPalette] = useState(false);

  const [prompt, setPrompt] = useState(PROMPTS[0]);
  const [style, setStyle] = useState("Geometric");
  const [format, setFormat] = useState("Logo");
  const [bg, setBg] = useState("Dark");
  const [logoKey, setLogoKey] = useState(0); // bumps to replay the draw-in
  const [genLogo, setGenLogo] = useState(false);
  const typingRef = useRef(null);
  const timersRef = useRef([]);

  const [wrapRef, width] = useWidth();
  const stacked = (width > 0 && width < 900) || isMobile;

  useEffect(() => () => { clearInterval(typingRef.current); timersRef.current.forEach(clearTimeout); }, []);
  const later = (fn, ms) => timersRef.current.push(setTimeout(fn, ms));

  // The logo is drawn in whichever primary swatch is selected; near-black or
  // near-white swatches fall back to the brand colour so the mark stays
  // visible on the chosen canvas background.
  let accent = palette.primary[selected] || palette.primary[0];
  const lum = luminance(accent);
  if ((bg !== "Light" && lum < 0.18) || (bg === "Light" && lum > 0.85)) accent = palette.primary[0];

  // The site theme follows the selected primary swatch; neutrals (black,
  // charcoal, off-white) can't carry an accent, so they keep the brand colour.
  const selLum = luminance(palette.primary[selected] || palette.primary[0]);
  const themeColor = selLum > 0.18 && selLum < 0.85 ? palette.primary[selected] : palette.primary[0];
  const initialTheme = useRef(themeColor);
  const themed = useRef(false);
  useEffect(() => {
    // Leave the page's own default theme alone until the visitor changes it.
    if (!themed.current && themeColor === initialTheme.current) return;
    themed.current = true;
    applySiteTheme(themeColor);
  }, [themeColor]);

  const generatePalette = () => {
    if (genPalette) return;
    setGenPalette(true);
    later(() => {
      const hue = Math.floor(Math.random() * 360);
      const primary = hslToHex(hue, 92, 52);
      const harmony = palette.harmony === "Custom" ? "Monochrome" : palette.harmony;
      setPalette({ primary: [primary, ...NEUTRALS], secondary: secondaryFor(primary, harmony), harmony: palette.harmony });
      setSelected(0);
      setPaletteKey((k) => k + 1);
      setGenPalette(false);
      setLogoKey((k) => k + 1);
    }, 650);
  };

  const setHarmony = (harmony) => {
    setPalette((p) => ({ ...p, harmony, secondary: harmony === "Custom" ? p.secondary : secondaryFor(p.primary[0], harmony) }));
    if (harmony !== "Custom") setPaletteKey((k) => k + 1);
  };

  const addColor = (which, hex) => {
    setPalette((p) => ({ ...p, [which]: [...p[which], hex.toUpperCase()].slice(0, 5), harmony: which === "secondary" ? "Custom" : p.harmony }));
  };

  const generateLogo = (nextPrompt = prompt, nextStyle) => {
    setGenLogo(true);
    const s = nextStyle || markForPrompt(nextPrompt, style);
    later(() => { setStyle(s); setLogoKey((k) => k + 1); }, GEN_MS * 0.45);
    later(() => setGenLogo(false), GEN_MS);
  };

  // Types a fresh prompt out character by character, then generates from it.
  const surprise = () => {
    if (genLogo) return;
    clearInterval(typingRef.current);
    const options = PROMPTS.filter((p) => p !== prompt);
    const next = options[Math.floor(Math.random() * options.length)];
    let i = 0;
    typingRef.current = setInterval(() => {
      i += 2;
      setPrompt(next.slice(0, i));
      if (i >= next.length) {
        clearInterval(typingRef.current);
        generateLogo(next);
      }
    }, 16);
  };

  return (
    <section style={{ background: "#f7f3f1", padding: isMobile ? "64px 16px 72px" : "8px 24px 24px", fontFamily: UI }}>
      <div ref={wrapRef} style={{ maxWidth: 1080, margin: "0 auto" }}>
        {/* ── Header ─────────────────────────────────────────────────── */}
        <Reveal style={{ textAlign: "center", marginBottom: isMobile ? 32 : 40 }}>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 14, marginBottom: 14 }}>
            <span style={{ width: 36, height: 1, background: "rgba(0,0,0,0.25)" }} />
            <span style={{ fontSize: "calc(0.75rem / var(--landing-zoom, 1))", fontWeight: 600, color: "rgba(0,0,0,0.5)" }}>BRAND IDENTITY</span>
            <span style={{ width: 36, height: 1, background: "rgba(0,0,0,0.25)" }} />
          </div>
          <SplitReveal
            text="Bring your brand to life"
            highlight={["life"]}
            style={{ fontSize: isMobile ? "clamp(32px,calc(8.5 * var(--zvw)),44px)" : "clamp(40px,calc(4.6 * var(--zvw)),58px)", fontWeight: 800, letterSpacing: "-0.035em", lineHeight: 1.08, color: "#0B0B0D", justifyContent: "center", margin: "0 0 14px", fontFamily: UI }}
            delay={0.05}
          />
          <p style={{ fontSize: isMobile ? "calc(0.90625rem / var(--landing-zoom, 1))" : 16, color: "rgba(0,0,0,0.55)", lineHeight: 1.55, margin: "0 auto", maxWidth: 440 }}>
            Create a unique brand palette and generate a modern geometric logo with the power of AI.
          </p>
        </Reveal>

        <div style={{ display: "grid", gridTemplateColumns: stacked ? "1fr" : "minmax(0, 0.9fr) minmax(0, 1fr)", gap: 18, alignItems: "stretch" }}>
          {/* ── Palette card ─────────────────────────────────────────── */}
          <Reveal delay={0.1} style={{ height: "100%" }}>
            <div style={{ height: "100%", boxSizing: "border-box", background: "#fff", borderRadius: 20, padding: isMobile ? 18 : 22, border: "1px solid rgba(0,0,0,0.06)", boxShadow: "0 1px 2px rgba(0,0,0,0.04), 0 18px 40px -18px rgba(0,0,0,0.14)", display: "flex", flexDirection: "column" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 20 }}>
                <span style={{ width: 46, height: 46, borderRadius: "50%", background: "rgba(var(--c-main-rgb), 0.1)", color: ORANGE, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                  <IPalette size={22} />
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: "calc(0.9375rem / var(--landing-zoom, 1))", fontWeight: 700, color: "#111" }}>Brand Palette</div>
                  <div style={{ fontSize: "calc(0.75rem / var(--landing-zoom, 1))", color: "rgba(0,0,0,0.5)", marginTop: 2 }}>Choose colors or generate with AI</div>
                </div>
                <Dropdown
                  light
                  icon={ICube}
                  label="Presets"
                  options={PRESETS.map((p) => p.name)}
                  swatches={PRESETS.map((p) => p.primary)}
                  onSelect={(name) => {
                    setPalette(presetPalette(PRESETS.find((p) => p.name === name)));
                    setSelected(0);
                    setPaletteKey((k) => k + 1);
                    setLogoKey((k) => k + 1);
                  }}
                />
              </div>

              <div style={rowHead}>
                <span style={label}>Primary Colors</span>
                <button type="button" onClick={generatePalette} style={{ display: "inline-flex", alignItems: "center", gap: 6, background: "none", border: "none", padding: 0, cursor: "pointer", color: ORANGE, fontSize: "calc(0.78125rem / var(--landing-zoom, 1))", fontWeight: 600, fontFamily: UI }}>
                  <ISparkle size={12} /> Generate with AI
                </button>
              </div>
              <SwatchRow
                colors={palette.primary}
                selected={selected}
                onSelect={(i) => { setSelected(i); setLogoKey((k) => k + 1); }}
                onAdd={(hex) => addColor("primary", hex)}
                animKey={paletteKey}
                loading={genPalette}
              />

              <div style={{ ...rowHead, marginTop: 18 }}>
                <span style={label}>Secondary Colors</span>
              </div>
              <SwatchRow colors={palette.secondary} onAdd={(hex) => addColor("secondary", hex)} animKey={paletteKey} loading={genPalette} offset={5} />

              <div style={{ ...rowHead, marginTop: 18 }}>
                <span style={label}>Color Harmony</span>
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 20 }}>
                {HARMONIES.map(({ name, icon: Icon }) => {
                  const on = palette.harmony === name;
                  return (
                    <button
                      key={name}
                      type="button"
                      onClick={() => setHarmony(name)}
                      className="bi-chip"
                      style={{ flex: "1 1 auto", justifyContent: "center", display: "inline-flex", alignItems: "center", gap: 6, padding: "8px 10px", borderRadius: 999, fontSize: "calc(0.75rem / var(--landing-zoom, 1))", whiteSpace: "nowrap", fontWeight: 500, fontFamily: UI, cursor: "pointer", background: on ? "rgba(var(--c-main-rgb), 0.1)" : "#F6F6F7", color: on ? "var(--c-deep)" : "rgba(0,0,0,0.72)", border: `1px solid ${on ? "rgba(var(--c-main-rgb), 0.45)" : "rgba(0,0,0,0.06)"}` }}
                    >
                      <Icon size={14} /> {name}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={generatePalette}
                className="bi-cta"
                style={{ marginTop: "auto", width: "100%", display: "flex", alignItems: "center", justifyContent: "center", gap: 10, position: "relative", overflow: "hidden", padding: "15px 22px", borderRadius: 14, border: "none", cursor: "pointer", color: "#fff", fontSize: "calc(0.90625rem / var(--landing-zoom, 1))", fontWeight: 600, fontFamily: UI, background: "var(--c-soft)", boxShadow: "0 10px 24px -8px rgba(var(--c-main-rgb), 0.6), inset 0 1px 0 rgba(255,255,255,0.25)" }}
              >
                {genPalette ? <span className="bi-spinner" /> : <ISparkle size={15} />}
                {genPalette ? "Generating palette…" : "Generate Brand Palette"}
                <span style={{ position: "absolute", right: 20, display: "flex" }}><IArrow size={18} /></span>
              </button>
            </div>
          </Reveal>

          {/* ── Logo card ────────────────────────────────────────────── */}
          <Reveal delay={0.22} style={{ height: "100%" }}>
            <div style={{ height: "100%", boxSizing: "border-box", background: "#16161A", borderRadius: 20, padding: isMobile ? 14 : 18, border: "1px solid rgba(255,255,255,0.06)", boxShadow: "0 24px 50px -20px rgba(0,0,0,0.5)", display: "flex", flexDirection: "column", gap: 14 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <span style={{ width: 34, height: 34, borderRadius: 10, background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.08)", color: "rgba(255,255,255,0.85)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <IPencil size={15} />
                </span>
                <span style={{ flex: 1, fontSize: "calc(0.875rem / var(--landing-zoom, 1))", fontWeight: 600, color: "#fff" }}>Describe your logo</span>
                <button type="button" onClick={surprise} className="bi-ghost" style={{ display: "inline-flex", alignItems: "center", gap: 8, padding: "8px 14px", borderRadius: 10, background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.14)", color: "#fff", fontSize: "calc(0.78125rem / var(--landing-zoom, 1))", fontWeight: 500, fontFamily: UI, cursor: "pointer" }}>
                  <ICube size={14} /> Surprise me
                </button>
              </div>

              <form
                onSubmit={(e) => { e.preventDefault(); if (!genLogo) generateLogo(); }}
                style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 10px 10px 14px", borderRadius: 14, background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)" }}
              >
                <textarea
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (!genLogo) generateLogo(); } }}
                  rows={2}
                  aria-label="Describe your logo"
                  style={{ flex: 1, resize: "none", background: "transparent", border: "none", outline: "none", color: "rgba(255,255,255,0.72)", fontSize: "calc(0.8125rem / var(--landing-zoom, 1))", lineHeight: 1.5, fontFamily: UI }}
                />
                <button type="submit" aria-label="Generate logo" className="bi-send" style={{ width: 40, height: 40, borderRadius: "50%", border: "none", flexShrink: 0, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", background: `var(--c-soft)`, boxShadow: "none" }}>
                  {genLogo ? <span className="bi-spinner" /> : <IArrow size={17} />}
                </button>
              </form>

              <LogoCanvas accent={accent} style={style} format={format} bg={bg} animKey={logoKey} generating={genLogo} />

              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 10 }}>
                <Field label="Style"><Dropdown icon={ITarget} value={style} options={STYLES} onSelect={(s) => generateLogo(prompt, s)} up /></Field>
                <Field label="Format"><Dropdown icon={IImage} value={format} options={FORMATS} onSelect={(f) => { setFormat(f); setLogoKey((k) => k + 1); }} up /></Field>
                <Field label="Background"><Dropdown icon={IContrast} value={bg} options={BACKGROUNDS} onSelect={setBg} up /></Field>
              </div>
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  );
}

const rowHead = { display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 };
const label = { fontSize: "calc(0.8125rem / var(--landing-zoom, 1))", fontWeight: 700, color: "#111" };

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

// ─── Swatches ─────────────────────────────────────────────────────────────
function SwatchRow({ colors, selected, onSelect, onAdd, animKey, loading, offset = 0 }) {
  const inputRef = useRef(null);
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(5, minmax(0, 1fr))", gap: 8 }}>
      {colors.slice(0, 5).map((c, i) => {
        const on = selected === i;
        return (
          <button
            key={`${animKey}-${i}`}
            type="button"
            onClick={onSelect ? () => onSelect(i) : undefined}
            className={`bi-swatch${loading ? " bi-loading" : ""}`}
            style={{ position: "relative", padding: 4, borderRadius: 12, background: "#fff", cursor: onSelect ? "pointer" : "default", border: `1.5px solid ${on ? ORANGE : "rgba(0,0,0,0.08)"}`, boxShadow: on ? "0 0 0 3px rgba(var(--c-main-rgb), 0.12)" : "none", animationDelay: `${(offset + i) * 45}ms`, fontFamily: UI, minWidth: 0 }}
            title={c}
          >
            <span style={{ display: "block", height: 44, borderRadius: 8, background: c, border: luminance(c) > 0.93 ? "1px solid rgba(0,0,0,0.06)" : "none" }} />
            <span style={{ display: "block", fontSize: "clamp(8.5px, calc(2.3 * var(--zvw)), 10px)", fontWeight: 500, color: "rgba(0,0,0,0.6)", padding: "6px 0 2px", textAlign: "center", letterSpacing: "0.01em", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{c}</span>
            {on && (
              <span className="bi-check" style={{ position: "absolute", top: -7, right: -7, width: 20, height: 20, borderRadius: "50%", background: ORANGE, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", border: "2px solid #fff" }}>
                <ICheck size={10} />
              </span>
            )}
          </button>
        );
      })}
      {colors.length < 5 && (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          aria-label="Add color"
          className="bi-add"
          style={{ position: "relative", borderRadius: 12, border: "1.5px dashed rgba(0,0,0,0.12)", background: "#FAFAFA", color: "rgba(0,0,0,0.45)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", minHeight: 76 }}
        >
          <IPlus size={18} />
          <input ref={inputRef} type="color" defaultValue="#FF6A00" onChange={(e) => onAdd(e.target.value)} style={{ position: "absolute", inset: 0, opacity: 0, pointerEvents: "none" }} tabIndex={-1} />
        </button>
      )}
    </div>
  );
}

// ─── Dropdown ─────────────────────────────────────────────────────────────
function Dropdown({ icon: Icon, label, value, options, swatches, onSelect, light, up }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const close = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);

  const theme = light
    ? { bg: "#fff", border: "rgba(0,0,0,0.1)", text: "#111", menu: "#fff", hover: "#F6F6F7", sub: "rgba(0,0,0,0.5)" }
    : { bg: "rgba(255,255,255,0.04)", border: "rgba(255,255,255,0.1)", text: "#fff", menu: "#1A1A1F", hover: "rgba(255,255,255,0.06)", sub: "rgba(255,255,255,0.55)" };

  return (
    <div ref={ref} style={{ position: "relative", flexShrink: 0 }}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        style={{ width: "100%", display: "flex", alignItems: "center", gap: 8, padding: light ? "9px 12px" : "10px 12px", borderRadius: 11, background: theme.bg, border: `1px solid ${theme.border}`, color: theme.text, fontSize: "calc(0.78125rem / var(--landing-zoom, 1))", fontWeight: 500, fontFamily: UI, cursor: "pointer", boxShadow: light ? "0 1px 2px rgba(0,0,0,0.05)" : "none" }}
      >
        <Icon size={15} />
        <span style={{ flex: 1, textAlign: "left", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{label || value}</span>
        <span style={{ display: "flex", transform: open ? "rotate(180deg)" : "none", transition: "transform 0.2s ease" }}><IChevron size={15} /></span>
      </button>
      {open && (
        <div className="bi-menu" style={{ position: "absolute", zIndex: 20, right: 0, minWidth: "100%", [up ? "bottom" : "top"]: "calc(100% + 6px)", background: theme.menu, border: `1px solid ${theme.border}`, borderRadius: 12, padding: 5, boxShadow: "0 16px 40px rgba(0,0,0,0.25)" }}>
          {options.map((o, i) => (
            <button
              key={o}
              type="button"
              onClick={() => { onSelect(o); setOpen(false); }}
              className="bi-menu-item"
              style={{ "--bi-hover": theme.hover, width: "100%", display: "flex", alignItems: "center", gap: 9, padding: "8px 10px", borderRadius: 8, border: "none", background: o === value ? theme.hover : "transparent", color: theme.text, fontSize: "calc(0.78125rem / var(--landing-zoom, 1))", fontFamily: UI, cursor: "pointer", whiteSpace: "nowrap", textAlign: "left" }}
            >
              {swatches && <span style={{ width: 12, height: 12, borderRadius: 4, background: swatches[i], flexShrink: 0 }} />}
              <span style={{ flex: 1 }}>{o}</span>
              {o === value && <span style={{ color: ORANGE, display: "flex" }}><ICheck size={11} /></span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Field({ label, children }) {
  return (
    <div style={{ minWidth: 0 }}>
      <div style={{ fontSize: "calc(0.75rem / var(--landing-zoom, 1))", fontWeight: 600, color: "rgba(255,255,255,0.85)", marginBottom: 8 }}>{label}</div>
      {children}
    </div>
  );
}

// ─── Logo canvas ──────────────────────────────────────────────────────────
function LogoCanvas({ accent, style, format, bg, animKey, generating }) {
  const boxRef = useRef(null);
  const svgRef = useRef(null);
  const [glow, setGlow] = useState({ x: 50, y: 50, on: false });

  const c = { light: mix(accent, "#FFFFFF", 0.28), base: accent, dark: mix(accent, "#000000", 0.22), shadow: mix(accent, "#000000", 0.5) };
  const isLight = bg === "Light";
  const line = isLight ? "rgba(0,0,0,0.22)" : `${accent}66`;
  const grid = isLight ? "rgba(0,0,0,0.05)" : "rgba(255,255,255,0.045)";
  const surface = bg === "Light" ? "#F4F4F5" : bg === "Gradient" ? `radial-gradient(120% 90% at 50% 100%, ${mix(accent, "#000000", 0.55)}, #0B0B0D 70%)` : "#0B0B0D";

  const download = () => {
    const svg = svgRef.current;
    if (!svg) return;
    const src = new XMLSerializer().serializeToString(svg);
    const url = URL.createObjectURL(new Blob([src], { type: "image/svg+xml" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `brand-logo-${style.toLowerCase()}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };
  const fullscreen = () => {
    const el = boxRef.current;
    if (!el) return;
    if (document.fullscreenElement) document.exitFullscreen?.();
    else el.requestFullscreen?.();
  };

  // Mark placement per format, in the 400×220 canvas.
  const mark = MARKS[style](c);
  const markEl =
    format === "Wordmark" ? (
      <>
        <g transform="translate(62,58) scale(0.52)">{mark}</g>
        <text x="182" y="124" className="bi-word" fontFamily={UI} fontSize="42" fontWeight="800" letterSpacing="-1.5" fill={isLight ? "#0B0B0D" : "#fff"}>
          aakaar<tspan fill={c.base}>IO</tspan>
        </text>
      </>
    ) : format === "Icon" ? (
      <>
        <rect className="bi-piece" x="135" y="45" width="130" height="130" rx="32" fill={isLight ? "#fff" : "#141418"} stroke={c.base} strokeOpacity="0.5" />
        <g transform="translate(155,65) scale(0.45)">{mark}</g>
      </>
    ) : (
      <g transform="translate(128,38) scale(0.72)">{mark}</g>
    );

  return (
    <div
      ref={boxRef}
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        setGlow({ x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100, on: true });
      }}
      onPointerLeave={() => setGlow((g) => ({ ...g, on: false }))}
      style={{ position: "relative", flex: 1, minHeight: 210, borderRadius: 14, overflow: "hidden", background: surface, border: `1px solid ${isLight ? "rgba(0,0,0,0.08)" : "rgba(255,255,255,0.07)"}`, transition: "background 0.5s ease" }}
    >
      {/* Grid + cursor-follow light */}
      <div aria-hidden="true" style={{ position: "absolute", inset: 0, backgroundImage: 'none', backgroundSize: "18px 18px", backgroundPosition: "center" }} />
      <div aria-hidden="true" style={{ position: "absolute", inset: 0, pointerEvents: "none", opacity: glow.on ? 1 : 0, transition: "opacity 0.4s ease", background: `transparent` }} />

      <svg ref={svgRef} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 220" preserveAspectRatio="xMidYMid meet" style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} role="img" aria-label={`${style} ${format.toLowerCase()} preview`}>
        <defs>
          <linearGradient id="bi-light" x1="0" y1="0" x2="0.4" y2="1">
            <stop offset="0" stopColor={c.light} />
            <stop offset="1" stopColor={c.base} />
          </linearGradient>
          <linearGradient id="bi-dark" x1="0" y1="0" x2="0.3" y2="1">
            <stop offset="0" stopColor={c.base} />
            <stop offset="1" stopColor={c.dark} />
          </linearGradient>
        </defs>

        {/* Construction lines — redrawn on every generation */}
        <g key={`lines-${animKey}`} fill="none" stroke={line} strokeWidth="0.8">
          <line className="bi-draw" x1="20" y1="38" x2="380" y2="38" />
          <line className="bi-draw" x1="20" y1="182" x2="380" y2="182" style={{ animationDelay: "80ms" }} />
          <line className="bi-draw" x1="128" y1="10" x2="128" y2="210" style={{ animationDelay: "140ms" }} />
          <line className="bi-draw" x1="272" y1="10" x2="272" y2="210" style={{ animationDelay: "200ms" }} />
          <line className="bi-draw" x1="200" y1="10" x2="200" y2="210" strokeDasharray="2 4" style={{ animationDelay: "240ms" }} />
          <line className="bi-draw" x1="95" y1="210" x2="210" y2="10" style={{ animationDelay: "300ms" }} />
          <line className="bi-draw" x1="190" y1="10" x2="305" y2="210" style={{ animationDelay: "340ms" }} />
          <circle className="bi-draw" cx="200" cy="110" r="96" style={{ animationDelay: "120ms" }} />
          <circle className="bi-draw" cx="200" cy="110" r="58" style={{ animationDelay: "220ms" }} />
          <circle className="bi-draw" cx="128" cy="182" r="18" style={{ animationDelay: "380ms" }} />
          <circle className="bi-draw" cx="272" cy="182" r="18" style={{ animationDelay: "420ms" }} />
        </g>
        <g className="bi-rotate" style={{ transformOrigin: "200px 110px" }}>
          <circle cx="200" cy="110" r="104" fill="none" stroke={line} strokeWidth="0.8" strokeDasharray="3 7" />
        </g>
        {[[128, 38], [272, 38], [128, 182], [272, 182], [200, 14]].map(([x, y], i) => (
          <circle key={i} className="bi-node" cx={x} cy={y} r="2.4" fill={c.base} style={{ animationDelay: `${i * 0.35}s` }} />
        ))}

        {/* The mark — pieces assemble on every generation, then float */}
        <g className="bi-float">
          <g key={`mark-${animKey}-${style}-${format}`} style={{ filter: "none" }}>
            {markEl}
          </g>
        </g>
      </svg>

      {/* Generating overlay: scan sweep + status chip */}
      {generating && (
        <>
          <div className="bi-scan" aria-hidden="true" style={{ background: `linear-gradient(90deg, transparent, ${accent}33 45%, ${accent}88 50%, ${accent}33 55%, transparent)` }} />
          <div style={{ position: "absolute", left: 12, bottom: 12, display: "inline-flex", alignItems: "center", gap: 8, padding: "6px 11px", borderRadius: 999, background: "rgba(0,0,0,0.6)", border: "1px solid rgba(255,255,255,0.1)", color: "#fff", fontSize: "calc(0.75rem / var(--landing-zoom, 1))", fontFamily: UI,}}>
            <span className="bi-spinner" style={{ width: 10, height: 10 }} /> Generating logo…
          </div>
        </>
      )}

      <div style={{ position: "absolute", top: 10, right: 10, display: "flex", gap: 8 }}>
        {[[IDownload, download, "Download SVG"], [IExpand, fullscreen, "Toggle fullscreen"]].map(([Icon, fn, t]) => (
          <button key={t} type="button" onClick={fn} aria-label={t} title={t} className="bi-ghost" style={{ width: 30, height: 30, borderRadius: 8, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", background: isLight ? "rgba(255,255,255,0.8)" : "rgba(0,0,0,0.45)", border: `1px solid ${isLight ? "rgba(0,0,0,0.1)" : "rgba(255,255,255,0.14)"}`, color: isLight ? "#111" : "#fff" }}>
            <Icon size={14} />
          </button>
        ))}
      </div>
    </div>
  );
}
