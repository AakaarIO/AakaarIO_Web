<<<<<<< HEAD
// Extra elements for the Elements panel: more shapes, lines & arrows,
// gradient blocks and common UI controls. Same item shape as SHAPES /
// UI_ITEMS in insert.js. Non-rectangular shapes use `clipPath` in `css`,
// which the canvas applies inline and the code export keeps as a style, so
// they look the same on the canvas and in generated code.

const ACC = 'var(--c-main, #ff6b00)';
const ACC_SOFT = 'color-mix(in srgb, var(--c-main, #ff6b00) 14%, transparent)';
const SHAPE_FILL = '#8b95a5';

const el = (type, x, y, width, height, content, css) => ({ type, x, y, width, height, content: content ?? '', style: '', css: css || {} });
const box = (x, y, w, h, css) => el('container', x, y, w, h, '', css);
const txt = (x, y, w, h, content, css) => el('text', x, y, w, h, content, { lineHeight: 1.3, ...css });

const shape = (key, name, w, h, css) => ({ key: `shape-${key}`, name, type: 'container', width: w, height: h, style: '', content: '', css: { background: SHAPE_FILL, ...css } });
const clip = (key, name, w, h, polygon) => shape(key, name, w, h, { clipPath: `polygon(${polygon})` });
const group = (key, name, w, h, css, elements) => ({ key, name, type: 'container', width: w, height: h, style: '', content: '', css, elements });

// --- More shapes --------------------------------------------------------------
export const MORE_SHAPES = [
  clip('triangle', 'Triangle', 200, 180, '50% 0, 100% 100%, 0 100%'),
  clip('diamond', 'Diamond', 180, 180, '50% 0, 100% 50%, 50% 100%, 0 50%'),
  clip('pentagon', 'Pentagon', 190, 180, '50% 0, 100% 38%, 82% 100%, 18% 100%, 0 38%'),
  clip('hexagon', 'Hexagon', 200, 176, '25% 0, 75% 0, 100% 50%, 75% 100%, 25% 100%, 0 50%'),
  clip('star', 'Star', 190, 180, '50% 0%, 61% 35%, 98% 35%, 68% 57%, 79% 91%, 50% 70%, 21% 91%, 32% 57%, 2% 35%, 39% 35%'),
  clip('arrow-right', 'Arrow', 220, 130, '0 30%, 62% 30%, 62% 0, 100% 50%, 62% 100%, 62% 70%, 0 70%'),
  clip('chevron', 'Chevron', 200, 140, '0 0, 72% 0, 100% 50%, 72% 100%, 0 100%, 28% 50%'),
  clip('plus', 'Cross', 170, 170, '35% 0, 65% 0, 65% 35%, 100% 35%, 100% 65%, 65% 65%, 65% 100%, 35% 100%, 35% 65%, 0 65%, 0 35%, 35% 35%'),
  clip('parallelogram', 'Parallelogram', 240, 140, '22% 0, 100% 0, 78% 100%, 0 100%'),
  shape('ring', 'Ring', 180, 180, { background: 'transparent', borderWidth: 18, borderStyle: 'solid', borderColor: SHAPE_FILL, borderRadius: 9999 }),
  shape('blob', 'Blob', 220, 200, { borderRadius: '60% 40% 30% 70% / 60% 30% 70% 40%' }),
  shape('half-circle', 'Half circle', 220, 110, { borderRadius: '220px 220px 0 0' }),
  group('shape-bubble', 'Speech bubble', 240, 170, {}, [
    box(0, 0, 240, 140, { background: SHAPE_FILL, borderRadius: 22 }),
    box(36, 134, 36, 36, { background: SHAPE_FILL, clipPath: 'polygon(0 0, 100% 0, 0 100%)' }),
  ]),
];

