// What happens in the story, as one pure function: beatsAt(at) gives the camera,
// every mascot's place and pose, and the dot for a position on the story (see
// chapters.js for how positions are counted). Nothing here remembers anything,
// so scrolling back undoes it all.
//
// Ground coordinates are [right, down] as seen on screen; spot() turns them
// into the world's x and z.

import * as THREE from 'three';
import { CHAPTERS, HERO_VIEW } from './chapters';

export const spot = ([right, down], y = 0) =>
  new THREE.Vector3((right + down) * Math.SQRT1_2, y, (down - right) * Math.SQRT1_2);

// How far a spot is onto an island: 0 off its edge, 1 well inside. Shadows need
// something to fall on.
export const footing = ({ x, z }) =>
  Math.max(
    ...ISLANDS.map((c, i) => {
      const dx = Math.abs(x - c.x);
      const dz = Math.abs(z - c.z);
      return THREE.MathUtils.clamp((i ? Math.min(1.6 - Math.max(dx, dz), (2.7 - dx - dz) / 1.4) : 2 - Math.hypot(dx, dz)) / 0.5, 0, 1);
    })
  );

export const TO_VIEWER = Math.PI / 4; // yaw that faces the camera
export const DOT = 0.24; // its radius

const mix = THREE.MathUtils.lerp;
const span = (at, from, to) => THREE.MathUtils.clamp((at - from) / (to - from), 0, 1);
const ease = (at, from, to) => {
  const k = span(at, from, to);
  return k * k * (3 - 2 * k);
};
// gentler at the ends than a straight line, but it still leaves with the scroll
const travel = (at, from, to) => (span(at, from, to) + ease(at, from, to)) / 2;

// ── places ───────────────────────────────────────────────────────────────

const VIEWS = CHAPTERS.filter((c) => c.view).map((c) => c.view);
export const ISLANDS = [HERO_VIEW, ...VIEWS].map((view) => spot(view.at));
const [, ONE, TWO] = ISLANDS;

const curve = (points) => new THREE.CatmullRomCurve3(points, false, 'centripetal');

const BOLT_START = spot([0, 0.15]);
const BOLT_STOP = ONE.clone().add(spot([-0.05, 0.1]));
export const FIRST_PATH = curve([
  BOLT_START,
  spot([0.25, 2]),
  spot([0.95, 4.2]),
  spot([0.9, 6.8]),
  spot([0.1, 9]),
  BOLT_STOP,
]);

// Bao's floor plan, in the second island's own x and z.
const A = 1.35;
const inPlan = ([x, z]) => new THREE.Vector3(TWO.x + x, 0, TWO.z + z);
const DOOR = [0.15, -A]; // where the dot comes in, and the first corner it draws from

const BOLT_HAND = BOLT_STOP.clone().add(spot([-0.86, 0.05]));
const DROP = BOLT_STOP.clone().add(spot([-0.62, 0.85]));
export const SECOND_PATH = curve([
  DROP,
  ONE.clone().add(spot([-0.1, 2.8])),
  ONE.clone().add(spot([1.2, 5])),
  ONE.clone().add(spot([1.9, 7.2])),
  TWO.clone().add(spot([0.95, -2.6])),
  inPlan(DOOR),
]);

// ── the floor plan ───────────────────────────────────────────────────────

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
  const a = inPlan(ROUTE[i - 1].to);
  const b = inPlan(to);
  const long = a.distanceTo(b);
  stretches.push({ a, b, pen, from: length, long });
  length += long;
});
export const LINES = stretches.filter((s) => s.pen);
// Door swings: a quarter circle from the hinge, drawn once the dot is past.
export const DOORS = [
  { hinge: inPlan([-0.35, A]), size: 0.6, turn: 0, after: stretches[3].from + 0.6 },
  { hinge: inPlan([0.15, -0.75]), size: 0.5, turn: 1, after: stretches[8].from + 0.5 },
  { hinge: inPlan([-0.5, 0.25]), size: 0.5, turn: 2, after: stretches[13].from + 0.5 },
];

const alongRoute = (s, out) => {
  const part = stretches.find((x) => s <= x.from + x.long) || stretches[stretches.length - 1];
  return out.lerpVectors(part.a, part.b, THREE.MathUtils.clamp((s - part.from) / part.long, 0, 1));
};
const PUSH = stretches[0].long; // the first wall: Bao rolls the dot along it
const REST = inPlan([0.75, 0.8]); // where the dot ends up, in the front room
const BAO_WAIT = inPlan([DOOR[0] + 0.72, -A - 0.05]);
const BAO_STOP = inPlan([-1.02, -A - 0.15]);

// ── the beats ────────────────────────────────────────────────────────────

