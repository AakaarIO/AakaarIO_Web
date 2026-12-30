// Chapter 1, Bolt: he walks down from the hero carrying the dot, tosses it,
// catches it and nods, then sends it on.

import * as THREE from 'three';
import { bell, curve, DOT, ease, HALF, ISLANDS, mix, on, span, spot, TO_VIEWER, travel } from '../ground';
import { block, cylinder, halfDisc, slab, square, thick } from '../solids';

const STOP = on(1, [-0.05, 0.1]);
const HAND = on(1, [-0.91, 0.15]);
export const DROP = on(1, [-0.67, 0.95]); // where he puts the dot down
const PATH = curve([spot([0, 0.15]), spot([0.25, 2]), spot([0.95, 4.2]), spot([0.9, 6.8]), spot([0.1, 9]), STOP]);

// Tossed up, down to the ground, and back to his hand; then the heights.
const TOSS = { up: 0.16, top: 0.24, hit: 0.36, caught: 0.5, hand: 1.15, high: 2.5 };
function tossHeight(p) {
  const { up, top, hit, caught, hand, high } = TOSS;
  if (p < top) return mix(hand, high, 1 - (1 - span(p, up, top)) ** 2);
  if (p < hit) return mix(high, DOT, span(p, top, hit) ** 2);
  return mix(DOT, hand, 1 - (1 - span(p, hit, caught)) ** 2);
}

export function beats(p) {
  const walked = travel(p, -0.94, -0.03);
  const bolt = {
    on: 1,
    spot: PATH.getPointAt(walked),
    yaw: TO_VIEWER - 0.08,
    arms: [[0, 1.3], [0, 0]],
    expression: 'happy',
    pointer: 1 - ease(p, -0.95, -0.8), // how much he follows the pointer
  };
  if (walked > 0 && walked < 1) {
    const heading = PATH.getTangentAt(walked);
    bolt.yaw = Math.atan2(heading.x, heading.z);
  }

  const dot = { spot: HAND.clone(), held: 1, by: 'robot' };
  let ring = null;
  if (p > TOSS.up && p < TOSS.caught + 0.04) {
    bolt.look = 'dot';
    bolt.expression = p > TOSS.top && p < TOSS.caught ? 'surprised' : 'happy';
    const reach = span(p, TOSS.top, TOSS.hit) * (1 - ease(p, TOSS.hit, TOSS.caught));
    bolt.arms = [[0.35 * reach, 1.3 - 0.3 * reach], [0.35 * reach, 0.9 * reach]];
    dot.held = Math.max(1 - span(p, TOSS.up, TOSS.up + 0.02), span(p, TOSS.caught, TOSS.caught + 0.03));
    dot.spot.y = tossHeight(p);
    dot.squash = bell(p, TOSS.hit, 0.012);
    ring = { spot: HAND, k: span(p, TOSS.hit, TOSS.hit + 0.14) };
  } else if (p >= TOSS.caught + 0.04 && p < 0.72) {
    bolt.expression = 'laugh';
    bolt.nod = p < 0.68 ? 1 : 0;
  } else if (p >= 0.72) {
    // off his hand and onto the ground
    bolt.look = p < 1.5 ? 'dot' : null;
    bolt.yaw = TO_VIEWER + 0.1;
    bolt.wave = 1;
    bolt.arms = [[0, 0], [0, 1.85]];
    const k = span(p, 0.72, 0.8);
    dot.held = 1 - span(p, 0.72, 0.735);
    dot.spot.lerp(DROP, k);
    dot.spot.y = mix(TOSS.hand, DOT, k * k);
  }

  return { cast: { robot: bolt }, dot, ring, bubble: ease(p, 0.3, 0.46) * (1 - ease(p, 1.2, 1.4)) };
}

export function build(b, group, paths) {
  const path = b.stones(paths, PATH, 'butter');
  b.island(group, ISLANDS[1], HALF[1], 0.55, 'butter');
  for (const i of [0, 1, 2]) {
    const top = 0.24 * (i + 1);
    b.add(group, slab(square(0.36, 0.08), top), 'sky', on(1, [1.06 + i * 0.25, 0.42 - i * 0.25], top)); // steps
  }
  b.shadow(group, on(1, [1.3, 0.16]), 0.55, 0.85);
  b.add(group, thick(halfDisc(0.42), 0.28), 'mint', on(1, [0.4, 1.46]), Math.PI / 2);
  b.shadow(group, on(1, [0.4, 1.46]), 0.36, 0.62, 0.24);
  // two short bars, one across the other
  b.add(group, thick(block(0.62, 0.22), 0.22), 'pink', on(1, [-1.45, -0.35], 0.11));
  b.add(group, thick(block(0.62, 0.22), 0.22), 'sky', on(1, [-1.45, -0.35], 0.33), Math.PI / 2);
  b.shadow(group, on(1, [-1.45, -0.35]), 0.5, 0.4);

  // A speech bubble that comes up by Bolt's head, growing from its tail.
  const bubble = new THREE.Group();
  b.add(bubble, thick(square(0.6, 0.26), 0.22).scale(1.2, 0.8, 1), 'pink', new THREE.Vector3(0.62, 0.72, 0));
  b.add(bubble, thick(new THREE.Shape().moveTo(0.18, 0.4).lineTo(0.52, 0.4).lineTo(0.05, 0.04), 0.22), 'pink');
  const stop = cylinder(0.075, 0.04, 24).rotateX(Math.PI / 2);
  for (const x of [0.32, 0.62, 0.92]) b.add(bubble, stop, 'ink', new THREE.Vector3(x, 0.72, 0.13));
  bubble.position.copy(on(1, [0.62, -0.3], 1.95));
  bubble.rotation.y = TO_VIEWER;
  group.add(bubble);

  return {
    path,
    show(state) {
      bubble.visible = state.bubble > 0;
      bubble.scale.setScalar(Math.max(0.001, state.bubble));
    },
  };
}
