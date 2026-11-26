'use client';

import React, { useState, useRef, useMemo, useEffect } from 'react';
import gsap from 'gsap';
import { STATS } from '@/lib/data';
import { useInView } from '@/hooks/useInView';
import AICanvasSimulator from '../simulators/AICanvasSimulator';
import { Reveal, SplitReveal } from '../ui/Reveal';
import { Counter, AnimatedCircle } from '../ui/DataViz';

/**
 * NOTE: GSAP drives the animation here, but IntersectionObserver — not
 * ScrollTrigger — decides WHEN it runs, and that is deliberate.
 *
 * This page scrolls with hooks/useSmoothScroll.js, which preventDefault()s
 * wheel events and moves the whole page with `transform: translateY(...)`.
 * Native window.scrollY therefore never changes. ScrollTrigger reads the
 * native scroll position, so its triggers never fire here — and because
 * gsap.from() applies its "from" state (opacity: 0) immediately, the entire
 * section stayed invisible forever. That is exactly what happened when this
 * was first built with ScrollTrigger.
 *
 * IntersectionObserver measures real visual geometry, which the transform
 * DOES affect, so it works correctly — which is also why the page's own
 * Reveal components (hooks/useInView.js) have always worked. Every reveal
 * below is additionally written fail-safe: markup renders VISIBLE, and GSAP
 * only briefly sets the hidden state at the moment it animates in. If GSAP
 * or the observer ever fails, content stays visible rather than vanishing.
 */

// ─── Icons — plain currentColor strokes, matching the icon language used
// everywhere else on this page rather than emoji. ─────────────────────────
const ICONS = {
  box: <path d="M21 8l-9-5-9 5 9 5 9-5zM3 8v8l9 5 9-5V8M12 13v8" strokeLinecap="round" strokeLinejoin="round" />,
  gear: <><circle cx="12" cy="12" r="3.2" /><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 11-2.83-2.83l.06-.06A1.65 1.65 0 004.6 15a1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 112.83-2.83l.06.06A1.65 1.65 0 009 4.6a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 112.83 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z" strokeLinecap="round" strokeLinejoin="round" /></>,
  bolt: <path d="M13 2L4 14h6l-1 8 9-12h-6l1-8z" strokeLinejoin="round" />,
  shield: <path d="M12 2l8 4v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6l8-4z" strokeLinecap="round" strokeLinejoin="round" />,
  bars: <path d="M6 20V10M12 20V4M18 20v-7" strokeLinecap="round" />,
  users: <><path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 00-3-3.87" /><path d="M16 3.13a4 4 0 010 7.75" /></>,
  eye: <><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z" /><circle cx="12" cy="12" r="3" /></>,
  trend: <path d="M23 6l-9.5 9.5-5-5L1 18" strokeLinecap="round" strokeLinejoin="round" />,
  clock: <><circle cx="12" cy="12" r="10" /><path d="M12 6v6l4 2" strokeLinecap="round" /></>,
  globe: <><circle cx="12" cy="12" r="10" /><path d="M2 12h20M12 2a15 15 0 010 20 15 15 0 010-20z" /></>,
  server: <><rect x="3" y="4" width="18" height="7" rx="2" /><rect x="3" y="13" width="18" height="7" rx="2" /><path d="M7 7.5h.01M7 16.5h.01" strokeLinecap="round" /></>,
  lock: <><rect x="4" y="11" width="16" height="9" rx="2" /><path d="M8 11V8a4 4 0 018 0v3" strokeLinecap="round" /></>,
  clockBack: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.5 2" strokeLinecap="round" /></>,
  check: <path d="M20 6L9 17l-5-5" strokeLinecap="round" strokeLinejoin="round" />,
  checkCircle: <><circle cx="12" cy="12" r="9" /><path d="M8.5 12.5l2.5 2.5 4.5-5" strokeLinecap="round" strokeLinejoin="round" /></>,
  arrow: <path d="M5 12h14M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />,
  chevron: <path d="M9 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />,
  sparkle: <path d="M12 3l1.8 5.4L19 10l-5.2 1.6L12 17l-1.8-5.4L5 10l5.2-1.6L12 3z" strokeLinejoin="round" />,
  layers: <path d="M12 2.5l9 4.8-9 4.8-9-4.8 9-4.8zM3 12.3l9 4.8 9-4.8M3 17.1l9 4.8 9-4.8" strokeLinecap="round" strokeLinejoin="round" />,
  pulse: <path d="M3 12h3.6l2.2-6.4 3.4 12.8 2.4-6.4H21" strokeLinecap="round" strokeLinejoin="round" />,
  db: <><ellipse cx="12" cy="6" rx="6.8" ry="2.9" /><path d="M5.2 6v12c0 1.6 3 2.9 6.8 2.9s6.8-1.3 6.8-2.9V6" /><path d="M5.2 12c0 1.6 3 2.9 6.8 2.9s6.8-1.3 6.8-2.9" /></>,
  // Filled variants, for use inside the solid activity badges.
  dbFill: <><ellipse cx="12" cy="6" rx="7" ry="2.9" /><path d="M5 9.1c1.2 1.2 3.9 2 7 2s5.8-.8 7-2v3.1c-1.2 1.2-3.9 2-7 2s-5.8-.8-7-2V9.1z" /><path d="M5 14.8c1.2 1.2 3.9 2 7 2s5.8-.8 7-2v3.1c-1.2 1.2-3.9 2-7 2s-5.8-.8-7-2v-3.1z" /></>,
  lockFill: <><rect x="4.4" y="10.4" width="15.2" height="10.2" rx="2.7" /><path d="M8.1 10.4V7.9a3.9 3.9 0 017.8 0v2.5h-2.2V7.9a1.7 1.7 0 00-3.4 0v2.5H8.1z" /></>,
  globeFill: <path d="M12 2.2a9.8 9.8 0 100 19.6 9.8 9.8 0 000-19.6zm5.9 6.3h-2.5a13.4 13.4 0 00-1.5-3.9 7.9 7.9 0 014 3.9zM12 4.3c.7.9 1.4 2.3 1.8 4.2h-3.6c.4-1.9 1.1-3.3 1.8-4.2zM4.3 12c0-.8.1-1.6.3-2.3h3a18.8 18.8 0 000 4.6h-3A8 8 0 014.3 12zm1.8 3.5h2.5c.3 1.5.8 2.9 1.5 3.9a7.9 7.9 0 01-4-3.9zm2.4-7h-2.4a7.9 7.9 0 014-3.9 13.4 13.4 0 00-1.6 3.9zM12 19.7c-.7-.9-1.4-2.3-1.8-4.2h3.6c-.4 1.9-1.1 3.3-1.8 4.2zm2.1-6.3h-4.2a16.6 16.6 0 010-4.6h4.2a16.6 16.6 0 010 4.6zm1.6 6.1c.7-1 1.2-2.4 1.5-3.9h2.5a7.9 7.9 0 01-4 3.9zm1.8-6.1a18.8 18.8 0 000-4.6h3a8 8 0 010 4.6h-3z" />,
  clockFill: <><path d="M12 2.2a9.8 9.8 0 100 19.6 9.8 9.8 0 000-19.6z" /><path d="M12 6.4v5.9l4 2.3" stroke="#3a1c00" strokeWidth="2" strokeLinecap="round" fill="none" /></>,
};
function Icon({ id, size = 16, fill = false, sw = 1.9 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={fill ? 'currentColor' : 'none'} stroke={fill ? 'none' : 'currentColor'} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round">
      {ICONS[id]}
    </svg>
  );
}

