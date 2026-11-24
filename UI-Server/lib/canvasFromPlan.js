// lib/canvasFromPlan.js
//
// Canvas.io's starting point: one editable frame per screen in the
// Blueprint.io plan, laid out in a grid, built from the canvas's own
// element types (container, text, button, input, logo) so every part can be
// moved, resized, restyled or deleted like anything else on the canvas.
//
// Coordinates are canvas space, centred on (0, 0) as a whole, so the
// editor's default pan shows the full set at the returned zoom.

const FRAME_W = 960;
const FRAME_H = 620;
const GAP_X = 120;
const GAP_Y = 150;
const COLS = 3;

const THEMES = {
  dark: {
    frame: 'bg-[#0A0A0B] border border-white/10 rounded-2xl overflow-hidden shadow-2xl',
    side: 'bg-[#101114] border-r border-white/10',
    card: 'bg-[#131418] border border-white/10 rounded-xl',
    text: 'text-white',
    muted: 'text-white/50',
    input: 'bg-[#131418] border border-white/10 rounded-lg text-white/60',
    navOn: 'bg-orange-500/15 text-white rounded-lg px-3 text-sm font-semibold',
    nav: 'text-white/55 px-3 text-sm',
    row: 'border-b border-white/10 text-white/70 text-xs px-4',
  },
  light: {
    frame: 'bg-white border border-black/10 rounded-2xl overflow-hidden shadow-2xl',
    side: 'bg-[#F6F6F7] border-r border-black/10',
    card: 'bg-white border border-black/10 rounded-xl',
    text: 'text-[#111113]',
    muted: 'text-black/50',
    input: 'bg-white border border-black/15 rounded-lg text-black/50',
    navOn: 'bg-orange-500/10 text-[#111113] rounded-lg px-3 text-sm font-semibold',
    nav: 'text-black/55 px-3 text-sm',
    row: 'border-b border-black/10 text-black/70 text-xs px-4',
  },
};

// One literal class string per accent (design.js ACCENTS), so Tailwind
// compiles each of them; the plan's chosen accent picks one.
const ACCENT_BTNS = {
  orange: 'bg-[#FF6B00] text-black rounded-lg text-sm font-semibold shadow-lg shadow-orange-500/20',
  blue: 'bg-[#2563EB] text-white rounded-lg text-sm font-semibold shadow-lg shadow-blue-500/20',
  violet: 'bg-[#7C3AED] text-white rounded-lg text-sm font-semibold shadow-lg shadow-violet-500/20',
  green: 'bg-[#16A34A] text-white rounded-lg text-sm font-semibold shadow-lg shadow-green-500/20',
  rose: 'bg-[#E11D48] text-white rounded-lg text-sm font-semibold shadow-lg shadow-rose-500/20',
  teal: 'bg-[#0D9488] text-white rounded-lg text-sm font-semibold shadow-lg shadow-teal-500/20',
};
const accentBtn = (plan) => ACCENT_BTNS[plan.design?.accent] || ACCENT_BTNS.orange;

function slug(s) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'screen';
}

