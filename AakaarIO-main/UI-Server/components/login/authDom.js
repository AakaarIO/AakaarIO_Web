// Small DOM helpers shared by the sign-in and sign-up pages, used to tell
// the mascots where things are on screen.

// Where the caret is in an input, in screen px (for the mascots' eyes).
export function caretRect(input) {
  const r = input.getBoundingClientRect();
  const cs = getComputedStyle(input);
  const canvas = caretRect.canvas || (caretRect.canvas = document.createElement('canvas'));
  const ctx = canvas.getContext('2d');
  ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  const text = input.type === 'password' ? '•'.repeat(input.value.length) : input.value.slice(0, input.selectionStart ?? input.value.length);
  const pad = parseFloat(cs.paddingLeft) || 0;
  // padding and text width are in the input's own px; the rect is on screen (the card may be CSS-zoomed)
  const z = input.currentCSSZoom || 1;
  const x = r.left + Math.min((pad + ctx.measureText(text).width) * z, r.width - 12);
  return { x, y: r.top + r.height / 2, w: 0, h: 0 };
}

// An element's box in screen px, or null.
export const rectOf = (el) => {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
};