// --- Lines & arrows -------------------------------------------------------------
export const LINES = [
  shape('line', 'Line', 320, 3, { background: '#334155', borderRadius: 2 }),
  shape('line-thick', 'Thick line', 320, 8, { background: '#334155', borderRadius: 4 }),
  shape('line-dashed', 'Dashed line', 320, 3, { background: 'repeating-linear-gradient(90deg, #334155 0 14px, transparent 14px 24px)' }),
  shape('line-dotted', 'Dotted line', 320, 4, { background: 'radial-gradient(circle, #334155 1.6px, transparent 2px) 0 50% / 12px 4px repeat-x' }),
  shape('line-vertical', 'Vertical line', 3, 220, { background: '#334155', borderRadius: 2 }),
  group('line-arrow', 'Arrow line', 320, 24, {}, [
    box(0, 10, 300, 4, { background: '#334155', borderRadius: 2 }),
    box(296, 0, 24, 24, { background: '#334155', clipPath: 'polygon(0 0, 100% 50%, 0 100%)' }),
  ]),
  group('line-double-arrow', 'Double arrow', 320, 24, {}, [
    box(0, 0, 24, 24, { background: '#334155', clipPath: 'polygon(100% 0, 0 50%, 100% 100%)' }),
    box(20, 10, 280, 4, { background: '#334155', borderRadius: 2 }),
    box(296, 0, 24, 24, { background: '#334155', clipPath: 'polygon(0 0, 100% 50%, 0 100%)' }),
  ]),
  group('divider-label', 'Divider with label', 360, 24, {}, [
    box(0, 11, 130, 2, { background: '#e2e8f0' }),
    txt(130, 2, 100, 20, 'OR', { fontSize: 12, fontWeight: 700, color: '#94a3b8', textAlign: 'center', letterSpacing: '0.12em' }),
    box(230, 11, 130, 2, { background: '#e2e8f0' }),
  ]),
];

// --- Gradient blocks ----------------------------------------------------------
export const GRADIENTS = [
  shape('grad-brand', 'Brand glow', 260, 180, { background: `linear-gradient(135deg, ${ACC}, #7c3aed)`, borderRadius: 20 }),
  shape('grad-sunset', 'Sunset', 260, 180, { background: 'linear-gradient(135deg, #f97316, #ec4899)', borderRadius: 20 }),
  shape('grad-ocean', 'Ocean', 260, 180, { background: 'linear-gradient(135deg, #06b6d4, #3b82f6)', borderRadius: 20 }),
  shape('grad-forest', 'Forest', 260, 180, { background: 'linear-gradient(135deg, #22c55e, #0f766e)', borderRadius: 20 }),
  shape('grad-mesh', 'Mesh', 260, 180, { background: 'radial-gradient(at 20% 20%, #fde68a, transparent 50%), radial-gradient(at 80% 30%, #f9a8d4, transparent 50%), radial-gradient(at 50% 90%, #93c5fd, transparent 55%), #ffffff', borderRadius: 20 }),
  shape('grad-night', 'Night', 260, 180, { background: 'linear-gradient(160deg, #0f172a, #1e1b4b 60%, #312e81)', borderRadius: 20 }),
];