// ─── One app screen: sidebar, top bar, body by page kind ────────────
function appScreen(page, index, plan, ox, oy, t, add) {
  const frame = add({ type: 'container', x: ox, y: oy, width: FRAME_W, height: FRAME_H, style: t.frame, content: '', screen: page.name });
  const kid = (el) => add({ parentId: frame, ...el, x: ox + el.x, y: oy + el.y });

  // Sidebar with the plan's screens
  kid({ type: 'container', x: 0, y: 0, width: 200, height: FRAME_H, style: t.side, content: '' });
  kid({ type: 'logo', x: 20, y: 18, width: 160, height: 36, content: plan.name, style: `${t.text} text-base justify-start` });
  plan.pages
    .filter((p) => p.path !== '/login')
    .slice(0, 7)
    .forEach((p, i) =>
      kid({ type: 'text', x: 14, y: 78 + i * 40, width: 172, height: 32, content: p.name, style: p.name === page.name ? t.navOn : t.nav })
    );

  // Top bar
  kid({ type: 'text', x: 232, y: 24, width: 360, height: 40, content: page.name, style: `${t.text} text-2xl font-bold` });
  kid({ type: 'input', x: 610, y: 26, width: 210, height: 38, content: 'Search…', style: t.input });
  kid({ type: 'button', x: 834, y: 26, width: 100, height: 38, content: 'New', style: accentBtn(plan) });

  const isDashboard = index === 0 || /dashboard|home|overview/i.test(page.name);
  const isSettings = /settings|profile/i.test(page.name);

  if (isDashboard) {
    const kpis = ['Revenue', 'Customers', 'Open deals', 'Churn'];
    kpis.forEach((k, i) => {
      const x = 232 + i * 178;
      kid({ type: 'container', x, y: 88, width: 164, height: 92, style: t.card, content: '' });
      kid({ type: 'text', x: x + 14, y: 98, width: 136, height: 20, content: k, style: `${t.muted} text-xs` });
      kid({ type: 'text', x: x + 14, y: 122, width: 136, height: 40, content: ['$84,210', '2,318', '146', '1.8%'][i], style: `${t.text} text-2xl font-bold` });
    });
    kid({ type: 'container', x: 232, y: 196, width: 440, height: 220, style: t.card, content: '' });
    kid({ type: 'text', x: 248, y: 208, width: 300, height: 24, content: 'Revenue · last 12 months', style: `${t.text} text-sm font-semibold` });
    kid({ type: 'container', x: 248, y: 244, width: 408, height: 156, style: 'bg-gradient-to-t from-orange-500/30 to-transparent rounded-lg border-b-2 border-orange-500', content: '' });
    kid({ type: 'container', x: 688, y: 196, width: 244, height: 220, style: t.card, content: '' });
    kid({ type: 'text', x: 704, y: 208, width: 200, height: 24, content: 'Recent activity', style: `${t.text} text-sm font-semibold` });
    ['Deal closed · Northwind', 'New customer · Globex', 'Invoice paid · Initech'].forEach((a, i) =>
      kid({ type: 'text', x: 704, y: 244 + i * 50, width: 212, height: 40, content: a, style: `${t.muted} text-xs` })
    );
    kid({ type: 'container', x: 232, y: 432, width: 700, height: 164, style: t.card, content: '' });
    kid({ type: 'text', x: 248, y: 444, width: 300, height: 24, content: 'Latest records', style: `${t.text} text-sm font-semibold` });
    ['Ava Thompson · Northwind Labs · Active · $12,400', 'Rohan Mehta · Globex Systems · Active · $9,850', 'Lena Fischer · Initech GmbH · Trial · $4,200'].forEach((r, i) =>
      kid({ type: 'text', x: 232, y: 478 + i * 36, width: 700, height: 34, content: r, style: t.row })
    );
    return;
  }

  if (isSettings) {
    ['Profile', 'Team & roles', 'Billing'].forEach((s, i) => {
      const y = 96 + i * 164;
      kid({ type: 'container', x: 232, y, width: 700, height: 146, style: t.card, content: '' });
      kid({ type: 'text', x: 252, y: y + 14, width: 300, height: 26, content: s, style: `${t.text} text-base font-semibold` });
      kid({ type: 'input', x: 252, y: y + 56, width: 320, height: 40, content: i === 0 ? 'Your name' : i === 1 ? 'Invite by email' : 'Plan: Pro', style: t.input });
      kid({ type: 'button', x: 800, y: y + 56, width: 112, height: 40, content: 'Save', style: accentBtn(plan) });
    });
    return;
  }

  // A records screen: filters + table
  const entity = plan.dev.entities.find((e) => e.name.toLowerCase() === page.name.toLowerCase());
  const cols = (entity?.fields || ['name', 'status', 'owner', 'updated']).filter((f) => !/^id$|Hash$|Id$/.test(f)).slice(0, 4);
  kid({ type: 'input', x: 232, y: 88, width: 240, height: 38, content: 'Filter…', style: t.input });
  kid({ type: 'text', x: 488, y: 88, width: 160, height: 38, content: 'Status: All', style: `${t.muted} text-sm` });
  kid({ type: 'container', x: 232, y: 142, width: 700, height: 454, style: t.card, content: '' });
  kid({ type: 'text', x: 232, y: 150, width: 700, height: 34, content: cols.map((c) => c.toUpperCase()).join('      '), style: `${t.muted} text-[10px] tracking-widest px-4 font-mono` });
  for (let r = 0; r < 8; r++) {
    kid({ type: 'text', x: 232, y: 188 + r * 50, width: 700, height: 48, content: `${page.name.replace(/s$/, '')} ${r + 1}  ·  ${cols.slice(1).map(() => '—').join('  ·  ')}`, style: t.row });
  }
}

