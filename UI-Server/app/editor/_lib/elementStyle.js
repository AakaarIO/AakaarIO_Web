// How an element's look is assembled, shared by the canvas, Live Preview,
// Responsive view and export so they can't drift apart.
//
//   className: el.style   — Tailwind classes (Blueprint frames, library, AI)
//   inline:    customGradient, then el.css, then effects
//
// `css` holds edits made with the context toolbar and panels (font, size,
// colours, rounding…). They're inline styles on purpose: Tailwind only
// generates CSS for classes it finds in the source, so a class invented at
// runtime (text-[37px], bg-[#1a73e8]) would render unstyled.

import { effectsToStyle } from './effects.js';

export const isImage = (el) => el?.type === 'image';

export function elementInlineStyle(el) {
  return { ...(el.customGradient || {}), ...(el.css || {}), ...effectsToStyle(el.effects) };
}

// Text alignment can come from a class or from css.textAlign.
export function textAlignOf(el) {
  const a = el.css?.textAlign;
  if (a) return a;
  const s = el.style || '';
  return s.includes('text-center') ? 'center' : s.includes('text-right') ? 'right' : 'left';
}

const kebab = (k) => k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const unitless = new Set(['opacity', 'fontWeight', 'lineHeight', 'zIndex', 'flex']);

// Escape text that is going into exported HTML or JSX, in an attribute or
// between tags: & < > " ' and { } (braces start code in JSX).
const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '{': '&#123;', '}': '&#125;' };
export const escapeText = (v) => String(v ?? '').replace(/[&<>"'{}]/g, (c) => ESCAPES[c]);

// A style property name must look like fontSize / font-size. Anything else
// (quotes, colons, spaces…) could break out of the style, so it is dropped.
const SAFE_PROP = /^[a-zA-Z][a-zA-Z-]*$/;
const usable = ([k, v]) => v !== undefined && v !== null && v !== '' && SAFE_PROP.test(k);

// For HTML export: { fontSize: 24 } → "font-size: 24px;". Values are escaped
// because the result is written inside style="…".
export function cssText(style) {
  return Object.entries(style || {})
    .filter(usable)
    .map(([k, v]) => `${kebab(k)}: ${escapeText(typeof v === 'number' && !unitless.has(k) ? `${v}px` : v)};`)
    .join(' ');
}

// For JSX export: { fontSize: 24 } → "fontSize: 24, …". Text values are written
// with JSON.stringify, which also escapes backslashes and line breaks.
export function jsxStyleEntries(style) {
  return Object.entries(style || {})
    .filter(usable)
    .map(([k, v]) => `${k}: ${typeof v === 'number' && Number.isFinite(v) ? v : JSON.stringify(String(v))}`);
}

// What the AI is sent as context: image data would be megabytes of noise.
export function forAIContext(elements) {
  return elements.map((el) => (isImage(el) ? { ...el, content: '[image]' } : el));
}
