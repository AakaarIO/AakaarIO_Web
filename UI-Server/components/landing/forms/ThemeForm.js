'use client';

import React, { useState, useEffect } from 'react';
import { EditorTitleBar, EditorSidebar, Panel, Field, MiniSelect, Toggle, CONTENT_HEIGHT } from './EditorChrome';

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// A real editor sidebar (Edit Text / Colors / Layout / Media / Sections /
// Components / Settings), a canvas, and — new this round — a real RIGHT-side
// properties panel per the reference, replacing the old bottom bar. Field
// layout is vertical (label above control) throughout, matching how the
// reference lays out Font / Size / Weight / Color / Align / Text Shadow /
// Background Glow, rather than the old horizontal inline row.
const SIDEBAR_ITEMS = [
  { key: 'text', label: 'Edit Text', icon: 'T' },
  { key: 'colors', label: 'Colors', icon: '◉' },
  { key: 'layout', label: 'Layout', icon: '⊞' },
  { key: 'media', label: 'Media', icon: '▧' },
  { key: 'sections', label: 'Sections', icon: '☰' },
  { key: 'components', label: 'Components', icon: '◫' },
  { key: 'settings', label: 'Settings', icon: '⚙' },
];

const COLORS = ['#3B82F6', 'var(--c-main)', '#4ADE80', '#A855F7', '#F43F5E', '#F59E0B'];
const BUTTON_STYLES = ['solid', 'outline', 'ghost'];
const DEFAULT_SECTIONS = [
  { key: 'hero', label: 'Hero', visible: true },
  { key: 'features', label: 'Features', visible: true },
  { key: 'pricing', label: 'Pricing', visible: true },
  { key: 'footer', label: 'Footer', visible: true },
];
const SIZES = [16, 18, 22, 28, 34];
const WEIGHTS = ['400', '600', '700', '800'];

// Line-icon set for the badge picker — plain currentColor strokes, matching
// the icon language used everywhere else on this page rather than platform
// emoji, which render as each OS's own glossy built-in icon set.
const BADGE_ICON_SVGS = {
  sparkle: <path d="M12 3l1.8 5.4L19 10l-5.2 1.6L12 17l-1.8-5.4L5 10l5.2-1.6L12 3z" strokeLinejoin="round" />,
  rocket: (
    <>
      <path d="M12 3c2.5 2 4 5.2 4 8.5 0 2-.5 3.8-1.4 5.3L12 20l-2.6-3.2A9.7 9.7 0 018 11.5C8 8.2 9.5 5 12 3z" strokeLinejoin="round" />
      <circle cx="12" cy="10.5" r="1.6" />
      <path d="M8.5 15.5L6 18M15.5 15.5L18 18" strokeLinecap="round" />
    </>
  ),
  gem: <path d="M6 9l3-5h6l3 5-6 10-6-10z M6 9h12M9 4l1.5 5M15 4l-1.5 5" strokeLinejoin="round" />,
  zap: <path d="M13 3L5 13h5l-1 8 8-10h-5l1-8z" strokeLinejoin="round" />,
  flame: <path d="M12 3c1 2.5-1 3.5-1 6 0 1.4 1 2 1.8 1.2C13.6 9 13 7.5 14 6c2 1.5 4 4.2 4 7.5 0 3.6-2.7 6.5-6 6.5s-6-2.9-6-6.5c0-3.5 2.2-6 5-10.5z" strokeLinejoin="round" />,
};
const BADGE_ICONS = Object.keys(BADGE_ICON_SVGS);

function BadgeIcon({ id, size = 12 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" xmlns="http://www.w3.org/2000/svg">
      {BADGE_ICON_SVGS[id] || BADGE_ICON_SVGS.sparkle}
    </svg>
  );
}

const BG_PATTERNS = ['none', 'dots', 'glow'];
const FONTS = {
  sans: { label: 'Sans', family: "'Plus Jakarta Sans', 'Inter', sans-serif" },
  serif: { label: 'Serif', family: "Georgia, 'Times New Roman', serif" },
  mono: { label: 'Mono', family: "'SF Mono', 'Roboto Mono', ui-monospace, monospace" },
};