// --- UI controls ----------------------------------------------------------------
const T = { text: '#0f172a', muted: '#64748b', border: '#e2e8f0', surface: '#ffffff', raised: '#f8fafc' };
export const UI_CONTROLS = [
  group('ui-badge', 'Badge', 96, 28, { background: ACC_SOFT, borderRadius: 999 }, [txt(0, 6, 96, 16, 'New', { fontSize: 12, fontWeight: 700, color: ACC, textAlign: 'center' })]),
  group('ui-badge-status', 'Status badge', 120, 28, { background: 'rgba(34,197,94,0.14)', borderRadius: 999 }, [
    box(14, 10, 8, 8, { background: '#22c55e', borderRadius: 999 }),
    txt(28, 6, 84, 16, 'Active', { fontSize: 12, fontWeight: 700, color: '#15803d' }),
  ]),
  group('ui-chip', 'Chip', 130, 36, { background: T.raised, borderWidth: 1, borderStyle: 'solid', borderColor: T.border, borderRadius: 999 }, [
    txt(16, 9, 80, 18, 'Design', { fontSize: 14, fontWeight: 500, color: T.text }),
    txt(100, 7, 20, 20, '×', { fontSize: 18, color: T.muted, textAlign: 'center' }),
  ]),
  group('ui-avatar', 'Avatar', 64, 64, { background: ACC, borderRadius: 999 }, [txt(0, 19, 64, 26, 'AM', { fontSize: 22, fontWeight: 700, color: '#ffffff', textAlign: 'center' })]),
  group('ui-avatar-group', 'Avatar group', 160, 48, {}, [
    ...['#6366f1', '#ec4899', '#14b8a6', '#f59e0b'].map((c, i) => box(i * 30, 0, 48, 48, { background: c, borderRadius: 999, borderWidth: 3, borderStyle: 'solid', borderColor: '#ffffff' })),
    txt(118, 14, 42, 20, '+12', { fontSize: 14, fontWeight: 700, color: T.muted }),
  ]),
  group('ui-toggle-on', 'Toggle · on', 56, 32, { background: ACC, borderRadius: 999 }, [box(28, 4, 24, 24, { background: '#ffffff', borderRadius: 999, boxShadow: '0 1px 3px rgba(0,0,0,0.2)' })]),
  group('ui-toggle-off', 'Toggle · off', 56, 32, { background: '#cbd5e1', borderRadius: 999 }, [box(4, 4, 24, 24, { background: '#ffffff', borderRadius: 999, boxShadow: '0 1px 3px rgba(0,0,0,0.2)' })]),
  group('ui-checkbox', 'Checkbox', 220, 28, {}, [
    box(0, 2, 24, 24, { background: ACC, borderRadius: 6 }),
    txt(0, 2, 24, 24, '✓', { fontSize: 16, fontWeight: 800, color: '#ffffff', textAlign: 'center', lineHeight: 1.5 }),
    txt(36, 4, 184, 20, 'Remember me', { fontSize: 15, color: T.text }),
  ]),
  group('ui-radio', 'Radio', 220, 28, {}, [
    box(0, 2, 24, 24, { background: 'transparent', borderWidth: 2, borderStyle: 'solid', borderColor: ACC, borderRadius: 999 }),
    box(6, 8, 12, 12, { background: ACC, borderRadius: 999 }),
    txt(36, 4, 184, 20, 'Monthly billing', { fontSize: 15, color: T.text }),
  ]),
  group('ui-progress', 'Progress bar', 320, 40, {}, [
    txt(0, 0, 200, 18, 'Uploading…', { fontSize: 13, fontWeight: 600, color: T.text }),
    txt(260, 0, 60, 18, '68%', { fontSize: 13, fontWeight: 600, color: T.muted, textAlign: 'right' }),
    box(0, 28, 320, 8, { background: '#e2e8f0', borderRadius: 999 }),
    box(0, 28, 218, 8, { background: ACC, borderRadius: 999 }),
  ]),
  group('ui-slider', 'Slider', 320, 24, {}, [
    box(0, 10, 320, 4, { background: '#e2e8f0', borderRadius: 999 }),
    box(0, 10, 190, 4, { background: ACC, borderRadius: 999 }),
    box(178, 0, 24, 24, { background: '#ffffff', borderWidth: 2, borderStyle: 'solid', borderColor: ACC, borderRadius: 999 }),
  ]),
  group('ui-search', 'Search bar', 340, 48, { background: T.raised, borderWidth: 1, borderStyle: 'solid', borderColor: T.border, borderRadius: 12 }, [
    txt(16, 13, 24, 22, '⌕', { fontSize: 20, color: T.muted }),
    txt(46, 14, 220, 20, 'Search anything…', { fontSize: 15, color: T.muted }),
    box(284, 12, 40, 24, { background: '#ffffff', borderWidth: 1, borderStyle: 'solid', borderColor: T.border, borderRadius: 6 }),
    txt(284, 14, 40, 20, '⌘K', { fontSize: 12, fontWeight: 600, color: T.muted, textAlign: 'center' }),
  ]),
  group('ui-tabs', 'Tabs', 360, 44, { background: '#f1f5f9', borderRadius: 12 }, [
    box(4, 4, 116, 36, { background: '#ffffff', borderRadius: 9, boxShadow: '0 1px 3px rgba(15,23,42,0.1)' }),
    txt(4, 13, 116, 20, 'Overview', { fontSize: 14, fontWeight: 600, color: T.text, textAlign: 'center' }),
    txt(120, 13, 120, 20, 'Activity', { fontSize: 14, fontWeight: 500, color: T.muted, textAlign: 'center' }),
    txt(240, 13, 116, 20, 'Settings', { fontSize: 14, fontWeight: 500, color: T.muted, textAlign: 'center' }),
  ]),
  group('ui-breadcrumb', 'Breadcrumb', 320, 22, {}, [txt(0, 2, 320, 20, 'Home  /  Projects  /  Dashboard', { fontSize: 14, color: T.muted })]),
  group('ui-alert', 'Alert', 400, 76, { background: 'rgba(34,197,94,0.1)', borderWidth: 1, borderStyle: 'solid', borderColor: 'rgba(34,197,94,0.35)', borderRadius: 14 }, [
    txt(18, 16, 24, 24, '✓', { fontSize: 18, fontWeight: 800, color: '#16a34a' }),
    txt(48, 14, 330, 22, 'Changes saved', { fontSize: 15, fontWeight: 700, color: '#14532d' }),
    txt(48, 38, 330, 20, 'Your project was published successfully.', { fontSize: 13, color: '#166534' }),
  ]),
  group('ui-toast', 'Toast', 340, 60, { background: '#111113', borderRadius: 14, boxShadow: '0 12px 30px rgba(0,0,0,0.25)' }, [
    box(18, 22, 16, 16, { background: ACC, borderRadius: 999 }),
    txt(46, 19, 200, 22, 'Link copied to clipboard', { fontSize: 14, fontWeight: 500, color: '#ffffff' }),
    txt(266, 19, 60, 22, 'Undo', { fontSize: 14, fontWeight: 700, color: ACC, textAlign: 'right' }),
  ]),
  group('ui-tooltip', 'Tooltip', 180, 56, {}, [
    box(0, 0, 180, 44, { background: '#111113', borderRadius: 10 }),
    txt(0, 12, 180, 20, 'Copy to clipboard', { fontSize: 13, fontWeight: 500, color: '#ffffff', textAlign: 'center' }),
    box(82, 42, 16, 12, { background: '#111113', clipPath: 'polygon(0 0, 100% 0, 50% 100%)' }),
  ]),
  group('ui-stepper', 'Stepper', 400, 52, {}, [
    ...[0, 1, 2].flatMap((i) => [
      box(20 + i * 160, 0, 32, 32, { background: i < 2 ? ACC : '#e2e8f0', borderRadius: 999 }),
      txt(20 + i * 160, 6, 32, 20, i < 1 ? '✓' : String(i + 1), { fontSize: 14, fontWeight: 700, color: i < 2 ? '#ffffff' : T.muted, textAlign: 'center' }),
      txt(i * 160, 36, 72, 16, ['Account', 'Details', 'Review'][i], { fontSize: 12, fontWeight: 600, color: i < 2 ? T.text : T.muted, textAlign: 'center' }),
      ...(i < 2 ? [box(60 + i * 160, 15, 112, 3, { background: i < 1 ? ACC : '#e2e8f0', borderRadius: 2 })] : []),
    ]),
  ]),
  group('ui-rating', 'Rating', 170, 28, {}, [txt(0, 2, 170, 26, '★★★★☆', { fontSize: 24, color: '#f59e0b', letterSpacing: '0.08em' })]),
  group('ui-pagination', 'Pagination', 300, 40, {}, [
    ...['‹', '1', '2', '3', '›'].flatMap((p, i) => [
      box(i * 60, 0, 40, 40, i === 1 ? { background: ACC, borderRadius: 10 } : { background: '#ffffff', borderWidth: 1, borderStyle: 'solid', borderColor: T.border, borderRadius: 10 }),
      txt(i * 60, 10, 40, 20, p, { fontSize: 14, fontWeight: 600, color: i === 1 ? '#ffffff' : T.text, textAlign: 'center' }),
    ]),
  ]),
].map((item) => ({ ...item, key: item.key || `ui-${item.name}` }));
=======
// Extra elements for the Elements panel: more shapes, lines & arrows,
// gradient blocks and common UI controls. Same item shape as SHAPES /
// UI_ITEMS in insert.js. Non-rectangular shapes use `clipPath` in `css`,
// which the canvas applies inline and the code export keeps as a style, so
// they look the same on the canvas and in generated code.

