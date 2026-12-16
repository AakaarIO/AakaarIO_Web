/**
 * The accent colour: one colour in, ORION's whole accent palette out.
 *
 * Saved under the same key AakaarIO's brand-sync uses ("aakaario:brand"), so a
 * colour picked in either app follows you to the other on this domain. Works
 * without AakaarIO too (local development, or brand-sync not loaded).
 */

export const ACCENT_KEY = "aakaario:brand";
export const ACCENT_EVENT = "aakaario:brand";
export const DEFAULT_ACCENT = "#ff6b00";

type Rgb = [number, number, number];

function rgbOf(hex: string): Rgb | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const hexOf = (rgb: number[]) =>
  "#" + rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");

const mix = (rgb: Rgb, to: Rgb, t: number) => rgb.map((v, i) => v + (to[i] - v) * t);

/** Same tints and shades as the default orange (brand-sync.js uses the same rules). */
export function palette(main: string) {
  const rgb = rgbOf(main);
  if (!rgb) return null;
  const white: Rgb = [255, 255, 255];
  const black: Rgb = [0, 0, 0];
  return {
    main: hexOf(rgb),
    light: hexOf(mix(rgb, white, 0.42)),
    soft: hexOf(mix(rgb, white, 0.2)),
    dark: hexOf(mix(rgb, black, 0.12)),
    deep: hexOf(mix(rgb, black, 0.2)),
  };
}

/** Black or white text on the accent, whichever reads better. */
export function inkOn(main: string): string {
  const rgb = rgbOf(main);
  if (!rgb) return "#160800";
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance > 0.36 ? "#111111" : "#ffffff";
}

export function savedAccent(): string {
  try {
    const saved = JSON.parse(localStorage.getItem(ACCENT_KEY) || "null") as { main?: string } | null;
    return saved?.main && rgbOf(saved.main) ? saved.main.toLowerCase() : DEFAULT_ACCENT;
  } catch {
    return DEFAULT_ACCENT;
  }
}

/** Paint the accent on the page now. */
export function applyAccent(main: string) {
  const root = document.documentElement.style;
  const p = palette(main);
  if (!p || p.main === DEFAULT_ACCENT) {
    for (const name of ["main", "light", "soft", "dark", "deep"]) {
      root.removeProperty(`--c-${name}`);
      root.removeProperty(`--c-${name}-rgb`);
    }
    root.removeProperty("--c-ink-on-accent");
    return;
  }
  for (const [name, hex] of Object.entries(p)) {
    root.setProperty(`--c-${name}`, hex);
    root.setProperty(`--c-${name}-rgb`, (rgbOf(hex) as Rgb).join(", "));
  }
  root.setProperty("--c-ink-on-accent", inkOn(p.main));
}

/** Save and apply; other tabs and AakaarIO's brand-sync pick it up too. */
export function setAccent(main: string) {
  const value = main.toLowerCase();
  try {
    if (value === DEFAULT_ACCENT) localStorage.removeItem(ACCENT_KEY);
    else localStorage.setItem(ACCENT_KEY, JSON.stringify({ main: value }));
  } catch {
    /* storage blocked: applies to this page only */
  }
  applyAccent(value);
  window.dispatchEvent(new Event(ACCENT_EVENT));
}

/**
 * Runs before the page is drawn (inlined in <head>), so a saved accent shows
 * from the first frame. Mirrors palette()/inkOn() above; plain ES5.
 */
export const ACCENT_BOOT_SCRIPT = `(function(){try{var s=JSON.parse(localStorage.getItem(${JSON.stringify(
  ACCENT_KEY,
)})||"null");if(!s||!/^#?[0-9a-f]{6}$/i.test(s.main||""))return;var n=parseInt(s.main.replace("#",""),16),c=[(n>>16)&255,(n>>8)&255,n&255];function h(a){return"#"+a.map(function(v){v=Math.max(0,Math.min(255,Math.round(v))).toString(16);return v.length<2?"0"+v:v}).join("")}function m(t,k){return c.map(function(v,i){return v+(t[i]-v)*k})}var w=[255,255,255],b=[0,0,0],p={main:c,light:m(w,.42),soft:m(w,.2),dark:m(b,.12),deep:m(b,.2)},r=document.documentElement.style;for(var k in p){var x=p[k].map(Math.round);r.setProperty("--c-"+k,h(x));r.setProperty("--c-"+k+"-rgb",x.join(", "))}var l=c.map(function(v){v/=255;return v<=.03928?v/12.92:Math.pow((v+.055)/1.055,2.4)});r.setProperty("--c-ink-on-accent",(.2126*l[0]+.7152*l[1]+.0722*l[2])>.36?"#111111":"#ffffff")}catch(e){}})();`;
