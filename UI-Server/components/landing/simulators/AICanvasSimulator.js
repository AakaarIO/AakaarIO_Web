'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useViewport } from '@/hooks/useViewport';

/**
 * Aakaario IDE canvas.
 *
 * Two things in here are deliberate rather than incidental:
 *
 * 1. Code is monospace. The previous version used 'Syne' — a display
 *    sans — for the code, so nothing lined up vertically and the syntax
 *    highlighting read as prose.
 *
 * 2. The line number and its code live in the SAME flex row, with an
 *    explicit pixel height. Before, the gutter was a separate column whose
 *    rows were `1.6em` at 11px (17.6px) while the code rows were `1.6`
 *    line-height at 12px (19.2px). Those drift apart by 1.6px per line, so
 *    by line 12 the numbers were a full row out — which is the misnumbering
 *    in the bug report. Sharing a row makes the drift structurally
 *    impossible.
 */

const UI = "'Plus Jakarta Sans', 'Inter', -apple-system, sans-serif";
const MONO = "'JetBrains Mono', 'SF Mono', 'Fira Code', Consolas, 'Liberation Mono', monospace";

// VS Code Dark+ palette, so the highlighting reads as a real editor.
const C = {
  str: '#ce9178',
  kw: '#c586c0',
  fn: '#dcdcaa',
  type: '#4ec9b0',
  var: '#9cdcfe',
  num: '#b5cea8',
  txt: '#d4d4d4',
  punct: '#d4d4d4',
};

// ─── File tree ────────────────────────────────────────────────────────────
// `kind` drives the icon, matching the reference: React marks for .tsx, a
// green doc for .env.local, npm for package.json, TS for tsconfig.json.
const FILE_TREE = [
  { name: 'Aakaario', level: 0, kind: 'folder', open: true },
  { name: 'app', level: 1, kind: 'folder', open: true },
  { name: 'page.tsx', level: 2, kind: 'react', active: true },
  { name: 'layout.tsx', level: 2, kind: 'react' },
  { name: 'components', level: 1, kind: 'folder', open: true },
  { name: 'Hero.tsx', level: 2, kind: 'react' },
  { name: 'Pricing.tsx', level: 2, kind: 'react' },
  { name: 'SignupForm.tsx', level: 2, kind: 'react' },
  { name: 'lib', level: 1, kind: 'folder' },
  { name: 'types', level: 1, kind: 'folder' },
  { name: 'public', level: 1, kind: 'folder' },
  { name: '.env.local', level: 1, kind: 'env' },
  { name: 'package.json', level: 1, kind: 'npm' },
  { name: 'tsconfig.json', level: 1, kind: 'ts' },
];

