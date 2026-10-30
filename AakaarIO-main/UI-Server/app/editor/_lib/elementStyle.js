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

// For HTML export: { fontSize: 24 } → "font-size: 24px;"
export function cssText(style) {
  return Object.entries(style || {})
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${kebab(k)}: ${typeof v === 'number' && !unitless.has(k) ? `${v}px` : v};`)
    .join(' ');
}

// For JSX export: { fontSize: 24 } → "fontSize: 24, …"
export function jsxStyleEntries(style) {
  return Object.entries(style || {})
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${k}: ${typeof v === 'number' ? v : `'${String(v).replace(/'/g, "\\'")}'`}`);
}

// What the AI is sent as context: image data would be megabytes of noise.
export function forAIContext(elements) {
  return elements.map((el) => (isImage(el) ? { ...el, content: '[image]' } : el));
}
