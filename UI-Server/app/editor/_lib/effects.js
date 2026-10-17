// GSAP loads on the first animation played, so pages that only need
// effectsToStyle (export, Deployer.io) don't carry it.
let gsapPromise = null;
const loadGsap = () => (gsapPromise ||= import('gsap').then((m) => m.default || m.gsap));
// --- Effects & textures ---------------------------------------------
// Element-level visual effects (shadow, blur, opacity, blend mode) and
// flat texture overlays, rendered as an inline style merged onto the
// element's content div alongside its Tailwind classes and fill.
export const TEXTURE_CSS = {
  dots: { backgroundImage: 'radial-gradient(rgba(255,255,255,0.35) 1px, transparent 1.5px)', backgroundSize: '10px 10px' },
  grid: {
    backgroundImage:
      'linear-gradient(rgba(255,255,255,0.14) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.14) 1px, transparent 1px)',
    backgroundSize: '22px 22px',
  },
  diagonal: { backgroundImage: 'repeating-linear-gradient(45deg, rgba(255,255,255,0.1) 0 2px, transparent 2px 11px)' },
  noise: {
    backgroundImage:
      "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='0.35'/%3E%3C/svg%3E\")",
    backgroundSize: '140px 140px',
  },
  grain: {
    backgroundImage:
      "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='turbulence' baseFrequency='0.65' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='0.5'/%3E%3C/svg%3E\")",
    backgroundSize: '90px 90px',
  },
};
export const TEXTURES = [
  { id: 'none', name: 'None' },
  { id: 'dots', name: 'Dots' },
  { id: 'grid', name: 'Grid' },
  { id: 'diagonal', name: 'Diagonal' },
  { id: 'noise', name: 'Noise' },
  { id: 'grain', name: 'Grain' },
];
export const BLEND_MODES = ['normal', 'multiply', 'screen', 'overlay', 'soft-light', 'difference', 'color-dodge'];

export function effectsToStyle(effects) {
  if (!effects) return {};
  const style = {};
  if (effects.shadow?.enabled) {
    const s = effects.shadow;
    style.boxShadow = `${s.x ?? 0}px ${s.y ?? 4}px ${s.blur ?? 20}px ${s.spread ?? 0}px ${s.color || 'rgba(0,0,0,0.4)'}`;
  }
  if (effects.blur) style.filter = `blur(${effects.blur}px)`;
  if (effects.opacity !== undefined && effects.opacity !== null && effects.opacity !== 100) style.opacity = effects.opacity / 100;
  if (effects.blendMode && effects.blendMode !== 'normal') style.mixBlendMode = effects.blendMode;
  if (effects.texture && TEXTURE_CSS[effects.texture]) Object.assign(style, TEXTURE_CSS[effects.texture]);
  return style;
}

// --- GSAP animation presets -------------------------------------------
// Applied to an element's content div (never the draggable wrapper, so
// they never fight framer-motion's own x/y transform for dragging).
export const ANIM_PRESETS = {
  fadeIn: { name: 'Fade In', from: { opacity: 0 }, to: { opacity: 1 } },
  slideUp: { name: 'Slide Up', from: { opacity: 0, y: 36 }, to: { opacity: 1, y: 0 } },
  slideDown: { name: 'Slide Down', from: { opacity: 0, y: -36 }, to: { opacity: 1, y: 0 } },
  slideLeft: { name: 'Slide Left', from: { opacity: 0, x: 36 }, to: { opacity: 1, x: 0 } },
  slideRight: { name: 'Slide Right', from: { opacity: 0, x: -36 }, to: { opacity: 1, x: 0 } },
  scaleIn: { name: 'Scale In', from: { opacity: 0, scale: 0.82 }, to: { opacity: 1, scale: 1 } },
  bounce: { name: 'Bounce', from: { opacity: 0, y: -22 }, to: { opacity: 1, y: 0 }, ease: 'bounce.out' },
  rotateIn: { name: 'Rotate In', from: { opacity: 0, rotate: -9, scale: 0.92 }, to: { opacity: 1, rotate: 0, scale: 1 } },
  pulse: { name: 'Pulse', from: { scale: 1 }, to: { scale: 1.045 }, yoyo: true, repeat: 1 },
};

export function playPresetAnimation(node, presetKey, opts = {}) {
  if (!node || !presetKey || presetKey === 'none') return;
  const preset = ANIM_PRESETS[presetKey];
  if (!preset) return;
  loadGsap().then((gsap) => {
    gsap.killTweensOf(node);
    gsap.fromTo(node, preset.from, {
      ...preset.to,
      duration: opts.duration ?? 0.6,
      delay: opts.delay ?? 0,
      ease: preset.ease || opts.ease || 'power3.out',
      repeat: preset.repeat ?? (opts.loop ? -1 : 0),
      yoyo: preset.yoyo ?? !!opts.loop,
    });
  });
}