// ─── Code sets ────────────────────────────────────────────────────────────
// One line per array entry, `null` for a blank line. Each line is a list of
// { t, c } runs so the typing animation can reveal it character by character
// without losing the highlighting.
const CODE_SETS = [
  {
    file: 'CRMPipeline.tsx',
    project: 'CRM Platform',
    lang: 'TypeScript',
    lines: [
      [{ t: '"use client"', c: C.type }, { t: ';', c: C.punct }],
      null,
      [{ t: 'import', c: C.kw }, { t: ' { useState } ', c: C.txt }, { t: 'from', c: C.kw }, { t: ' ', c: C.txt }, { t: '"react"', c: C.str }, { t: ';', c: C.punct }],
      null,
      [{ t: 'type', c: C.kw }, { t: ' Lead = {', c: C.txt }],
      [{ t: '  id', c: C.var }, { t: ': ', c: C.punct }, { t: 'string', c: C.type }, { t: ';', c: C.punct }],
      [{ t: '  name', c: C.var }, { t: ': ', c: C.punct }, { t: 'string', c: C.type }, { t: ';', c: C.punct }],
      [{ t: '  stage', c: C.var }, { t: ': ', c: C.punct }, { t: '"new"', c: C.str }, { t: ' | ', c: C.punct }, { t: '"qualified"', c: C.str }, { t: ' | ', c: C.punct }, { t: '"won"', c: C.str }, { t: ';', c: C.punct }],
      [{ t: '};', c: C.punct }],
      null,
      [{ t: 'export default function', c: C.kw }, { t: ' ', c: C.txt }, { t: 'CRMPipeline', c: C.fn }, { t: '() {', c: C.punct }],
      [{ t: '  const', c: C.kw }, { t: ' [', c: C.punct }, { t: 'leads', c: C.var }, { t: '] = ', c: C.punct }, { t: 'useState', c: C.fn }, { t: '<Lead[]>(', c: C.punct }, { t: '[]', c: C.num }, { t: ');', c: C.punct }],
      null,
      [{ t: '  const', c: C.kw }, { t: ' pipeline = leads.', c: C.txt }, { t: 'filter', c: C.fn }, { t: '(', c: C.punct }, { t: 'l', c: C.var }, { t: ' => l.stage !== ', c: C.txt }, { t: '"new"', c: C.str }, { t: ');', c: C.punct }],
      null,
      [{ t: '  return', c: C.kw }, { t: ' <', c: C.punct }, { t: 'Pipeline', c: C.type }, { t: ' data={pipeline} />;', c: C.txt }],
      [{ t: '}', c: C.punct }],
    ],
  },
  {
    file: 'Inventory.tsx',
    project: 'Inventory Suite',
    lang: 'TypeScript',
    lines: [
      [{ t: '"use client"', c: C.type }, { t: ';', c: C.punct }],
      null,
      [{ t: 'import', c: C.kw }, { t: ' { useState } ', c: C.txt }, { t: 'from', c: C.kw }, { t: ' ', c: C.txt }, { t: '"react"', c: C.str }, { t: ';', c: C.punct }],
      [{ t: 'import', c: C.kw }, { t: ' { razorpay } ', c: C.txt }, { t: 'from', c: C.kw }, { t: ' ', c: C.txt }, { t: '"@/lib/pay"', c: C.str }, { t: ';', c: C.punct }],
      null,
      [{ t: 'interface', c: C.kw }, { t: ' Product {', c: C.txt }],
      [{ t: '  sku', c: C.var }, { t: ': ', c: C.punct }, { t: 'string', c: C.type }, { t: ';', c: C.punct }],
      [{ t: '  qty', c: C.var }, { t: ': ', c: C.punct }, { t: 'number', c: C.type }, { t: ';', c: C.punct }],
      [{ t: '  price', c: C.var }, { t: ': ', c: C.punct }, { t: 'number', c: C.type }, { t: ';', c: C.punct }],
      [{ t: '}', c: C.punct }],
      null,
      [{ t: 'export default function', c: C.kw }, { t: ' ', c: C.txt }, { t: 'Inventory', c: C.fn }, { t: '() {', c: C.punct }],
      [{ t: '  const', c: C.kw }, { t: ' [', c: C.punct }, { t: 'items', c: C.var }, { t: '] = ', c: C.punct }, { t: 'useState', c: C.fn }, { t: '<Product[]>(', c: C.punct }, { t: '[]', c: C.num }, { t: ');', c: C.punct }],
      null,
      [{ t: '  const', c: C.kw }, { t: ' lowStock = items.', c: C.txt }, { t: 'filter', c: C.fn }, { t: '(', c: C.punct }, { t: 'i', c: C.var }, { t: ' => i.qty < ', c: C.txt }, { t: '10', c: C.num }, { t: ');', c: C.punct }],
      null,
      [{ t: '  return', c: C.kw }, { t: ' <', c: C.punct }, { t: 'StockTable', c: C.type }, { t: ' rows={lowStock} />;', c: C.txt }],
      [{ t: '}', c: C.punct }],
    ],
  },
  {
    file: 'BookingPortal.tsx',
    project: 'Clinic Booking',
    lang: 'TypeScript',
    lines: [
      [{ t: '"use client"', c: C.type }, { t: ';', c: C.punct }],
      null,
      [{ t: 'import', c: C.kw }, { t: ' { useState } ', c: C.txt }, { t: 'from', c: C.kw }, { t: ' ', c: C.txt }, { t: '"react"', c: C.str }, { t: ';', c: C.punct }],
      null,
      [{ t: 'interface', c: C.kw }, { t: ' Slot {', c: C.txt }],
      [{ t: '  time', c: C.var }, { t: ': ', c: C.punct }, { t: 'string', c: C.type }, { t: ';', c: C.punct }],
      [{ t: '  booked', c: C.var }, { t: ': ', c: C.punct }, { t: 'boolean', c: C.type }, { t: ';', c: C.punct }],
      [{ t: '}', c: C.punct }],
      null,
      [{ t: 'export default function', c: C.kw }, { t: ' ', c: C.txt }, { t: 'BookingPortal', c: C.fn }, { t: '() {', c: C.punct }],
      [{ t: '  const', c: C.kw }, { t: ' [', c: C.punct }, { t: 'slots', c: C.var }, { t: '] = ', c: C.punct }, { t: 'useState', c: C.fn }, { t: '<Slot[]>(', c: C.punct }, { t: '[]', c: C.num }, { t: ');', c: C.punct }],
      [{ t: '  const', c: C.kw }, { t: ' [', c: C.punct }, { t: 'pick', c: C.var }, { t: ', ', c: C.punct }, { t: 'setPick', c: C.var }, { t: '] = ', c: C.punct }, { t: 'useState', c: C.fn }, { t: '<Slot | null>(', c: C.punct }, { t: 'null', c: C.num }, { t: ');', c: C.punct }],
      null,
      [{ t: '  const', c: C.kw }, { t: ' confirm = ', c: C.txt }, { t: 'async', c: C.kw }, { t: ' () => {', c: C.punct }],
      [{ t: '    await', c: C.kw }, { t: ' ', c: C.txt }, { t: 'book', c: C.fn }, { t: '({ slot: pick });', c: C.txt }],
      [{ t: '  };', c: C.punct }],
      null,
      [{ t: '  return', c: C.kw }, { t: ' <', c: C.punct }, { t: 'Calendar', c: C.type }, { t: ' slots={slots} />;', c: C.txt }],
      [{ t: '}', c: C.punct }],
    ],
  },
  {
    file: 'Dashboard.tsx',
    project: 'SaaS Analytics',
    lang: 'TypeScript',
    lines: [
      [{ t: '"use client"', c: C.type }, { t: ';', c: C.punct }],
      null,
      [{ t: 'import', c: C.kw }, { t: ' { useMetrics } ', c: C.txt }, { t: 'from', c: C.kw }, { t: ' ', c: C.txt }, { t: '"@/lib/hooks"', c: C.str }, { t: ';', c: C.punct }],
      null,
      [{ t: 'type', c: C.kw }, { t: ' Metric = {', c: C.txt }],
      [{ t: '  key', c: C.var }, { t: ': ', c: C.punct }, { t: 'string', c: C.type }, { t: ';', c: C.punct }],
      [{ t: '  value', c: C.var }, { t: ': ', c: C.punct }, { t: 'number', c: C.type }, { t: ';', c: C.punct }],
      [{ t: '  delta', c: C.var }, { t: ': ', c: C.punct }, { t: 'number', c: C.type }, { t: ';', c: C.punct }],
      [{ t: '};', c: C.punct }],
      null,
      [{ t: 'export default function', c: C.kw }, { t: ' ', c: C.txt }, { t: 'Dashboard', c: C.fn }, { t: '() {', c: C.punct }],
      [{ t: '  const', c: C.kw }, { t: ' { data } = ', c: C.txt }, { t: 'useMetrics', c: C.fn }, { t: '<Metric[]>();', c: C.punct }],
      null,
      [{ t: '  const', c: C.kw }, { t: ' rising = data.', c: C.txt }, { t: 'filter', c: C.fn }, { t: '(', c: C.punct }, { t: 'm', c: C.var }, { t: ' => m.delta > ', c: C.txt }, { t: '0', c: C.num }, { t: ');', c: C.punct }],
      null,
      [{ t: '  return', c: C.kw }, { t: ' <', c: C.punct }, { t: 'MetricGrid', c: C.type }, { t: ' items={rising} />;', c: C.txt }],
      [{ t: '}', c: C.punct }],
    ],
  },
];

const SUGGESTIONS = [
  'Build a CRM for my 20-person sales team',
  'Create an inventory system with Razorpay payments',
  'Build a booking portal for my clinic',
  'Generate a dashboard for my SaaS app',
];

// Flattens a code set's { t, c } runs into a plain-text string — used to
// seed the textarea when a visitor switches the canvas into edit mode, and
// to feed the simulated "Run" log the name of what it's compiling.
const plainText = (lines) => lines.map((l) => (l === null ? '' : l.map((s) => s.t).join(''))).join('\n');