const ACC = 'var(--c-main, #ff6b00)';
const ACC_SOFT = 'color-mix(in srgb, var(--c-main, #ff6b00) 14%, transparent)';
const SHAPE_FILL = '#8b95a5';

const el = (type, x, y, width, height, content, css) => ({ type, x, y, width, height, content: content ?? '', style: '', css: css || {} });
const box = (x, y, w, h, css) => el('container', x, y, w, h, '', css);
const txt = (x, y, w, h, content, css) => el('text', x, y, w, h, content, { lineHeight: 1.3, ...css });

const shape = (key, name, w, h, css) => ({ key: `shape-${key}`, name, type: 'container', width: w, height: h, style: '', content: '', css: { background: SHAPE_FILL, ...css } });
const clip = (key, name, w, h, polygon) => shape(key, name, w, h, { clipPath: `polygon(${polygon})` });
const group = (key, name, w, h, css, elements) => ({ key, name, type: 'container', width: w, height: h, style: '', content: '', css, elements });

// --- More shapes --------------------------------------------------------------
export const MORE_SHAPES = [
  clip('triangle', 'Triangle', 200, 180, '50% 0, 100% 100%, 0 100%'),
  clip('diamond', 'Diamond', 180, 180, '50% 0, 100% 50%, 50% 100%, 0 50%'),
  clip('pentagon', 'Pentagon', 190, 180, '50% 0, 100% 38%, 82% 100%, 18% 100%, 0 38%'),
  clip('hexagon', 'Hexagon', 200, 176, '25% 0, 75% 0, 100% 50%, 75% 100%, 25% 100%, 0 50%'),
  clip('star', 'Star', 190, 180, '50% 0%, 61% 35%, 98% 35%, 68% 57%, 79% 91%, 50% 70%, 21% 91%, 32% 57%, 2% 35%, 39% 35%'),
  clip('arrow-right', 'Arrow', 220, 130, '0 30%, 62% 30%, 62% 0, 100% 50%, 62% 100%, 62% 70%, 0 70%'),
  clip('chevron', 'Chevron', 200, 140, '0 0, 72% 0, 100% 50%, 72% 100%, 0 100%, 28% 50%'),
  clip('plus', 'Cross', 170, 170, '35% 0, 65% 0, 65% 35%, 100% 35%, 100% 65%, 65% 65%, 65% 100%, 35% 100%, 35% 65%, 0 65%, 0 35%, 35% 35%'),
  clip('parallelogram', 'Parallelogram', 240, 140, '22% 0, 100% 0, 78% 100%, 0 100%'),
  shape('ring', 'Ring', 180, 180, { background: 'transparent', borderWidth: 18, borderStyle: 'solid', borderColor: SHAPE_FILL, borderRadius: 9999 }),
  shape('blob', 'Blob', 220, 200, { borderRadius: '60% 40% 30% 70% / 60% 30% 70% 40%' }),
  shape('half-circle', 'Half circle', 220, 110, { borderRadius: '220px 220px 0 0' }),
  group('shape-bubble', 'Speech bubble', 240, 170, {}, [
    box(0, 0, 240, 140, { background: SHAPE_FILL, borderRadius: 22 }),
    box(36, 134, 36, 36, { background: SHAPE_FILL, clipPath: 'polygon(0 0, 100% 0, 0 100%)' }),
  ]),
];

