// Chapter 5, Pip: up goes the flag, with the dot on top of its pole, and a
// bridge grows out to the next island.

import * as THREE from 'three';
import { arc, bell, curve, DOT, ease, HALF, inside, ISLANDS, mix, on, pop, span, TO_VIEWER } from '../ground';
import { cylinder, halfDisc, thick } from '../solids';

const HERE = 5;
const POLE = on(HERE, [-0.7, -0.55]);
const LOW = 0.55; // the pole before and after it goes up
const HIGH = 2.95;
export const LAND = on(HERE, [-0.1, 0.95]); // where the dot comes down again
const FOOT = POLE.clone().add(new THREE.Vector3(0.1, 0, 0.55));

// out of the doorway and down the step
const PATH = curve([
  inside(4, [0.48, -0.9], 0.2), inside(4, [0.48, -0.32], 0.2), inside(4, [0.58, 0.05]), inside(4, [1.4, 1.2]), inside(4, [1.5, 2.4]),
  on(4, [0.3, 4.7]), on(4, [1.1, 6.8]), on(HERE, [0.7, -3]), FOOT,
]);

export function beats(p) {
  const raised = ease(p, 0.14, 0.36);
  const flag = span(p, 0.32, 0.44);
  const built = span(p, 0.42, 0.66);
  const top = mix(LOW, HIGH, raised);

  let dot = null;
  let ring = null;
  if (p >= -0.26) {
    dot = { spot: PATH.getPointAt(ease(p, -0.26, 0.05)) };
    dot.spot.y += DOT;
    const up = span(p, 0.05, 0.13);
    if (up) dot.spot.lerp(POLE.clone().setY(top + 0.06 + DOT), up).setY(dot.spot.y + arc(up) * 0.5);
    // it drops off, bounces once and is ready for the bridge
    const down = span(p, 0.6, 0.68);
    if (down) {
      dot.spot.lerp(LAND, down * 0.8 + ease(p, 0.68, 0.75) * 0.2);
      dot.spot.y = mix(top + 0.06 + DOT, DOT, down * down) + arc(span(p, 0.68, 0.75)) * 0.5;
      dot.squash = bell(p, 0.68, 0.01);
      ring = { spot: POLE.clone().lerp(LAND, 0.8), k: span(p, 0.68, 0.8) };
    }
  }

  // hand over hand while the flag goes up
  const pull = raised > 0 && raised < 1 ? Math.sin(raised * 26) * 0.5 : 0;
  const cheer = ease(p, 0.38, 0.44) * (1 - ease(p, 0.84, 0.9));
  const pip = {
    on: HERE,
    spot: on(HERE, [0.55, 0.3]),
    yaw: p < 0.4 ? TO_VIEWER - 0.45 : TO_VIEWER - 0.1,
    arms: p < 0.38 ? [[1.5 + pull, 0], [1.5 - pull, 0]] : [[0.3, 1.5 * cheer], [0.3, 1.5 * cheer]],
    hop: arc(span(p, 0.4, 0.48)) * 0.3,
    expression: p > 0.38 && p < 0.62 ? 'laugh' : 'happy',
    look: p < 1.5 ? 'dot' : null,
  };
  return { cast: { penguin: pip }, dot, ring, top, flag, built };
}

export function build(b, group, paths) {
  const path = b.stones(paths, PATH, 'sky');
  b.island(group, ISLANDS[HERE], HALF[HERE], 0.5, 'sky');

  b.add(group, cylinder(0.34, 0.18), 'white', POLE.clone().setY(0.18));
  b.shadow(group, POLE, 0.6);
  const pole = b.add(group, cylinder(0.055, 1, 24).translate(0, 1, 0), 'ink', POLE);
  const cap = b.add(group, cylinder(0.13, 0.07, 32), 'butter', POLE);

  // A flag caught mid-wave: a wavy strip, as tall as the flag is.
  const [long, tall, wave] = [1.25, 0.78, 0.09];
  const edge = (side) => Array.from({ length: 25 }, (_, i) => {
    const k = i / 24;
    return new THREE.Vector2(k * long, Math.sin(k * Math.PI * 2) * wave * k + side);
  });
  const cloth = thick(new THREE.Shape([...edge(-0.005), ...edge(0.005).reverse()]), tall).rotateX(-Math.PI / 2);
  const flag = b.add(group, cloth, 'pink', POLE);

  b.add(group, cylinder(0.5, 0.24), 'butter', on(HERE, [-1.55, 0.35], 0.24));
  b.add(group, cylinder(0.32, 0.24), 'pink', on(HERE, [-1.55, 0.35], 0.48));
  b.shadow(group, on(HERE, [-1.55, 0.35]), 0.72);
  b.add(group, thick(halfDisc(0.42), 0.28), 'mint', on(HERE, [1.55, -0.45]));
  b.shadow(group, on(HERE, [1.55, -0.45]), 0.66, 0.38, 0.24);

  return {
    path,
    show({ top, flag: out }, { now }) {
      pole.scale.y = top;
      cap.position.y = top + 0.06;
      flag.visible = out > 0;
      flag.position.y = top - tall / 2 - 0.08;
      flag.scale.set(Math.max(0.001, pop(out)), 1, 1);
      flag.rotation.y = TO_VIEWER + Math.sin(now * 1.7) * 0.09;
    },
  };
}