// Simulated `npm run dev` output. Timed relative to when Run is pressed —
// this is a marketing demo, not a real sandboxed execution, so it plays out
// a believable build log rather than actually compiling anything.
const runScript = (fileName) => [
  { at: 0, text: '$ npm run dev' },
  { at: 320, text: '▲ Next.js 16.3.5 (Turbopack)' },
  { at: 560, text: '- Local:   http://localhost:3000' },
  { at: 900, text: `✓ Compiling ${fileName} ...` },
  { at: 1550, text: `✓ Compiled ${fileName} in 612ms` },
  { at: 1900, text: '✓ Ready in 1.4s' },
];

// ─── Icons ────────────────────────────────────────────────────────────────
const Svg = ({ size = 14, w, h, children, fill = 'none', stroke = 'currentColor', sw = 1.7, vb = '0 0 24 24' }) => (
  <svg width={w || size} height={h || size} viewBox={vb} fill={fill} stroke={stroke} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, display: 'block' }}>
    {children}
  </svg>
);

const IconSearch = (p) => <Svg {...p}><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.9-3.9" /></Svg>;
const IconChevDown = (p) => <Svg {...p}><path d="M6 9l6 6 6-6" /></Svg>;
const IconChevRight = (p) => <Svg {...p}><path d="M9 6l6 6-6 6" /></Svg>;
const IconPlay = (p) => <Svg {...p} fill="currentColor" stroke="none"><path d="M8 5.2v13.6L19 12 8 5.2z" /></Svg>;
const IconCloud = (p) => <Svg {...p}><path d="M17.5 19a4.5 4.5 0 00.5-8.97A6.5 6.5 0 005.2 11.2A3.9 3.9 0 006 19h11.5z" /></Svg>;
const IconBranch = (p) => <Svg {...p}><circle cx="6.5" cy="5.5" r="2.3" /><circle cx="6.5" cy="18.5" r="2.3" /><circle cx="17.5" cy="9" r="2.3" /><path d="M6.5 7.8v8.4M8.8 6.4c4.6.4 6.4 1.4 6.4 4.9 0 3.4-3.2 4.4-6.4 4.6" /></Svg>;
const IconLayers = (p) => <Svg {...p}><path d="M12 2.8l8.4 4.5-8.4 4.5L3.6 7.3 12 2.8zM3.6 12l8.4 4.5 8.4-4.5M3.6 16.5L12 21l8.4-4.5" /></Svg>;
const IconPlus = (p) => <Svg {...p}><path d="M12 5.5v13M5.5 12h13" /></Svg>;
const IconClose = (p) => <Svg {...p}><path d="M6 6l12 12M18 6L6 18" /></Svg>;
const IconSplit = (p) => <Svg {...p}><rect x="3.2" y="4.2" width="17.6" height="15.6" rx="2.2" /><path d="M12 4.2v15.6" /></Svg>;
const IconSun = (p) => <Svg {...p}><circle cx="12" cy="12" r="4.2" /><path d="M12 2.6v2.2M12 19.2v2.2M2.6 12h2.2M19.2 12h2.2M5.4 5.4l1.6 1.6M17 17l1.6 1.6M18.6 5.4L17 7M7 17l-1.6 1.6" /></Svg>;
const IconDots = (p) => <Svg {...p} fill="currentColor" stroke="none"><circle cx="5.5" cy="12" r="1.7" /><circle cx="12" cy="12" r="1.7" /><circle cx="18.5" cy="12" r="1.7" /></Svg>;
const IconGear = (p) => <Svg {...p}><circle cx="12" cy="12" r="3.1" /><path d="M19.3 14.9a1.6 1.6 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.6 1.6 0 00-1.8-.3 1.6 1.6 0 00-1 1.5V21a2 2 0 01-4 0v-.1a1.6 1.6 0 00-1-1.5 1.6 1.6 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.6 1.6 0 00.3-1.8 1.6 1.6 0 00-1.5-1H3a2 2 0 010-4h.1a1.6 1.6 0 001.5-1 1.6 1.6 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.6 1.6 0 001.8.3 1.6 1.6 0 001-1.5V3a2 2 0 014 0v.1a1.6 1.6 0 001 1.5 1.6 1.6 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.6 1.6 0 00-.3 1.8 1.6 1.6 0 001.5 1H21a2 2 0 010 4h-.1a1.6 1.6 0 00-1.5 1z" /></Svg>;
const IconTerminal = (p) => <Svg {...p}><path d="M5 7l4 5-4 5M12 17h7" /></Svg>;
const IconClip = (p) => <Svg {...p}><path d="M21 11.5l-8.4 8.4a5 5 0 01-7.1-7.1l8.6-8.6a3.4 3.4 0 014.8 4.8l-8.6 8.6a1.8 1.8 0 01-2.5-2.5l7.8-7.8" /></Svg>;
const IconBolt = (p) => <Svg {...p} fill="currentColor" stroke="none"><path d="M13 2.2L4.4 13.6h5.3L8.6 21.8 17.6 10h-5.3l.7-7.8z" /></Svg>;
const IconArrow = (p) => <Svg {...p}><path d="M5 12h13M12.5 6l6 6-6 6" /></Svg>;
const IconRocket = (p) => <Svg {...p}><path d="M5.2 15.1c-1.3 1.3-1.6 4-1.6 5.3 1.3 0 4-.3 5.3-1.6" /><path d="M14.8 4.6C17 2.4 20.4 2.5 21.5 2.5c0 1.1.1 4.5-2.1 6.7l-5.4 5.4-2.6 2.6-4.6-4.6 2.6-2.6 5.4-5.4z" /><circle cx="16.4" cy="7.6" r="1.4" /></Svg>;
const IconPencil = (p) => <Svg {...p}><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4L16.5 3.5z" /></Svg>;
const IconFolder = ({ size = 14 }) => (
  <Svg size={size} fill="none" stroke="none">
    <path d="M2.4 6.2c0-1.1.9-2 2-2h4.1l2 2h9.1c1.1 0 2 .9 2 2v9.6c0 1.1-.9 2-2 2H4.4c-1.1 0-2-.9-2-2V6.2z" fill="#E8833A" />
    <path d="M2.4 8.6h19.2v9.2c0 1.1-.9 2-2 2H4.4c-1.1 0-2-.9-2-2V8.6z" style={{ fill: "var(--c-soft)" }} />
  </Svg>
);
// React's atom mark — the reference uses it for every .tsx file.
const IconReact = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="#61DAFB" strokeWidth="1.1" style={{ flexShrink: 0, display: 'block' }}>
    <circle cx="12" cy="12" r="2.1" fill="#61DAFB" stroke="none" />
    <ellipse cx="12" cy="12" rx="10" ry="3.9" />
    <ellipse cx="12" cy="12" rx="10" ry="3.9" transform="rotate(60 12 12)" />
    <ellipse cx="12" cy="12" rx="10" ry="3.9" transform="rotate(120 12 12)" />
  </svg>
);
const IconEnv = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ flexShrink: 0, display: 'block' }}>
    <path d="M5.5 2.8h8L19 8.3v12.9H5.5V2.8z" fill="#3FB950" fillOpacity="0.22" stroke="#3FB950" strokeWidth="1.3" />
    <path d="M13.5 2.8v5.5H19" stroke="#3FB950" strokeWidth="1.3" />
  </svg>
);
const IconNpm = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" style={{ flexShrink: 0, display: 'block' }}>
    <rect x="2" y="7" width="20" height="10" rx="1.6" fill="#CB3837" />
    <path d="M5 9.4h4.2v5.2H8V10.6H6.3v4H5V9.4zM10.4 9.4h4.2v5.2h-1.2v-4h-.8v4h-2.2V9.4zM15.8 9.4H20v3.9h-1.3V10.6h-1.6v4h-1.3V9.4z" fill="#fff" />
  </svg>
);
const IconTs = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" style={{ flexShrink: 0, display: 'block' }}>
    <rect x="2.5" y="2.5" width="19" height="19" rx="2.4" fill="#3178C6" />
    <text x="12" y="16.4" textAnchor="middle" fontSize="10" fontWeight="700" fill="#fff" fontFamily="system-ui, sans-serif">TS</text>
  </svg>
);

