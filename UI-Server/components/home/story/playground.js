// The playground's solids: islands, the paths between them, and the Memphis
// shapes on them. Flat colours from the page's tokens (home.module.css); no
// textures except the soft blob that stands in for a shadow.

import * as THREE from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { DOORS, FIRST_PATH, ISLANDS, LINES, SECOND_PATH, spot, TO_VIEWER } from './beats';

const PAINT = {
  sky: '#cfe4fa',
  mint: '#bfe8d2',
  butter: '#ffe08a',
  pink: '#ffc4cf',
  white: '#ffffff',
  ink: '#16161a',
};

// ── shapes ───────────────────────────────────────────────────────────────

const { PI } = Math;
const EDGE = 0.05; // how far every edge is rounded off

// A flat outline given thickness, centred on its own plane.
const thick = (shape, depth) => {
  const solid = new THREE.ExtrudeGeometry(shape, {
    depth: depth - EDGE * 2,
    bevelThickness: EDGE,
    bevelSize: EDGE,
    bevelSegments: 3,
    curveSegments: 14,
  });
  solid.translate(0, 0, EDGE - depth / 2);
  return toCreasedNormals(solid, 0.5); // round sides without visible facets
};
// The same lying flat, its top at y = 0.
const slab = (shape, depth) => thick(shape, depth).rotateX(-PI / 2).translate(0, -depth / 2, 0);

// A disc, its top at y = 0.
const cylinder = (r, h) => {
  const rim = (y, from) =>
    Array.from({ length: 5 }, (_, i) => {
      const a = from + (i / 4) * (PI / 2);
      return new THREE.Vector2(r - EDGE + Math.cos(a) * EDGE, y + Math.sin(a) * EDGE);
    });
  const outline = [new THREE.Vector2(0, -h), ...rim(EDGE - h, -PI / 2), ...rim(-EDGE, 0), new THREE.Vector2(0, 0)];
  return new THREE.LatheGeometry(outline, 72);
};
const ball = new THREE.SphereGeometry(1, 32, 24);

const square = (size, corner) => {
  const h = size - EDGE;
  const c = h - corner;
  return new THREE.Shape()
    .moveTo(-c, -h)
    .lineTo(c, -h).absarc(c, -c, corner, -PI / 2, 0)
    .lineTo(h, c).absarc(c, c, corner, 0, PI / 2)
    .lineTo(-c, h).absarc(-c, c, corner, PI / 2, PI)
    .lineTo(-h, -c).absarc(-c, -c, corner, PI, PI * 1.5);
};
const arch = (outer, inner, legs) =>
  new THREE.Shape()
    .moveTo(-outer, 0)
    .lineTo(-outer, legs).absarc(0, legs, outer, PI, 0, true)
    .lineTo(outer, 0).lineTo(inner, 0)
    .lineTo(inner, legs).absarc(0, legs, inner, 0, PI)
    .lineTo(-inner, 0);
const halfDisc = (r) => new THREE.Shape().moveTo(r, 0).absarc(0, 0, r, 0, PI);

function blobTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const g = canvas.getContext('2d');
  const soft = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  soft.addColorStop(0, 'rgba(255,255,255,1)');
  soft.addColorStop(0.5, 'rgba(255,255,255,0.55)');
  soft.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = soft;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}

// ── the playground ───────────────────────────────────────────────────────

