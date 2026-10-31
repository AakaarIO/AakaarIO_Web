// designQA.js — Arix's design check.
//
// Inspects the DESIGN DATA (exact positions, sizes, colours, text) of
// canvas elements and reports problems a careful designer would catch:
//
//   contrast   text colour vs the background behind it (WCAG 2.x ratio)
//   overflow   text that can't fit its box at its font size
//   bounds     an element sticking out of the frame it belongs to
//   overlap    two text items in the same frame on top of each other
//   target     buttons too small to tap comfortably
//   typescale  too many different font sizes on one page
//
// Where a fix is safe it comes with a `fix` patch (applied by fixDesign);
// otherwise the issue is reported only. This is computed from the data, not
// from looking at rendered pixels — Arix calls it a "design check", never a
// visual inspection.

const TEXTUAL = new Set(['text', 'button', 'logo', 'input']);
const DARK = '#0f172a';
const LIGHT = '#ffffff';

// --- colour --------------------------------------------------------------------
function parseColor(value) {
  if (typeof value !== 'string') return null;
  const v = value.trim();
  // Mixed / variable colours (color-mix tints, CSS variables) can't be
  // resolved from data alone — don't guess.
  if (/color-mix|var\(/i.test(v)) return null;
  let m = v.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (m) {
    const h = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1];
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  }
  m = v.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+))?\s*\)$/i);
  if (m) {
    if (m[4] !== undefined && Number(m[4]) < 0.6) return null; // too transparent to judge
    return [Number(m[1]), Number(m[2]), Number(m[3])];
  }
  // A gradient: judge by its first solid colour stop.
  m = v.match(/#[0-9a-f]{6}\b|#[0-9a-f]{3}\b/i);
  if (/gradient/i.test(v) && m) return parseColor(m[0]);
  return null;
}
const lum = (rgb) => {
  const [r, g, b] = rgb.map((c) => c / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrastRatio = (a, b) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

const fillOf = (e) => parseColor(e.css?.background || e.css?.backgroundColor);

// The solid background behind an element: its own (buttons, inputs); else
// the topmost container drawn before it in the same frame that covers its
// centre (a card the text sits on); else the nearest ancestor's; else white.
function backgroundOf(el, byId, order, siblings) {
  if (el.type === 'button' || el.type === 'input') {
    const own = fillOf(el);
    if (own) return own;
  }
  const cx = el.x + el.width / 2;
  const cy = el.y + el.height / 2;
  const mine = order.get(el.id) ?? Infinity;
  const under = (siblings.get(el.parentId || '_') || [])
    .filter((s) => s.type === 'container' && !s.hidden && (order.get(s.id) ?? Infinity) < mine && cx >= s.x && cx <= s.x + s.width && cy >= s.y && cy <= s.y + s.height)
    .sort((a, b) => order.get(b.id) - order.get(a.id));
  for (const s of under) {
    const c = fillOf(s);
    if (c) return c;
  }
  let p = el.parentId ? byId.get(el.parentId) : null;
  while (p) {
    const c = fillOf(p);
    if (c) return c;
    p = p.parentId ? byId.get(p.parentId) : null;
  }
  return [255, 255, 255];
}

// --- text metrics (estimates from typical glyph widths) ---------------------
const fontSizeOf = (el) => Number(el.css?.fontSize) || (el.type === 'button' ? 15 : 16);
function glyphEm(ch) {
  if (ch === ' ') return 0.28;
  if (/[.,:;'!|il·]/.test(ch)) return 0.3;
  if (/[A-Z]/.test(ch)) return 0.64;
  if (/[0-9]/.test(ch)) return 0.56;
  return 0.52;
}
function textWidth(str, el) {
  const fs = fontSizeOf(el);
  const ls = el.css?.letterSpacing;
  const track = typeof ls === 'number' ? ls : /em$/.test(String(ls || '')) ? parseFloat(ls) * fs : parseFloat(ls) || 0;
  let w = 0;
  for (const ch of str) w += glyphEm(ch) * fs + track;
  return w;
}
// Greedy word wrap → number of lines.
function lineCount(el) {
  const words = String(el.content || '').split(/\s+/).filter(Boolean);
  const space = textWidth(' ', el);
  let lines = 1;
  let used = 0;
  for (const w of words) {
    const ww = textWidth(w, el);
    if (used && used + space + ww > el.width) {
      lines += 1;
      used = ww;
    } else used += (used ? space : 0) + ww;
  }
  return lines;
}
function lineHeightPx(el) {
  const fs = fontSizeOf(el);
  const lh = Number(el.css?.lineHeight) || 1.35;
  return lh > 3 ? lh : fs * lh;
}
const neededHeight = (el) => lineCount(el) * lineHeightPx(el);

// The box the glyphs actually occupy (text boxes are often wider than their
// words), honouring textAlign — used for overlap, so neighbouring labels
// like "$29" + "/month" don't count as overlapping.
function inkRect(el) {
  const lines = lineCount(el);
  const iw = Math.min(el.width, lines > 1 ? el.width : textWidth(String(el.content || ''), el));
  const ih = Math.min(el.height, lines * lineHeightPx(el));
  const align = el.css?.textAlign;
  const x = align === 'center' ? el.x + (el.width - iw) / 2 : align === 'right' ? el.x + el.width - iw : el.x;
  return { x, y: el.y, r: x + iw, b: el.y + ih };
}

// Nudge a colour lighter or darker (keeping its hue) until it reaches the
// contrast needed against `bg`; falls back to near-black / white.
const toHex = (rgb) => `#${rgb.map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')}`;
function accessibleColor(fg, bg, need) {
  const target = lum(bg) > 0.4 ? [0, 0, 0] : [255, 255, 255];
  for (let t = 0.1; t <= 1.001; t += 0.05) {
    const mixed = fg.map((c, i) => c + (target[i] - c) * t);
    if (contrastRatio(mixed, bg) >= need + 0.1) return toHex(mixed);
  }
  return lum(bg) > 0.4 ? DARK : LIGHT;
}

const rect = (e) => ({ x: e.x, y: e.y, r: e.x + e.width, b: e.y + e.height });
function overlapArea(a, b) {
  const w = Math.min(a.r, b.r) - Math.max(a.x, b.x);
  const h = Math.min(a.b, b.b) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/**
 * Check `elements` (the ones to review — e.g. a new page, or the selection)
 * against `all` (the whole canvas, for parents and backgrounds).
 * Returns [{ id, kind, severity: 'error'|'warn'|'info', message, fix? }].
 */
export function checkDesign(elements, all = elements) {
  const byId = new Map(all.map((e) => [e.id, e]));
  const order = new Map(all.map((e, i) => [e.id, i]));
  const siblings = new Map();
  for (const e of all) {
    const k = e.parentId || '_';
    if (!siblings.has(k)) siblings.set(k, []);
    siblings.get(k).push(e);
  }
  const issues = [];
  const texts = elements.filter((e) => TEXTUAL.has(e.type) && !e.hidden && String(e.content || '').trim());

  for (const el of texts) {
    // contrast — no colour set means the default dark text; a colour that
    // can't be resolved (a CSS variable, a tint) isn't judged.
    const fs = fontSizeOf(el);
    const fg = el.css?.color ? parseColor(el.css.color) : [17, 17, 19];
    const bg = backgroundOf(el, byId, order, siblings);
    // Logotypes are exempt from contrast requirements (WCAG 1.4.3).
    const ratio = fg && el.type !== 'logo' ? contrastRatio(fg, bg) : Infinity;
    const large = fs >= 24 || (fs >= 18.5 && Number(el.css?.fontWeight) >= 700);
    const need = large ? 3 : 4.5;
    if (ratio < need) {
      const better = accessibleColor(fg, bg, need);
      issues.push({ id: el.id, kind: 'contrast', severity: ratio < need - 1.5 ? 'error' : 'warn', message: `Low contrast (${ratio.toFixed(1)}:1, needs ${need}:1) on “${String(el.content).slice(0, 24)}”`, fix: { css: { ...(el.css || {}), color: better } } });
    }

    // overflow
    if (el.type === 'text' && String(el.content).trim().length > 3) {
      const needH = neededHeight(el);
      if (lineCount(el) > 1 && needH > el.height * 1.2) {
        // Grow downwards only into free space: up to the next text below it
        // (horizontally overlapping) and within the frame; else shrink the font.
        const parent = el.parentId && byId.get(el.parentId);
        const below = (siblings.get(el.parentId || '_') || []).filter(
          (s) => s.id !== el.id && TEXTUAL.has(s.type) && s.y >= el.y + el.height - 1 && s.x < el.x + el.width && s.x + s.width > el.x,
        );
        const room = Math.min(parent ? parent.y + parent.height - el.y : Infinity, ...below.map((s) => s.y - el.y - 4));
        let fix;
        if (needH <= room) fix = { height: Math.ceil(needH) };
        else {
          // The largest font size (down to 70% of the design, min 11px) whose
          // wrapped text fits the space available.
          const space = Math.max(el.height, room);
          const floor = Math.max(11, Math.round(fs * 0.7));
          let size = fs - 1;
          while (size > floor && neededHeight({ ...el, css: { ...el.css, fontSize: size } }) > space) size -= 1;
          const fits = neededHeight({ ...el, css: { ...el.css, fontSize: size } });
          fix = { css: { ...(el.css || {}), fontSize: size }, ...(fits > el.height && fits <= space ? { height: Math.ceil(fits) } : {}) };
        }
        issues.push({ id: el.id, kind: 'overflow', severity: 'warn', message: `Text may overflow its box: “${String(el.content).slice(0, 24)}”`, fix });
      }
    }

    // tap targets
    if (el.type === 'button' && el.height < 36) {
      issues.push({ id: el.id, kind: 'target', severity: 'warn', message: `Button “${String(el.content).slice(0, 20)}” is only ${Math.round(el.height)}px tall (aim for 40px+)`, fix: { height: 40, y: el.y - (40 - el.height) / 2 } });
    }
  }

  // out of the frame it belongs to
  for (const el of elements) {
    const p = el.parentId && byId.get(el.parentId);
    if (!p || el.hidden) continue;
    const a = rect(el);
    const b = rect(p);
    if (a.x < b.x - 1 || a.y < b.y - 1 || a.r > b.r + 1 || a.b > b.b + 1) {
      const x = Math.min(Math.max(el.x, p.x), p.x + p.width - el.width);
      const y = Math.min(Math.max(el.y, p.y), p.y + p.height - el.height);
      const fits = el.width <= p.width && el.height <= p.height;
      issues.push({ id: el.id, kind: 'bounds', severity: 'warn', message: `${el.type} sticks out of its frame`, fix: fits ? { x, y } : null });
    }
  }

  // text overlapping text in the same frame
  const byParent = new Map();
  for (const t of texts) {
    const k = t.parentId || '_';
    if (!byParent.has(k)) byParent.set(k, []);
    byParent.get(k).push(t);
  }
  for (const group of byParent.values()) {
    for (let i = 0; i < group.length; i += 1) {
      for (let j = i + 1; j < group.length; j += 1) {
        const a = inkRect(group[i]);
        const b = inkRect(group[j]);
        const area = overlapArea(a, b);
        const smaller = Math.min((a.r - a.x) * (a.b - a.y), (b.r - b.x) * (b.b - b.y));
        if (smaller && area / smaller > 0.25) {
          issues.push({ id: group[j].id, kind: 'overlap', severity: 'warn', message: `“${String(group[i].content).slice(0, 18)}” and “${String(group[j].content).slice(0, 18)}” overlap`, fix: null });
        }
      }
    }
  }

  // type scale sprawl
  const sizes = new Set(texts.map(fontSizeOf));
  if (sizes.size > 9) issues.push({ id: null, kind: 'typescale', severity: 'info', message: `${sizes.size} different font sizes — a tighter type scale would look more consistent`, fix: null });

  return issues;
}

// Apply every safe fix. Returns the new element list and how many were fixed.
export function applyDesignFixes(all, issues) {
  const patches = new Map();
  for (const i of issues) {
    if (!i.fix || !i.id) continue;
    const prev = patches.get(i.id) || {};
    patches.set(i.id, { ...prev, ...i.fix, ...(prev.css || i.fix.css ? { css: { ...(prev.css || {}), ...(i.fix.css || {}) } } : {}) });
  }
  if (!patches.size) return { elements: all, fixed: 0 };
  return { elements: all.map((el) => (patches.has(el.id) ? { ...el, ...patches.get(el.id) } : el)), fixed: patches.size };
}

// One-line summary for Arix's report.
export function summarize(issues) {
  if (!issues.length) return 'Design check passed — no issues found';
  const count = (k) => issues.filter((i) => i.kind === k).length;
  const parts = [
    count('contrast') && `${count('contrast')} contrast`,
    count('overflow') && `${count('overflow')} text overflow`,
    count('bounds') && `${count('bounds')} out of frame`,
    count('overlap') && `${count('overlap')} overlapping`,
    count('target') && `${count('target')} small button`,
    count('typescale') && 'type scale',
  ].filter(Boolean);
  return `Design check: ${parts.join(', ')}`;
}
