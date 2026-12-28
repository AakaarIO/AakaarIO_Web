// What the sky (../sky.js) shows at a position on the story: the hero's sky at
// the top, a glow of two colours round each chapter's island, and the hero's
// sky again in the finale. A pure function of the position, like the scene.
//
// No Three.js here: this is in the page's first load.
//
//   skyAt(at, frame, phone) → { col, box, amt, fade } for sky.set()
//
// frame is where the scene sits on the screen, in parts of the screen:
// { x, y } its middle (y counted from the bottom), { rx, ry } the glow's radius.

import { CHAPTERS, FINALE } from './chapters';

// The page's pastels (home.module.css). Secondary text keeps 4.5:1 on each of
// them at full strength, except orange, which never goes above 0.55.
export const SKY_COLOURS = {
  sky: [0.812, 0.894, 0.98],
  lilac: [0.902, 0.867, 0.984],
  peach: [1, 0.824, 0.69],
  orange: [1, 0.698, 0.478],
  mint: [0.749, 0.91, 0.824],
  butter: [1, 0.878, 0.541],
  pink: [1, 0.769, 0.812],
};
const ORANGE_MOST = 0.55;

// Four soft patches, laid over the paper in this order.
const HERO = {
  patches: [
    { colour: 'sky', at: [0.55, 1.05], size: [0.6, 0.75], amount: 0.9 },
    { colour: 'lilac', at: [0.95, 0.95], size: [0.45, 0.6], amount: 0.9 },
    { colour: 'peach', at: [0.9, 0.5], size: [0.5, 0.55], amount: 0.95 },
    { colour: 'orange', at: [1, 0.55], size: [0.3, 0.38], amount: ORANGE_MOST },
  ],
  fade: [0, 0.42], // into the paper at the bottom
};

// A chapter: two patches round the island, and the hero's other two gone.
const glow = ([first, second], { x, y, rx, ry }, phone) => ({
  patches: [
    { colour: first, at: [x - 0.28 * rx, y + 0.22 * ry], size: [rx, ry], amount: 0.9 },
    { colour: second, at: [x + 0.36 * rx, y - 0.26 * ry], size: [0.8 * rx, 0.8 * ry], amount: 0.85 },
    { ...HERO.patches[2], amount: 0 },
    { ...HERO.patches[3], amount: 0 },
  ],
  // on phones the text is below the scene, and the sky stops above it
  fade: phone ? [0.34, 0.5] : [0, 0.16],
});

const clamp = (k) => Math.min(1, Math.max(0, k));
// as the camera's travel in ground.js
const travel = (at, from, to) => {
  const k = clamp((at - from) / (to - from));
  return (k + k * k * (3 - 2 * k)) / 2;
};

const out = { col: new Float32Array(12), box: new Float32Array(16), amt: new Float32Array(4), fade: new Float32Array(2) };
const write = (state, k) => {
  const mix = (array, i, to) => {
    array[i] += (to - array[i]) * k;
  };
  state.patches.forEach(({ colour, at, size, amount }, i) => {
    SKY_COLOURS[colour].forEach((channel, c) => mix(out.col, i * 3 + c, channel));
    [...at, ...size].forEach((value, c) => mix(out.box, i * 4 + c, value));
    mix(out.amt, i, colour === 'orange' ? Math.min(amount, ORANGE_MOST) : amount);
  });
  state.fade.forEach((value, i) => mix(out.fade, i, value));
};

export function skyAt(at, frame, phone) {
  write(HERO, 1);
  for (const { glow: colours, view } of CHAPTERS) write(glow(colours, frame, phone), travel(at, ...view.travel));
  write(HERO, travel(at, ...FINALE.view.travel));
  return out;
}
