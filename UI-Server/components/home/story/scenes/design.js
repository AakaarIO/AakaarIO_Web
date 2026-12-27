// Chapter 3, Kit: three outlines wait on the ground. Under the dot each rises
// into a solid, and Kit paints it.

import * as THREE from 'three';
import { arc, curve, DOT, ease, facing, HALF, ISLANDS, mix, on, span, TO_VIEWER } from '../ground';
import { cylinder, PAINT, piece, PIECES, turned } from '../solids';
import { FRONT_DOOR, REST } from './plan';

const HERE = 3;
// the dot rests on each while it rises, then hops to the next
const SHAPES = [
  { name: 'door', at: on(HERE, [-1.42, -0.1]), rise: [0.07, 0.18], paint: [0.19, 0.31] },
  { name: 'tower', at: on(HERE, [1.3, -0.62]), rise: [0.26, 0.37], paint: [0.38, 0.5] },
  { name: 'roof', at: on(HERE, [0.55, 1.22]), rise: [0.45, 0.54], paint: [0.56, 0.67] },
];
const HOPS = [[0.18, 0.26], [0.37, 0.45], [0.54, 0.63]];
export const LAST = on(HERE, [-0.62, 1.4]);
const KIT = on(HERE, [0.02, -0.42]); // behind them, so they face us whichever they paint
const WHITE = new THREE.Color(PAINT.white);

const PATH = curve([REST, FRONT_DOOR, on(2, [-0.9, 2.6]), on(2, [0.5, 5]), on(2, [1.2, 7.4]), on(HERE, [0.1, -2.7]), on(HERE, [-0.95, -1.35]), SHAPES[0].at]);

export function beats(p) {
  const up = SHAPES.map(({ rise }) => ease(p, ...rise));
  const painted = SHAPES.map(({ paint }) => ease(p, ...paint));

  let dot = null;
  if (p >= -0.3) {
    dot = { spot: PATH.getPointAt(ease(p, -0.3, 0.05)) };
    dot.spot.y = DOT + up[0] * PIECES.door.high;
    HOPS.forEach(([from, to], i) => {
      const k = span(p, from, to);
      if (!k) return;
      const next = SHAPES[i + 1];
      dot.spot.lerp(next ? next.at.clone().setY(DOT) : LAST.clone().setY(DOT), k);
      dot.spot.y += arc(k) * 0.55 + (next ? up[i + 1] * PIECES[next.name].high : 0);
    });
  }

  // Kit turns to whichever shape is next; the strokes come with the scroll
  const now = p < 0.32 ? 0 : p < 0.51 ? 1 : 2;
  const stroke = arc(span(p, ...SHAPES[now].paint));
  const done = p > 0.68;
  const kit = {
    on: HERE,
    spot: KIT,
    yaw: done ? TO_VIEWER : mix(TO_VIEWER, turnTo(facing(KIT, SHAPES[now].at)), 0.5),
    arms: [[0.1, 0.1], done ? [0.4, 1.7] : [1.25 + Math.sin(p * 150) * 0.55 * Math.min(1, stroke * 2), 0.1]],
    expression: done ? 'laugh' : 'happy',
    look: done ? null : p < 0.07 ? 'dot' : SHAPES[now].at.clone().setY(up[now] * 0.8),
  };
  return { cast: { fox: kit }, dot, up, painted, now };
}
const turnTo = (yaw) => TO_VIEWER + Math.atan2(Math.sin(yaw - TO_VIEWER), Math.cos(yaw - TO_VIEWER));

export function build(b, group, paths) {
  const path = b.stones(paths, PATH, 'pink');
  b.island(group, ISLANDS[HERE], HALF[HERE], 0.5, 'pink');

  const line = new THREE.MeshBasicMaterial({ color: PAINT.white });
  const solids = SHAPES.map(({ name, at }) => {
    const { wide, deep, colour } = PIECES[name];
    // the outline on the ground
    const [w, d] = [wide / 2 + 0.06, deep / 2 + 0.06];
    const outline =
      name === 'tower'
        ? new THREE.RingGeometry(w - 0.06, w, 40)
        : new THREE.ShapeGeometry(frame(w, d, 0.06));
    b.add(group, outline.rotateX(-Math.PI / 2), line, at.clone().setY(0.012));
    const shadow = b.shadow(group, at, w * 1.35, d * 1.5);
    const mesh = b.add(group, piece(name), new THREE.MeshStandardMaterial({ color: PAINT.white, roughness: 0.9 }), at);
    return { mesh, shadow, colour: new THREE.Color(PAINT[colour]) };
  });

  // Kit's brush, for the hand; its tip takes the colour of the shape at hand.
  const brush = new THREE.Group();
  const tip = new THREE.MeshStandardMaterial({ color: PAINT.white, roughness: 0.9 });
  b.add(brush, cylinder(0.035, 0.46, 20), 'ink', new THREE.Vector3(0, 0.3, 0));
  b.add(brush, cylinder(0.07, 0.12, 24), 'white', new THREE.Vector3(0, 0.4, 0));
  b.add(brush, turned([[0.066, 0], [0.095, 0.08], [0.085, 0.17], [0.045, 0.25], [0, 0.29]], 24), tip, new THREE.Vector3(0, 0.4, 0));
  brush.position.set(0, -0.5, 0.06);
  brush.rotation.x = 1.5;

  return {
    path,
    gear: { fox: brush },
    show({ up, painted, now }) {
      solids.forEach(({ mesh, shadow, colour }, i) => {
        mesh.visible = up[i] > 0;
        mesh.scale.y = Math.max(0.001, up[i]);
        mesh.material.color.lerpColors(WHITE, colour, painted[i]);
        shadow.material.opacity = 0.26 * up[i];
      });
      tip.color.copy(solids[now].colour);
    },
  };
}

const frame = (w, d, line) => {
  const box = (x, y) => [[-x, -y], [x, -y], [x, y], [-x, y]].map(([a, b]) => new THREE.Vector2(a, b));
  const shape = new THREE.Shape(box(w, d));
  shape.holes.push(new THREE.Path(box(w - line, d - line)));
  return shape;
};
