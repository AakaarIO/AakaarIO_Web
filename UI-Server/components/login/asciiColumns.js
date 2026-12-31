// components/login/asciiColumns.js
//
// The picture beside the sign-in form: an ancient temple at night, whole,
// drawn out of small text characters on a 2D canvas in the brand orange.
// Nothing is an image file: each cell's brightness comes from a small model
// of the building
//
//   the roof: a full pediment with a round medallion and ornaments at its
//             peak and corners, over a beam with a carved frieze
//   four fluted columns with scrolled capitals
//   behind them the inner wall of dressed stone and its tall doorway
//   three steps along the ground
//   a fire bowl on a stand at each side of the door, and stars above
//
// lightly worn with noise so it reads as an old engraving. The fires flicker,
// the stars twinkle, a band of light drifts across and single cells glint.
//
// Cheap on purpose: ~14 frames a second, one fillText per lit cell.

const RAMP = ':-=+*#%@';
const CW = 4; // cell width, px
const CH = 6; // cell height, px

// x centre, top and radius as fractions of the canvas
const COLUMNS = [0.16, 0.385, 0.615, 0.84].map((x) => ({ x, top: 0.3, r: 0.043 }));
// the roof, as fractions of the canvas
const ROOF = { left: 0.05, right: 0.95, peak: 0.045, eaves: 0.21, beam: 0.3 };
// the round medallion in the pediment: how far above the eaves, and its radius
const MEDALLION = { up: 0.073, r: 0.066 };
// the fire bowls: x centre, and the height of the bowl's rim
const FIRES = [{ x: 0.272 }, { x: 0.728 }];
const BOWL_Y = 0.7;
const FLOOR = 0.9; // where the columns stand (the steps are below)

const hash = (x, y) => {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
};

// Brightness 0..1 of one column at (px, py), canvas w × h.
function columnAt(c, px, py, w, h) {
  const r = c.r * w;
  const floor = h * FLOOR;
  const dx = px - c.x * w;
  const ax = Math.abs(dx);
  if (ax > r * 1.9 || py > floor) return 0;
  // a broken column ends in a jagged edge instead of a capital
  const top = c.top * h + (c.broken ? r * (0.5 * Math.sin(dx * 0.11) + 0.35 * Math.sin(dx * 0.37 + 2)) : 0);
  if (py < top) return 0;
  const capH = c.broken ? 0 : r * 1.35;
  const baseH = r * 0.9;
  if (py < top + capH) {
    // capital: a slab, a scroll curling at each side, then the neck
    const f = (py - top) / capH;
    if (f < 0.18) return ax < r * 1.75 ? 0.95 : 0;
    const sr = capH * 0.36;
    const sd = Math.hypot(ax - r * 1.34, py - (top + capH * 0.52));
    if (sd < sr) return 0.45 + 0.55 * Math.abs(Math.sin(sd * 0.7));
    if (ax > r * (1.42 - 0.42 * f)) return 0;
    return 0.5 + 0.45 * Math.abs(Math.sin(dx * 0.3 + f * 7));
  }
  if (py > floor - baseH) {
    // base: two rounded steps on a square plinth
    const f = (floor - py) / baseH;
    const half = f < 0.34 ? r * 1.55 : f < 0.62 ? r * 1.34 : r * 1.14;
    if (ax > half) return 0;
    return f < 0.34 || (f > 0.58 && f < 0.66) ? 0.88 : 0.55;
  }
  if (ax > r) return 0;
  // shaft: flutes (vertical grooves), rounder and darker toward the far edge,
  // very slightly wider low down
  const flute = Math.abs(Math.cos((dx / r) * Math.PI * 3.5));
  const round = Math.sqrt(1 - (dx / r) ** 2);
  const lit = 0.72 + 0.28 * (-dx / r); // light from the left
  return Math.min(1, (0.42 + 0.58 * flute) * (0.55 + 0.45 * round) * lit * 1.25);
}