const FILE_ICON = { react: IconReact, env: IconEnv, npm: IconNpm, ts: IconTs };

// ─── Small shared chrome pieces ───────────────────────────────────────────
function TopButton({ children, icon, onClick, primary }) {
  const [hov, setHov] = useState(false);
  return (
    <button
      type="button" onClick={onClick}
      onMouseEnter={() => setHov(true)} onMouseLeave={() => setHov(false)}
      style={{
        display: 'flex', alignItems: 'center', gap: 5, padding: '0 10px', height: 27,
        borderRadius: 8, cursor: 'pointer', fontFamily: UI, fontSize: "calc(0.75rem / var(--landing-zoom, 1))", fontWeight: 600,
        color: primary ? '#fff' : (hov ? '#fff' : 'rgba(255,255,255,0.86)'),
        background: primary ? 'var(--c-main)' : (hov ? '#22252A' : '#191B1F'),
        border: `1px solid ${primary ? 'rgba(255,255,255,0.18)' : (hov ? '#3A3F46' : '#2A2E33')}`,
        transition: 'background 0.2s ease, border-color 0.2s ease, color 0.2s ease',
        whiteSpace: 'nowrap', flexShrink: 0,
      }}
    >
      {icon}
      {children}
    </button>
  );
}

function GhostIcon({ children, size = 28, onClick, label, active = false }) {
  const [hov, setHov] = useState(false);
  return (
    <button
      type="button" onClick={onClick} aria-label={label} aria-pressed={active}
      onMouseEnter={() => setHov(true)} onMouseLeave={() => setHov(false)}
      style={{
        width: size, height: size, borderRadius: 8, flexShrink: 0, cursor: 'pointer',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: active ? 'rgba(var(--c-main-rgb), 0.16)' : hov ? 'rgba(255,255,255,0.07)' : 'transparent',
        border: `1px solid ${active ? 'rgba(var(--c-main-rgb), 0.4)' : 'transparent'}`,
        color: active ? 'var(--c-soft)' : hov ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.5)',
        transition: 'background 0.2s ease, color 0.2s ease, border-color 0.2s ease',
      }}
    >
      {children}
    </button>
  );
}

