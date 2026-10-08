// Fonts offered in the font picker, loaded from Google Fonts on demand.

export const FONTS = [
  { family: 'Inter', category: 'Sans serif' },
  { family: 'DM Sans', category: 'Sans serif' },
  { family: 'Poppins', category: 'Sans serif' },
  { family: 'Montserrat', category: 'Sans serif' },
  { family: 'Nunito', category: 'Sans serif' },
  { family: 'Open Sans', category: 'Sans serif' },
  { family: 'Raleway', category: 'Sans serif' },
  { family: 'Space Grotesk', category: 'Sans serif' },
  { family: 'Roboto', category: 'Sans serif' },
  { family: 'Playfair Display', category: 'Serif' },
  { family: 'Lora', category: 'Serif' },
  { family: 'Merriweather', category: 'Serif' },
  { family: 'Bebas Neue', category: 'Display' },
  { family: 'Oswald', category: 'Display' },
  { family: 'Pacifico', category: 'Handwriting' },
  { family: 'Caveat', category: 'Handwriting' },
  { family: 'JetBrains Mono', category: 'Monospace' },
];

const FAMILY_WEIGHTS = { 'Bebas Neue': '400', Pacifico: '400' };
const loaded = new Set();

export function loadFont(family) {
  if (typeof document === 'undefined' || !family || loaded.has(family)) return;
  if (!FONTS.some((f) => f.family === family)) return;
  loaded.add(family);
  // css2 rejects the whole request if a family lacks one of the weights
  // asked for, so ask only for weights every family here has.
  const weights = FAMILY_WEIGHTS[family] || '400;700';
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(family).replace(/%20/g, '+')}:wght@${weights}&display=swap`;
  document.head.appendChild(link);
}

const FALLBACK = { Serif: 'serif', Handwriting: 'cursive', Monospace: 'monospace' };

// "'Playfair Display', serif" — with a fallback so nothing flashes in the
// browser's default serif while the web font loads.
export function fontStack(family) {
  const f = FONTS.find((x) => x.family === family);
  return `'${family}', ${FALLBACK[f?.category] || 'sans-serif'}`;
}

// "'Playfair Display', serif" → "Playfair Display"
export function primaryFamily(fontFamily) {
  return String(fontFamily || '').split(',')[0].trim().replace(/^['"]|['"]$/g, '');
}

// Load every font the given elements use (saved designs, pasted content).
export function loadFontsFor(elements) {
  for (const el of elements) if (el.css?.fontFamily) loadFont(primaryFamily(el.css.fontFamily));
}