function ThemeForm() {
  const [activeTab, setActiveTab] = useState('text');
  const [text, setText] = useState('Aakaar Studio');
  const [subtitle, setSubtitle] = useState('One platform. Your idea. A complete, production-ready app.');
  const [accent, setAccent] = useState('#3B82F6');
  const [ctaText] = useState('Get Started');
  const [isHovered, setIsHovered] = useState(false);
  const [selected, setSelected] = useState(true);

  // Text — font, size, weight, shadow and a focused glow behind the heading
  // specifically (distinct from Media's page-wide backdrop pattern).
  const [font, setFont] = useState('sans');
  const [headingSize, setHeadingSize] = useState(22);
  const [weight, setWeight] = useState('700');
  const [textShadow, setTextShadow] = useState(false);
  const [glowOn, setGlowOn] = useState(false);
  const [glowIntensity, setGlowIntensity] = useState(40);

  // Colors
  const [gradientText, setGradientText] = useState(false);

  // Layout
  const [align, setAlign] = useState('center');

  // Media
  const [showImage, setShowImage] = useState(false);
  const [bgPattern, setBgPattern] = useState('none');

  // Sections
  const [sections, setSections] = useState(DEFAULT_SECTIONS);

  // Components
  const [buttonStyle, setButtonStyle] = useState('solid');
  const [badgeIcon, setBadgeIcon] = useState('sparkle');
  const [showSecondary, setShowSecondary] = useState(true);

  // Settings
  const [radius, setRadius] = useState(8);
  const [dark, setDark] = useState(true);

  // Autoplay: a full tour of every panel, each stop held long enough to
  // read before the next. Resets every field to its default at the top of
  // each loop so it never drifts into a state hover mode couldn't reach.
  useEffect(() => {
    if (isHovered) return;
    let isMounted = true;
    const run = async () => {
      while (isMounted) {
        setActiveTab('text'); setSelected(true); setText('Aakaar Studio'); setAccent('#3B82F6');
        setFont('sans'); setHeadingSize(22); setWeight('700'); setTextShadow(false); setGlowOn(false); setGlowIntensity(40);
        setGradientText(false); setAlign('center'); setShowImage(false); setBgPattern('none');
        setButtonStyle('solid'); setBadgeIcon('sparkle'); setShowSecondary(true); setRadius(8); setDark(true);
        setSections(DEFAULT_SECTIONS);
        await sleep(1000);
        if (!isMounted) return; setWeight('800'); setHeadingSize(28); await sleep(1000);
        if (!isMounted) return; setGlowOn(true); await sleep(1000);
        if (!isMounted) return; setTextShadow(true); await sleep(1000);
        if (!isMounted) return; setTextShadow(false); setGlowOn(false); setHeadingSize(22); setWeight('700'); await sleep(600);

        if (!isMounted) return; setActiveTab('colors'); setSelected(false); await sleep(700);
        if (!isMounted) return; setAccent('var(--c-main)'); await sleep(900);
        if (!isMounted) return; setGradientText(true); await sleep(1200);
        if (!isMounted) return; setAccent('#A855F7'); await sleep(1100);
        if (!isMounted) return; setGradientText(false); await sleep(600);

        if (!isMounted) return; setActiveTab('layout'); await sleep(700);
        if (!isMounted) return; setAlign('left'); await sleep(1000);
        if (!isMounted) return; setAlign('center'); await sleep(700);

        if (!isMounted) return; setActiveTab('media'); await sleep(700);
        if (!isMounted) return; setBgPattern('dots'); await sleep(1000);
        if (!isMounted) return; setBgPattern('glow'); await sleep(1000);
        if (!isMounted) return; setShowImage(true); await sleep(1200);
        if (!isMounted) return; setBgPattern('none'); setShowImage(false); await sleep(500);

        if (!isMounted) return; setActiveTab('sections'); await sleep(700);
        if (!isMounted) return; setSections((s) => s.map((sec) => sec.key === 'pricing' ? { ...sec, visible: false } : sec)); await sleep(1100);
        if (!isMounted) return; setSections(DEFAULT_SECTIONS); await sleep(600);

        if (!isMounted) return; setActiveTab('components'); await sleep(700);
        if (!isMounted) return; setBadgeIcon('rocket'); await sleep(900);
        if (!isMounted) return; setBadgeIcon('gem'); setButtonStyle('outline'); await sleep(1000);
        if (!isMounted) return; setShowSecondary(false); await sleep(900);
        if (!isMounted) return; setShowSecondary(true); setButtonStyle('solid'); setBadgeIcon('sparkle'); await sleep(600);

        if (!isMounted) return; setActiveTab('settings'); await sleep(700);
        if (!isMounted) return; setRadius(22); await sleep(1100);
        if (!isMounted) return; setDark(false); await sleep(1300);
        if (!isMounted) return; setDark(true); setRadius(8); await sleep(700);

        if (!isMounted) return; setActiveTab('text'); setSelected(true); await sleep(1200);
      }
    };
    run();
    return () => { isMounted = false; };
  }, [isHovered]);

  const resolvedAccent = accent === 'var(--c-main)' ? '#FF6A00' : accent;
  const canvasBg = dark ? '#0e0e12' : '#f4f4f6';
  const canvasBorder = dark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.08)';
  const headingBaseColor = dark ? '#fff' : '#141418';
  const bodyColor = dark ? 'rgba(255,255,255,0.55)' : 'rgba(20,20,24,0.6)';
  const headingFontFamily = FONTS[font].family;

  // Two-tone heading: everything but the last word in the base colour, the
  // last word in the accent — "Aakaar Studio" reads as Aakaar / Studio,
  // matching the reference's white+orange split without hardcoding it to
  // this one string.
  const words = text.split(' ');
  const leadWords = words.slice(0, -1).join(' ');
  const lastWord = words[words.length - 1] || '';

  const gradientTextStyle = gradientText
    ? { backgroundImage: `linear-gradient(120deg, ${resolvedAccent}, ${dark ? '#fff' : '#000'}66)`, WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', backgroundClip: 'text' }
    : null;

  const btnBg = buttonStyle === 'solid' ? resolvedAccent : 'transparent';
  const btnColor = buttonStyle === 'solid' ? '#fff' : resolvedAccent;
  const btnBorder = buttonStyle === 'ghost' ? 'none' : `1.5px solid ${resolvedAccent}`;
  const btnShadow = buttonStyle === 'solid' ? `0 8px 20px ${resolvedAccent}33` : 'none';

  const row = align !== 'center';
  const itemsAlign = align === 'left' ? 'flex-start' : align === 'right' ? 'flex-end' : 'center';
  const textAlign = align === 'left' ? 'left' : align === 'right' ? 'right' : 'center';

  return (
    <div
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      // width: 100% + boxSizing: border-box — without an explicit width the
      // card sizes itself to its own content's min-content width (the title
      // bar in particular, with its logo/nav/device-icons/Preview/Publish
      // all flexShrink: 0). That let it grow past the grid column that's
      // supposed to contain it. Pinning it to 100% makes it fill whatever
      // its parent actually gives it instead, same as before this round.
      style={{ width: '100%', maxWidth: '100%', boxSizing: 'border-box', borderRadius: 15, overflow: 'hidden', border: `1px solid ${isHovered ? 'rgba(var(--c-main-rgb),0.4)' : 'rgba(255,255,255,0.1)'}`, boxShadow: '0 30px 60px rgba(0,0,0,0.5), inset 0 1px 0 rgba(255,255,255,0.05)', transition: 'all 0.4s ease', display: 'flex', flexDirection: 'column', background: '#101014' }}
    >
      {/* Title bar, sidebar shell and panel wrapper are shared across all
          three Features-section tabs (see EditorChrome.js) so they render
          identically and never jump when the tab switches. */}
      <EditorTitleBar />

      <div style={{ display: 'flex', height: CONTENT_HEIGHT, minWidth: 0 }}>
        <EditorSidebar items={SIDEBAR_ITEMS} active={activeTab} onSelect={setActiveTab} enabled={isHovered} />

        {/* Canvas */}
        <div style={{ flex: 1, minWidth: 0, background: canvasBg, padding: '22px 18px', display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative', overflow: 'hidden', transition: 'background 0.4s ease' }}>
          {bgPattern === 'dots' && (
            <div aria-hidden="true" style={{ position: 'absolute', inset: 0, backgroundImage: 'none', backgroundSize: '16px 16px', pointerEvents: 'none' }} />
          )}
          {bgPattern === 'glow' && (
            <div aria-hidden="true" style={{ position: 'absolute', width: 220, height: 220, borderRadius: '50%', top: -60, right: -40, background: `transparent`, pointerEvents: 'none' }} />
          )}
          {glowOn && (
            <div aria-hidden="true" style={{
              position: 'absolute', width: 260, height: 140, borderRadius: '50%', top: '38%', left: '50%',
              transform: 'translate(-50%,-50%)', background: `transparent`, pointerEvents: 'none', transition: 'opacity 0.4s ease',
            }} />
          )}

          <div style={{ position: 'relative', display: 'flex', flexDirection: row ? 'row' : 'column', alignItems: 'center', justifyContent: row ? 'space-between' : 'center', gap: row ? 16 : 12, width: '100%', transition: 'all 0.5s cubic-bezier(0.22,1,0.36,1)' }}>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: itemsAlign, textAlign, gap: 10, flex: 1, minWidth: 0 }}>
              {/* Selected element: dashed rim, corner resize handles, and a
                  floating toolbar carrying Font + Size selects alongside
                  Bold/Italic/Link — matching the reference's inline toolbar
                  rather than just three glyph buttons. */}
              <div style={{ position: 'relative', display: 'inline-block', maxWidth: '100%' }}>
                {selected && (
                  <div style={{ position: 'absolute', top: -32, left: '50%', transform: 'translateX(-50%)', display: 'flex', alignItems: 'center', gap: 3, background: '#1c1c22', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 7, padding: '4px 5px', boxShadow: '0 8px 20px rgba(0,0,0,0.4)', whiteSpace: 'nowrap', zIndex: 2 }}>
                    <span style={{ fontSize: "calc(0.75rem / var(--landing-zoom, 1))", color: 'rgba(255,255,255,0.55)', padding: '0 3px' }}>{FONTS[font].label}</span>
                    <span style={{ fontSize: "calc(0.75rem / var(--landing-zoom, 1))", color: 'rgba(255,255,255,0.55)', padding: '0 3px' }}>{headingSize}</span>
                    <span style={{ width: 1, height: 12, background: 'rgba(255,255,255,0.12)' }} />
                    {['B', 'I', '🔗'].map((g) => (
                      <span key={g} style={{ width: 16, height: 16, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: "calc(0.75rem / var(--landing-zoom, 1))", fontWeight: g === 'B' ? 700 : 400, fontStyle: g === 'I' ? 'italic' : 'normal', color: 'rgba(255,255,255,0.7)', borderRadius: 4 }}>{g}</span>
                    ))}
                    <span style={{ fontSize: "calc(0.75rem / var(--landing-zoom, 1))", color: 'rgba(255,255,255,0.5)' }}>⋯</span>
                  </div>
                )}
                <div
                  onClick={() => isHovered && setSelected(true)}
                  style={{
                    position: 'relative', padding: '4px 10px', borderRadius: 6, cursor: isHovered ? 'text' : 'default',
                    border: selected ? '1.5px dashed rgba(var(--c-main-rgb),0.75)' : '1.5px dashed transparent',
                    transition: 'border-color 0.3s ease',
                  }}
                >
                  {selected && [
                    { t: -3, l: -3 }, { t: -3, r: -3 }, { b: -3, l: -3 }, { b: -3, r: -3 },
                  ].map((pos, i) => (
                    <span key={i} aria-hidden="true" style={{ position: 'absolute', width: 5, height: 5, background: 'var(--c-main)', border: '1px solid #0e0e12', borderRadius: 1, ...pos }} />
                  ))}
                  <h4 style={{ margin: 0, fontSize: headingSize, fontWeight: Number(weight), fontFamily: headingFontFamily, letterSpacing: '-0.01em', lineHeight: 1.1, transition: 'all 0.35s ease', textShadow: textShadow ? `0 2px 14px ${resolvedAccent}88` : 'none' }}>
                    <span style={gradientTextStyle || { color: headingBaseColor }}>{leadWords ? `${leadWords} ` : ''}</span>
                    <span style={{ color: resolvedAccent }}>{lastWord}</span>
                  </h4>
                </div>
              </div>

              <p style={{ margin: 0, fontSize: Math.max(10, headingSize * 0.36), color: bodyColor, maxWidth: 220, lineHeight: 1.4, transition: 'color 0.4s ease' }}>{subtitle}</p>

              <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 4, flexWrap: 'wrap', justifyContent: itemsAlign === 'flex-start' ? 'flex-start' : itemsAlign === 'flex-end' ? 'flex-end' : 'center' }}>
                <button type="button" tabIndex={-1} style={{ padding: '8px 18px', borderRadius: radius, fontSize: "calc(0.75rem / var(--landing-zoom, 1))", fontWeight: 600, color: btnColor, background: btnBg, border: btnBorder, cursor: 'default', transition: 'all 0.4s ease', boxShadow: btnShadow }}>
                  {ctaText}
                </button>
                {showSecondary && (
                  <button type="button" tabIndex={-1} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 16px', borderRadius: radius, fontSize: "calc(0.75rem / var(--landing-zoom, 1))", fontWeight: 600, color: dark ? '#fff' : '#141418', background: 'transparent', border: `1.5px solid ${dark ? 'rgba(255,255,255,0.25)' : 'rgba(0,0,0,0.2)'}`, cursor: 'default', transition: 'all 0.35s ease' }}>
                    <svg width="9" height="9" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>
                    Watch Demo
                  </button>
                )}
              </div>
            </div>

            {showImage && (
              <div style={{
                width: row ? 84 : 140, height: row ? 84 : 52, borderRadius: Math.min(radius + 4, 20), flexShrink: 0,
                background: `transparent`,
                border: `1px solid ${resolvedAccent}55`, display: 'flex', alignItems: 'center', justifyContent: 'center',
                transition: 'all 0.5s cubic-bezier(0.22,1,0.36,1)',
              }}>
                <div style={{ width: 20, height: 20, borderRadius: '50%', background: `${resolvedAccent}44`, border: `1px solid ${resolvedAccent}77` }} />
              </div>
            )}
          </div>
        </div>

        <Panel title={SIDEBAR_ITEMS.find((s) => s.key === activeTab)?.label.replace('Edit ', '')}>
          {activeTab === 'text' && (
            <>
              <Field label="Heading">
                <input type="text" value={text} disabled={!isHovered} onChange={(e) => setText(e.target.value)} style={{ width: '100%', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(var(--c-main-rgb),0.25)', borderRadius: 6, color: '#fff', padding: '5px 7px', fontSize: "calc(0.75rem / var(--landing-zoom, 1))", outline: 'none', boxSizing: 'border-box' }} />
              </Field>
              <Field label="Subtitle">
                <textarea rows={2} value={subtitle} disabled={!isHovered} onChange={(e) => setSubtitle(e.target.value)} style={{ width: '100%', resize: 'none', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 6, color: '#fff', padding: '5px 7px', fontSize: "calc(0.75rem / var(--landing-zoom, 1))", outline: 'none', fontFamily: 'inherit', boxSizing: 'border-box' }} />
              </Field>
              <Field label="Font">
                <MiniSelect value={font} disabled={!isHovered} onChange={setFont} options={Object.entries(FONTS).map(([k, f]) => ({ value: k, label: f.label }))} />
              </Field>
              <Field label="Size">
                <MiniSelect value={String(headingSize)} disabled={!isHovered} onChange={(v) => setHeadingSize(Number(v))} options={SIZES.map((s) => ({ value: String(s), label: `${s}px` }))} />
              </Field>
              <Field label="Weight">
                <MiniSelect value={weight} disabled={!isHovered} onChange={setWeight} options={WEIGHTS.map((w) => ({ value: w, label: w }))} />
              </Field>
              <Field label="Color">
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ width: 16, height: 16, borderRadius: 4, background: resolvedAccent, flexShrink: 0 }} />
                  <span style={{ fontSize: "calc(0.75rem / var(--landing-zoom, 1))", color: 'rgba(255,255,255,0.5)' }}>{resolvedAccent.toUpperCase()}</span>
                </div>
              </Field>
              <Field label="Text shadow">
                <Toggle on={textShadow} disabled={!isHovered} onClick={() => isHovered && setTextShadow((v) => !v)} />
              </Field>
              <Field label="Background glow">
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <Toggle on={glowOn} disabled={!isHovered} onClick={() => isHovered && setGlowOn((v) => !v)} />
                  <input type="range" min="0" max="100" value={glowIntensity} disabled={!isHovered || !glowOn} onChange={(e) => setGlowIntensity(Number(e.target.value))} style={{ width: '100%', accentColor: 'var(--c-main)', height: 4 }} />
                </div>
              </Field>
            </>
          )}

          {activeTab === 'colors' && (
            <>
              <Field label="Accent">
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {COLORS.map((c) => (
                    <button key={c} type="button" onClick={() => isHovered && setAccent(c)} style={{ width: 17, height: 17, borderRadius: '50%', background: c === 'var(--c-main)' ? 'var(--c-main)' : c, border: accent === c ? '2px solid #fff' : '2px solid transparent', transform: accent === c ? 'scale(1.15)' : 'scale(1)', transition: 'all 0.25s ease', cursor: isHovered ? 'pointer' : 'default', padding: 0 }} />
                  ))}
                </div>
              </Field>
              <Field label="Gradient text">
                <Toggle on={gradientText} disabled={!isHovered} onClick={() => isHovered && setGradientText((v) => !v)} />
              </Field>
            </>
          )}

          {activeTab === 'layout' && (
            <Field label="Align">
              <div style={{ display: 'flex', gap: 4 }}>
                {['left', 'center', 'right'].map((a) => (
                  <button key={a} type="button" onClick={() => isHovered && setAlign(a)} style={{ flex: 1, padding: '5px 0', borderRadius: 6, fontSize: "calc(0.75rem / var(--landing-zoom, 1))", fontWeight: 500, textTransform: 'capitalize', border: 'none', cursor: isHovered ? 'pointer' : 'default', transition: 'all 0.25s ease', background: align === a ? 'rgba(var(--c-main-rgb),0.18)' : 'rgba(255,255,255,0.05)', color: align === a ? 'var(--c-main)' : 'rgba(255,255,255,0.5)' }}>
                    {a[0].toUpperCase()}
                  </button>
                ))}
              </div>
            </Field>
          )}

          {activeTab === 'media' && (
            <>
              <Field label="Image block">
                <Toggle on={showImage} disabled={!isHovered} onClick={() => isHovered && setShowImage((v) => !v)} />
              </Field>
              <Field label="Backdrop">
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {BG_PATTERNS.map((p) => (
                    <button key={p} type="button" onClick={() => isHovered && setBgPattern(p)} style={{ padding: '5px 8px', borderRadius: 6, fontSize: "calc(0.75rem / var(--landing-zoom, 1))", fontWeight: 500, textTransform: 'capitalize', textAlign: 'left', border: 'none', cursor: isHovered ? 'pointer' : 'default', transition: 'all 0.25s ease', background: bgPattern === p ? 'rgba(var(--c-main-rgb),0.18)' : 'rgba(255,255,255,0.05)', color: bgPattern === p ? 'var(--c-main)' : 'rgba(255,255,255,0.5)' }}>
                      {p}
                    </button>
                  ))}
                </div>
              </Field>
            </>
          )}

          {activeTab === 'sections' && (
            <Field label="Page outline">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {sections.map((s) => (
                  <button key={s.key} type="button" onClick={() => isHovered && setSections((prev) => prev.map((p) => p.key === s.key ? { ...p, visible: !p.visible } : p))} style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '4px 7px', borderRadius: 6, fontSize: "calc(0.75rem / var(--landing-zoom, 1))", fontWeight: 500, border: 'none', cursor: isHovered ? 'pointer' : 'default', transition: 'all 0.25s ease', background: s.visible ? 'rgba(255,255,255,0.05)' : 'rgba(255,95,86,0.1)', color: s.visible ? 'rgba(255,255,255,0.6)' : 'rgba(255,120,110,0.8)', textDecoration: s.visible ? 'none' : 'line-through' }}>
                    <span style={{ fontSize: "calc(0.75rem / var(--landing-zoom, 1))" }}>{s.visible ? '👁' : '⊘'}</span>{s.label}
                  </button>
                ))}
              </div>
            </Field>
          )}

          {activeTab === 'components' && (
            <>
              <Field label="Button">
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {BUTTON_STYLES.map((b) => (
                    <button key={b} type="button" onClick={() => isHovered && setButtonStyle(b)} style={{ padding: '5px 8px', borderRadius: 6, fontSize: "calc(0.75rem / var(--landing-zoom, 1))", fontWeight: 500, textTransform: 'capitalize', textAlign: 'left', border: 'none', cursor: isHovered ? 'pointer' : 'default', transition: 'all 0.25s ease', background: buttonStyle === b ? 'rgba(var(--c-main-rgb),0.18)' : 'rgba(255,255,255,0.05)', color: buttonStyle === b ? 'var(--c-main)' : 'rgba(255,255,255,0.5)' }}>
                      {b}
                    </button>
                  ))}
                </div>
              </Field>
              <Field label="Watch Demo btn">
                <Toggle on={showSecondary} disabled={!isHovered} onClick={() => isHovered && setShowSecondary((v) => !v)} />
              </Field>
              <Field label="Badge icon">
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                  {BADGE_ICONS.map((icon) => (
                    <button key={icon} type="button" onClick={() => isHovered && setBadgeIcon(icon)} style={{ width: 22, height: 22, borderRadius: 6, display: 'flex', alignItems: 'center', justifyContent: 'center', border: 'none', cursor: isHovered ? 'pointer' : 'default', transition: 'all 0.25s ease', background: badgeIcon === icon ? 'rgba(var(--c-main-rgb),0.18)' : 'rgba(255,255,255,0.05)', color: badgeIcon === icon ? 'var(--c-main)' : 'rgba(255,255,255,0.55)' }}>
                      <BadgeIcon id={icon} />
                    </button>
                  ))}
                </div>
              </Field>
            </>
          )}

          {activeTab === 'settings' && (
            <>
              <Field label={`Radius ${radius}px`}>
                <input type="range" min="0" max="28" value={radius} disabled={!isHovered} onChange={(e) => setRadius(Number(e.target.value))} style={{ width: '100%', accentColor: 'var(--c-main)', height: 4 }} />
              </Field>
              <Field label="Theme">
                <button type="button" onClick={() => isHovered && setDark((v) => !v)} style={{ padding: '5px 10px', borderRadius: 6, fontSize: "calc(0.75rem / var(--landing-zoom, 1))", fontWeight: 500, border: 'none', cursor: isHovered ? 'pointer' : 'default', background: 'rgba(255,255,255,0.06)', color: 'rgba(255,255,255,0.6)', transition: 'all 0.25s ease' }}>
                  {dark ? '🌙 Dark' : '☀ Light'}
                </button>
              </Field>
            </>
          )}
        </Panel>
      </div>
    </div>
  );
}

export default ThemeForm;
