// Chapter 6, Remy and Coco: the dot crosses the bridge and visitors follow it.
// Coco greets them, Remy keeps watch, and trees come up.

import * as THREE from 'three';
import { arc, curve, DOT, ease, HALF, isClear, ISLANDS, on, pop, span, TO_VIEWER, travel } from '../ground';
import { block, cylinder, thick, turned } from '../solids';
import { LAND } from './launch';

const HERE = 6;
const PLINTH = on(HERE, [0, 0]);
const STAND = 0.34; // its height
const WATCH = on(HERE, [1.62, -0.3]);
const TOWER = 0.5;

// Over the bridge: a gentle arch between the two islands.
const PATH = curve([
  LAND, on(5, [0.3, 2.3]), on(5, [0.95, 4.2], 0.42), on(5, [1.25, 6.2], 0.6), on(HERE, [0.95, -4], 0.42), on(HERE, [0.2, -2.3]), on(HERE, [-0.05, -0.8]),
]);
const BRIDGE = [0.12, 0.88]; // the part of it that visitors walk, before going to their own spots

const VISITORS = [
  { colour: 'pink', to: on(HERE, [-1.0, 0.75]) },
  { colour: 'butter', to: on(HERE, [0.95, 0.85]) },
  { colour: 'sky', to: on(HERE, [-0.4, 1.45]) },
  { colour: 'white', to: on(HERE, [0.4, 1.5]) },
];
const TREES = [
  { at: [-2.05, 0.1], colour: 'pink', size: 1.05, from: 0.1 },
  { at: [0.95, -1.4], colour: 'butter', size: 1.25, from: 0.2 },
  { at: [-0.85, -1.55], colour: 'sky', size: 1, from: 0.3 },
  { at: [2.15, 0.45], colour: 'pink', size: 0.72, from: 0.4 },
  { at: [-1.7, 0.75], colour: 'butter', size: 0.62, from: 0.5 },
];

export function beats(p) {
  let dot = null;
  if (p >= -0.25) {
    dot = { spot: PATH.getPointAt(ease(p, -0.25, 0.1)) };
    const up = span(p, 0.1, 0.17);
    dot.spot.lerp(PLINTH, up);
    dot.spot.y += DOT + (STAND - dot.spot.y) * up + arc(up) * 0.5;
  }
  const visitors = VISITORS.map(({ to }, i) => {
    const s = travel(p, -0.14 + i * 0.09, 0.32 + i * 0.09);
    const spot = PATH.getPointAt(BRIDGE[0] + (BRIDGE[1] - BRIDGE[0]) * Math.min(1, s / 0.82)).lerp(to, ease(s, 0.78, 1));
    const glad = arc(span(p, 0.64 + i * 0.02, 0.71 + i * 0.02)) * 0.3;
    spot.y += Math.abs(Math.sin(s * Math.PI * 9)) * 0.15 + glad;
    return { spot, size: span(s, 0, 0.05), there: s };
  });

  const greeting = p > 0.02 && p < 0.64;
  const next = visitors.find((v) => v.there < 0.9) || visitors[3];
  return {
    cast: {
      bear: {
        on: HERE,
        spot: on(HERE, [-1.2, -0.55]),
        yaw: TO_VIEWER + 0.15,
        arms: greeting ? [[0, 0], [0, 1.8]] : [[0, 0.1], [0, 0.1]],
        wave: greeting ? 1 : 0,
        expression: greeting ? 'happy' : 'laugh',
        look: greeting ? next.spot : null,
      },
      cat: {
        on: HERE,
        spot: WATCH,
        elev: TOWER,
        yaw: TO_VIEWER - 0.15,
        arms: [[0.1, 0.05], [0.1, 0.05]],
        expression: p > 0.64 ? 'happy' : 'smile',
        // from one side of the island to the other and back
        look: p > 0.68 ? null : on(HERE, [Math.sin(p * 17) * 4, 2.6], 0.9),
      },
    },
    dot,
    visitors,
    trees: TREES.map(({ from }) => span(p, from, from + 0.12)),
  };
}

export function build(b, group, paths) {
  // the bridge belongs to the launch, which builds it plank by plank
  const plank = thick(block(1.05, 0.12), 0.34).translate(0, -0.06, 0);
  const path = b.row(paths, plank, 'butter', PATH, { gap: 0.52, turn: true });
  b.island(group, ISLANDS[HERE], HALF[HERE], 0.5, 'mint');

  b.add(group, cylinder(0.44, STAND), 'white', PLINTH.clone().setY(STAND));
  b.shadow(group, PLINTH, 0.75);
  b.add(group, cylinder(0.56, TOWER), 'pink', WATCH.clone().setY(TOWER));
  b.shadow(group, WATCH, 0.85);

  const trunk = cylinder(0.06, 0.34, 20).translate(0, 0.34, 0);
  const crown = turned([[0, 0.24], [0.26, 0.25], [0.33, 0.3], [0.34, 0.37], [0.3, 0.55], [0.19, 0.9], [0.1, 1.16], [0.05, 1.23], [0, 1.25]]);
  const trees = TREES.map(({ at, colour, size }) => {
    const tree = new THREE.Group();
    tree.position.copy(on(HERE, at));
    b.add(tree, trunk, 'ink');
    b.add(tree, crown, colour);
    b.shadow(tree, null, 0.5);
    group.add(tree);
    return { tree, size };
  });

  // Visitors: small rounded pawns with two eyes.
  const body = turned([[0, 0], [0.15, 0.005], [0.185, 0.04], [0.19, 0.1], [0.17, 0.34], [0.15, 0.46], [0.1, 0.56], [0.05, 0.6], [0, 0.61]], 32);
  const eye = cylinder(0.024, 0.02, 16).rotateX(Math.PI / 2);
  const people = VISITORS.map(({ colour }) => {
    const one = new THREE.Group();
    b.add(one, body, colour);
    for (const x of [-0.055, 0.055]) b.add(one, eye, 'ink', new THREE.Vector3(x, 0.42, 0.165));
    one.rotation.y = TO_VIEWER;
    group.add(one);
    return { one, shadow: b.shadow(group, null, 0.26) };
  });

  return {
    path,
    show({ trees: grown, visitors }) {
      trees.forEach(({ tree, size }, i) => {
        tree.visible = grown[i] > 0;
        tree.scale.setScalar(Math.max(0.001, pop(grown[i]) * size));
      });
      people.forEach(({ one, shadow }, i) => {
        const { spot, size } = visitors[i];
        one.visible = shadow.visible = size > 0;
        one.scale.setScalar(Math.max(0.001, pop(size)));
        one.position.copy(spot);
        shadow.position.set(spot.x, 0.02, spot.z);
        shadow.material.opacity = isClear(spot) ? 0 : 0.3;
      });
    },
  };
}
