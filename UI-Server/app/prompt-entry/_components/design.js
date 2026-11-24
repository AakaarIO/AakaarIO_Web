// Design direction and brand for a Blueprint plan, as structured data.
//
// plan.design keeps what the person chose, not only a sentence about it:
//   theme       'light' | 'dark'
//   accent      an ACCENTS id (each has a fixed hex Canvas.io can render)
//   font        a FONTS id
//   colors      the palette derived from theme + accent
//   template    the catalog template it follows ({ id, name, style, … }) or null
//   origin      'recommended' | 'catalog' | 'scratch'
//
// Pure functions only (no I/O), so the plan, the plan sheet and Canvas.io
// agree and it can be tested on its own.

export const ACCENTS = [
  { id: 'orange', name: 'Orange', hex: '#FF6B00' },
  { id: 'blue', name: 'Blue', hex: '#2563EB' },
  { id: 'violet', name: 'Violet', hex: '#7C3AED' },
  { id: 'green', name: 'Green', hex: '#16A34A' },
  { id: 'rose', name: 'Rose', hex: '#E11D48' },
  { id: 'teal', name: 'Teal', hex: '#0D9488' },
];

export const FONTS = [
  { id: 'geist', name: 'Geist', typography: 'Geist for interface text, Geist Mono for numbers and code' },
  { id: 'inter', name: 'Inter', typography: 'Inter for headings and body, tabular figures for numbers' },
  { id: 'grotesk', name: 'Space Grotesk', typography: 'Space Grotesk for headings, Inter for body text' },
  { id: 'editorial', name: 'Playfair + Inter', typography: 'Playfair Display for headings, Inter for body text' },
  { id: 'manrope', name: 'Manrope', typography: 'Manrope for headings and body, rounded and friendly' },
];

const BASE = {
  dark: [
    ['Background', '#0A0A0B'],
    ['Surface', '#131418'],
    ['Border', '#26272C'],
    ['Text', '#EDEDED'],
    ['Muted', '#A0A0A8'],
  ],
  light: [
    ['Background', '#FFFFFF'],
    ['Surface', '#F6F6F7'],
    ['Border', '#E4E4E7'],
    ['Text', '#111113'],
    ['Muted', '#6B6B73'],
  ],
};

export const accentOf = (id) => ACCENTS.find((a) => a.id === id) || ACCENTS[0];
export const fontOf = (id) => FONTS.find((f) => f.id === id) || FONTS[0];

export function paletteFor(theme, accentId) {
  const base = BASE[theme === 'light' ? 'light' : 'dark'];
  return [...base.map(([name, hex]) => ({ name, hex })), { name: 'Accent', hex: accentOf(accentId).hex }];
}

// Catalog styles → the theme they read best in.
const DARK_STYLES = new Set(['Dark', 'Neon', 'Glass', '3D']);
const STYLE_FONT = { Minimal: 'inter', Corporate: 'inter', Bold: 'grotesk', Brutalist: 'grotesk', Neon: 'grotesk', Playful: 'manrope', Soft: 'manrope', iOS: 'inter', Glass: 'geist', Dark: 'geist', '3D': 'grotesk' };

/** A new design object with a change applied; colours always follow theme + accent. */
export function applyDesign(design, patch) {
  const next = { ...design, ...patch };
  next.theme = next.theme === 'light' ? 'light' : 'dark';
  next.accent = accentOf(next.accent).id;
  next.font = fontOf(next.font).id;
  next.colors = paletteFor(next.theme, next.accent);
  next.typography = fontOf(next.font).typography;
  return next;
}

/** Follow a catalog template: its style suggests the theme and the type pairing. */
export function designFromTemplate(design, t, origin = 'recommended') {
  const template = {
    id: t.id,
    name: t.name,
    style: t.style || '',
    category: t.category || '',
    pages: Array.isArray(t.pages) ? t.pages.slice(0, 12) : [],
    version: t.version || null,
  };
  return applyDesign(design, {
    template,
    origin,
    theme: t.preview?.tone === 'light' ? 'light' : t.preview?.tone === 'dark' || DARK_STYLES.has(t.style) ? 'dark' : design.theme,
    font: STYLE_FONT[t.style] || design.font,
    direction: `${t.style ? `${t.style} · ` : ''}follows the ${t.name} template`,
  });
}

/** Start from scratch: keep the brand, drop the template. */
export function designFromScratch(design) {
  return applyDesign(design, { template: null, origin: 'scratch', direction: design.baseDirection || design.direction });
}

// Product type → the catalog categories that fit it best.
export const TYPE_CATEGORIES = {
  CONTENT_SITE: ['Landing Pages', 'Portfolios', 'Blogs & Content', 'Startup Boilerplates'],
  E_COMMERCE: ['E-commerce Stores', 'Marketplaces'],
  MARKETPLACE: ['Marketplaces', 'E-commerce Stores', 'Real Estate'],
  BOOKING_SYSTEM: ['Healthcare', 'SaaS Applications', 'Education'],
  SAAS_DASHBOARD: ['SaaS Applications', 'Admin Dashboards', 'Analytics & Data', 'AI Tools & Agents'],
  SOCIAL_PLATFORM: ['Community', 'Mobile App UI'],
  REAL_TIME: ['SaaS Applications', 'Community', 'AI Tools & Agents'],
  LOGISTICS: ['Admin Dashboards', 'CRM & Business'],
  FORM_HEAVY: ['CRM & Business', 'Admin Dashboards'],
  CRUD_APP: ['CRM & Business', 'Admin Dashboards', 'SaaS Applications'],
  OTHER: ['Startup Boilerplates', 'SaaS Applications', 'Landing Pages'],
};

// Categories that are about a visual approach rather than a domain: they
// suit any product when the fitting categories run out.
const GENERAL_CATEGORIES = ['Startup Boilerplates', 'Premium 3D', 'Funky & Experimental', 'Landing Pages'];

/**
 * Six recommendations from the real catalog, each a different template
 * (its own layout and pages, not a colour variation of another):
 *   1. fitting categories, a new visual style each time
 *   2. other templates in the fitting categories
 *   3. general-purpose visual templates, a new style first
 *   4. anything else
 * Returns fewer when the catalog has fewer; nothing is invented.
 */
export function pickDesigns(items, type, count = 6) {
  const cats = TYPE_CATEGORIES[type] || TYPE_CATEGORIES.OTHER;
  const usable = (items || []).filter((t) => t && t.id && t.name);
  const rank = (t) => {
    const i = cats.indexOf(t.category);
    return i === -1 ? cats.length : i;
  };
  const ordered = usable.map((t, i) => ({ t, i })).sort((a, b) => rank(a.t) - rank(b.t) || a.i - b.i).map(({ t }) => t);
  const fits = (t) => rank(t) < cats.length;
  const general = (t) => GENERAL_CATEGORIES.includes(t.category);
  const out = [];
  const styles = new Set();
  const take = (want, newStyle) => {
    for (const t of ordered) {
      if (out.length >= count) return;
      if (out.includes(t) || !want(t) || (newStyle && styles.has(t.style))) continue;
      out.push(t);
      styles.add(t.style);
    }
  };
  take(fits, true);
  take(fits, false);
  take(general, true);
  take(general, false);
  take(() => true, true);
  take(() => true, false);
  return out;
}