// Glowing orange icon tile — the reference gives every icon a soft ring and
// outward glow rather than a flat tinted square.
function IconTile({ id, size = 44, icon = 19 }) {
  return (
    <div
      className="stats-card-accent"
      style={{
        width: size, height: size, borderRadius: 12, flexShrink: 0,
        background: 'rgba(var(--c-main-rgb), 0.20)',
        border: '1px solid rgba(var(--c-main-rgb), 0.32)',
        boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.06)',
        color: 'var(--c-main)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        transition: 'background 0.3s ease, border-color 0.3s ease, box-shadow 0.3s ease',
      }}
    >
      <Icon id={id} size={icon} />
    </div>
  );
}

const reduceMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const STAT_CARDS = [
  { icon: 'box', trendDir: 'up', trendPct: '82%' },
  { icon: 'gear', trendDir: 'down', trendPct: '100%' },
  { icon: 'bolt', trendDir: 'up', trendPct: '90%' },
  { icon: 'shield', trendDir: 'up', trendPct: '99.9%' },
];
const STAT_DESCS = [
  'All-in-one platform to build, deploy and manage.',
  'No complex configuration. Go from idea to live in minutes.',
  'Fully responsive and optimized for all devices.',
  'Enterprise-grade infrastructure with 99.9% uptime.',
];

function TrendBadge({ dir, pct, size = 'md' }) {
  const up = dir === 'up';
  const sm = size === 'sm';
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: sm ? "calc(0.75rem / var(--landing-zoom, 1))" : "calc(0.75rem / var(--landing-zoom, 1))", fontWeight: 700, color: '#4ADE80', background: 'rgba(74,222,128,0.12)', border: '1px solid rgba(74,222,128,0.22)', borderRadius: 999, padding: sm ? '2px 6px' : '4px 9px', flexShrink: 0, whiteSpace: 'nowrap' }}>
      <svg width={sm ? 8 : 9} height={sm ? 8 : 9} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" style={{ transform: up ? 'none' : 'scaleY(-1)' }}><path d="M18 15l-6-6-6 6" /></svg>
      {pct}
    </span>
  );
}

function MiniSparkline() {
  const bars = [26, 40, 34, 52, 46, 68, 58, 84];
  return (
    <div style={{ display: 'flex', alignItems: 'flex-end', gap: 2, height: 20, width: 50, flexShrink: 0 }} aria-hidden="true">
      {bars.map((h, i) => (
        <div key={i} style={{ flex: 1, height: `${h}%`, borderRadius: '2px 2px 0 0', background: `rgba(var(--c-main-rgb),${0.3 + (h / 100) * 0.6})` }} />
      ))}
    </div>
  );
}

// ─── Performance chart ────────────────────────────────────────────────────
const CHART_DATA = [
  { d: 'Aug 24', v: 120000 },
  { d: 'Aug 28', v: 205000 },
  { d: 'Sep 01', v: 232000 },
  { d: 'Sep 05', v: 300000 },
  { d: 'Sep 09', v: 296000 },
  { d: 'Sep 13', v: 342000 },
  { d: 'Sep 17', v: 330000 },
  { d: 'Sep 21', v: 430000 },
  { d: 'Sep 25', v: 521256 },
];
const CHART_MAX = 600000;
const CHART_W = 900;
const CHART_H = 210;
const Y_TICKS = [600000, 400000, 200000, 0];

const xFor = (i) => (i / (CHART_DATA.length - 1)) * CHART_W;
const yFor = (v) => CHART_H - (v / CHART_MAX) * CHART_H;

/**
 * Catmull-Rom spline converted to cubic béziers — the reference line is
 * smoothly curved, not a straight-segment polyline, so each point gets
 * control points derived from its neighbours rather than being joined with
 * `L` commands.
 */