// ─── One site screen (content sites): nav, hero, sections ───────────
function siteScreen(page, index, plan, ox, oy, t, add) {
  const frame = add({ type: 'container', x: ox, y: oy, width: FRAME_W, height: FRAME_H, style: t.frame, content: '', screen: page.name });
  const kid = (el) => add({ parentId: frame, ...el, x: ox + el.x, y: oy + el.y });
  kid({ type: 'logo', x: 32, y: 20, width: 180, height: 36, content: plan.name, style: `${t.text} justify-start` });
  plan.pages.slice(0, 5).forEach((p, i) => kid({ type: 'text', x: 470 + i * 92, y: 24, width: 88, height: 28, content: p.name, style: p.name === page.name ? `${t.text} text-sm font-semibold` : `${t.muted} text-sm` }));
  kid({ type: 'text', x: 80, y: 130, width: 800, height: 120, content: index === 0 ? plan.overview.description.split(' — ')[0] : page.name, style: `${t.text} text-5xl font-extrabold text-center` });
  kid({ type: 'text', x: 180, y: 262, width: 600, height: 60, content: plan.overview.objective, style: `${t.muted} text-lg text-center` });
  kid({ type: 'button', x: 400, y: 340, width: 160, height: 48, content: 'Get started', style: accentBtn(plan) });
  (page.sections.length ? page.sections : ['Section', 'Section', 'Section']).slice(0, 3).forEach((s, i) => {
    kid({ type: 'container', x: 64 + i * 284, y: 430, width: 264, height: 150, style: t.card, content: '' });
    kid({ type: 'text', x: 84 + i * 284, y: 446, width: 224, height: 28, content: s, style: `${t.text} text-base font-semibold` });
  });
}

/**
 * elementsFromPlan(plan) → { elements, screens, zoom }
 */
export function elementsFromPlan(plan) {
  const theme = THEMES[plan.design?.theme === 'light' ? 'light' : 'dark'];
  const pages = (plan.pages.length ? plan.pages : [{ name: 'Home', path: '/', sections: [] }]).slice(0, 9);
  const cols = Math.min(COLS, pages.length);
  const rows = Math.ceil(pages.length / cols);
  const totalW = cols * FRAME_W + (cols - 1) * GAP_X;
  const totalH = rows * FRAME_H + (rows - 1) * GAP_Y;

  const elements = [];
  let n = 0;
  const add = (el) => {
    const id = el.id || `${el.type}-bp-${n++}`;
    elements.push({ locked: false, content: '', ...el, id });
    return id;
  };

  const screens = pages.map((page, i) => {
    const ox = -totalW / 2 + (i % cols) * (FRAME_W + GAP_X);
    const oy = -totalH / 2 + Math.floor(i / cols) * (FRAME_H + GAP_Y);
    // Screen name above the frame, like an artboard label.
    add({ type: 'text', x: ox, y: oy - 44, width: 480, height: 32, content: `${page.name}  ·  ${page.path}`, style: 'text-neutral-500 text-lg font-medium font-mono' });
    const build = plan.type === 'CONTENT_SITE' ? siteScreen : appScreen;
    build(page, i, plan, ox, oy, theme, add);
    return { name: page.name, path: page.path, id: slug(page.name) };
  });

  // Fit the whole grid on a ~1100 × 760 viewport.
  const zoom = Math.max(0.2, Math.min(1, Math.min(1100 / totalW, 720 / (totalH + 60))));
  return { elements, screens, zoom: Math.round(zoom * 100) / 100 };
}