export function buildPlayground() {
  // The hero island and its path are a group of their own: phones leave them out.
  const hero = new THREE.Group();
  const chapters = new THREE.Group();
  let group = hero; // where new things go

  const paints = {};
  const paint = (colour) =>
    (paints[colour] ??= new THREE.MeshStandardMaterial({ color: PAINT[colour], roughness: 0.9 }));
  const add = (geometry, colour, at, { turn = 0, to = group } = {}) => {
    const mesh = new THREE.Mesh(geometry, paint(colour));
    mesh.position.copy(at);
    mesh.rotation.y = turn;
    to.add(mesh);
    return mesh;
  };

  const blob = blobTexture();
  const flat = new THREE.PlaneGeometry(2, 2).rotateX(-PI / 2);
  let layer = 0;
  const shadow = (at, width, depth = width, strength = 0.28) => {
    const mesh = new THREE.Mesh(
      flat,
      new THREE.MeshBasicMaterial({ color: '#3b3450', map: blob, transparent: true, opacity: strength, depthWrite: false })
    );
    layer = (layer + 1) % 8; // never two at the same height
    mesh.position.copy(at);
    mesh.position.y += 0.006 + layer * 0.001;
    mesh.scale.set(width, 1, depth);
    group.add(mesh);
    return mesh;
  };

  // A round-ended wave lying on the ground.
  const squiggle = (at, colour, { waves, long, high, r }) => {
    const points = Array.from({ length: waves * 12 + 1 }, (_, i) => {
      const k = i / (waves * 12);
      return new THREE.Vector3((k - 0.5) * long, r, Math.sin(k * waves * PI * 2) * high);
    });
    const wave = new THREE.Group();
    add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), waves * 24, r, 12), colour, new THREE.Vector3(), { to: wave });
    for (const end of [points[0], points.at(-1)]) add(ball, colour, end, { to: wave }).scale.setScalar(r);
    wave.position.copy(at);
    wave.rotation.y = TO_VIEWER;
    group.add(wave);
  };

  // Stepping stones along a path, wherever it is clear of the islands.
  const stone = cylinder(0.4, 0.2);
  const isClear = ({ x, z }) =>
    ISLANDS.every((c, i) => (i ? Math.max(Math.abs(x - c.x), Math.abs(z - c.z)) > [2.02, 2.37][i - 1] : Math.hypot(x - c.x, z - c.z) > 2.5));
  const stones = (path, colour) => {
    const places = path.getSpacedPoints(Math.floor(path.getLength() / 0.86)).filter(isClear);
    const mesh = new THREE.InstancedMesh(stone, paint(colour), places.length);
    places.forEach((p, i) => mesh.setMatrixAt(i, new THREE.Matrix4().setPosition(p)));
    group.add(mesh);
  };

  // A spot on an island, [right, down] from its centre as seen on screen.
  const on = (island, right, down, y = 0) => ISLANDS[island].clone().add(spot([right, down], y));

  // ── hero island ────────────────────────────────────────────────────────

  add(cylinder(2.05, 0.42), 'mint', ISLANDS[0]);
  shadow(on(0, 0, 0.1, -1), 2.3, 2.3, 0.1);

  add(thick(arch(1.02, 0.56, 1.05), 0.5), 'pink', on(0, 0.62, -1.02));
  shadow(on(0, 0.62, -1.02), 1.35, 0.6, 0.24);
  add(cylinder(0.36, 0.7), 'sky', on(0, -1.32, -0.55, 0.7));
  shadow(on(0, -1.32, -0.55), 0.58);
  add(thick(halfDisc(0.5), 0.3), 'butter', on(0, 1.42, 0.35), { turn: PI / 2 });
  shadow(on(0, 1.42, 0.35), 0.38, 0.75, 0.24);
  squiggle(on(0, -0.95, 0.95), 'ink', { waves: 2, long: 0.85, high: 0.13, r: 0.045 });

  stones(FIRST_PATH, 'butter');

  // ── first chapter ──────────────────────────────────────────────────────

  group = chapters;
  add(slab(square(1.6, 0.55), 0.42), 'butter', ISLANDS[1]);
  shadow(on(1, 0, 0.1, -1), 2.4, 2.4, 0.1);

  for (const i of [0, 1, 2]) {
    const top = 0.24 * (i + 1);
    add(slab(square(0.36, 0.08), top), 'sky', on(1, 1.06 + i * 0.25, 0.42 - i * 0.25, top)); // steps
  }
  shadow(on(1, 1.3, 0.16), 0.55, 0.85);
  add(thick(halfDisc(0.42), 0.28), 'mint', on(1, 0.4, 1.46), { turn: PI / 2 });
  shadow(on(1, 0.4, 1.46), 0.36, 0.62, 0.24);
  add(ball, 'white', on(1, -1.45, -0.35, 0.26)).scale.setScalar(0.26);
  shadow(on(1, -1.45, -0.35), 0.38);

  // A speech bubble that comes up by Bolt's head, growing from its tail.
  const bubble = new THREE.Group();
  add(thick(square(0.6, 0.26), 0.22).scale(1.2, 0.8, 1), 'pink', new THREE.Vector3(0.62, 0.72, 0), { to: bubble });
  const tail = new THREE.Shape().moveTo(0.18, 0.4).lineTo(0.52, 0.4).lineTo(0.05, 0.04);
  add(thick(tail, 0.22), 'pink', new THREE.Vector3(), { to: bubble });
  for (const x of [0.32, 0.62, 0.92]) add(ball, 'ink', new THREE.Vector3(x, 0.72, 0.12), { to: bubble }).scale.set(0.075, 0.075, 0.04);
  bubble.position.copy(on(1, 0.62, -0.3, 1.95));
  bubble.rotation.y = TO_VIEWER;
  group.add(bubble);

  stones(SECOND_PATH, 'sky');

  // ── second chapter ─────────────────────────────────────────────────────

  add(slab(square(1.95, 0.5), 0.42), 'sky', ISLANDS[2]);
  shadow(on(2, 0, 0.1, -1), 2.8, 2.8, 0.1);

  // The floor plan: one thin bar per wall, and short ones round each door's
  // swing, each as long as the dot has drawn it.
  const bars = LINES.map((line) => ({ ...line, width: 0.075 }));
  for (const { hinge, size, turn, after } of DOORS) {
    const swing = (i) => {
      const x = Math.cos((i / 10) * (PI / 2)) * size;
      const z = Math.sin((i / 10) * (PI / 2)) * size;
      const [dx, dz] = [[x, -z], [z, x], [-x, z]][turn];
      return new THREE.Vector3(hinge.x + dx, 0, hinge.z + dz);
    };
    for (let i = 0; i < 10; i += 1) {
      const [a, b] = [swing(i), swing(i + 1)];
      bars.push({ a, b, long: a.distanceTo(b), from: after + (i / 10) * size, width: 0.045 });
    }
  }
  const plan = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.02, 1), new THREE.MeshBasicMaterial({ color: PAINT.white }), bars.length);
  plan.frustumCulled = false;
  group.add(plan);
  const bar = new THREE.Object3D();
  let shown = null;
  const drawPlan = (drawn) => {
    if (drawn === shown) return;
    shown = drawn;
    bars.forEach(({ a, b, from, long, width }, i) => {
      const k = THREE.MathUtils.clamp((drawn - from) / long, 0, 1);
      bar.position.lerpVectors(a, b, k / 2).setY(0.012);
      bar.rotation.y = Math.atan2(b.x - a.x, b.z - a.z);
      bar.scale.set(k && width, 1, k && long * k + width); // square ends that meet at corners
      bar.updateMatrix();
      plan.setMatrixAt(i, bar.matrix);
    });
    plan.instanceMatrix.needsUpdate = true;
  };

  return { hero, chapters, shadow, bubble, drawPlan };
}