// The roof: the beam with its frieze, and the pediment above it.
function roofAt(px, py, w, h) {
  const x0 = ROOF.left * w;
  const x1 = ROOF.right * w;
  const eaves = ROOF.eaves * h;
  const beamBot = ROOF.beam * h;
  const mid = w / 2;
  const peak = ROOF.peak * h;
  // ornaments: a palm leaf at the peak, a small one at each corner
  const leaf = (cx, cy, size) => {
    const d = Math.hypot(px - cx, (py - cy) * 1.1);
    if (d > size || py > cy + size * 0.3) return 0;
    return Math.abs(Math.sin(Math.atan2(py - cy, px - cx) * 5)) > 0.45 ? 0.95 : 0.3;
  };
  const orn = Math.max(leaf(mid, peak + 0.004 * h, 0.035 * w), leaf(x0 + 0.012 * w, eaves - 0.006 * h, 0.022 * w), leaf(x1 - 0.012 * w, eaves - 0.006 * h, 0.022 * w));
  if (orn) return orn;
  if (px < x0 || px > x1) return 0;
  if (py >= eaves && py < beamBot) {
    const f = (py - eaves) / (beamBot - eaves);
    if (f < 0.17) return 0.97; // cornice
    if (f < 0.62) {
      // frieze: grooved blocks with plain panels between
      const u = ((px - x0) / (0.05 * w)) % 1;
      return u < 0.36 ? (Math.floor(u * 17) % 2 ? 0.86 : 0.3) : 0.44;
    }
    return f > 0.7 && f < 0.78 ? 0.3 : 0.74; // the beam, with one line cut in
  }
  if (py < eaves) {
    // pediment: sloping edges meeting at the peak, a plain face inside
    const slope = (eaves - peak) / (mid - x0);
    const edge = peak + Math.abs(px - mid) * slope;
    if (py < edge) return 0;
    if (py < edge + 0.024 * h) return 0.95;
    // the medallion in the middle: a ring, left empty for the AakaarIO "A"
    // (drawn live from the logo's own pictures, so its dot can hop)
    const d = Math.hypot(px - mid, py - (eaves - MEDALLION.up * h));
    const R = MEDALLION.r * h;
    if (d < R) return d > R * 0.8 ? 0.95 : 0;
    return 0.2 + 0.1 * (hash(Math.floor(px / 7), Math.floor(py / 7)) > 0.5);
  }
  return 0;
}

// Behind the columns: the inner wall in courses of stone, and the doorway.
// Returned negative-free: 0..1, drawn as the dim back layer.
function wallAt(px, py, w, h) {
  const top = ROOF.beam * h;
  const floor = h * FLOOR;
  if (py < top || py > floor || px < 0.13 * w || px > 0.87 * w) return 0;
  const mid = w / 2;
  const doorHalf = 0.062 * w;
  const doorTop = 0.47 * h;
  const ax = Math.abs(px - mid);
  if (py > doorTop - 0.02 * h && ax < doorHalf + 0.014 * w) {
    if (ax > doorHalf || py < doorTop) return 0.55; // the frame
    // the doors: two leaves, panelled, shut
    if (ax < 0.004 * w) return 0;
    const panel = ((py - doorTop) / (0.105 * h)) % 1;
    return panel < 0.1 || Math.abs(ax - doorHalf * 0.5) > doorHalf * 0.36 ? 0.16 : 0.3;
  }
  // courses of stone, each offset by half a block
  const course = Math.floor((py - top) / (0.036 * h));
  const u = (px / (0.075 * w) + (course % 2) * 0.5) % 1;
  const v = ((py - top) / (0.036 * h)) % 1;
  return u < 0.08 || v < 0.16 ? 0.07 : 0.2;
}

// A fire bowl on its stand (the flame is drawn live).
function bowlAt(px, py, w, h) {
  const rim = BOWL_Y * h;
  const floor = h * FLOOR;
  for (const f of FIRES) {
    const dx = Math.abs(px - f.x * w);
    const half = 0.026 * w;
    if (py >= rim && py < rim + 0.03 * h) {
      const t = (py - rim) / (0.03 * h);
      if (dx < half * (1 - t * 0.55)) return t < 0.3 ? 0.95 : 0.7; // the bowl
    } else if (py >= rim + 0.03 * h && py <= floor) {
      const t = (py - rim - 0.03 * h) / (floor - rim - 0.03 * h);
      if (dx < 0.004 * w + 0.014 * w * t * t || (t > 0.9 && dx < half * 0.8)) return 0.75; // stem and foot
    }
  }
  return 0;
}

