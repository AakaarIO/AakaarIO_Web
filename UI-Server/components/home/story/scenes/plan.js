// Chapter 2, Bao: they roll the dot along the first wall of a floor plan, and it
// draws the rest by itself.

import * as THREE from 'three';
import { curve, DOT, ease, HALF, inside, ISLANDS, on, span, TO_VIEWER } from '../ground';
import { PAINT } from '../solids';
import { DROP } from './describe';

const A = 1.35; // the plan's half width
const DOOR = [0.15, -A]; // where the dot comes in, and the first corner it draws from
const here = (place) => inside(2, place);

const PATH = curve([DROP, on(1, [-0.1, 2.8]), on(1, [1.2, 5]), on(1, [1.9, 7.2]), on(2, [0.95, -2.6]), here(DOOR)]);

// The route the dot rolls; a stretch with pen: false leaves no line.
const ROUTE = [
  { to: DOOR },
  { to: [-A, -A] },
  { to: [-A, A] },
  { to: [-0.35, A] },
  { to: [0.25, A], pen: false }, // front door
  { to: [A, A] },
  { to: [A, -A] },
  { to: DOOR },
  { to: [0.15, -0.75] },
  { to: [0.15, -0.25], pen: false }, // a door between two rooms
  { to: [0.15, 0.25] },
  { to: [A, 0.25] },
  { to: [0.15, 0.25], pen: false }, // back along the wall it just drew
  { to: [-0.5, 0.25] },
  { to: [-1, 0.25], pen: false }, // and another door
  { to: [-A, 0.25] },
];
const stretches = [];
let length = 0;
ROUTE.forEach(({ to, pen = true }, i) => {
  if (!i) return;
  const a = here(ROUTE[i - 1].to);
  const b = here(to);
  const long = a.distanceTo(b);
  stretches.push({ a, b, pen, from: length, long });
  length += long;
});
// Door swings: a quarter circle from the hinge, drawn once the dot is past.
const DOORS = [
  { hinge: here([-0.35, A]), size: 0.6, turn: 0, after: stretches[3].from + 0.6 },
  { hinge: here([0.15, -0.75]), size: 0.5, turn: 1, after: stretches[8].from + 0.5 },
  { hinge: here([-0.5, 0.25]), size: 0.5, turn: 2, after: stretches[13].from + 0.5 },
];

const alongRoute = (s) => {
  const part = stretches.find((x) => s <= x.from + x.long) || stretches[stretches.length - 1];
  return part.a.clone().lerp(part.b, span(s, part.from, part.from + part.long));
};
const PUSH = stretches[0].long; // the first wall: Bao rolls the dot along it
export const REST = here([0.75, 0.8]); // where the dot ends up, in the front room
export const FRONT_DOOR = here([-0.05, A]);
const WAIT = here([DOOR[0] + 0.72, -A - 0.05]);
const STOP = here([-1.02, -A - 0.15]);

export function beats(p) {
  const pushed = ease(p, 0.12, 0.27);
  const pushing = p > 0.09 && p < 0.28;
  const drawn = PUSH * pushed + (length - PUSH) * span(p, 0.27, 0.58);
  const done = ease(p, 0.6, 0.67);

  let dot = null;
  if (p >= -0.2) {
    dot = { spot: p < 0.12 ? PATH.getPointAt(ease(p, -0.22, 0.1)) : alongRoute(drawn).lerp(REST, ease(p, 0.59, 0.66)) };
    dot.spot.y = DOT;
  }

  return {
    cast: {
      panda: {
        on: 2,
        spot: WAIT.clone().lerp(STOP, pushed),
        yaw: p < 0.09 ? TO_VIEWER + 0.4 : pushing ? -Math.PI / 2 : TO_VIEWER,
        lean: pushing ? 0.16 : 0,
        arms: pushing ? [[1.3, -0.15], [1.3, -0.15]] : [[2.5 * done, 0.5 * done], [2.5 * done, 0.5 * done]],
        expression: done > 0.3 ? 'laugh' : 'happy',
        look: done > 0.3 ? null : 'dot',
      },
    },
    dot,
    drawn,
  };
}

export function build(b, group, paths) {
  const path = b.stones(paths, PATH, 'sky');
  b.island(group, ISLANDS[2], HALF[2], 0.5, 'sky');

  // One thin bar per wall, and short ones round each door's swing, each as long
  // as the dot has drawn it.
  const bars = stretches.filter((s) => s.pen).map((line) => ({ ...line, width: 0.075 }));
  for (const { hinge, size, turn, after } of DOORS) {
    const swing = (i) => {
      const x = Math.cos((i / 10) * (Math.PI / 2)) * size;
      const z = Math.sin((i / 10) * (Math.PI / 2)) * size;
      const [dx, dz] = [[x, -z], [z, x], [-x, z]][turn];
      return new THREE.Vector3(hinge.x + dx, 0, hinge.z + dz);
    };
    for (let i = 0; i < 10; i += 1) {
      const [from, to] = [swing(i), swing(i + 1)];
      bars.push({ a: from, b: to, long: from.distanceTo(to), from: after + (i / 10) * size, width: 0.045 });
    }
  }
  const plan = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.02, 1), new THREE.MeshBasicMaterial({ color: PAINT.white }), bars.length);
  plan.frustumCulled = false;
  group.add(plan);
  const bar = new THREE.Object3D();
  let shown = null;
  return {
    path,
    show({ drawn }) {
      if (drawn === shown) return;
      shown = drawn;
      bars.forEach(({ a, b: end, from, long, width }, i) => {
        const k = span(drawn, from, from + long);
        bar.position.lerpVectors(a, end, k / 2).setY(0.012);
        bar.rotation.y = Math.atan2(end.x - a.x, end.z - a.z);
        bar.scale.set(k && width, 1, k && long * k + width); // square ends that meet at corners
        bar.updateMatrix();
        plan.setMatrixAt(i, bar.matrix);
      });
      plan.instanceMatrix.needsUpdate = true;
    },
  };
}
