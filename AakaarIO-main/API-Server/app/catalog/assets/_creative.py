# Funky & experimental, 3D & animation, visual assets and design systems —
# original AakaarIO work. Expressive, but still readable: real text contrast,
# focusable controls and `motion-safe:` / reduced-motion fallbacks.

SOURCES = {
# ── funky & experimental ────────────────────────────────────────────────────
"neon-hero": r'''export default function NeonHero() {
  return (
    <section className="relative min-h-full overflow-hidden bg-[#07001a] px-8 py-16 text-white">
      <div className="absolute -left-20 top-0 h-72 w-72 rounded-full bg-fuchsia-600/40 blur-3xl" />
      <div className="absolute right-0 top-20 h-72 w-72 rounded-full bg-cyan-500/30 blur-3xl" />
      <p className="relative font-mono text-sm uppercase tracking-[0.3em] text-cyan-300">Launching 2026</p>
      <h1 className="relative mt-4 text-6xl font-black leading-[0.95] tracking-tight">
        Build <span className="bg-gradient-to-r from-fuchsia-400 via-pink-400 to-cyan-300 bg-clip-text text-transparent">loud</span>.<br />Ship louder.
      </h1>
      <p className="relative mt-5 max-w-md text-lg text-white/75">A neon landing hero with glow, gradient type and a call to action that pops — without sacrificing contrast.</p>
      <button type="button" className="relative mt-8 rounded-full bg-gradient-to-r from-fuchsia-500 to-cyan-400 px-7 py-3 font-bold text-black shadow-[0_0_40px_rgba(217,70,239,0.55)] focus:outline-none focus-visible:ring-4 focus-visible:ring-white/60">Get early access</button>
    </section>
  );
}
''',
"brutalist-cards": r'''const CARDS = [
  { t: 'Branding', c: 'bg-yellow-300' }, { t: 'Web design', c: 'bg-pink-300' }, { t: 'Motion', c: 'bg-lime-300' },
];

export default function BrutalistCards() {
  return (
    <div className="min-h-full bg-[#f4f0e6] p-8 font-mono">
      <h1 className="mb-6 inline-block -rotate-1 border-4 border-black bg-white px-4 py-2 text-4xl font-black uppercase shadow-[8px_8px_0_#000]">Services</h1>
      <div className="grid gap-6 sm:grid-cols-3">
        {CARDS.map((x) => (
          <a key={x.t} href="#" className={`block border-4 border-black p-6 shadow-[6px_6px_0_#000] transition-transform hover:-translate-x-1 hover:-translate-y-1 hover:shadow-[10px_10px_0_#000] focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-600 ${x.c}`}>
            <p className="text-2xl font-black uppercase">{x.t}</p><p className="mt-6 font-bold">See work →</p>
          </a>
        ))}
      </div>
    </div>
  );
}
''',
"y2k-window": r'''export default function Y2KWindow() {
  return (
    <div className="grid min-h-full place-items-center bg-[radial-gradient(circle_at_20%_20%,#c4b5fd,transparent_40%),radial-gradient(circle_at_80%_70%,#99f6e4,transparent_40%),#e0e7ff] p-8">
      <div className="w-full max-w-md rounded-xl border-2 border-indigo-900 bg-white/70 shadow-[6px_6px_0_#312e81] backdrop-blur">
        <div className="flex items-center justify-between rounded-t-lg bg-gradient-to-r from-indigo-600 to-fuchsia-500 px-3 py-1.5 text-sm font-bold text-white">
          <span>✦ welcome.exe</span><span className="flex gap-1">{['_', '□', '✕'].map((b) => <span key={b} className="grid h-5 w-5 place-items-center rounded bg-white/30 text-xs">{b}</span>)}</span>
        </div>
        <div className="p-6 text-center">
          <h1 className="bg-gradient-to-b from-zinc-100 via-zinc-400 to-zinc-700 bg-clip-text text-5xl font-black italic text-transparent [-webkit-text-stroke:1px_#312e81]">CYBER SHOP</h1>
          <p className="mt-3 text-indigo-900">★ new drops every friday ★</p>
          <button type="button" className="mt-5 rounded-full border-2 border-indigo-900 bg-gradient-to-b from-white to-indigo-200 px-6 py-2 font-bold text-indigo-900">Enter ▸</button>
        </div>
      </div>
    </div>
  );
}
''',
"gradient-blob-landing": r'''export default function BlobLanding() {
  return (
    <section className="relative grid min-h-full place-items-center overflow-hidden bg-white px-8 py-16 text-center">
      <div className="absolute -top-24 left-1/4 h-80 w-80 rounded-full bg-gradient-to-br from-orange-300 to-pink-400 opacity-70 blur-2xl motion-safe:animate-pulse" />
      <div className="absolute bottom-0 right-1/4 h-72 w-72 rounded-full bg-gradient-to-br from-sky-300 to-violet-400 opacity-60 blur-2xl" />
      <div className="relative">
        <h1 className="text-5xl font-extrabold tracking-tight text-zinc-900">Money, made <span className="italic text-orange-500">friendly</span>.</h1>
        <p className="mx-auto mt-4 max-w-md text-lg text-zinc-600">Playful gradients and soft shapes for a startup that wants to feel human.</p>
        <div className="mt-8 flex justify-center gap-3">
          <button type="button" className="rounded-2xl bg-zinc-900 px-6 py-3 font-semibold text-white">Open an account</button>
          <button type="button" className="rounded-2xl bg-white/70 px-6 py-3 font-semibold text-zinc-900 ring-1 ring-zinc-200 backdrop-blur">See how</button>
        </div>
      </div>
    </section>
  );
}
''',
"oversized-type": r'''export default function OversizedType() {
  return (
    <section className="flex min-h-full flex-col justify-between bg-[#ff5b1f] p-8 text-black">
      <nav className="flex justify-between font-bold uppercase"><span>Studio—Nine</span><span>Menu +</span></nav>
      <h1 className="text-[18vw] font-black uppercase leading-[0.8] tracking-tighter sm:text-[9rem]">We<br />make<br />noise.</h1>
      <p className="max-w-sm text-lg font-semibold">An oversized-type hero for agencies that lead with personality. Scales with the viewport.</p>
    </section>
  );
}
''',
"retro-dashboard": r'''export default function RetroDashboard() {
  const bars = [40, 70, 55, 90, 65, 80];
  return (
    <div className="min-h-full bg-[#0b0f1a] p-6 font-mono text-[#7dfcd2]">
      <div className="mb-4 flex justify-between border-b border-[#7dfcd2]/30 pb-2 text-sm"><span>◢ SYS.MONITOR v2.6</span><span className="motion-safe:animate-pulse">● LIVE</span></div>
      <div className="grid gap-4 sm:grid-cols-3">
        {[['CPU', '62%'], ['MEM', '7.1G'], ['NET', '412M/s']].map(([k, v]) => (
          <div key={k} className="rounded border border-[#7dfcd2]/40 bg-[#7dfcd2]/5 p-4 shadow-[0_0_20px_rgba(125,252,210,0.12)]"><p className="text-xs opacity-70">{k}</p><p className="text-3xl">{v}</p></div>
        ))}
      </div>
      <div className="mt-4 flex h-40 items-end gap-3 rounded border border-[#7dfcd2]/40 p-4" role="img" aria-label="Throughput bars">
        {bars.map((b, i) => <div key={i} className="flex-1 bg-gradient-to-t from-[#7dfcd2]/20 to-[#7dfcd2]" style={{ height: `${b}%` }} />)}
      </div>
    </div>
  );
}
''',
"playful-product-card": r'''import { useState } from 'react';

export default function PlayfulProductCard() {
  const [added, setAdded] = useState(false);
  return (
    <div className="grid min-h-full place-items-center bg-[#fff4d6] p-8">
      <div className="w-72 rotate-[-2deg] rounded-[32px] border-[3px] border-black bg-white p-5 shadow-[8px_8px_0_#000] transition-transform hover:rotate-0">
        <div className="grid h-44 place-items-center rounded-[24px] bg-gradient-to-br from-lime-300 to-emerald-400 text-7xl">🥤</div>
        <h2 className="mt-4 text-2xl font-black">Fizz Pop</h2>
        <p className="text-sm text-zinc-600">Sparkling yuzu & mint. 330 ml.</p>
        <div className="mt-4 flex items-center justify-between">
          <span className="text-2xl font-black">$3.50</span>
          <button type="button" onClick={() => setAdded(!added)} aria-pressed={added} className={`rounded-full border-[3px] border-black px-4 py-2 font-black ${added ? 'bg-black text-white' : 'bg-yellow-300'}`}>{added ? 'Added ✓' : 'Add +'}</button>
        </div>
      </div>
    </div>
  );
}
''',
"mascot-hero": r'''export default function MascotHero() {
  return (
    <section className="flex min-h-full flex-col items-center justify-center gap-6 bg-gradient-to-b from-orange-50 to-white p-10 text-center sm:flex-row sm:text-left">
      <svg viewBox="0 0 120 120" className="h-40 w-40 flex-none motion-safe:animate-bounce" role="img" aria-label="A friendly orange cat mascot">
        <path d="M30 40 L38 14 L52 34 Z M90 40 L82 14 L68 34 Z" fill="#f59e0b" />
        <circle cx="60" cy="62" r="40" fill="#fbbf24" />
        <circle cx="46" cy="58" r="6" fill="#1f2937" /><circle cx="74" cy="58" r="6" fill="#1f2937" />
        <circle cx="48" cy="56" r="2" fill="#fff" /><circle cx="76" cy="56" r="2" fill="#fff" />
        <path d="M54 72 Q60 78 66 72" stroke="#1f2937" strokeWidth="3" fill="none" strokeLinecap="round" />
        <circle cx="38" cy="70" r="5" fill="#fb7185" opacity="0.5" /><circle cx="82" cy="70" r="5" fill="#fb7185" opacity="0.5" />
      </svg>
      <div>
        <h1 className="text-4xl font-extrabold text-zinc-900">Meet Pixel, your build buddy.</h1>
        <p className="mt-3 max-w-md text-zinc-600">A mascot-driven hero: a character that guides people through your product.</p>
        <button type="button" className="mt-6 rounded-full bg-orange-500 px-6 py-3 font-bold text-white">Say hi</button>
      </div>
    </section>
  );
}
''',
# ── 3D & animation ──────────────────────────────────────────────────────────
"tilt-card-3d": r'''import { useState } from 'react';

export default function TiltCard() {
  const [t, setT] = useState({ x: 0, y: 0 });
  return (
    <div className="grid min-h-full place-items-center bg-zinc-950 p-10 [perspective:1000px]">
      <div onMouseMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setT({ x: ((e.clientY - r.top) / r.height - 0.5) * -16, y: ((e.clientX - r.left) / r.width - 0.5) * 16 }); }}
        onMouseLeave={() => setT({ x: 0, y: 0 })}
        style={{ transform: `rotateX(${t.x}deg) rotateY(${t.y}deg)` }}
        className="relative h-72 w-56 rounded-3xl border border-white/10 bg-gradient-to-br from-zinc-800 to-zinc-950 p-6 shadow-2xl transition-transform duration-150 [transform-style:preserve-3d] motion-reduce:transition-none">
        <div className="h-28 rounded-2xl bg-gradient-to-br from-orange-400 to-rose-500 [transform:translateZ(40px)]" />
        <p className="mt-5 text-lg font-semibold text-white [transform:translateZ(30px)]">Aurora Card</p>
        <p className="text-sm text-zinc-400 [transform:translateZ(20px)]">Move your pointer over it.</p>
      </div>
    </div>
  );
}
''',
"isometric-cubes": r'''export default function IsometricHero() {
  const cube = (x, y, c) => (
    <g transform={`translate(${x} ${y})`}>
      <path d="M0 0 L40 -23 L80 0 L40 23 Z" fill={c[0]} /><path d="M0 0 L40 23 L40 69 L0 46 Z" fill={c[1]} /><path d="M80 0 L40 23 L40 69 L80 46 Z" fill={c[2]} />
    </g>
  );
  return (
    <section className="grid min-h-full items-center gap-8 bg-zinc-950 p-10 text-white sm:grid-cols-2">
      <div><h1 className="text-4xl font-bold tracking-tight">Infrastructure, stacked.</h1><p className="mt-3 text-zinc-400">An isometric 3D hero drawn in pure SVG — crisp at any size, no WebGL.</p></div>
      <svg viewBox="0 0 280 220" className="w-full" role="img" aria-label="Stacked isometric cubes">
        {cube(100, 40, ['#fdba74', '#ea580c', '#c2410c'])}{cube(60, 63, ['#a5b4fc', '#4f46e5', '#3730a3'])}{cube(140, 63, ['#6ee7b7', '#059669', '#047857'])}{cube(100, 86, ['#f0abfc', '#c026d3', '#a21caf'])}
      </svg>
    </section>
  );
}
''',
"device-stack-3d": r'''export default function DeviceStack() {
  return (
    <div className="grid min-h-full place-items-center overflow-hidden bg-gradient-to-br from-zinc-900 to-black p-10 [perspective:1400px]">
      <div className="relative h-72 w-96 [transform:rotateX(55deg)_rotateZ(-35deg)] [transform-style:preserve-3d]">
        {['from-orange-400 to-rose-500', 'from-sky-400 to-indigo-600', 'from-zinc-200 to-zinc-400'].map((g, i) => (
          <div key={g} className={`absolute inset-0 rounded-3xl border border-white/20 bg-gradient-to-br ${g} shadow-2xl`} style={{ transform: `translateZ(${i * 40}px)`, opacity: 1 - i * 0.12 }} />
        ))}
      </div>
    </div>
  );
}
''',
"hover-cards": r'''const ITEMS = ['Analytics', 'Automations', 'Integrations'];

export default function HoverCards() {
  return (
    <div className="grid min-h-full content-center gap-4 bg-zinc-950 p-8 sm:grid-cols-3">
      {ITEMS.map((t) => (
        <a key={t} href="#" className="group relative overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900 p-6 transition-all duration-300 hover:-translate-y-1 hover:border-orange-500/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 motion-reduce:transition-none motion-reduce:hover:translate-y-0">
          <span className="absolute inset-x-0 -top-px h-px bg-gradient-to-r from-transparent via-orange-400 to-transparent opacity-0 transition-opacity group-hover:opacity-100" />
          <p className="text-lg font-semibold text-white">{t}</p>
          <p className="mt-2 text-sm text-zinc-400">Lifts, glows and reveals an arrow on hover.</p>
          <span className="mt-4 inline-block translate-x-0 text-orange-400 transition-transform group-hover:translate-x-1">→</span>
        </a>
      ))}
    </div>
  );
}
''',
"marquee": r'''const WORDS = ['Design', 'Build', 'Deploy', 'Maintain', 'Repeat'];

export default function Marquee() {
  return (
    <div className="grid min-h-full place-items-center overflow-hidden bg-black py-12">
      <style>{`@keyframes mq{to{transform:translateX(-50%)}} @media (prefers-reduced-motion: reduce){.mq{animation:none!important}}`}</style>
      <div className="mq flex w-max gap-10 whitespace-nowrap text-6xl font-black uppercase text-white" style={{ animation: 'mq 18s linear infinite' }} aria-label={WORDS.join(', ')}>
        {[...WORDS, ...WORDS].map((w, i) => <span key={i} className={i % 2 ? 'text-transparent [-webkit-text-stroke:2px_#f97316]' : ''}>{w} ✦</span>)}
      </div>
    </div>
  );
}
''',
"shimmer-button": r'''export default function ShimmerButton() {
  return (
    <div className="grid min-h-full place-items-center bg-zinc-950 p-10">
      <style>{`@keyframes sh{to{transform:translateX(200%)}} @media (prefers-reduced-motion: reduce){.sh{display:none}}`}</style>
      <button type="button" className="relative overflow-hidden rounded-xl bg-gradient-to-r from-orange-500 to-amber-400 px-8 py-4 text-lg font-bold text-black shadow-lg focus:outline-none focus-visible:ring-4 focus-visible:ring-orange-300">
        <span className="sh pointer-events-none absolute inset-y-0 -left-1/2 w-1/2 -skew-x-12 bg-white/40" style={{ animation: 'sh 2.2s ease-in-out infinite' }} />
        <span className="relative">Start building</span>
      </button>
    </div>
  );
}
''',
# ── visual assets ───────────────────────────────────────────────────────────
"empty-state-illustration": r'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 220" role="img" aria-label="Empty inbox illustration">
  <rect width="320" height="220" fill="#0b0b0f"/>
  <ellipse cx="160" cy="190" rx="110" ry="12" fill="#ffffff" opacity="0.06"/>
  <rect x="90" y="60" width="140" height="100" rx="14" fill="#1c1c22" stroke="#3f3f46" stroke-width="2"/>
  <path d="M90 74 L160 120 L230 74" fill="none" stroke="#f97316" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="232" cy="58" r="16" fill="#f97316"/>
  <path d="M225 58 L230 63 L240 52" fill="none" stroke="#0b0b0f" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="70" cy="50" r="4" fill="#a1a1aa" opacity="0.5"/><circle cx="262" cy="120" r="3" fill="#a1a1aa" opacity="0.5"/><circle cx="58" cy="140" r="3" fill="#f97316" opacity="0.6"/>
</svg>
''',
"dot-grid-pattern": r'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 220" role="img" aria-label="Dot grid background pattern">
  <defs>
    <pattern id="dots" width="16" height="16" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.4" fill="#ffffff" opacity="0.22"/></pattern>
    <radialGradient id="glow" cx="50%" cy="0%" r="80%"><stop offset="0" stop-color="#f97316" stop-opacity="0.35"/><stop offset="1" stop-color="#f97316" stop-opacity="0"/></radialGradient>
  </defs>
  <rect width="320" height="220" fill="#09090b"/><rect width="320" height="220" fill="url(#dots)"/><rect width="320" height="220" fill="url(#glow)"/>
</svg>
''',
"mesh-gradients": r'''const MESHES = [
  'radial-gradient(at 20% 20%, #f97316 0, transparent 50%), radial-gradient(at 80% 30%, #ec4899 0, transparent 50%), radial-gradient(at 50% 90%, #6366f1 0, transparent 55%), #0a0a0a',
  'radial-gradient(at 10% 80%, #22d3ee 0, transparent 50%), radial-gradient(at 90% 10%, #a3e635 0, transparent 45%), #052e2b',
  'radial-gradient(at 30% 30%, #fde68a 0, transparent 50%), radial-gradient(at 70% 70%, #fb7185 0, transparent 50%), #fff7ed',
];

export default function MeshGradients() {
  return (
    <div className="grid min-h-full grid-cols-1 gap-4 bg-zinc-950 p-6 sm:grid-cols-3">
      {MESHES.map((bg, i) => (
        <div key={i} className="flex h-48 items-end rounded-2xl p-4" style={{ background: bg }}>
          <code className="rounded bg-black/40 px-2 py-1 text-xs text-white">mesh-{i + 1}</code>
        </div>
      ))}
    </div>
  );
}
''',
"icon-set": r'''const ICONS = {
  home: 'M3 11l9-7 9 7v9H15v-6H9v6H3z', search: 'M11 4a7 7 0 1 1 0 14 7 7 0 0 1 0-14zm9 16-4.3-4.3', bell: 'M6 17V11a6 6 0 1 1 12 0v6l2 2H4zm4 3a2 2 0 0 0 4 0',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-8 8a8 8 0 0 1 16 0', chart: 'M4 20V10m6 10V4m6 16v-7m4 7H2', cloud: 'M7 18a5 5 0 1 1 1-9.9A6 6 0 0 1 19.5 10 4 4 0 0 1 18 18z',
  lock: 'M6 11h12v9H6zm3 0V8a3 3 0 0 1 6 0v3', spark: 'M12 3v4m0 10v4M3 12h4m10 0h4M6 6l2.5 2.5m7 7L18 18M6 18l2.5-2.5m7-7L18 6',
};

export default function IconSet() {
  return (
    <div className="grid min-h-full grid-cols-4 content-center gap-3 bg-zinc-950 p-6">
      {Object.entries(ICONS).map(([name, d]) => (
        <figure key={name} className="flex flex-col items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-900 py-4 text-zinc-200">
          <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
          <figcaption className="text-xs text-zinc-500">{name}</figcaption>
        </figure>
      ))}
    </div>
  );
}
''',
"logo-presentation": r'''export default function LogoPresentation() {
  const Mark = ({ c }) => <svg viewBox="0 0 40 40" className="h-12 w-12" aria-hidden="true"><path d="M20 4 36 34H4z" fill={c} /><circle cx="20" cy="25" r="5" fill="#0a0a0a" /></svg>;
  return (
    <div className="grid min-h-full grid-cols-2 gap-px bg-zinc-800">
      {[['bg-zinc-950', '#f97316', 'text-white'], ['bg-white', '#0a0a0a', 'text-zinc-900'], ['bg-orange-500', '#0a0a0a', 'text-black'], ['bg-zinc-200', '#f97316', 'text-zinc-900']].map(([bg, c, t], i) => (
        <div key={i} className={`flex items-center justify-center gap-3 p-10 ${bg}`}><Mark c={c} /><span className={`text-3xl font-bold tracking-tight ${t}`}>Peak</span></div>
      ))}
    </div>
  );
}
''',
"infographic": r'''const DATA = [['Organic', 46, '#f97316'], ['Paid', 28, '#6366f1'], ['Referral', 16, '#10b981'], ['Social', 10, '#ec4899']];

export default function Infographic() {
  let acc = 0;
  return (
    <div className="flex min-h-full flex-wrap items-center justify-center gap-10 bg-zinc-950 p-8 text-white">
      <svg viewBox="0 0 42 42" className="h-48 w-48 -rotate-90" role="img" aria-label="Traffic sources donut chart">
        {DATA.map(([label, v, c]) => { const el = <circle key={label} cx="21" cy="21" r="15.9" fill="none" stroke={c} strokeWidth="6" strokeDasharray={`${v} ${100 - v}`} strokeDashoffset={-acc} />; acc += v; return el; })}
      </svg>
      <ul className="space-y-3">
        {DATA.map(([label, v, c]) => <li key={label} className="flex items-center gap-3"><span className="h-3 w-3 rounded-full" style={{ background: c }} /><span className="w-20 text-zinc-300">{label}</span><b>{v}%</b></li>)}
      </ul>
    </div>
  );
}
''',
# ── design systems ─────────────────────────────────────────────────────────
"token-sheet": r'''const COLORS = [['bg', '#0a0a0b'], ['surface', '#131418'], ['line', '#26272d'], ['ink', '#ededed'], ['muted', '#a0a0a8'], ['accent', '#ff6b00'], ['signal', '#3ddc97'], ['danger', '#ff6369']];
const TYPE = [['Display', 'text-4xl font-bold tracking-tight'], ['Title', 'text-2xl font-semibold'], ['Body', 'text-base'], ['Caption', 'text-xs uppercase tracking-widest']];

export default function TokenSheet() {
  return (
    <div className="min-h-full space-y-8 bg-[#0a0a0b] p-8 text-[#ededed]">
      <section><h2 className="mb-3 text-sm uppercase tracking-widest text-[#a0a0a8]">Colour</h2>
        <div className="grid grid-cols-4 gap-3">{COLORS.map(([n, c]) => <div key={n}><div className="h-14 rounded-xl border border-white/10" style={{ background: c }} /><p className="mt-1 text-xs">{n}</p><code className="text-[10px] text-[#a0a0a8]">{c}</code></div>)}</div>
      </section>
      <section><h2 className="mb-3 text-sm uppercase tracking-widest text-[#a0a0a8]">Type</h2>{TYPE.map(([n, cls]) => <p key={n} className={`${cls} mb-2`}>{n} — The quick brown fox</p>)}</section>
      <section><h2 className="mb-3 text-sm uppercase tracking-widest text-[#a0a0a8]">Radius</h2><div className="flex gap-3">{[6, 10, 16, 999].map((r) => <div key={r} className="h-12 w-16 border border-[#ff6b00]" style={{ borderRadius: r }} />)}</div></section>
    </div>
  );
}
''',
"dark-saas-kit": r'''export default function DarkSaasKit() {
  return (
    <div className="min-h-full space-y-5 bg-black p-8">
      <div className="flex flex-wrap gap-3">
        <button type="button" className="rounded-lg bg-white px-4 py-2 text-sm font-semibold text-black">Primary</button>
        <button type="button" className="rounded-lg border border-white/15 px-4 py-2 text-sm text-white">Secondary</button>
        <span className="rounded-full border border-orange-500/40 bg-orange-500/10 px-3 py-1 text-xs font-semibold text-orange-400">Badge</span>
        <span className="rounded-full bg-emerald-500/15 px-3 py-1 text-xs text-emerald-300">Healthy</span>
      </div>
      <input placeholder="Input" aria-label="Example input" className="w-72 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white outline-none focus:border-orange-500" />
      <div className="grid gap-3 sm:grid-cols-3">{['Card', 'Glass card', 'Accent card'].map((t, i) => (
        <div key={t} className={`rounded-2xl p-5 ${i === 0 ? 'border border-white/10 bg-zinc-900' : i === 1 ? 'border border-white/15 bg-white/5 backdrop-blur' : 'border border-orange-500/40 bg-orange-500/10'}`}><p className="font-semibold text-white">{t}</p><p className="text-sm text-zinc-400">Consistent radius, border and type.</p></div>
      ))}</div>
    </div>
  );
}
''',
}