// --- Lines & arrows -------------------------------------------------------------
export const LINES = [
  shape('line', 'Line', 320, 3, { background: '#334155', borderRadius: 2 }),
  shape('line-thick', 'Thick line', 320, 8, { background: '#334155', borderRadius: 4 }),
  shape('line-dashed', 'Dashed line', 320, 3, { background: 'repeating-linear-gradient(90deg, #334155 0 14px, transparent 14px 24px)' }),
  shape('line-dotted', 'Dotted line', 320, 4, { background: 'radial-gradient(circle, #334155 1.6px, transparent 2px) 0 50% / 12px 4px repeat-x' }),
  shape('line-vertical', 'Vertical line', 3, 220, { background: '#334155', borderRadius: 2 }),
  group('line-arrow', 'Arrow line', 320, 24, {}, [
    box(0, 10, 300, 4, { background: '#334155', borderRadius: 2 }),
    box(296, 0, 24, 24, { background: '#334155', clipPath: 'polygon(0 0, 100% 50%, 0 100%)' }),
  ]),
  group('line-double-arrow', 'Double arrow', 320, 24, {}, [
    box(0, 0, 24, 24, { background: '#334155', clipPath: 'polygon(100% 0, 0 50%, 100% 100%)' }),
    box(20, 10, 280, 4, { background: '#334155', borderRadius: 2 }),
    box(296, 0, 24, 24, { background: '#334155', clipPath: 'polygon(0 0, 100% 50%, 0 100%)' }),
  ]),
  group('divider-label', 'Divider with label', 360, 24, {}, [
    box(0, 11, 130, 2, { background: '#e2e8f0' }),
    txt(130, 2, 100, 20, 'OR', { fontSize: 12, fontWeight: 700, color: '#94a3b8', textAlign: 'center', letterSpacing: '0.12em' }),
    box(230, 11, 130, 2, { background: '#e2e8f0' }),
  ]),
];