const AICanvasSimulator = ({ onOpenModal }) => {
  const { w } = useViewport();
  // w is 0 until the first client effect runs. Treating 0 as "narrow" made
  // the sidebar and search flash out on the first paint, so 0 reads as
  // desktop instead.
  const isNarrow = w > 0 && w < 760;
  const isMid = w > 0 && w < 1080;

  const [active, setActive] = useState(0);
  const [runKey, setRunKey] = useState(0);
  const [codeLine, setCodeLine] = useState(-1);
  const [codeChar, setCodeChar] = useState(0);
  const [caretOn, setCaretOn] = useState(true);
  const [paused, setPaused] = useState(false);

  // Edit mode: the visitor can take over the canvas and type real code.
  // `draft` is a plain string (not the { t, c } run structure the demo
  // content uses) — re-tokenizing arbitrary user input for syntax colour
  // is out of scope for a marketing demo, so edited text renders in the
  // editor's default foreground colour instead.
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [running, setRunning] = useState(false);
  const [showConsole, setShowConsole] = useState(false);
  const [runLines, setRunLines] = useState([]);

  const timers = useRef([]);
  const runTimers = useRef([]);
  const activeRef = useRef(0);
  const pausedRef = useRef(false);
  const editingRef = useRef(false);
  const gutterRef = useRef(null);

  useEffect(() => { activeRef.current = active; }, [active]);
  useEffect(() => { pausedRef.current = paused; }, [paused]);
  useEffect(() => { editingRef.current = isEditing; }, [isEditing]);
  useEffect(() => () => runTimers.current.forEach(clearTimeout), []);

  const clearTimers = useCallback(() => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  }, []);

  // Caret blink.
  useEffect(() => {
    const id = setInterval(() => setCaretOn((v) => !v), 530);
    return () => clearInterval(id);
  }, []);

  // Type the active set out, then advance to the next prompt. The chip
  // highlight, the tab name, the prompt text and the code all read off
  // `active`, so they can never disagree — the previous version rotated the
  // input placeholder on its own timer, which is why the highlighted chip
  // and the prompt text showed different things.
  const advance = useCallback(() => {
    setActive((i) => (i + 1) % CODE_SETS.length);
    setRunKey((k) => k + 1);
  }, []);

  useEffect(() => {
    const lines = CODE_SETS[activeRef.current].lines;
    clearTimers();
    setCodeLine(-1);
    setCodeChar(0);

    const push = (fn, ms) => { timers.current.push(setTimeout(fn, ms)); };

    let t = runKey === 0 ? 700 : 260;
    for (let li = 0; li < lines.length; li++) {
      const line = lines[li];
      const at = t;
      push(() => { setCodeLine(li); setCodeChar(0); }, at);
      if (line === null) { t += 55; continue; }
      const len = line.reduce((n, s) => n + s.t.length, 0);
      for (let ch = 1; ch <= len; ch++) {
        t += 12;
        const c = ch;
        push(() => setCodeChar(c), t);
      }
      t += 60;
    }

    // Hold on the finished file, then move on — unless the viewer is
    // interacting with the canvas, or has taken it over to edit.
    push(() => { if (!pausedRef.current && !editingRef.current) advance(); }, t + 2800);

    return clearTimers;
  }, [runKey, clearTimers, advance]);

  const pick = (i) => {
    // Picking a suggestion loads its own demo file, so any in-progress edit
    // on the previous file is dropped rather than carried over onto it.
    const wasEditing = isEditing;
    setIsEditing(false);
    if (i === active) {
      // Re-clicking the already-active chip while editing still needs to
      // restart the typing animation — otherwise it comes back frozen on
      // whatever line/char it was at when edit mode froze its timers.
      if (wasEditing) setRunKey((k) => k + 1);
      return;
    }
    setActive(i);
    activeRef.current = i;
    setRunKey((k) => k + 1);
  };

  const set = CODE_SETS[active];

  // Flip between the autoplay demo and a real, editable buffer. Entering
  // edit mode seeds the draft from the file's current (fully typed) text
  // and kills the typing timers so they can't fight the visitor's input;
  // leaving it restarts the typing animation from the top.
  const toggleEdit = useCallback(() => {
    if (!isEditing) {
      clearTimers();
      setDraft(plainText(set.lines));
      setIsEditing(true);
    } else {
      setIsEditing(false);
      setRunKey((k) => k + 1);
    }
  }, [isEditing, clearTimers, set]);

  // Simulated `npm run dev`. This is a static marketing page, not a
  // sandboxed runtime, so "running" the visitor's code means playing a
  // believable build log rather than executing anything — matching the
  // rest of the canvas, which has always been a scripted demo of the
  // product rather than a live one.
  const handleRun = useCallback(() => {
    if (running) return;
    runTimers.current.forEach(clearTimeout);
    runTimers.current = [];
    setShowConsole(true);
    setRunning(true);
    setRunLines([]);
    const steps = runScript(set.file);
    steps.forEach(({ at, text }) => {
      runTimers.current.push(setTimeout(() => setRunLines((prev) => [...prev, text]), at));
    });
    runTimers.current.push(setTimeout(() => setRunning(false), steps[steps.length - 1].at + 350));
  }, [running, set.file]);
  const CODE_FS = isNarrow ? 9.5 : 10.5;
  const LINE_H = isNarrow ? 17 : 19;
  const GUTTER = isNarrow ? 27 : 34;
  const CARD_H = isNarrow ? 408 : 508;

  // ── Code body. Number + code share one fixed-height row. ──
  const renderLine = (line, i) => {
    const revealed = i <= codeLine;
    const isActive = i === codeLine && line !== null;
    let segs = null;

    if (revealed && line !== null) {
      const budget = isActive ? codeChar : Infinity;
      let left = budget;
      segs = line.map((s, j) => {
        if (left <= 0) return null;
        const take = Math.min(left, s.t.length);
        left -= take;
        return <span key={j} style={{ color: s.c }}>{s.t.slice(0, take)}</span>;
      });
    }

    return (
      <div key={i} style={{ display: 'flex', alignItems: 'center', height: LINE_H }}>
        <span
          style={{
            width: GUTTER, flexShrink: 0, textAlign: 'right', paddingRight: 12,
            color: isActive ? 'rgba(255,255,255,0.5)' : 'rgba(255,255,255,0.2)',
            userSelect: 'none', fontSize: CODE_FS - "calc(0.75rem / var(--landing-zoom, 1))",
          }}
        >
          {i + 1}
        </span>
        <span style={{ paddingLeft: 14, whiteSpace: 'pre', minWidth: 0 }}>
          {segs}
          {isActive && (
            <span style={{ display: 'inline-block', width: 1.5, height: CODE_FS * 1.1, background: caretOn ? 'var(--c-soft)' : 'transparent', verticalAlign: 'text-bottom' }} />
          )}
        </span>
      </div>
    );
  };

  return (
    <div
      // Pulled in from the Stats section's full 1240px content width — at
      // that width the canvas ran edge to edge with the section around it,
      // reading as one continuous block rather than a card sitting inside
      // the section. 1080px on desktop leaves ~80px breathing room a side;
      // mobile stays full width, where there's no room to spare.
      style={{ position: 'relative', width: '100%', maxWidth: isNarrow ? '100%' : 1080, margin: '16px auto 0' }}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      {/* A plain panel, not SpotlightCard: that component tracks the cursor
          with an orange radial highlight and a masked orange rim, which
          reads fine on a marketing card but not on something meant to look
          like a real IDE window sitting still under the mouse. */}
      <div
        style={{
          padding: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column',
          height: CARD_H, zIndex: 1, position: 'relative', borderRadius: 18,
          border: '1px solid #23262B', background: '#0A0B0D',
          boxShadow: '0 28px 70px rgba(0,0,0,0.55)',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', height: '100%', width: '100%', minHeight: 0, fontFamily: UI }}>

          {/* ── Top bar ─────────────────────────────────────────────── */}
          <div style={{ height: isNarrow ? 40 : 43, flexShrink: 0, display: 'flex', alignItems: 'center', gap: isNarrow ? 7 : 11, padding: isNarrow ? '0 9px' : '0 12px', background: '#0D0E11', borderBottom: '1px solid #1E2126' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexShrink: 0 }}>
              <span style={{ width: 22, height: 22, borderRadius: 6, background: 'var(--c-soft)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontSize: "calc(0.78125rem / var(--landing-zoom, 1))", fontWeight: 800, lineHeight: 1 }}>A</span>
              <span style={{ fontSize: "calc(0.8125rem / var(--landing-zoom, 1))", fontWeight: 700, color: '#fff', letterSpacing: '-0.01em' }}>Aakaario</span>
            </div>

            {!isMid && (
              <>
                <span style={{ width: 1, height: 20, background: '#24272C', flexShrink: 0 }} />
                <button type="button" style={{ display: 'flex', alignItems: 'center', gap: 6, background: 'none', border: 'none', cursor: 'pointer', color: 'rgba(255,255,255,0.82)', fontSize: "calc(0.75rem / var(--landing-zoom, 1))", fontWeight: 600, fontFamily: UI, flexShrink: 0, padding: 0 }}>
                  <span style={{ color: 'rgba(255,255,255,0.5)', display: 'flex' }}><IconLayers size={13} /></span>
                  {set.project}
                  <span style={{ color: 'rgba(255,255,255,0.4)', display: 'flex' }}><IconChevDown size={11} /></span>
                </button>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'rgba(255,255,255,0.62)', fontSize: "calc(0.75rem / var(--landing-zoom, 1))", fontWeight: 600, flexShrink: 0 }}>
                  <span style={{ display: 'flex', color: 'rgba(255,255,255,0.45)' }}><IconBranch size={13} /></span>
                  main
                </div>
              </>
            )}

            {/* Search — flexes into the middle, capped so it stays centred
                rather than sprawling on a wide viewport. */}
            {!isNarrow && (
              <div style={{ flex: 1, display: 'flex', justifyContent: 'center', minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 9, width: '100%', maxWidth: 410, height: 29, padding: '0 10px', borderRadius: 9, background: '#121417', border: '1px solid #23262B', minWidth: 0 }}>
                  <span style={{ color: 'rgba(255,255,255,0.4)', display: 'flex' }}><IconSearch size={14} /></span>
                  <span style={{ flex: 1, minWidth: 0, fontSize: "calc(0.75rem / var(--landing-zoom, 1))", color: 'rgba(255,255,255,0.34)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>Search files, components, or ask AI...</span>
                  <span style={{ flexShrink: 0, fontSize: "calc(0.75rem / var(--landing-zoom, 1))", fontWeight: 600, color: 'rgba(255,255,255,0.4)', background: '#1B1E22', border: '1px solid #2A2E33', borderRadius: 5, padding: '2px 6px' }}>⌘ K</span>
                </div>
              </div>
            )}
            {isNarrow && <span style={{ flex: 1 }} />}

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
              <GhostIcon
                size={isNarrow ? 30 : 27} active={isEditing} onClick={toggleEdit}
                label={isEditing ? 'Back to demo' : 'Write your own code'}
              >
                {isEditing ? <IconPlay size={12} /> : <IconPencil size={13} />}
              </GhostIcon>
              {!isNarrow && (
                <TopButton icon={<IconPlay size={11} />} onClick={handleRun}>
                  {running ? 'Running…' : 'Run'}
                </TopButton>
              )}
              {isNarrow && (
                <GhostIcon size={30} label="Run" onClick={handleRun} active={running}>
                  <IconPlay size={13} />
                </GhostIcon>
              )}
              <TopButton icon={<IconCloud size={13} />} onClick={onOpenModal}>Deploy</TopButton>
              <div style={{ display: 'flex', alignItems: 'center', gap: 3, flexShrink: 0 }}>
                <span style={{ width: 23, height: 23, borderRadius: '50%', background: 'var(--c-soft)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontSize: "calc(0.75rem / var(--landing-zoom, 1))", fontWeight: 700 }}>P</span>
                <span style={{ color: 'rgba(255,255,255,0.4)', display: 'flex' }}><IconChevDown size={11} /></span>
              </div>
            </div>
          </div>

          {/* ── Body: sidebar + editor ──────────────────────────────── */}
          <div style={{ flex: 1, display: 'flex', minHeight: 0, overflow: 'hidden' }}>

            {!isNarrow && (
              <div style={{ width: isMid ? 156 : 178, flexShrink: 0, background: '#0C0D10', borderRight: '1px solid #1E2126', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '9px 8px 6px 12px', flexShrink: 0 }}>
                  <span style={{ fontSize: "calc(0.78125rem / var(--landing-zoom, 1))", fontWeight: 700, color: '#fff' }}>Explorer</span>
                  <GhostIcon size={24} label="New file"><IconPlus size={13} /></GhostIcon>
                </div>
                <div style={{ padding: '0 10px 8px', flexShrink: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7, height: 29, padding: '0 9px', borderRadius: 8, background: '#121417', border: '1px solid #23262B' }}>
                    <span style={{ color: 'rgba(255,255,255,0.35)', display: 'flex' }}><IconSearch size={12} /></span>
                    <span style={{ fontSize: "calc(0.75rem / var(--landing-zoom, 1))", color: 'rgba(255,255,255,0.32)' }}>Search files...</span>
                  </div>
                </div>

                <div style={{ flex: 1, overflowY: 'auto', overflowX: 'hidden', padding: '2px 8px 8px' }}>
                  {FILE_TREE.map((item) => {
                    const Ico = FILE_ICON[item.kind];
                    return (
                      <div
                        key={item.name}
                        style={{
                          display: 'flex', alignItems: 'center', gap: 5, height: 19, borderRadius: 5,
                          paddingLeft: 4 + item.level * 13, paddingRight: 6,
                          background: item.active ? 'rgba(var(--c-main-rgb), 0.16)' : 'transparent',
                          boxShadow: item.active ? 'inset 0 0 0 1px rgba(var(--c-main-rgb), 0.24)' : 'none',
                        }}
                      >
                        {item.kind === 'folder' ? (
                          <>
                            <span style={{ color: 'rgba(255,255,255,0.4)', display: 'flex' }}>
                              {item.open ? <IconChevDown size={11} /> : <IconChevRight size={11} />}
                            </span>
                            <IconFolder size={14} />
                          </>
                        ) : (
                          <>
                            <span style={{ width: 11, flexShrink: 0 }} />
                            <Ico size={14} />
                          </>
                        )}
                        <span style={{ fontSize: "calc(0.75rem / var(--landing-zoom, 1))", fontWeight: item.level === 0 ? 700 : 500, color: item.active ? '#fff' : (item.kind === 'folder' ? 'rgba(255,255,255,0.86)' : 'rgba(255,255,255,0.64)'), whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {item.name}
                        </span>
                      </div>
                    );
                  })}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 2, padding: '6px 8px', borderTop: '1px solid #1E2126', flexShrink: 0 }}>
                  <GhostIcon size={26} label="Settings"><IconGear size={14} /></GhostIcon>
                  <GhostIcon size={26} label="Source control"><IconBranch size={14} /></GhostIcon>
                  <GhostIcon size={26} label="Terminal"><IconTerminal size={14} /></GhostIcon>
                </div>
              </div>
            )}

            {/* Editor column */}
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 0, background: '#0A0B0D' }}>

              {/* Tab bar */}
              <div style={{ height: 32, flexShrink: 0, display: 'flex', alignItems: 'stretch', background: '#0D0E11', borderBottom: '1px solid #1E2126' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '0 10px', background: '#0A0B0D', borderTop: '2px solid var(--c-main)', borderRight: '1px solid #1E2126', minWidth: 0 }}>
                  <IconReact size={13} />
                  <span style={{ fontSize: "calc(0.75rem / var(--landing-zoom, 1))", fontWeight: 600, color: '#fff', whiteSpace: 'nowrap' }}>{set.file}</span>
                  {/* Unambiguous confirmation that edit mode is actually on —
                      the textarea alone can look identical enough to the
                      demo view to leave a visitor unsure the click landed. */}
                  {isEditing && (
                    <span style={{ display: 'flex', alignItems: 'center', gap: 4, marginLeft: 2, fontSize: "calc(0.75rem / var(--landing-zoom, 1))", fontWeight: 700, color: 'var(--c-soft)', background: 'rgba(var(--c-main-rgb), 0.14)', border: '1px solid rgba(var(--c-main-rgb), 0.32)', borderRadius: 999, padding: '2px 7px', whiteSpace: 'nowrap' }}>
                      <IconPencil size={9} /> Editing
                    </span>
                  )}
                  <span style={{ color: 'rgba(255,255,255,0.4)', display: 'flex', marginLeft: 2 }}><IconClose size={11} /></span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', paddingLeft: 4 }}>
                  <GhostIcon size={24} label="New tab"><IconPlus size={12} /></GhostIcon>
                </div>
                <span style={{ flex: 1 }} />
                {!isNarrow && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4, paddingRight: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, height: 24, padding: '0 8px', borderRadius: 7, background: '#121417', border: '1px solid #23262B' }}>
                      <IconTs size={12} />
                      <span style={{ fontSize: "calc(0.75rem / var(--landing-zoom, 1))", fontWeight: 600, color: 'rgba(255,255,255,0.8)' }}>{set.lang}</span>
                      <span style={{ color: 'rgba(255,255,255,0.4)', display: 'flex' }}><IconChevDown size={10} /></span>
                    </div>
                    <GhostIcon size={24} label="Split editor"><IconSplit size={13} /></GhostIcon>
                    <GhostIcon size={24} label="Theme"><IconSun size={13} /></GhostIcon>
                    <GhostIcon size={24} label="More"><IconDots size={13} /></GhostIcon>
                  </div>
                )}
              </div>

              {/* Code */}
              <div style={{ flex: 1, position: 'relative', display: 'flex', minHeight: 0 }}>
                {isEditing ? (
                  // Real editing: a line-number gutter (its own scroll
                  // container) plus a plain <textarea>, scroll-synced by
                  // mirroring the textarea's scrollTop onto the gutter on
                  // every scroll event — the gutter can't scroll itself
                  // (no pointer events), so the two can never drift apart.
                  <>
                    <div
                      ref={gutterRef}
                      style={{
                        width: GUTTER + 12, flexShrink: 0, overflow: 'hidden', textAlign: 'right', boxSizing: 'border-box',
                        padding: '6px 12px 6px 0', color: 'rgba(255,255,255,0.2)', userSelect: 'none',
                        fontFamily: MONO, fontSize: CODE_FS - "calc(0.75rem / var(--landing-zoom, 1))", lineHeight: `${LINE_H}px`,
                        borderRight: '1px solid rgba(255,255,255,0.04)',
                      }}
                      aria-hidden="true"
                    >
                      {draft.split('\n').map((_, i) => <div key={i}>{i + 1}</div>)}
                    </div>
                    <textarea
                      // Grabs focus the instant edit mode mounts, so a
                      // visible blinking caret confirms immediately that the
                      // toggle actually fired — without it, nothing on
                      // screen changes until you click again, and clicking
                      // is indistinguishable from a dead button.
                      autoFocus
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      onScroll={(e) => { if (gutterRef.current) gutterRef.current.scrollTop = e.target.scrollTop; }}
                      spellCheck={false}
                      autoCorrect="off"
                      autoCapitalize="off"
                      aria-label="Code editor"
                      style={{
                        flex: 1, minWidth: 0, resize: 'none', border: 'none', outline: 'none',
                        background: 'transparent', color: C.txt, caretColor: 'var(--c-soft)',
                        fontFamily: MONO, fontSize: CODE_FS, lineHeight: `${LINE_H}px`,
                        padding: '6px 14px', overflow: 'auto', whiteSpace: 'pre',
                      }}
                    />
                  </>
                ) : (
                  <div style={{ flex: 1, minWidth: 0, overflow: 'auto', cursor: 'text' }} onClick={toggleEdit}>
                    <div style={{ fontFamily: MONO, fontSize: CODE_FS, lineHeight: `${LINE_H}px`, padding: '6px 0', width: 'max-content', minWidth: '100%' }}>
                      {set.lines.map(renderLine)}
                    </div>

                    {/* Minimap — decorative, bars scaled off each line's length. */}
                    {!isMid && (
                      <div style={{ position: 'absolute', top: 12, right: 12, width: 84, display: 'flex', flexDirection: 'column', gap: 3, pointerEvents: 'none', opacity: 0.55 }} aria-hidden="true">
                        {set.lines.map((line, i) => {
                          const len = line === null ? 0 : line.reduce((n, s) => n + s.t.length, 0);
                          const revealed = i <= codeLine;
                          return (
                            <span
                              key={i}
                              style={{
                                height: 2, borderRadius: 1,
                                width: `${Math.min(100, (len / 52) * 100)}%`,
                                background: i === 0 ? 'var(--c-soft)' : revealed ? 'rgba(120,170,220,0.7)' : 'rgba(255,255,255,0.12)',
                                transition: 'background 0.3s ease',
                              }}
                            />
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* Terminal — slides up over the bottom of the code panel
                    when Run is pressed, rather than stealing space from the
                    editor permanently. */}
                {showConsole && (
                  <div
                    style={{
                      position: 'absolute', left: 0, right: 0, bottom: 0, maxHeight: '48%',
                      display: 'flex', flexDirection: 'column', background: '#08090B',
                      borderTop: '1px solid #23262B', boxShadow: '0 -10px 24px rgba(0,0,0,0.4)', zIndex: 2,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7, padding: '6px 10px', borderBottom: '1px solid #1E2126', flexShrink: 0 }}>
                      <span style={{ color: 'rgba(255,255,255,0.45)', display: 'flex' }}><IconTerminal size={12} /></span>
                      <span style={{ fontSize: "calc(0.75rem / var(--landing-zoom, 1))", fontWeight: 700, color: 'rgba(255,255,255,0.75)', flex: 1 }}>Terminal</span>
                      {running && <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#4ADE80', flexShrink: 0, opacity: caretOn ? 1 : 0.35, transition: 'opacity 0.3s' }} />}
                      <GhostIcon size={20} label="Close terminal" onClick={() => setShowConsole(false)}><IconClose size={10} /></GhostIcon>
                    </div>
                    <div style={{ flex: 1, overflowY: 'auto', padding: '7px 12px 9px', fontFamily: MONO, fontSize: CODE_FS - "calc(0.75rem / var(--landing-zoom, 1))", lineHeight: 1.75 }}>
                      {runLines.map((line, i) => (
                        <div key={i} style={{ color: line.startsWith('✓') ? '#4ADE80' : line.startsWith('$') ? 'var(--c-soft)' : 'rgba(255,255,255,0.68)' }}>{line}</div>
                      ))}
                      {running && <span style={{ display: 'inline-block', width: 6, height: CODE_FS, background: caretOn ? 'var(--c-soft)' : 'transparent', verticalAlign: 'text-bottom' }} />}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* ── Prompt dock ─────────────────────────────────────────── */}
          <div style={{ flexShrink: 0, background: '#0D0E11', borderTop: '1px solid #1E2126', padding: isNarrow ? '9px' : '10px 12px', display: 'flex', flexDirection: 'column', gap: 9 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div
                onClick={onOpenModal}
                style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 9, height: isNarrow ? 36 : 41, padding: isNarrow ? '0 9px' : '0 11px', borderRadius: 11, background: '#101215', border: '1px solid #2A2E33', cursor: 'pointer' }}
              >
                <span style={{ width: 28, height: 28, borderRadius: 8, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(var(--c-main-rgb), 0.14)', border: '1px solid rgba(var(--c-main-rgb), 0.3)', color: 'var(--c-soft)' }}>
                  <Svg size={15} fill="currentColor" stroke="none"><path d="M12 2.6l1.9 5.6 5.5 1.8-5.5 1.8L12 17.4l-1.9-5.6L4.6 10l5.5-1.8L12 2.6z" /></Svg>
                </span>
                <span style={{ flex: 1, minWidth: 0, fontSize: isNarrow ? "calc(0.75rem / var(--landing-zoom, 1))" : "calc(0.8125rem / var(--landing-zoom, 1))", color: 'rgba(255,255,255,0.62)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {SUGGESTIONS[active]}...
                </span>
                {!isNarrow && <span style={{ color: 'rgba(255,255,255,0.38)', display: 'flex', flexShrink: 0 }}><IconClip size={16} /></span>}
              </div>
              <button
                type="button" onClick={onOpenModal}
                style={{ display: 'flex', alignItems: 'center', gap: 7, height: isNarrow ? 36 : 41, padding: isNarrow ? '0 12px' : '0 16px', borderRadius: 11, flexShrink: 0, cursor: 'pointer', border: '1px solid rgba(255,255,255,0.18)', background: 'var(--c-soft)', color: '#fff', fontFamily: UI, fontSize: isNarrow ? "calc(0.75rem / var(--landing-zoom, 1))" : "calc(0.75rem / var(--landing-zoom, 1))", fontWeight: 700, boxShadow: '0 4px 16px rgba(227,81,0,0.35)' }}
              >
                <IconRocket size={15} />
                Build
                <IconArrow size={15} />
              </button>
            </div>

            {/* Suggestions. The scroller is its own flex child with minWidth 0
                so a long chip list can't stretch the dock past the card, and
                the "next" button sits outside it so it never scrolls away. */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
              {!isNarrow && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0, color: 'var(--c-soft)' }}>
                  <IconBolt size={13} />
                  <span style={{ fontSize: "calc(0.75rem / var(--landing-zoom, 1))", fontWeight: 700, color: 'rgba(255,255,255,0.86)' }}>Suggestions</span>
                </div>
              )}
              <div className="ai-sugg-scroll" style={{ flex: 1, minWidth: 0, display: 'flex', gap: 8, overflowX: 'auto' }}>
                {SUGGESTIONS.map((label, i) => (
                  <button
                    key={label} type="button" onClick={() => pick(i)}
                    style={{
                      flexShrink: 0, height: 27, padding: '0 11px', borderRadius: 8, cursor: 'pointer',
                      fontFamily: UI, fontSize: "calc(0.75rem / var(--landing-zoom, 1))", fontWeight: 600, whiteSpace: 'nowrap',
                      color: i === active ? 'var(--c-soft)' : 'rgba(255,255,255,0.7)',
                      background: i === active ? 'rgba(var(--c-main-rgb), 0.12)' : '#121417',
                      border: `1px solid ${i === active ? 'rgba(var(--c-main-rgb), 0.5)' : '#26292E'}`,
                      transition: 'color 0.2s ease, background 0.2s ease, border-color 0.2s ease',
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <button
                type="button" onClick={advance} aria-label="Next suggestion"
                style={{ width: 27, height: 27, borderRadius: '50%', flexShrink: 0, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#121417', border: '1px solid #26292E', color: 'rgba(255,255,255,0.75)' }}
              >
                <IconChevRight size={13} />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AICanvasSimulator;