function smoothPath(pts) {
  if (pts.length < 2) return '';
  let d = `M${pts[0].x},${pts[0].y}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] || p2;
    const t = 0.34;
    d += ` C${p1.x + ((p2.x - p0.x) * t) / 2},${p1.y + ((p2.y - p0.y) * t) / 2} ${p2.x - ((p3.x - p1.x) * t) / 2},${p2.y - ((p3.y - p1.y) * t) / 2} ${p2.x},${p2.y}`;
  }
  return d;
}

function PerformanceChart({ isMobile }) {
  const [series, setSeries] = useState(CHART_DATA);
  const [hoverIdx, setHoverIdx] = useState(CHART_DATA.length - 1);
  const [hovering, setHovering] = useState(false);
  const [wrapRef, inView] = useInView(0.15);
  const svgRef = useRef(null);
  const lineRef = useRef(null);
  const areaRef = useRef(null);
  const dotRef = useRef(null);
  const drawn = useRef(false);

  const pts = useMemo(() => series.map((p, i) => ({ x: xFor(i), y: yFor(p.v) })), [series]);
  const linePath = useMemo(() => smoothPath(pts), [pts]);
  const areaPath = `${linePath} L${CHART_W},${CHART_H} L0,${CHART_H} Z`;

  // Draw-in: the line's own length becomes its dash pattern, offset to fully
  // hidden, then animated back to 0 — the GSAP technique for "drawing" an SVG
  // path left to right. Set only at the moment it animates (not up front), so
  // a failure here leaves the chart drawn rather than blank. useEffect rather
  // than useLayoutEffect because this is a client component that Next still
  // server-renders, and useLayoutEffect warns during SSR.
  useEffect(() => {
    if (!inView || drawn.current || !lineRef.current || !areaRef.current) return;
    drawn.current = true;
    if (reduceMotion()) return;
    const len = lineRef.current.getTotalLength();
    gsap.fromTo(lineRef.current,
      { strokeDasharray: len, strokeDashoffset: len },
      {
        strokeDashoffset: 0, duration: 1.4, ease: 'power2.out',
        // Drop the dash once drawn: the dasharray is sized to the ORIGINAL
        // path length, so leaving it on would clip the line as soon as live
        // data changed its length.
        onComplete: () => { if (lineRef.current) lineRef.current.style.strokeDasharray = 'none'; },
      });
    gsap.fromTo(areaRef.current, { opacity: 0 }, { opacity: 1, duration: 1, delay: 0.35, ease: 'power1.out' });
  }, [inView]);

  // Live data: the newest reading drifts every few seconds so the chart
  // reads as a running feed rather than a fixed picture. The path `d` is
  // tweened with GSAP's attr plugin — every generated path has an identical
  // command structure (same count of C segments), so GSAP can interpolate
  // the numbers inside the string and the line morphs smoothly instead of
  // snapping. Paused while hovered, so the tooltip never reports a value
  // that is mid-tween.
  useEffect(() => {
    if (!inView || hovering || reduceMotion()) return undefined;
    const id = setInterval(() => {
      setSeries((prev) => {
        const next = prev.slice();
        const last = next[next.length - 1];
        const drift = Math.round((Math.random() - 0.42) * 26000);
        const v = Math.max(430000, Math.min(575000, last.v + drift));
        next[next.length - 1] = { ...last, v };
        return next;
      });
    }, 2600);
    return () => clearInterval(id);
  }, [inView, hovering]);

  // Morph the rendered path toward the new series.
  useEffect(() => {
    if (!lineRef.current || !areaRef.current || !drawn.current) return;
    if (reduceMotion()) {
      lineRef.current.setAttribute('d', linePath);
      areaRef.current.setAttribute('d', areaPath);
      return;
    }
    gsap.to(lineRef.current, { attr: { d: linePath }, duration: 1.1, ease: 'power2.inOut', overwrite: 'auto' });
    gsap.to(areaRef.current, { attr: { d: areaPath }, duration: 1.1, ease: 'power2.inOut', overwrite: 'auto' });
    if (dotRef.current) {
      gsap.to(dotRef.current, { attr: { cy: yFor(series[hoverIdx].v) }, duration: 1.1, ease: 'power2.inOut', overwrite: 'auto' });
    }
  }, [linePath, areaPath, series, hoverIdx]);

  const handleMove = (e) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const ratio = (e.clientX - rect.left) / rect.width;
    setHoverIdx(Math.max(0, Math.min(series.length - 1, Math.round(ratio * (series.length - 1)))));
  };

  const point = series[hoverIdx];
  const px = xFor(hoverIdx);
  const py = yFor(point.v);
  const tipLeft = px / CHART_W > 0.7;
  const chartH = isMobile ? 132 : 168;

  return (
    <div ref={wrapRef} style={{ display: 'flex', gap: 10 }}>
      {/* Y axis outside the SVG: the chart uses preserveAspectRatio="none",
          which would stretch any <text> inside it out of shape. */}
      <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', height: chartH, fontSize: "calc(0.75rem / var(--landing-zoom, 1))", color: 'rgba(255,255,255,0.3)', textAlign: 'right', flexShrink: 0, paddingBottom: 1 }} aria-hidden="true">
        {Y_TICKS.map((t) => <span key={t}>{t ? `${t / 1000}K` : '0'}</span>)}
      </div>

      <div style={{ flex: 1, minWidth: 0, position: 'relative' }}>
        <svg
          ref={svgRef}
          viewBox={`0 0 ${CHART_W} ${CHART_H}`}
          preserveAspectRatio="none"
          style={{ width: '100%', height: chartH, display: 'block', cursor: 'crosshair', overflow: 'visible' }}
          onMouseMove={handleMove}
          onMouseEnter={() => setHovering(true)}
          onMouseLeave={() => { setHovering(false); setHoverIdx(series.length - 1); }}
        >
          <defs>
            <linearGradient id="perfAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--c-main)" stopOpacity="0.42" />
              <stop offset="100%" stopColor="var(--c-main)" stopOpacity="0.02" />
            </linearGradient>
          </defs>
          {Y_TICKS.map((t) => (
            <line key={t} x1="0" x2={CHART_W} y1={yFor(t)} y2={yFor(t)} stroke="rgba(255,255,255,0.055)" strokeWidth="1" />
          ))}
          <path ref={areaRef} d={areaPath} fill="url(#perfAreaGrad)" />
          <path ref={lineRef} d={linePath} fill="none" stroke="var(--c-main)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
          <line x1={px} x2={px} y1="0" y2={CHART_H} stroke="rgba(255,255,255,0.16)" strokeWidth="1" strokeDasharray="3 3" />
          <circle ref={dotRef} cx={px} cy={py} r="4.5" fill="var(--c-main)" stroke="#0e1116" strokeWidth="2.5" />
        </svg>

        <div style={{ position: 'absolute', top: 4, left: `${(px / CHART_W) * 100}%`, transform: `translate(${tipLeft ? '-100%' : '0%'}, 0)`, pointerEvents: 'none' }}>
          <div style={{ marginLeft: tipLeft ? -10 : 10, background: '#16191f', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 8, padding: '6px 10px', boxShadow: '0 10px 24px rgba(0,0,0,0.5)', whiteSpace: 'nowrap' }}>
            <div style={{ fontSize: "calc(0.75rem / var(--landing-zoom, 1))", fontWeight: 700, color: '#fff' }}>{point.v.toLocaleString('en-US')}</div>
            <div style={{ fontSize: "calc(0.75rem / var(--landing-zoom, 1))", color: 'rgba(255,255,255,0.45)' }}>Page Views</div>
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 9, fontSize: "calc(0.75rem / var(--landing-zoom, 1))", color: 'rgba(255,255,255,0.3)' }}>
          {series.filter((_, i) => !isMobile || i % 2 === 0).map((p) => <span key={p.d}>{p.d}</span>)}
        </div>
      </div>
    </div>
  );
}

const METRICS = [
  { key: 'visitors', icon: 'users', label: 'Visitors', trendDir: 'up', trendPct: '12%' },
  { key: 'pageViews', icon: 'eye', label: 'Page Views', trendDir: 'up', trendPct: '18%' },
  { key: 'bounce', icon: 'trend', label: 'Bounce Rate', trendDir: 'down', trendPct: '6%' },
  { key: 'session', icon: 'clock', label: 'Avg. Session', trendDir: 'up', trendPct: '24%' },
];

const LIGHTHOUSE_SCORES = [
  { score: 99, label: 'Performance', color: '#4ADE80', desc: 'Pages load quickly on phones and desktops.' },
  { score: 100, label: 'SEO', color: 'var(--c-main)', desc: 'Titles, descriptions and a sitemap set up for search engines.' },
  { score: 99, label: 'Accessibility', color: 'var(--c-main)', desc: 'Works with screen readers and keyboards.' },
  { score: 100, label: 'Best Practices', color: 'var(--c-main)', desc: 'Passes the Lighthouse best-practice checks.' },
];

const FEATURE_ROWS = [
  { icon: 'globe', title: 'Global CDN', desc: 'Pages are served from the location nearest each visitor' },
  { icon: 'server', title: 'Auto Scaling', desc: 'Handles traffic spikes automatically' },
  { icon: 'lock', title: 'DDoS Protection', desc: 'Floods of fake traffic are filtered out before they reach your app' },
  { icon: 'clockBack', title: 'Daily Backups', desc: 'A copy of your database is saved every day' },
];

// Technology marks — closer to the real logos than the monograms that were
// here before (Next.js circle-N, React's atom, Node's hexagon, a Postgres
// cylinder, Astro, AWS, Vercel), each in its own brand colour. Still
// simplified stand-ins rather than official artwork, same approach as the
// hero's trusted-by row, since no licensed brand SVGs are bundled.
const STACK_LOGOS = [
  {
    name: 'Next.js',
    node: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
        <circle cx="12" cy="12" r="10.3" stroke="rgba(255,255,255,0.85)" strokeWidth="1.15" />
        <text x="12" y="16.4" textAnchor="middle" fontSize="12" fontWeight="700" fill="#fff" fontFamily="system-ui, -apple-system, sans-serif">N</text>
      </svg>
    ),
  },
  {
    name: 'React',
    node: (
      <svg width="18.5" height="18.5" viewBox="0 0 24 24" fill="none" stroke="#61DAFB" strokeWidth="1.15">
        <circle cx="12" cy="12" r="2" fill="#61DAFB" stroke="none" />
        <ellipse cx="12" cy="12" rx="10" ry="3.9" />
        <ellipse cx="12" cy="12" rx="10" ry="3.9" transform="rotate(60 12 12)" />
        <ellipse cx="12" cy="12" rx="10" ry="3.9" transform="rotate(120 12 12)" />
      </svg>
    ),
  },
  {
    name: 'Node.js',
    node: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
        <path d="M12 2.4l8.3 4.8v9.6L12 21.6 3.7 16.8V7.2L12 2.4z" stroke="#5FA04E" strokeWidth="1.3" />
        <text x="12" y="15.2" textAnchor="middle" fontSize="7.2" fontWeight="700" fill="#5FA04E" fontFamily="system-ui, sans-serif">JS</text>
      </svg>
    ),
  },
  {
    name: 'PostgreSQL',
    // The reference tints this one chip blue rather than leaving it on the
    // neutral dark the rest use, so it carries its own `tint`.
    tint: { background: 'rgba(60,96,150,0.30)', border: '1px solid rgba(120,160,210,0.34)' },
    node: (
      <svg width="18" height="18" viewBox="0 0 24 24">
        {/* Filled silhouette rather than open strokes — at 32px the stroked
            version read as a squiggle instead of an elephant. */}
        <path fill="#CBDFF2" d="M9.6 4.3c4 0 6.9 2.6 6.9 6 0 1.5-.6 2.8-1.5 3.8v4.2c0 .5-.4.9-.9.9s-.9-.4-.9-.9v-3.1c-.6.2-1.3.3-2 .3h-.7v2.9c0 .5-.4.9-.9.9s-.9-.4-.9-.9v-3.2c-2.4-.8-4-2.9-4-5.3 0-3.2 2.4-5.6 4.9-5.6z" />
        <path fill="#CBDFF2" d="M15.9 13.6c1.2.7 1.9 1.9 1.9 3.3v1.6c0 .5-.4.9-.9.9s-.9-.4-.9-.9v-1.6c0-.7-.4-1.3-1-1.7l.9-1.6z" />
        <circle cx="7.4" cy="8.9" r="0.95" fill="#101419" />
      </svg>
    ),
  },
  {
    name: 'Astro',
    node: (
      <svg width="16" height="16" viewBox="0 0 24 24">
        <path fill="#fff" fillOpacity="0.92" d="M12 2.8l4 12.9c-1.2-.6-2.5-.9-4-.9s-2.8.3-4 .9L12 2.8z" />
        <path fill="#fff" fillOpacity="0.55" d="M8 16.4c-.2.5-.3 1-.3 1.5 0 1.9 1.9 3.4 4.3 3.4s4.3-1.5 4.3-3.4c0-.5-.1-1-.3-1.5-1 .8-2.4 1.2-4 1.2s-3-.4-4-1.2z" />
      </svg>
    ),
  },
  {
    name: 'aws',
    node: (
      <svg width="22" height="16" viewBox="0 0 52 34" fill="none">
        <text x="26" y="17" textAnchor="middle" fontSize="19" fontWeight="700" fill="#fff" fontFamily="system-ui, -apple-system, Segoe UI, sans-serif">aws</text>
        {/* Smile: a filled crescent that tapers, plus the arrow tip at its
            right end — a stroked arc missed both of those. */}
        <path fill="#FF9900" d="M5.4 23.4c7 5.4 23.4 5.8 33.4-.6l2.4 2.4c-10.8 7.2-28.2 6.6-35.8-1.8z" />
        <path fill="#FF9900" d="M38.2 22.4l5.2-1.4-1.4 5.2z" />
      </svg>
    ),
  },
  {
    name: 'Vercel',
    node: (
      <svg width="15" height="13" viewBox="0 0 24 22" fill="#fff">
        <path d="M12 0.5L23.5 21H0.5L12 0.5z" />
      </svg>
    ),
  },
];

// Events the live feed cycles through, so Recent Activity actually behaves
// like a feed instead of three fixed rows.
const ACTIVITY_POOL = [
  { text: 'App deployed successfully', badge: 'check', tone: 'green' },
  { text: 'Database synced', badge: 'dbFill', tone: 'orange' },
  { text: 'SSL certificate renewed', badge: 'lockFill', tone: 'green' },
  { text: 'Edge cache purged', badge: 'globeFill', tone: 'orange' },
  { text: 'Build completed in 24s', badge: 'check', tone: 'green' },
  { text: 'Domain verified', badge: 'globeFill', tone: 'green' },
  { text: 'Backup snapshot saved', badge: 'clockFill', tone: 'orange' },
];

// Green for succeeded, orange only for active/secondary — per the brief.
const TONES = {
  green: { bg: 'rgba(16,185,129,0.16)', border: '1px solid rgba(16,185,129,0.34)', fg: '#34D399' },
  orange: { bg: 'rgba(var(--c-main-rgb), 0.16)', border: '1px solid rgba(var(--c-main-rgb), 0.34)', fg: 'var(--c-soft)' },
};
const relTime = (mins) => (mins < 1 ? 'just now' : `${mins} minute${mins === 1 ? '' : 's'} ago`);

// Hover choreography for the bottom row: cards lift 3px and their border
// brightens, tech/sparkle icons scale to 1.04, arrows slide 4px right, and the
// activity badges take a gentle yoyo pulse. Driven by GSAP off data-hov
// attributes so one handler covers all three panels.
//
// Was dropped from the file during a later rewrite of the bottom-row JSX
// while its call sites (onMouseEnter/onMouseLeave in each panel) survived,
// which is what threw "hoverPanel is not defined" on every hover.
const hoverPanel = (el, on) => {
  if (!el || reduceMotion()) return;
  const D = 0.28;
  const ease = 'power2.out';
  gsap.to(el, { y: on ? -3 : 0, duration: D, ease, overwrite: 'auto' });
  if (el.dataset.gradient !== 'true') {
    gsap.to(el, { borderColor: on ? 'rgba(var(--c-main-rgb), 0.34)' : '#24272B', duration: D, ease, overwrite: 'auto' });
  }
  const icons = el.querySelectorAll('[data-hov="icon"]');
  if (icons.length) gsap.to(icons, { scale: on ? 1.04 : 1, duration: D, ease, overwrite: 'auto' });
  const arrows = el.querySelectorAll('[data-hov="arrow"]');
  if (arrows.length) gsap.to(arrows, { x: on ? 4 : 0, duration: D, ease, overwrite: 'auto' });
  const dots = el.querySelectorAll('[data-hov="dot"]');
  dots.forEach((dot, i) => {
    gsap.killTweensOf(dot);
    if (on) {
      gsap.to(dot, { scale: 1.1, opacity: 0.78, duration: 0.72, ease: 'sine.inOut', repeat: -1, yoyo: true, delay: i * 0.12 });
    } else {
      gsap.to(dot, { scale: 1, opacity: 1, duration: 0.22, ease });
    }
  });
};

const GoogleG = ({ size = 26 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
    <path d="M21.6 12.23c0-.75-.07-1.47-.19-2.16H12v4.1h5.4a4.62 4.62 0 01-2 3.03v2.5h3.23c1.9-1.75 2.97-4.32 2.97-7.47z" fill="#4285F4" />
    <path d="M12 22c2.7 0 4.97-.9 6.63-2.4l-3.24-2.5c-.9.6-2.05.96-3.39.96-2.6 0-4.8-1.76-5.6-4.12H3.05v2.58A10 10 0 0012 22z" fill="#34A853" />
    <path d="M6.4 13.94a5.99 5.99 0 010-3.88V7.48H3.05a10 10 0 000 9.04l3.35-2.58z" fill="#FBBC05" />
    <path d="M12 6.02c1.47 0 2.79.5 3.83 1.5l2.87-2.87A9.96 9.96 0 0012 2a10 10 0 00-8.95 5.48l3.35 2.58c.8-2.36 3-4.04 5.6-4.04z" fill="#EA4335" />
  </svg>
);

const Stats = ({ isMobile, setModalOpen }) => {
  const [sectionInViewRef, inView] = useInView(0.06);
  const sectionRef = useRef(null);
  const headerRef = useRef(null);
  const cardRefs = useRef([]);
  const panelRefs = useRef([]);
  const bottomRefs = useRef([]);
  const played = useRef(false);

  // ── Live data ───────────────────────────────────────────────────────
  // The section is meant to read as a running dashboard, so the traffic
  // metrics tick and the activity feed rotates rather than sitting static.
  // Everything is gated on inView so nothing burns cycles off-screen, and
  // on reduced-motion so it stays still for anyone who asked for that.
  const [live, setLive] = useState({ visitors: 85458, pageViews: 581256, bounce: 26.0, sessionSec: 134 });
  const [feed, setFeed] = useState(() => ACTIVITY_POOL.slice(0, 3).map((a, i) => ({ ...a, mins: 2 + i * 5, key: `seed-${i}` })));
  const feedCursor = useRef(3);

  useEffect(() => {
    if (!inView || reduceMotion()) return undefined;
    const id = setInterval(() => {
      setLive((p) => ({
        visitors: p.visitors + Math.floor(Math.random() * 14) + 3,
        pageViews: p.pageViews + Math.floor(Math.random() * 46) + 11,
        bounce: Math.min(31, Math.max(22, +(p.bounce + (Math.random() - 0.5) * 0.4).toFixed(1))),
        sessionSec: Math.min(190, Math.max(96, p.sessionSec + Math.round((Math.random() - 0.5) * 6))),
      }));
    }, 2400);
    return () => clearInterval(id);
  }, [inView]);

  useEffect(() => {
    if (!inView || reduceMotion()) return undefined;
    const id = setInterval(() => {
      setFeed((prev) => {
        const next = ACTIVITY_POOL[feedCursor.current % ACTIVITY_POOL.length];
        feedCursor.current += 1;
        return [{ ...next, mins: 0, key: `f-${feedCursor.current}` }, ...prev.slice(0, 2)]
          .map((item, i) => (i === 0 ? item : { ...item, mins: item.mins + 3 }));
      });
    }, 5200);
    return () => clearInterval(id);
  }, [inView]);

  // One coordinated GSAP timeline — header, then the metric cards staggered,
  // then the analytics panels, then the bottom row — fired by
  // IntersectionObserver (see the note at the top of this file for why not
  // ScrollTrigger). fromTo() rather than from(): the end state is explicit
  // and nothing is pre-hidden at render time, so the worst case if this
  // effect never runs is that everything is simply already visible.
  useEffect(() => {
    if (!inView || played.current) return;
    played.current = true;
    if (reduceMotion()) return;

    const cards = cardRefs.current.filter(Boolean);
    const panels = panelRefs.current.filter(Boolean);
    const bottom = bottomRefs.current.filter(Boolean);

    const tl = gsap.timeline({ defaults: { ease: 'power3.out', duration: 0.7 } });
    tl.fromTo(headerRef.current, { opacity: 0, y: 22 }, { opacity: 1, y: 0 })
      .fromTo(cards, { opacity: 0, y: 26 }, { opacity: 1, y: 0, stagger: 0.08 }, '-=0.4')
      .fromTo(panels, { opacity: 0, y: 28 }, { opacity: 1, y: 0, stagger: 0.12 }, '-=0.3')
      .fromTo(bottom, { opacity: 0, y: 22 }, { opacity: 1, y: 0, stagger: 0.08 }, '-=0.25');

    return () => tl.kill();
  }, [inView]);

  return (
    <section
      ref={(el) => { sectionRef.current = el; sectionInViewRef.current = el; }}
      style={{ background: '#0D0E11', padding: isMobile ? '60px 16px 0' : '84px 20px 0', position: 'relative', overflow: 'hidden' }}>
      <div style={{ position: 'absolute', left: 0, right: 0, top: -2, pointerEvents: 'none' }}>
        {/* Plain fill, no glowing stroke along the curve — matches the
            Features→Capabilities and Capabilities→Stats transitions, which
            are both a flat fill with nothing traced on top of them. */}
        <svg viewBox="0 0 1200 300" preserveAspectRatio="none" style={{ display: 'block', width: '100%', height: isMobile ? 74 : 84 }}>
          <path d="M0,300 Q600,40 1200,300 L1200,0 L0,0 Z" fill="#fbfbfa" />
        </svg>
      </div>

      <div style={{ maxWidth: 1240, margin: '0 auto', paddingTop: isMobile ? 26 : 40 }}>
        <div ref={headerRef} style={{ textAlign: 'center', marginBottom: isMobile ? 28 : 38 }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, border: '1px solid rgba(255,255,255,0.12)', borderRadius: 999, padding: '6px 16px', marginBottom: 16 }}>
            <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--c-main)', flexShrink: 0 }} />
            <span style={{ fontSize: "calc(0.75rem / var(--landing-zoom, 1))", fontWeight: 600, color: 'rgba(255,255,255,0.5)' }}>AI Code &amp; UI Generation</span>
          </div>
          <h2 style={{ fontSize: isMobile ? 'clamp(28px,calc(6 * var(--zvw)),38px)' : 'clamp(34px,calc(3.6 * var(--zvw)),46px)', fontWeight: 800, letterSpacing: '-0.03em', color: '#fff', margin: '0 0 10px' }}>
            Grow without <span style={{ color: 'var(--c-main)' }}>limits</span>
          </h2>
          <p style={{ color: 'rgba(255,255,255,0.45)', fontSize: isMobile ? "calc(0.8125rem / var(--landing-zoom, 1))" : "calc(0.90625rem / var(--landing-zoom, 1))", margin: 0 }}>Build, deploy and run your app from one workspace.</p>
        </div>

        {/* Metric cards — icon in its own left column, the number and trend
            badge on one row beside it, then label, then description with the
            sparkline tucked to its right. */}
        {/* auto-fit + minmax rather than a hard repeat(4): this component
            only receives isMobile, so there is no tablet flag to branch on.
            A 212px floor yields 4-across on desktop (4x212 + 3x18 = 902,
            within the ~1200 available), drops to 2x2 as soon as four no
            longer fit, and to one column on phones — the brief's three
            breakpoints without threading another prop through page.js. */}
        <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(auto-fit, minmax(212px, 1fr))', gap: isMobile ? 12 : 18, marginBottom: isMobile ? 20 : 26 }}>
          {STATS.map((s, i) => (
            <div key={i} ref={(el) => { cardRefs.current[i] = el; }} className="stats-card" style={{ padding: isMobile ? '13px 12px' : '15px 14px', display: 'flex', gap: 11 }}>
              <IconTile id={STAT_CARDS[i].icon} size={isMobile ? 34 : 37} icon={isMobile ? 15 : 16} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: isMobile ? 21 : 24, fontWeight: 700, color: '#fff', lineHeight: 1 }}>
                    <Counter target={s.value} suffix={s.suffix} format={s.value > 100} />
                  </span>
                  <TrendBadge dir={STAT_CARDS[i].trendDir} pct={STAT_CARDS[i].trendPct} size="sm" />
                </div>
                <div style={{ color: 'rgba(255,255,255,0.46)', fontSize: "calc(0.75rem / var(--landing-zoom, 1))", fontWeight: 600, marginTop: 6 }}>{s.label}</div>
                <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 8, marginTop: 6 }}>
                  <div style={{ color: 'rgba(255,255,255,0.32)', fontSize: "calc(0.75rem / var(--landing-zoom, 1))", lineHeight: 1.4, flex: 1, minWidth: 0 }}>{STAT_DESCS[i]}</div>
                  <MiniSparkline />
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Analytics */}
        <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1.24fr 1fr', gap: 18, marginBottom: isMobile ? 18 : 22 }}>
          <div ref={(el) => { panelRefs.current[0] = el; }} className="stats-card" style={{ padding: isMobile ? 17 : 24 }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, marginBottom: 18 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <IconTile id="bars" size={40} icon={18} />
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                    <span style={{ color: '#fff', fontSize: "calc(0.9375rem / var(--landing-zoom, 1))", fontWeight: 700, letterSpacing: '-0.01em' }}>Website Performance</span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: "calc(0.75rem / var(--landing-zoom, 1))", fontWeight: 700, color: '#4ADE80', background: 'rgba(74,222,128,0.1)', border: '1px solid rgba(74,222,128,0.2)', borderRadius: 999, padding: '2px 6px' }}>
                      <span style={{ width: 4, height: 4, borderRadius: '50%', background: '#4ADE80', animation: 'pulseGlow 2s ease infinite' }} />
                      Live
                    </span>
                  </div>
                  <div style={{ color: 'rgba(255,255,255,0.38)', fontSize: "calc(0.75rem / var(--landing-zoom, 1))", marginTop: 2 }}>Visitors across all of your apps.</div>
                </div>
              </div>
              <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: "calc(0.75rem / var(--landing-zoom, 1))", color: 'rgba(255,255,255,0.55)', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 999, padding: '7px 12px', flexShrink: 0, whiteSpace: 'nowrap' }}>
                Last 30 days
                <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg>
              </span>
            </div>

            {/* Each metric is its own bordered chip with an icon tile, as in
                the reference — not a bare label/value pair. */}
            <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr 1fr' : 'repeat(4, minmax(0,1fr))', gap: 10, marginBottom: 20 }}>
              {METRICS.map((m) => {
                // Values come from live state once the section is on screen,
                // so these read as a running feed rather than fixed numbers.
                const liveVal = m.key === 'visitors' ? live.visitors.toLocaleString('en-US')
                  : m.key === 'pageViews' ? live.pageViews.toLocaleString('en-US')
                    : m.key === 'bounce' ? `${live.bounce.toFixed(1)}%`
                      : `${Math.floor(live.sessionSec / 60)}m ${String(live.sessionSec % 60).padStart(2, '0')}s`;
                return (
                  <div key={m.label} style={{ display: 'flex', alignItems: 'center', gap: 9, padding: '9px 10px', background: 'rgba(255,255,255,0.025)', border: '1px solid rgba(255,255,255,0.07)', borderRadius: 11 }}>
                    <div style={{ width: 28, height: 28, borderRadius: 8, background: 'rgba(255,255,255,0.05)', color: 'rgba(255,255,255,0.75)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      <Icon id={m.icon} size={13} />
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: "calc(0.75rem / var(--landing-zoom, 1))", color: 'rgba(255,255,255,0.42)', marginBottom: 2, whiteSpace: 'nowrap' }}>{m.label}</div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span style={{ fontSize: "calc(0.9375rem / var(--landing-zoom, 1))", fontWeight: 700, color: '#fff', lineHeight: 1, fontVariantNumeric: 'tabular-nums' }}>{liveVal}</span>
                        <TrendBadge dir={m.trendDir} pct={m.trendPct} size="sm" />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <PerformanceChart isMobile={isMobile} />
          </div>

          <div ref={(el) => { panelRefs.current[1] = el; }} className="stats-card" style={{ padding: isMobile ? 17 : 24 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 18, gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 11, minWidth: 0 }}>
                <GoogleG size={isMobile ? 24 : 28} />
                <div style={{ minWidth: 0 }}>
                  <div style={{ color: '#fff', fontSize: "calc(0.9375rem / var(--landing-zoom, 1))", fontWeight: 700, letterSpacing: '-0.01em' }}>Google Lighthouse</div>
                  <div style={{ color: 'rgba(255,255,255,0.38)', fontSize: "calc(0.75rem / var(--landing-zoom, 1))", marginTop: 2 }}>Lighthouse scores for your live app.</div>
                </div>
              </div>
              <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: "calc(0.75rem / var(--landing-zoom, 1))", color: 'rgba(255,255,255,0.75)', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 999, padding: '7px 12px', flexShrink: 0, whiteSpace: 'nowrap', fontWeight: 600 }}>
                View Report
                <Icon id="arrow" size={11} />
              </span>
            </div>

            {/* Four rings, each with its own description underneath. */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: isMobile ? 6 : 10, marginBottom: 18 }}>
              {LIGHTHOUSE_SCORES.map((l, i) => (
                <div key={l.label} style={{ textAlign: 'center' }}>
                  <AnimatedCircle score={l.score} label={l.label} color={l.color} delay={i * 0.15} valueSize={15} labelSize={10} />
                  {!isMobile && <div style={{ fontSize: "calc(0.75rem / var(--landing-zoom, 1))", color: 'rgba(255,255,255,0.33)', lineHeight: 1.35, marginTop: 5 }}>{l.desc}</div>}
                </div>
              ))}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 9 }}>
              {FEATURE_ROWS.map((f) => (
                <div key={f.title} style={{ display: 'flex', alignItems: 'center', gap: 9, padding: '9px 10px', background: 'rgba(255,255,255,0.025)', border: '1px solid rgba(255,255,255,0.07)', borderRadius: 11 }}>
                  <div className="stats-card-accent" style={{ width: 27, height: 27, borderRadius: 8, background: 'rgba(var(--c-main-rgb),0.13)', border: '1px solid rgba(var(--c-main-rgb), 0.2)', color: 'var(--c-main)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                    <Icon id={f.icon} size={12} />
                  </div>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: "calc(0.75rem / var(--landing-zoom, 1))", fontWeight: 700, color: '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{f.title}</div>
                    <div style={{ fontSize: "calc(0.75rem / var(--landing-zoom, 1))", color: 'rgba(255,255,255,0.36)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{f.desc}</div>
                  </div>
                  <span style={{ color: 'rgba(255,255,255,0.3)', flexShrink: 0 }}><Icon id="chevron" size={11} /></span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Bottom row — all three panels on one line at 30/47/23.
            Sizes here are budgeted against the real 1200px of content this
            container gives (1240 maxWidth less 20px padding a side), not the
            mockup's width: at 30/47/23 an activity item gets 174px, 106px of
            it for text, so the labels wrap to two lines rather than being
            ellipsised. Same for the CTA subtitle, which needs 173px against a
            148px budget. */}
        <div className="stats-bottom-grid" style={{ marginBottom: isMobile ? 36 : 46 }}>
          {/* Popular Stack */}
          <div
            ref={(el) => { bottomRefs.current[0] = el; }} className="stats-panel"
            onMouseEnter={() => hoverPanel(bottomRefs.current[0], true)}
            onMouseLeave={() => hoverPanel(bottomRefs.current[0], false)}
            style={{ padding: isMobile ? '14px 14px' : '14px', display: 'flex', flexDirection: 'column', gap: 16 }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
              <span className="stats-head-tile" data-hov="icon" style={{ width: 34, height: 34, borderRadius: 11 }}>
                <Icon id="layers" size={18} />
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: "calc(0.8125rem / var(--landing-zoom, 1))", fontWeight: 700, color: '#fff', letterSpacing: '-0.015em' }}>Popular Stack</div>
                <div style={{ fontSize: "calc(0.75rem / var(--landing-zoom, 1))", color: 'rgba(255,255,255,0.45)', marginTop: 2 }}>People building with AakaarIO.</div>
              </div>
              {/* "Best tools" rather than the mockup's "Built with best
                  tools": the longer label makes the pill 148px, which leaves
                  124px for the heading block — and the subtitle alone needs
                  157px. */}
              <button type="button" className="stats-pill stats-pill--sm" style={{ flexShrink: 0 }}>
                Best tools
                <span data-hov="arrow" style={{ display: 'flex' }}><Icon id="chevron" size={11} /></span>
              </button>
            </div>

            <div style={{ display: 'flex', gap: 7, flexWrap: 'nowrap', alignItems: 'center', marginTop: 'auto' }}>
              {STACK_LOGOS.map((l) => (
                <div
                  key={l.name} title={l.name} data-hov="icon"
                  style={{
                    width: 36, height: 36, borderRadius: 10, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                    background: 'rgba(255,255,255,0.04)', border: '1px solid #24272B',
                    ...(l.tint || {}),
                  }}
                >
                  {l.node}
                </div>
              ))}
            </div>
          </div>

          {/* Recent Activity */}
          <div
            ref={(el) => { bottomRefs.current[1] = el; }} className="stats-panel"
            onMouseEnter={() => hoverPanel(bottomRefs.current[1], true)}
            onMouseLeave={() => hoverPanel(bottomRefs.current[1], false)}
            style={{ padding: isMobile ? '14px 14px' : '14px', display: 'flex', flexDirection: 'column', gap: 16 }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
              <span className="stats-head-tile" data-hov="icon" style={{ width: 34, height: 34, borderRadius: 11 }}>
                <Icon id="pulse" size={18} />
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: "calc(0.8125rem / var(--landing-zoom, 1))", fontWeight: 700, color: '#fff', letterSpacing: '-0.015em' }}>Recent Activity</div>
                <div style={{ fontSize: "calc(0.75rem / var(--landing-zoom, 1))", color: 'rgba(255,255,255,0.45)', marginTop: 2 }}>Live updates from your workspace.</div>
              </div>
              <button type="button" className="stats-pill stats-pill--sm" style={{ flexShrink: 0 }}>
                View all activity
                <span data-hov="arrow" style={{ display: 'flex' }}><Icon id="chevron" size={11} /></span>
              </button>
            </div>

            <div className="stats-act-row">
              {feed.map((a, i) => {
                const tone = TONES[a.tone] || TONES.green;
                return (
                  <div key={a.key} className="stats-act-item">
                    <span
                      data-hov="dot"
                      className={`stats-act-badge stats-act-badge--${a.tone}`}
                      style={{ width: 30, height: 30 }}
                    >
                      <Icon id={a.badge} size={15} fill={a.badge !== 'check'} sw={2.9} />
                    </span>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: "calc(0.75rem / var(--landing-zoom, 1))", fontWeight: 600, color: '#fff', letterSpacing: '-0.005em', lineHeight: 1.25 }}>{a.text}</div>
                      <div style={{ fontSize: "calc(0.75rem / var(--landing-zoom, 1))", color: 'rgba(255,255,255,0.42)', marginTop: 2 }}>{relTime(a.mins)}</div>
                    </div>
                    {/* The newest event's trailing check picks up its state
                        colour; the older ones stay muted, as in the
                        reference. */}
                    <span style={{ flexShrink: 0, display: 'flex', color: i === 0 ? tone.fg : 'rgba(255,255,255,0.26)' }}>
                      <Icon id="checkCircle" size={14} />
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* CTA */}
          <button
            ref={(el) => { bottomRefs.current[2] = el; }}
            type="button" onClick={() => setModalOpen(true)} data-gradient="true"
            onMouseEnter={() => hoverPanel(bottomRefs.current[2], true)}
            onMouseLeave={() => hoverPanel(bottomRefs.current[2], false)}
            className="stats-join-cta"
            style={{
              display: 'flex', alignItems: 'center', gap: 10, textAlign: 'left', padding: isMobile ? '14px' : '14px',
              borderRadius: 14, color: '#fff', cursor: 'pointer', border: '1px solid rgba(255,255,255,0.16)',
            }}
          >
            <span data-hov="icon" style={{ width: 40, height: 40, borderRadius: 12, background: 'rgba(255,255,255,0.2)', border: '1px solid rgba(255,255,255,0.24)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <Icon id="sparkle" size={19} fill />
            </span>
            <span style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: "calc(0.8125rem / var(--landing-zoom, 1))", fontWeight: 700, letterSpacing: '-0.015em' }}>Join 100+ beta users</div>
              <div style={{ fontSize: "calc(0.75rem / var(--landing-zoom, 1))", opacity: 0.9, marginTop: 2, lineHeight: 1.3 }}>Start a new project from a prompt.</div>
            </span>
            {/* Dark disc with a glowing rim, as in the reference — not another
                translucent white circle. */}
            <span className="stats-join-arrow" data-hov="arrow">
              <Icon id="arrow" size={16} sw={2.4} />
            </span>
          </button>
        </div>

        <Reveal delay={0.1}>
          <div style={{ textAlign: 'center', marginTop: isMobile ? 20 : 30 }}>
            <p style={{ color: 'var(--c-main)', fontSize: "1rem", fontWeight: 400, letterSpacing: '0em', marginBottom: 20 }}>AI Code & UI Generation</p>
            <SplitReveal text="Prompt it. See it built." highlight={['built']} style={{ fontSize: isMobile ? 'clamp(28px,calc(6 * var(--zvw)),42px)' : 'clamp(36px,calc(4.5 * var(--zvw)),60px)', fontWeight: 400, color: '#fff', justifyContent: 'center' }} delay={0.05} />
          </div>
          <AICanvasSimulator onOpenModal={() => setModalOpen(true)} />
        </Reveal>
      </div>
    </section>
  );
};

export default Stats;