// --- Gradient blocks ----------------------------------------------------------
export const GRADIENTS = [
  shape('grad-brand', 'Brand glow', 260, 180, { background: `linear-gradient(135deg, ${ACC}, #7c3aed)`, borderRadius: 20 }),
  shape('grad-sunset', 'Sunset', 260, 180, { background: 'linear-gradient(135deg, #f97316, #ec4899)', borderRadius: 20 }),
  shape('grad-ocean', 'Ocean', 260, 180, { background: 'linear-gradient(135deg, #06b6d4, #3b82f6)', borderRadius: 20 }),
  shape('grad-forest', 'Forest', 260, 180, { background: 'linear-gradient(135deg, #22c55e, #0f766e)', borderRadius: 20 }),
  shape('grad-mesh', 'Mesh', 260, 180, { background: 'radial-gradient(at 20% 20%, #fde68a, transparent 50%), radial-gradient(at 80% 30%, #f9a8d4, transparent 50%), radial-gradient(at 50% 90%, #93c5fd, transparent 55%), #ffffff', borderRadius: 20 }),
  shape('grad-night', 'Night', 260, 180, { background: 'linear-gradient(160deg, #0f172a, #1e1b4b 60%, #312e81)', borderRadius: 20 }),
];

// --- UI controls ----------------------------------------------------------------
const T = { text: '#0f172a', muted: '#64748b', border: '#e2e8f0', surface: '#ffffff', raised: '#f8fafc' };
export const UI_CONTROLS = [
  group('ui-badge', 'Badge', 96, 28, { background: ACC_SOFT, borderRadius: 999 }, [txt(0, 6, 96, 16, 'New', { fontSize: 12, fontWeight: 700, color: ACC, textAlign: 'center' })]),
  group('ui-badge-status', 'Status badge', 120, 28, { background: 'rgba(34,197,94,0.14)', borderRadius: 999 }, [
    box(14, 10, 8, 8, { background: '#22c55e', borderRadius: 999 }),
    txt(28, 6, 84, 16, 'Active', { fontSize: 12, fontWeight: 700, color: '#15803d' }),
  ]),
  group('ui-chip', 'Chip', 130, 36, { background: T.raised, borderWidth: 1, borderStyle: 'solid', borderColor: T.border, borderRadius: 999 }, [
    txt(16, 9, 80, 18, 'Design', { fontSize: 14, fontWeight: 500, color: T.text }),
    txt(100, 7, 20, 20, '×', { fontSize: 18, color: T.muted, textAlign: 'center' }),
  ]),
  group('ui-avatar', 'Avatar', 64, 64, { background: ACC, borderRadius: 999 }, [txt(0, 19, 64, 26, 'AM', { fontSize: 22, fontWeight: 700, color: '#ffffff', textAlign: 'center' })]),
  group('ui-avatar-group', 'Avatar group', 160, 48, {}, [
    ...['#6366f1', '#ec4899', '#14b8a6', '#f59e0b'].map((c, i) => box(i * 30, 0, 48, 48, { background: c, borderRadius: 999, borderWidth: 3, borderStyle: 'solid', borderColor: '#ffffff' })),
    txt(118, 14, 42, 20, '+12', { fontSize: 14, fontWeight: 700, color: T.muted }),
  ]),
  group('ui-toggle-on', 'Toggle · on', 56, 32, { background: ACC, borderRadius: 999 }, [box(28, 4, 24, 24, { background: '#ffffff', borderRadius: 999, boxShadow: '0 1px 3px rgba(0,0,0,0.2)' })]),
  group('ui-toggle-off', 'Toggle · off', 56, 32, { background: '#cbd5e1', borderRadius: 999 }, [box(4, 4, 24, 24, { background: '#ffffff', borderRadius: 999, boxShadow: '0 1px 3px rgba(0,0,0,0.2)' })]),
  group('ui-checkbox', 'Checkbox', 220, 28, {}, [
    box(0, 2, 24, 24, { background: ACC, borderRadius: 6 }),
    txt(0, 2, 24, 24, '✓', { fontSize: 16, fontWeight: 800, color: '#ffffff', textAlign: 'center', lineHeight: 1.5 }),
    txt(36, 4, 184, 20, 'Remember me', { fontSize: 15, color: T.text }),
  ]),
  group('ui-radio', 'Radio', 220, 28, {}, [
    box(0, 2, 24, 24, { background: 'transparent', borderWidth: 2, borderStyle: 'solid', borderColor: ACC, borderRadius: 999 }),
    box(6, 8, 12, 12, { background: ACC, borderRadius: 999 }),
    txt(36, 4, 184, 20, 'Monthly billing', { fontSize: 15, color: T.text }),
  ]),
  group('ui-progress', 'Progress bar', 320, 40, {}, [
    txt(0, 0, 200, 18, 'Uploading…', { fontSize: 13, fontWeight: 600, color: T.text }),
    txt(260, 0, 60, 18, '68%', { fontSize: 13, fontWeight: 600, color: T.muted, textAlign: 'right' }),
    box(0, 28, 320, 8, { background: '#e2e8f0', borderRadius: 999 }),
    box(0, 28, 218, 8, { background: ACC, borderRadius: 999 }),
  ]),
  group('ui-slider', 'Slider', 320, 24, {}, [
    box(0, 10, 320, 4, { background: '#e2e8f0', borderRadius: 999 }),
    box(0, 10, 190, 4, { background: ACC, borderRadius: 999 }),
    box(178, 0, 24, 24, { background: '#ffffff', borderWidth: 2, borderStyle: 'solid', borderColor: ACC, borderRadius: 999 }),
  ]),
  group('ui-search', 'Search bar', 340, 48, { background: T.raised, borderWidth: 1, borderStyle: 'solid', borderColor: T.border, borderRadius: 12 }, [
    txt(16, 13, 24, 22, '⌕', { fontSize: 20, color: T.muted }),
    txt(46, 14, 220, 20, 'Search anything…', { fontSize: 15, color: T.muted }),
    box(284, 12, 40, 24, { background: '#ffffff', borderWidth: 1, borderStyle: 'solid', borderColor: T.border, borderRadius: 6 }),
    txt(284, 14, 40, 20, '⌘K', { fontSize: 12, fontWeight: 600, color: T.muted, textAlign: 'center' }),
  ]),
  group('ui-tabs', 'Tabs', 360, 44, { background: '#f1f5f9', borderRadius: 12 }, [
    box(4, 4, 116, 36, { background: '#ffffff', borderRadius: 9, boxShadow: '0 1px 3px rgba(15,23,42,0.1)' }),
    txt(4, 13, 116, 20, 'Overview', { fontSize: 14, fontWeight: 600, color: T.text, textAlign: 'center' }),
    txt(120, 13, 120, 20, 'Activity', { fontSize: 14, fontWeight: 500, color: T.muted, textAlign: 'center' }),
    txt(240, 13, 116, 20, 'Settings', { fontSize: 14, fontWeight: 500, color: T.muted, textAlign: 'center' }),
  ]),
  group('ui-breadcrumb', 'Breadcrumb', 320, 22, {}, [txt(0, 2, 320, 20, 'Home  /  Projects  /  Dashboard', { fontSize: 14, color: T.muted })]),
  group('ui-alert', 'Alert', 400, 76, { background: 'rgba(34,197,94,0.1)', borderWidth: 1, borderStyle: 'solid', borderColor: 'rgba(34,197,94,0.35)', borderRadius: 14 }, [
    txt(18, 16, 24, 24, '✓', { fontSize: 18, fontWeight: 800, color: '#16a34a' }),
    txt(48, 14, 330, 22, 'Changes saved', { fontSize: 15, fontWeight: 700, color: '#14532d' }),
    txt(48, 38, 330, 20, 'Your project was published successfully.', { fontSize: 13, color: '#166534' }),
  ]),
  group('ui-toast', 'Toast', 340, 60, { background: '#111113', borderRadius: 14, boxShadow: '0 12px 30px rgba(0,0,0,0.25)' }, [
    box(18, 22, 16, 16, { background: ACC, borderRadius: 999 }),
    txt(46, 19, 200, 22, 'Link copied to clipboard', { fontSize: 14, fontWeight: 500, color: '#ffffff' }),
    txt(266, 19, 60, 22, 'Undo', { fontSize: 14, fontWeight: 700, color: ACC, textAlign: 'right' }),
  ]),
  group('ui-tooltip', 'Tooltip', 180, 56, {}, [
    box(0, 0, 180, 44, { background: '#111113', borderRadius: 10 }),
    txt(0, 12, 180, 20, 'Copy to clipboard', { fontSize: 13, fontWeight: 500, color: '#ffffff', textAlign: 'center' }),
    box(82, 42, 16, 12, { background: '#111113', clipPath: 'polygon(0 0, 100% 0, 50% 100%)' }),
  ]),
  group('ui-stepper', 'Stepper', 400, 52, {}, [
    ...[0, 1, 2].flatMap((i) => [
      box(20 + i * 160, 0, 32, 32, { background: i < 2 ? ACC : '#e2e8f0', borderRadius: 999 }),
      txt(20 + i * 160, 6, 32, 20, i < 1 ? '✓' : String(i + 1), { fontSize: 14, fontWeight: 700, color: i < 2 ? '#ffffff' : T.muted, textAlign: 'center' }),
      txt(i * 160, 36, 72, 16, ['Account', 'Details', 'Review'][i], { fontSize: 12, fontWeight: 600, color: i < 2 ? T.text : T.muted, textAlign: 'center' }),
      ...(i < 2 ? [box(60 + i * 160, 15, 112, 3, { background: i < 1 ? ACC : '#e2e8f0', borderRadius: 2 })] : []),
    ]),
  ]),
  group('ui-rating', 'Rating', 170, 28, {}, [txt(0, 2, 170, 26, '★★★★☆', { fontSize: 24, color: '#f59e0b', letterSpacing: '0.08em' })]),
  group('ui-pagination', 'Pagination', 300, 40, {}, [
    ...['‹', '1', '2', '3', '›'].flatMap((p, i) => [
      box(i * 60, 0, 40, 40, i === 1 ? { background: ACC, borderRadius: 10 } : { background: '#ffffff', borderWidth: 1, borderStyle: 'solid', borderColor: T.border, borderRadius: 10 }),
      txt(i * 60, 10, 40, 20, p, { fontSize: 14, fontWeight: 600, color: i === 1 ? '#ffffff' : T.text, textAlign: 'center' }),
    ]),
  ]),
].map((item) => ({ ...item, key: item.key || `ui-${item.name}` }));
>>>>>>> 12ea3adb8054048648daff8328cd752e0f0a9e55
