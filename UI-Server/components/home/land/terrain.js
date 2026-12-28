// The footer's hills as curves: for drawing them, and for standing things on
// them. Positions across are 0 to 1; heights are in words (the size of the big
// name), counted from the flat ground under the hills (--base).

// Bézier curves, in the units of their own drawing: a start, then two handles
// and an end each.
const HILLS = {
  far: { wide: 1440, high: 207, words: 0.6, points: [[0, 80], [170, 10], [330, 0], [520, 40], [710, 80], [850, 102], [1040, 64], [1230, 26], [1330, 0], [1440, 20]] },
  near: { wide: 1440, high: 184, words: 0.46, points: [[0, 176], [200, 216], [420, 206], [640, 156], [860, 106], [1010, 52], [1180, 60], [1350, 68], [1380, 96], [1440, 116]] },
};

const bezier = (a, b, c, d, t) => {
  const u = 1 - t;
  return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d;
};

export function heightAt(name, across) {
  const { wide, high, words, points } = HILLS[name];
  const x = Math.min(Math.max(across, 0), 1) * wide;
  let i = 0;
  while (i + 3 < points.length - 1 && x > points[i + 3][0]) i += 3;
  const [a, b, c, d] = points.slice(i, i + 4);
  let from = 0;
  let to = 1;
  for (let n = 0; n < 24; n += 1) {
    const t = (from + to) / 2;
    if (bezier(a[0], b[0], c[0], d[0], t) < x) from = t;
    else to = t;
  }
  return ((high - bezier(a[1], b[1], c[1], d[1], from)) / high) * words;
}

// The drawing runs on far below its box, to the bottom of the page.
export const hill = (name) => {
  const { wide, high, points: [start, ...rest] } = HILLS[name];
  return { viewBox: `0 0 ${wide} ${high}`, d: `M${start}C${rest.join(' ')}V2000H0Z` };
};

// The dot rolls along a line below the near hill's edge, and Kit and Bolt sit on
// it: this many words above LINE_BASE of the base (--line-base in home.module.css).
export const LINE_BASE = 0.72;
export const LINE_FRONT = 28; // its z-index among what stands on the hill
export const dotLine = (across) => heightAt('near', across) - 0.14;