// Tossed up, down to the ground, and back to his hand; then the heights.
const TOSS = { up: 1.16, top: 1.24, hit: 1.36, caught: 1.5, hand: 1.15, high: 2.5 };
function tossHeight(at) {
  const { up, top, hit, caught, hand, high } = TOSS;
  if (at < top) return mix(hand, high, 1 - (1 - span(at, up, top)) ** 2);
  if (at < hit) return mix(high, DOT, span(at, top, hit) ** 2);
  return mix(DOT, hand, 1 - (1 - span(at, hit, caught)) ** 2);
}

export function beatsAt(at) {
  // camera: from one view to the next
  const look = ISLANDS[0].clone();
  let { wide, tall } = HERO_VIEW;
  VIEWS.forEach((view, i) => {
    const k = travel(at, ...view.travel);
    look.lerp(ISLANDS[i + 1], k);
    wide = mix(wide, view.wide, k);
    tall = mix(tall, view.tall, k);
  });

  // Bolt: walks down the path to the first chapter, tosses the dot, sends it on
  const walked = travel(at, 0.06, 0.97);
  const bolt = {
    spot: FIRST_PATH.getPointAt(walked),
    yaw: TO_VIEWER - 0.08,
    arms: [[0, 1.3], [0, 0]],
    expression: 'happy',
    pointer: 1 - ease(at, 0.05, 0.2), // how much he follows the pointer
    dot: 0, // how much he follows the dot
    nod: 0,
    wave: 0,
  };
  if (walked > 0 && walked < 1) {
    const heading = FIRST_PATH.getTangentAt(walked);
    bolt.yaw = Math.atan2(heading.x, heading.z);
  }
  if (at > TOSS.up && at < TOSS.caught + 0.04) {
    bolt.dot = 1;
    bolt.expression = at > TOSS.top && at < TOSS.caught ? 'surprised' : 'happy';
    const reach = span(at, TOSS.top, TOSS.hit) * (1 - ease(at, TOSS.hit, TOSS.caught));
    bolt.arms = [[0.35 * reach, 1.3 - 0.3 * reach], [0.35 * reach, 0.9 * reach]];
  } else if (at >= TOSS.caught + 0.04 && at < 1.74) {
    bolt.expression = 'laugh';
    bolt.nod = at < 1.7 ? 1 : 0;
  } else if (at >= 1.74) {
    bolt.dot = 1;
    bolt.yaw = TO_VIEWER + 0.1;
    bolt.wave = 1;
    bolt.arms = [[0, 0], [0, 1.85]];
  }

  // The dot: in his hand, tossed, rolled down the path, then drawing the plan
  const dot = { spot: BOLT_HAND.clone(), held: 1, squash: 0, ring: 0, ringSpot: BOLT_HAND };
  const drawn = at < 2.36
    ? PUSH * ease(at, 2.16, 2.36)
    : PUSH + (length - PUSH) * span(at, 2.36, 2.84);
  if (at > TOSS.up && at < TOSS.caught + 0.03) {
    dot.held = Math.max(1 - span(at, TOSS.up, TOSS.up + 0.02), span(at, TOSS.caught, TOSS.caught + 0.03));
    dot.spot.y = tossHeight(at);
    dot.squash = Math.exp(-(((at - TOSS.hit) / 0.012) ** 2));
    dot.ring = span(at, TOSS.hit, TOSS.hit + 0.14);
  } else if (at >= 1.72 && at < 1.8) {
    // off his hand and onto the ground
    const k = span(at, 1.72, 1.8);
    dot.held = 1 - span(at, 1.72, 1.735);
    dot.spot.lerp(DROP, k);
    dot.spot.y = mix(TOSS.hand, DOT, k * k);
  } else if (at >= 1.8) {
    dot.held = 0;
    if (at < 2.16) SECOND_PATH.getPointAt(ease(at, 1.78, 2.13), dot.spot);
    else alongRoute(drawn, dot.spot);
    if (at > 2.86) dot.spot.lerp(REST, ease(at, 2.86, 2.95));
    dot.spot.y = DOT;
  }

  // Bao: rolls the dot along the first wall, then watches it draw the rest
  const pushing = ease(at, 2.16, 2.36);
  const done = ease(at, 2.88, 2.96);
  const bao = {
    spot: BAO_WAIT.clone().lerp(BAO_STOP, pushing),
    yaw: at < 2.12 ? TO_VIEWER + 0.4 : at < 2.37 ? -Math.PI / 2 : TO_VIEWER,
    lean: at > 2.12 && at < 2.37 ? 0.16 : 0,
    arms: at > 2.12 && at < 2.37 ? [[1.3, -0.15], [1.3, -0.15]] : [[2.5 * done, 0.5 * done], [2.5 * done, 0.5 * done]],
    expression: at > 2.88 ? 'laugh' : 'happy',
    dot: at > 2.88 ? 0 : 1,
  };

  return { look, wide, tall, bolt, bao, dot, drawn, bubble: ease(at, 1.3, 1.46) };
}
