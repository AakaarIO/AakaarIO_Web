// The playground's building blocks: flat-coloured Memphis solids in the page's
// token colours (home.module.css). No textures except the soft blob that stands
// in for a shadow. The orange dot is the only ball in this world.

import * as THREE from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { isClear, pop, span, TO_VIEWER } from './ground';

export const PAINT = {
  sky: '#cfe4fa',
  mint: '#bfe8d2',
  butter: '#ffe08a',
  pink: '#ffc4cf',
  white: '#ffffff',
  ink: '#16161a',
};

const { PI } = Math;
const EDGE = 0.05; // how far every edge is rounded off

// ── shapes ───────────────────────────────────────────────────────────────

// A flat outline given thickness, centred on its own plane.
export const thick = (shape, depth) => {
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
export const slab = (shape, depth) => thick(shape, depth).rotateX(-PI / 2).translate(0, -depth / 2, 0);

// Turned on a lathe: [radius, height] pairs from the bottom up.
export const turned = (outline, sides = 48) => new THREE.LatheGeometry(outline.map(([x, y]) => new THREE.Vector2(x, y)), sides);
const rim = (r, y, from, edge) =>
  Array.from({ length: 5 }, (_, i) => {
    const a = from + (i / 4) * (PI / 2);
    return [r - edge + Math.cos(a) * edge, y + Math.sin(a) * edge];
  });
// A disc, its top at y = 0.
export const cylinder = (r, h, sides = 72) => {
  const edge = Math.min(EDGE, r / 2, h / 2);
  return turned([[0, -h], ...rim(r, edge - h, -PI / 2, edge), ...rim(r, -edge, 0, edge), [0, 0]], sides);
};

export const square = (size, corner) => {
  const h = size - EDGE;
  const c = h - corner;
  return new THREE.Shape()
    .moveTo(-c, -h)
    .lineTo(c, -h).absarc(c, -c, corner, -PI / 2, 0)
    .lineTo(h, c).absarc(c, c, corner, 0, PI / 2)
    .lineTo(-c, h).absarc(-c, c, corner, PI / 2, PI)
    .lineTo(-h, -c).absarc(-c, -c, corner, PI, PI * 1.5);
};
export const block = (wide, high) => {
  const [w, h] = [wide / 2 - EDGE, high / 2 - EDGE];
  return new THREE.Shape().moveTo(-w, -h).lineTo(w, -h).lineTo(w, h).lineTo(-w, h);
};
export const arch = (outer, inner, legs) =>
  new THREE.Shape()
    .moveTo(-outer, 0)
    .lineTo(-outer, legs).absarc(0, legs, outer, PI, 0, true)
    .lineTo(outer, 0).lineTo(inner, 0)
    .lineTo(inner, legs).absarc(0, legs, inner, 0, PI)
    .lineTo(-inner, 0);
export const halfDisc = (r) => new THREE.Shape().moveTo(r, 0).absarc(0, 0, r, 0, PI);

// The three pieces Kit designs and Rex and Mochi build with. Each stands on the
// ground at y = 0.
export const PIECES = {
  door: { wide: 1.3, high: 1.1, deep: 0.72, colour: 'sky' },
  tower: { wide: 0.64, high: 1.55, deep: 0.64, colour: 'butter' },
  roof: { wide: 1.3, high: 0.65, deep: 0.72, colour: 'mint' },
};
const makePiece = {
  door({ wide, high, deep }) {
    const [w, h] = [wide / 2 - EDGE, high - EDGE];
    const r = 0.36;
    const shape = new THREE.Shape()
      .moveTo(-w, EDGE).lineTo(-w, h).lineTo(w, h).lineTo(w, EDGE)
      .lineTo(r, EDGE).lineTo(r, 0.38).absarc(0, 0.38, r, 0, PI).lineTo(-r, EDGE);
    return thick(shape, deep);
  },
  tower: ({ wide, high }) => cylinder(wide / 2, high).translate(0, high, 0),
  roof: ({ high, deep }) => thick(halfDisc(high - EDGE), deep).translate(0, EDGE, 0),
};
const pieces = {};
export const piece = (name) => (pieces[name] ??= makePiece[name](PIECES[name]));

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

// ── placing them ─────────────────────────────────────────────────────────

export function createBuilder() {
  const paints = {};
  const paint = (colour) =>
    (paints[colour] ??= new THREE.MeshStandardMaterial({ color: PAINT[colour], roughness: 0.9 }));

  const add = (group, geometry, colour, at, turn = 0) => {
    const mesh = new THREE.Mesh(geometry, typeof colour === 'string' ? paint(colour) : colour);
    if (at) mesh.position.copy(at);
    mesh.rotation.y = turn;
    group.add(mesh);
    return mesh;
  };

  const blob = blobTexture();
  const flat = new THREE.PlaneGeometry(2, 2).rotateX(-PI / 2);
  let layer = 0;
  const shadow = (group, at, width, depth = width, strength = 0.28) => {
    const mesh = new THREE.Mesh(
      flat,
      new THREE.MeshBasicMaterial({ color: '#3b3450', map: blob, transparent: true, opacity: strength, depthWrite: false })
    );
    layer = (layer + 1) % 8; // never two at the same height
    if (at) mesh.position.copy(at);
    mesh.position.y += 0.006 + layer * 0.001;
    mesh.scale.set(width, 1, depth);
    group.add(mesh);
    return mesh;
  };

  // An island and the haze under it.
  const island = (group, at, half, corner, colour) => {
    add(group, corner ? slab(square(half, corner), 0.42) : cylinder(half, 0.42), colour, at);
    const below = at.clone().setY(-1);
    below.x += 0.07;
    below.z += 0.07;
    shadow(group, below, half + (corner ? 0.8 : 0.25), half + (corner ? 0.8 : 0.25), 0.1);
  };

  // A round-ended wave lying on the ground.
  const squiggle = (group, at, colour, { waves, long, high, r }) => {
    const points = Array.from({ length: waves * 12 + 1 }, (_, i) => {
      const k = i / (waves * 12);
      return new THREE.Vector3((k - 0.5) * long, r, Math.sin(k * waves * PI * 2) * high);
    });
    const wave = new THREE.Group();
    add(wave, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), waves * 24, r, 12), colour);
    const end = new THREE.SphereGeometry(r, 16, 12);
    add(wave, end, colour, points[0]);
    add(wave, end, colour, points.at(-1));
    wave.position.copy(at);
    wave.rotation.y = TO_VIEWER;
    group.add(wave);
  };

  // Many of one solid along a path, wherever it is clear of the islands. show(k)
  // puts the first part of them there, one after the other.
  const row = (group, geometry, colour, path, { gap, turn = false }) => {
    const count = Math.floor(path.getLength() / gap);
    const places = Array.from({ length: count + 1 }, (_, i) => i / count)
      .map((u) => ({ at: path.getPointAt(u), along: path.getTangentAt(u) }))
      .filter(({ at }) => isClear(at));
    const mesh = new THREE.InstancedMesh(geometry, paint(colour), places.length);
    const one = new THREE.Object3D();
    let shown = null;
    const show = (k) => {
      mesh.visible = k > 0;
      if (k === shown) return;
      shown = k;
      places.forEach(({ at, along }, i) => {
        one.position.copy(at);
        one.rotation.y = turn ? Math.atan2(along.x, along.z) : 0;
        one.scale.setScalar(Math.max(0.001, pop(span(k * (places.length + 2) - i, 0, 2))));
        one.updateMatrix();
        mesh.setMatrixAt(i, one.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    };
    show(1);
    mesh.computeBoundingSphere(); // of the whole row, however much is shown
    group.add(mesh);
    return show;
  };
  let stone = null;
  const stones = (group, path, colour) => row(group, (stone ??= cylinder(0.4, 0.2, 40)), colour, path, { gap: 0.86 });

  return { paint, add, shadow, island, squiggle, row, stones };
}