// Three steps along the ground.
function stepsAt(px, py, w, h) {
  const top = h * FLOOR;
  if (py < top) return 0;
  const f = (py - top) / (h - top);
  const step = Math.min(2, Math.floor(f * 3));
  const inset = (0.05 - step * 0.022) * w;
  if (px < inset || px > w - inset) return 0;
  const g = (f * 3) % 1;
  return g < 0.26 ? 0.9 : 0.34 + 0.12 * ((Math.floor(px / (0.07 * w)) + step) % 2);
}

export function createAsciiColumns(canvas, { reducedMotion = false } = {}) {
  const g = canvas.getContext('2d');
  let w = 0;
  let h = 0;
  let cols = 0;
  let rows = 0;
  let base = null; // brightness per cell; negative = the back wall (drawn dimmer, never worn)
  let stars = []; // [x, y, phase]
  // the AakaarIO "A" in the medallion, sampled from the logo pictures into
  // cells: its body, and its dot
  const pics = ['/assets/aakaar-mark-base.png', '/assets/aakaar-mark-dot.png'].map((src) => {
    const im = new Image();
    im.onload = () => {
      sampleLogo();
      if (base) draw();
    };
    im.src = src;
    return im;
  });
  let logo = null; // { x0, y0, n, m, body, dot }
  function sampleLogo() {
    if (!w || pics.some((im) => !im.complete || !im.naturalWidth)) return;
    const size = MEDALLION.r * h * 1.36; // fits inside the ring
    const n = Math.max(6, Math.round(size / CW));
    const m = Math.max(4, Math.round(size / CH));
    const off = document.createElement('canvas');
    off.width = n;
    off.height = m;
    const og = off.getContext('2d', { willReadFrequently: true });
    const read = (im) => {
      og.clearRect(0, 0, n, m);
      og.drawImage(im, 0, 0, n, m);
      const px = og.getImageData(0, 0, n, m).data;
      const out = new Float32Array(n * m);
      for (let i = 0; i < n * m; i++) out[i] = px[i * 4 + 3] / 255;
      return out;
    };
    const cy = (ROOF.eaves - MEDALLION.up) * h;
    logo = { n, m, x0: Math.round(w / 2 / CW - n / 2), y0: Math.round(cy / CH - m / 2), body: read(pics[0]), dot: read(pics[1]) };
  }
  let raf = 0;
  let last = 0;
  let time = 0;

  function build() {
    base = new Float32Array(cols * rows);
    stars = [];
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const px = (x + 0.5) * CW;
        const py = (y + 0.5) * CH;
        let v = Math.max(roofAt(px, py, w, h), stepsAt(px, py, w, h), bowlAt(px, py, w, h));
        for (const c of COLUMNS) v = Math.max(v, columnAt(c, px, py, w, h));
        if (v > 0) {
          // wear: speckle everywhere, in patches, a little more lower down
          const wear = 0.03 + 0.05 * (py / h) + 0.1 * hash(Math.floor(x / 7), Math.floor(y / 9));
          if (hash(x, y) < wear) v = 0;
        }
        if (v <= 0) {
          const s = wallAt(px, py, w, h);
          if (s > 0) v = hash(x, y) > 0.22 ? -s : 0;
          else if (py < ROOF.beam * h && hash(x * 3, y * 5) > 0.994) stars.push([x, y, hash(x, y + 1) * 6.28]);
        }
        base[y * cols + x] = v;
      }
    }
  }

  function draw() {
    g.clearRect(0, 0, w, h);
    g.font = `${CH + 1}px ui-monospace, 'JetBrains Mono', Menlo, Consolas, monospace`;
    g.textBaseline = 'top';
    const sweep = ((time * 0.07) % 1.6) - 0.3; // a band of light, left to right
    const tick = Math.floor(time * 5);
    // firelight on the wall: brighter near the bowls, wavering
    const flick = 0.82 + 0.18 * Math.sin(time * 9) * Math.sin(time * 5.3 + 1);
    const fx = FIRES.map((f) => (f.x * w) / CW);
    const fy = (BOWL_Y * h) / CH;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        let v = base[y * cols + x];
        if (v === 0) continue;
        if (v < 0) {
          const near = Math.min(Math.hypot((x - fx[0]) * 0.66, y - fy), Math.hypot((x - fx[1]) * 0.66, y - fy));
          const warm = 1 + 1.6 * flick * Math.max(0, 1 - near / (rows * 0.34));
          g.fillStyle = `rgba(255, 130, 40, ${Math.min(0.9, -v * warm)})`;
          g.fillText(-v > 0.4 ? '#' : '=', x * CW, y * CH);
          continue;
        }
        const band = Math.max(0, 1 - Math.abs(x / cols - sweep - (y / rows) * 0.12) / 0.14);
        v = Math.min(1, v * (0.85 + 0.5 * band));
        if (hash(x + tick * 13, y - tick * 7) > 0.988) v = Math.min(1, v + 0.4); // a glint
        const ch = RAMP[Math.min(RAMP.length - 1, Math.floor(v * RAMP.length))];
        g.fillStyle = v > 0.8 ? `rgba(255, 196, 120, ${0.95 * v})` : v > 0.5 ? `rgba(255, 122, 26, ${0.5 + v * 0.5})` : `rgba(240, 96, 6, ${0.45 + v * 0.7})`;
        g.fillText(ch, x * CW, y * CH);
      }
    }
    // stars: each on its own slow twinkle
    for (const [x, y, ph] of stars) {
      const a = 0.25 + 0.6 * (0.5 + 0.5 * Math.sin(time * 1.3 + ph));
      g.fillStyle = `rgba(255, 214, 170, ${a})`;
      g.fillText(a > 0.7 ? '*' : '+', x * CW, y * CH);
    }
    // the A in the medallion: brighter than the stone, its dot hopping on the
    // wordmark's beat
    if (logo) {
      const { n, m, x0, y0, body, dot } = logo;
      const b = (time % 1.5) / 1.5;
      const lift = Math.round((b < 0.34 ? Math.sin((b / 0.34) * Math.PI) : 0) * 2);
      for (let y = -lift; y < m; y++) {
        for (let x = 0; x < n; x++) {
          const bodyV = y >= 0 ? body[y * n + x] : 0;
          const dy = y + lift;
          const dotV = dy >= 0 && dy < m ? dot[dy * n + x] : 0;
          const v = Math.max(bodyV, dotV);
          if (v < 0.3) continue;
          const isDot = dotV > bodyV;
          g.fillStyle = isDot ? 'rgba(255, 236, 200, 1)' : v > 0.75 ? 'rgba(255, 150, 40, 1)' : 'rgba(255, 107, 0, 0.9)';
          g.fillText(isDot ? '@' : v > 0.75 ? '#' : '*', (x0 + x) * CW, (y0 + y) * CH);
        }
      }
    }
    // the fires: a tongue of flame over each bowl, reshaped every frame
    const top = fy - 1;
    const tall = rows * 0.085;
    const wide = (0.02 * w) / CW;
    const beat = Math.floor(time * 9);
    for (const cx of fx) {
      for (let dy = 0; dy < tall * 1.35; dy++) {
        const f = dy / tall; // 0 at the bowl
        const sway = Math.sin(time * 6 + dy * 0.5 + cx) * f * 1.6;
        const half = wide * (1 - f * 0.78) * (0.8 + 0.4 * hash(beat, Math.round(cx) + dy));
        for (let dx = -Math.ceil(wide); dx <= Math.ceil(wide); dx++) {
          const d = Math.abs(dx - sway);
          if (d > half || hash(dx + beat * 7, dy + Math.round(cx)) < f * 0.55) continue;
          const heat = (1 - f) * (1 - d / (half + 0.01));
          g.fillStyle = heat > 0.5 ? `rgba(255, 236, 190, ${0.95})` : heat > 0.22 ? 'rgba(255, 170, 70, 0.95)' : 'rgba(255, 107, 0, 0.85)';
          g.fillText(heat > 0.5 ? '@' : heat > 0.22 ? '%' : '*', Math.round(cx + dx) * CW, Math.round(top - dy) * CH);
        }
      }
    }
  }

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    if (!w || !h) return;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    cols = Math.ceil(w / CW);
    rows = Math.ceil(h / CH);
    build();
    sampleLogo();
    draw();
  };

  const loop = (now) => {
    raf = requestAnimationFrame(loop);
    if (now - last < 70) return;
    time += Math.min(0.1, (now - last) / 1000);
    last = now;
    if (base) draw();
  };

  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  resize();
  if (!reducedMotion) raf = requestAnimationFrame(loop);

  return {
    dispose() {
      cancelAnimationFrame(raf);
      ro.disconnect();
    },
  };
}
