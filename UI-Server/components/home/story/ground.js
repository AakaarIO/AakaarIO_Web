// The lie of the land, and the small maths every scene uses.
//
// Spots on the ground are given as [right, down] as seen on screen, or, where
// things line up with an island's sides, as the island's own [x, z].

import * as THREE from 'three';
import { CHAPTERS, FINALE, HERO } from './chapters';

export const TO_VIEWER = Math.PI / 4; // yaw that faces the camera
export const DOT = 0.24; // the dot's radius

// ── maths ────────────────────────────────────────────────────────────────

export const mix = THREE.MathUtils.lerp;
export const span = (p, from, to) => THREE.MathUtils.clamp((p - from) / (to - from), 0, 1);
export const ease = (p, from, to) => {
  const k = span(p, from, to);
  return k * k * (3 - 2 * k);
};
// gentler at the ends than a straight line, but it still leaves with the scroll
export const travel = (p, from, to) => (span(p, from, to) + ease(p, from, to)) / 2;
export const arc = (k) => 4 * k * (1 - k); // up and down again: 0, 1, 0
export const bell = (p, at, width) => Math.exp(-(((p - at) / width) ** 2)); // a short bump
export const pop = (k) => 1 + 2.7 * (k - 1) ** 3 + 1.7 * (k - 1) ** 2; // 0 to 1, a little past it on the way

// ── places ───────────────────────────────────────────────────────────────

export const spot = ([right, down], y = 0) =>
  new THREE.Vector3((right + down) * Math.SQRT1_2, y, (down - right) * Math.SQRT1_2);

export const VIEWS = [HERO, ...CHAPTERS, FINALE].map((c) => c.view);
export const ISLANDS = [HERO, ...CHAPTERS].map((c) => spot(c.view.at));
export const HALF = [2.05, 1.6, 1.95, 1.8, 1.95, 1.8, 2]; // the first is round, the others square

export const on = (island, place, y = 0) => ISLANDS[island].clone().add(spot(place, y));
export const inside = (island, [x, z], y = 0) => ISLANDS[island].clone().add(new THREE.Vector3(x, y, z));

// How far a spot is onto an island: 0 off its edge, 1 well inside. Shadows need
// something to fall on.
export const footing = ({ x, z }) =>
  Math.max(
    ...ISLANDS.map((c, i) => {
      const dx = Math.abs(x - c.x);
      const dz = Math.abs(z - c.z);
      const deep = i ? Math.min(HALF[i] - Math.max(dx, dz), (HALF[i] * 2 - 0.5 - dx - dz) / 1.4) : HALF[0] - Math.hypot(dx, dz);
      return THREE.MathUtils.clamp(deep / 0.5, 0, 1);
    })
  );
export const isClear = ({ x, z }) =>
  ISLANDS.every((c, i) => (i ? Math.max(Math.abs(x - c.x), Math.abs(z - c.z)) : Math.hypot(x - c.x, z - c.z)) > HALF[i] + 0.43);

// In the finale the islands come together, as tiles of one shape with the last
// island nearest. This is each one's place in it, in rows and columns.
const TILE = 4.2;
const TILES = [[0, 0], [1, 0], [0, 1], [1, 1], [2, 1], [1, 2], [2, 2]];
const SHIFTS = TILES.map(([i, j], n) => inside(6, [(i - 2) * TILE, (j - 2) * TILE]).sub(ISLANDS[n]));
export const shifts = (together) => SHIFTS.map((s) => s.clone().multiplyScalar(together));

export const curve = (points) => new THREE.CatmullRomCurve3(points, false, 'centripetal');

// Goes from stop to stop, standing still in between: [[from, to, spot], ...].
export const walk = (p, start, legs) => {
  const at = start.clone();
  for (const [from, to, stop] of legs) at.lerp(stop, ease(p, from, to));
  return at;
};
export const facing = (from, to) => Math.atan2(to.x - from.x, to.z - from.z);
