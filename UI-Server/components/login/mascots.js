// components/login/mascots.js
//
// The ten AakaarIO mascots for the sign-in page, built from real 3D
// geometry (no image sprites) and animated procedurally.
//
//   createKit(logoTexture)   shared materials & geometry for one stage
//   new Mascot(spec, kit, i) one character: meshes + a pose rig
//   Mascot.update(dt, t, s)  eases the rig toward its target pose
//
// A mascot never animates itself directly: behaviours (stage.js) set a
// *target* — where to stand, which way to face, where to look, the
// expression, the pose (stand / sit), a prop — and update() damps every
// joint toward it, adding breathing, blinking, walk cycles and hops.
//
// Each species has its own head shape; features (eyes, muzzle, mouth) are
// placed on the surface of that shape, so the same rig works for all.
// The fox follows the AakaarIO fox sheet: fluffy cheeks, pink-lined ears,
// headphones with the logo, hoodie with orange cuffs, shorts, sneakers and
// a big white-tipped tail.

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

// ─── Shared materials & geometry ────────────────────────────────────
export function createKit(logoTexture) {
  const mats = new Map();
  const geos = new Map();
  const cache = (map, key, make) => {
    if (!map.has(key)) map.set(key, make());
    return map.get(key);
  };

  const fabric = (color, opts = {}) =>
    cache(mats, `f${color}${JSON.stringify(opts)}`, () =>
      new THREE.MeshPhysicalMaterial({
        color,
        roughness: 0.82,
        metalness: 0,
        sheen: 1,
        sheenRoughness: 0.5,
        sheenColor: new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.4),
        ...opts,
      })
    );
  const glossy = (color, opts = {}) =>
    cache(mats, `g${color}${JSON.stringify(opts)}`, () => new THREE.MeshPhysicalMaterial({ color, roughness: 0.15, clearcoat: 1, clearcoatRoughness: 0.06, ...opts }));
  const plastic = (color, opts = {}) =>
    cache(mats, `p${color}${JSON.stringify(opts)}`, () => new THREE.MeshPhysicalMaterial({ color, roughness: 0.32, clearcoat: 0.7, clearcoatRoughness: 0.2, ...opts }));
  const glow = (color) => cache(mats, `e${color}`, () => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 2.2, roughness: 0.4 }));
  const flat = (color) => cache(mats, `b${color}`, () => new THREE.MeshBasicMaterial({ color }));

  const sphere = (seg = 32) => cache(geos, `s${seg}`, () => new THREE.SphereGeometry(1, seg, Math.round(seg * 0.75)));
  const capsule = (r, l) => cache(geos, `c${r}${l}`, () => new THREE.CapsuleGeometry(r, l, 6, 14));
  const cone = (seg = 20) => cache(geos, `k${seg}`, () => new THREE.ConeGeometry(1, 1, seg));
  const torus = (arc = Math.PI * 2, tube = 0.25) => cache(geos, `t${arc}${tube}`, () => new THREE.TorusGeometry(1, tube, 10, 28, arc));
  const cylinder = () => cache(geos, 'cy', () => new THREE.CylinderGeometry(1, 1, 1, 24));
  const roundedBox = (w, h, d, r) => cache(geos, `rb${w}${h}${d}${r}`, () => new RoundedBoxGeometry(w, h, d, 4, r));
  // soft toy spike: wide base, gentle taper, rounded tip (unit height)
  const spike = () =>
    cache(geos, 'spike', () => {
      const pts = [[0.5, 0], [0.49, 0.08], [0.44, 0.26], [0.35, 0.48], [0.24, 0.7], [0.13, 0.87], [0.05, 0.97], [0, 1]].map(([x, y]) => new THREE.Vector2(x, y));
      return new THREE.LatheGeometry(pts, 24);
    });
  // one seamless pear-shaped head: a sphere that widens toward the cheeks
  // and jaw (no second shape, so no crease)
  const pear = () =>
    cache(geos, 'pear', () => {
      const g = new THREE.SphereGeometry(1, 64, 48);
      const pos = g.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const w = pearWidth(pos.getY(i));
        pos.setX(i, pos.getX(i) * w);
        pos.setZ(i, pos.getZ(i) * (1 + (w - 1) * 0.6));
      }
      g.computeVertexNormals();
      return g;
    });
  // smooth soft-plastic skin (vinyl toy), for characters that aren't furry
  const vinyl = (color) => cache(mats, `v${color}`, () => new THREE.MeshPhysicalMaterial({ color, roughness: 0.48, clearcoat: 0.35, clearcoatRoughness: 0.35, sheen: 0.4, sheenRoughness: 0.6, sheenColor: new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.5) }));

  const logoMat = new THREE.MeshStandardMaterial({ map: logoTexture, transparent: true, alphaTest: 0.2, roughness: 0.6, emissive: '#ff7a1a', emissiveMap: logoTexture, emissiveIntensity: 0.35 });
  const logoGeo = new THREE.PlaneGeometry(1, 1);

  const dispose = () => {
    mats.forEach((m) => m.dispose());
    geos.forEach((g) => g.dispose());
    logoMat.dispose();
    logoGeo.dispose();
  };

  return { fabric, glossy, plastic, glow, flat, vinyl, spike, pear, sphere, capsule, cone, torus, cylinder, roundedBox, logoMat, logoGeo, dispose };
}

const HOODIE = '#17171a';
const ORANGE = '#ff7a1a';
const BLUSH = '#ff9aa6';

const mesh = (geometry, material, { p = [0, 0, 0], s = [1, 1, 1], r = [0, 0, 0] } = {}) => {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(...p);
  m.scale.set(...s);
  m.rotation.set(...r);
  return m;
};

// ─── The ten characters ─────────────────────────────────────────────
// head: ellipsoid radii [x, y, z] — a different shape per species.
export const SPECIES = [
  { id: 'fox', name: 'Kit', fur: '#f07a26', furDark: '#c9561a', face: '#fff3e6', feet: '#fff3e6', head: [0.6, 0.5, 0.5], ears: 'fox', inner: '#ffb4a8', snout: 'fox', cheeks: 'fluff', tuft: 'fox', brows: '#fff3e6', tail: 'fox', accessory: 'headphones', sneakers: true, cuffs: true, shorts: true, expr: 'happy' },
  { id: 'panda', name: 'Bao', fur: '#f7f5f1', furDark: '#151515', face: '#f7f5f1', feet: '#151515', head: [0.63, 0.54, 0.54], ears: 'round', earColor: '#151515', patches: '#151515', nose: '#151515', blush: true, sclera: true, tuft: 'panda', sneakers: 'black', pants: true, backpack: true, strings: 'orange', expr: 'happy' },
  { id: 'bunny', name: 'Mochi', fur: '#fbf6f3', furDark: '#e9dcd6', face: '#ffffff', feet: '#fbf6f3', head: [0.58, 0.52, 0.52], ears: 'long', inner: '#ff9fb2', nose: '#ff8fa3', cheeks: 'puffy', blush: true, teeth: true, pads: '#ffb3c1', tail: 'cotton', backpack: true, strings: 'orange', expr: 'happy' },
  { id: 'cat', name: 'Miso', fur: '#f2b27a', furDark: '#d98e52', face: '#fff1e2', feet: '#f2b27a', head: [0.64, 0.47, 0.5], ears: 'cat', inner: '#ffb89a', snout: 'small', nose: '#e8796b', cheeks: 'round', whiskers: true, accessory: 'glasses', expr: 'smile' },
  { id: 'robot', name: 'Bolt', robot: true, fur: '#f1efeb', furDark: '#d9d6d0', face: '#101114', feet: '#f1efeb', head: [0.6, 0.55, 0.55], backpack: true, strapColor: '#1a1a1d', accents: true, expr: 'happy' },
  { id: 'dino', name: 'Rex', fur: '#a6d65e', furDark: '#86b845', face: '#f2e3b3', feet: '#a6d65e', head: [0.64, 0.58, 0.56], jowls: true, vinyl: true, eyeSize: 0.78, eyeSpread: 0.4, blushSize: 1.5, snout: 'nostrils', spikes: '#ff8a1f', crest: true, blush: true, teeth: 'fangs', crop: true, tail: 'dino', expr: 'happy' },
  { id: 'penguin', name: 'Pip', fur: '#1c1d22', furDark: '#1c1d22', face: '#f7f5f1', feet: '#ff8a1f', head: [0.54, 0.6, 0.52], beak: '#ff8a1f', mask: 'penguin', accessory: 'scarf', expr: 'smile' },
  { id: 'bear', name: 'Coco', fur: '#8b5a3c', furDark: '#6e452c', face: '#d9a57c', feet: '#8b5a3c', head: [0.6, 0.54, 0.54], ears: 'round', earColor: '#8b5a3c', inner: '#d9a57c', snout: 'bear', nose: '#2a1a12', expr: 'smile' },
  { id: 'husky', name: 'Luna', fur: '#8c929c', furDark: '#5d636c', face: '#f4f4f2', feet: '#f4f4f2', head: [0.58, 0.5, 0.5], ears: 'fox', inner: '#f4f4f2', snout: 'fox', mask: 'husky', cheeks: 'fluff', accessory: 'beanie', expr: 'happy' },
  { id: 'chick', name: 'Sunny', fur: '#ffd23f', furDark: '#f0b400', face: '#ffd23f', feet: '#ff8a1f', head: [0.6, 0.58, 0.58], beak: '#ff8a1f', tuft: 'chick', expr: 'smile' },
];

// Expression presets: what the eyes, brows and mouth do.
//   eyes: 'open' | 'happy' (^ ^) | 'wink' (right eye ^) · wide: eye scale
//   mouth: 'smile' | 'open' | 'o' | 'frown' · brow: null | 'up' | 'angry' | 'sad'
export const EXPRESSIONS = {
  smile: { eyes: 'open', mouth: 'smile', brow: null, wide: 1 },
  happy: { eyes: 'open', mouth: 'open', brow: null, wide: 1 },
  wink: { eyes: 'wink', mouth: 'open', brow: null, wide: 1 },
  laugh: { eyes: 'happy', mouth: 'open', brow: null, wide: 1, big: 1.35 },
  surprised: { eyes: 'open', mouth: 'o', brow: 'up', wide: 1.18 },
  angry: { eyes: 'open', mouth: 'frown', brow: 'angry', wide: 0.9 },
  sad: { eyes: 'open', mouth: 'frown', brow: 'sad', wide: 0.95 },
  thinking: { eyes: 'open', mouth: 'smile', brow: 'up', wide: 1 },
  love: { eyes: 'happy', mouth: 'open', brow: null, wide: 1 },
  cry: { eyes: 'open', mouth: 'frown', brow: 'sad', wide: 1.05, tears: true },
};

// z on the surface of an ellipsoid head at (x, y) from its centre.
const surfaceZ = ([rx, ry, rz], x, y) => rz * Math.sqrt(Math.max(0.02, 1 - (x / rx) ** 2 - (y / ry) ** 2));

// Pear head profile: width multiplier at unit height y (-1..1).
const pearWidth = (y) => 1 + 0.13 * Math.exp(-((y + 0.38) ** 2) / 0.22) - 0.05 * Math.max(0, y) ** 2;
// z on the surface of a pear head at (x, y).
const pearZ = ([rx, ry, rz], x, y) => {
  const yn = Math.max(-0.99, Math.min(0.99, y / ry));
  const w = pearWidth(yn);
  const x0 = x / (rx * w);
  return rz * Math.sqrt(Math.max(0.02, 1 - x0 * x0 - yn * yn)) * (1 + (w - 1) * 0.6);
};

function buildHead(spec, kit, head) {
  const { fabric, glossy, plastic, glow, flat, sphere, cone, torus, capsule, cylinder, roundedBox } = kit;
  const C = [0, 0.5, 0];
  const at = (x, y, z) => [C[0] + x, C[1] + y, C[2] + z];
  const face = new THREE.Group();
  head.add(face);
  const eyes = [];

  // ── Robot: glossy white helmet with an orange paint-splash cap, a big
  // dark visor with glowing eyes that change shape, and orange headphones
  // with the logo (the AakaarIO robot sheet) ──
  if (spec.robot) {
    const R = spec.head;
    head.add(mesh(sphere(40), plastic(spec.fur), { p: at(0, 0, 0), s: R }));
    // orange splash over the top, with a few drips
    head.add(mesh(sphere(32), plastic(ORANGE), { p: at(0, R[1] * 0.62, -0.02), s: [R[0] * 0.86, R[1] * 0.42, R[2] * 0.86] }));
    for (const [x, y, z, r] of [[0.3, 0.3, 0.3, 0.08], [-0.34, 0.28, 0.24, 0.07], [0.08, 0.36, 0.42, 0.06], [-0.2, 0.34, -0.36, 0.07], [0.36, 0.26, -0.26, 0.06]]) {
      head.add(mesh(sphere(16), plastic(ORANGE), { p: at(x, y, z), s: [r * 1.4, r, r * 1.2] }));
    }
    // vent panel on the back
    head.add(mesh(roundedBox(0.36, 0.2, 0.06, 0.04), plastic('#141416'), { p: at(0, -0.02, -R[2] + 0.01) }));
    // visor: a dark glossy screen that follows the helmet's curve — a patch
    // of a slightly larger copy of the head, with a thin light rim
    const k = 1.018;
    const visorGeo = new THREE.SphereGeometry(1, 48, 32, Math.PI / 2 - 0.95, 1.9, Math.PI / 2 - 0.5, 1.12);
    const rimGeo = new THREE.SphereGeometry(1, 48, 32, Math.PI / 2 - 1.0, 2.0, Math.PI / 2 - 0.55, 1.22);
    face.add(mesh(rimGeo, plastic('#d8d5cf'), { p: at(0, 0, 0), s: [R[0] * 1.008, R[1] * 1.008, R[2] * 1.008] }));
    face.add(mesh(visorGeo, glossy('#050608', { roughness: 0.04 }), { p: at(0, 0, 0), s: [R[0] * k, R[1] * k, R[2] * k] }));
    const onVisor = (x, y) => at(x, y, surfaceZ([R[0] * k, R[1] * k, R[2] * k], x, y) + 0.006);
    for (const sx of [-1, 1]) {
      const eye = new THREE.Group();
      eye.position.set(...onVisor(sx * 0.19, -0.05));
      eye.rotation.y = Math.asin((sx * 0.19) / (R[0] * k)) * 0.9;
      const lit = glow('#ff9a2e');
      const arc = mesh(torus(Math.PI, 0.3), lit, { s: [0.11, 0.11, 0.05] });
      const ring = mesh(torus(Math.PI * 2, 0.26), lit, { s: [0.075, 0.085, 0.05] });
      const line = mesh(capsule(0.022, 0.15), lit, { r: [0, 0, Math.PI / 2] });
      const chev = new THREE.Group();
      chev.add(mesh(capsule(0.016, 0.07), lit, { p: [0, 0.025, 0], r: [0, 0, 1.0] }));
      chev.add(mesh(capsule(0.016, 0.07), lit, { p: [0, -0.025, 0], r: [0, 0, -1.0] }));
      chev.scale.x = -sx; // > on the left eye, < on the right
      eye.add(arc, ring, line, chev);
      eye.userData.robot = { arc, ring, line, chev, sx };
      face.add(eye);
      eyes.push(eye);
      // headphones: orange ring, dark centre, logo
      const cup = new THREE.Group();
      cup.position.set(...at(sx * (R[0] + 0.02), -0.02, 0));
      cup.rotation.y = (sx * Math.PI) / 2;
      cup.add(mesh(cylinder(), plastic(ORANGE), { s: [0.2, 0.1, 0.2], r: [Math.PI / 2, 0, 0] }));
      cup.add(mesh(cylinder(), plastic('#141416'), { p: [0, 0, 0.05], s: [0.14, 0.01, 0.14], r: [Math.PI / 2, 0, 0] }));
      const logo = new THREE.Mesh(kit.logoGeo, kit.logoMat);
      logo.position.set(0, 0, 0.057);
      logo.scale.set(0.15, 0.15, 1);
      cup.add(logo);
      head.add(cup);
    }
    return { eyes, face, mouths: null, brows: [], ears: [], tears: [], R };
  }

  const R = spec.head;
  const skin = (c) => (spec.vinyl ? kit.vinyl(c) : fabric(c));
  // fuller cheeks and jaw where the species has them (a vinyl-toy pear)
  head.add(mesh(spec.jowls ? kit.pear() : sphere(56), skin(spec.fur), { p: at(0, 0, 0), s: R }));

  // Face placement helpers (on this head's surface)
  const zOn = spec.jowls ? pearZ : surfaceZ;
  const onFace = (x, y, out = 0) => at(x, y, zOn(R, x, y) + out);
  const eyeY = spec.snout === 'dino' ? 0.1 : 0.03;
  const eyeX = spec.head[0] * (spec.eyeSpread || 0.34);
  const es = spec.eyeSize || 1;

  // Cheek fluff (fox / husky): white tufts sticking out at the sides
  if (spec.cheeks === 'fluff') {
    // white lower face, wider than the muzzle
    face.add(mesh(sphere(32), fabric(spec.face), { p: at(0, -0.2, R[2] * 0.3), s: [R[0] * 0.82, R[1] * 0.46, R[2] * 0.72] }));
    for (const sx of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        head.add(mesh(cone(10), fabric(spec.face), { p: at(sx * (R[0] * 0.8 + i * 0.02), -0.2 - i * 0.06, R[2] * 0.12), s: [0.055, 0.14, 0.055], r: [0, 0, sx * (-1.25 - i * 0.28)] }));
      }
    }
  }
  if (spec.cheeks === 'puffy') {
    for (const sx of [-1, 1]) head.add(mesh(sphere(28), fabric(spec.face), { p: at(sx * R[0] * 0.48, -0.17, R[2] * 0.56), s: [0.2, 0.15, 0.15] }));
  }
  if (spec.cheeks === 'round') {
    for (const sx of [-1, 1]) head.add(mesh(sphere(24), fabric(spec.fur), { p: at(sx * R[0] * 0.72, -0.14, R[2] * 0.35), s: [0.2, 0.17, 0.2] }));
  }

  // Masks / patches
  if (spec.mask === 'penguin') face.add(mesh(sphere(32), fabric(spec.face), { p: at(0, -0.06, R[2] * 0.42), s: [R[0] * 0.8, R[1] * 0.7, R[2] * 0.62] }));
  if (spec.mask === 'husky') {
    face.add(mesh(sphere(32), fabric(spec.face), { p: at(0, -0.12, R[2] * 0.4), s: [R[0] * 0.72, R[1] * 0.56, R[2] * 0.62] }));
    face.add(mesh(cone(12), fabric(spec.face), { p: onFace(0, 0.14, -0.08), s: [0.08, 0.22, 0.05], r: [0.25, 0, Math.PI] }));
  }
  if (spec.patches) {
    for (const sx of [-1, 1]) face.add(mesh(sphere(28), fabric(spec.patches), { p: onFace(sx * (eyeX + 0.01), eyeY - 0.03, -0.035), s: [0.165, 0.215, 0.07], r: [0, 0, sx * 0.62] }));
  }

  // Muzzles by species. The mouth sits on the muzzle's front surface.
  let mouthAt = onFace(0, -0.19, 0.005);
  const muzzle = (cy, rad, color, sink) => {
    const center = onFace(0, cy, -sink);
    face.add(mesh(sphere(32), fabric(color), { p: center, s: rad }));
    const front = (dy) => center[2] + rad[2] * Math.sqrt(Math.max(0, 1 - (dy / rad[1]) ** 2));
    return { center, front };
  };
  if (spec.snout === 'fox') {
    const m = muzzle(-0.15, [0.22, 0.14, 0.17], spec.face, 0.05);
    face.add(mesh(sphere(16), glossy('#1b1413'), { p: [0, m.center[1] + 0.07, m.front(0.07) + 0.005], s: [0.055, 0.038, 0.035] }));
    mouthAt = [0, m.center[1] - 0.05, m.front(-0.05) + 0.004];
  } else if (spec.snout === 'bear') {
    const m = muzzle(-0.16, [0.22, 0.16, 0.15], spec.face, 0.04);
    face.add(mesh(sphere(16), glossy(spec.nose), { p: [0, m.center[1] + 0.07, m.front(0.07) + 0.005], s: [0.06, 0.04, 0.035] }));
    mouthAt = [0, m.center[1] - 0.06, m.front(-0.06) + 0.004];
  } else if (spec.snout === 'small') {
    const m = muzzle(-0.14, [0.2, 0.12, 0.12], spec.face, 0.03);
    face.add(mesh(sphere(16), glossy(spec.nose), { p: [0, m.center[1] + 0.05, m.front(0.05) + 0.004], s: [0.035, 0.025, 0.02] }));
    mouthAt = [0, m.center[1] - 0.045, m.front(-0.045) + 0.004];
  } else if (spec.snout === 'dino') {
    // a long rounded snout with nostrils
    face.add(mesh(sphere(32), fabric(spec.fur), { p: at(0, -0.12, R[2] * 0.72), s: [0.36, 0.25, 0.3] }));
    face.add(mesh(sphere(24), fabric(spec.face), { p: at(0, -0.2, R[2] * 0.76), s: [0.3, 0.14, 0.26] }));
    for (const sx of [-1, 1]) face.add(mesh(sphere(10), glossy('#2a3a20'), { p: at(sx * 0.07, -0.04, R[2] * 0.72 + 0.28), s: [0.02, 0.014, 0.01] }));
    mouthAt = at(0, -0.2, R[2] * 0.76 + 0.255);
  } else if (spec.snout === 'nostrils') {
    for (const sx of [-1, 1]) face.add(mesh(sphere(10), fabric(spec.furDark), { p: onFace(sx * 0.05, -0.07, 0.002), s: [0.018, 0.012, 0.01] }));
    mouthAt = onFace(0, -0.19, 0.004);
  } else if (spec.beak) {
    face.add(mesh(cone(16), plastic(spec.beak), { p: onFace(0, -0.08, 0.06), s: [0.08, 0.15, 0.08], r: [Math.PI / 2, 0, 0] }));
    mouthAt = onFace(0, -0.2, 0.01);
  } else if (spec.nose) {
    face.add(mesh(sphere(16), glossy(spec.nose), { p: onFace(0, -0.08, 0.01), s: [0.045, 0.032, 0.03] }));
  }

  // Eyes: open (glossy with catch-lights) and closed (^) versions per eye.
  for (const sx of [-1, 1]) {
    const eye = new THREE.Group();
    eye.position.set(...onFace(sx * eyeX, eyeY, -0.03));
    // turn with the surface so side eyes don't look pasted on
    eye.rotation.y = Math.asin(Math.max(-0.9, Math.min(0.9, (sx * eyeX) / R[0]))) * 0.7;
    const open = new THREE.Group();
    if (spec.sclera) open.add(mesh(sphere(24), glossy('#fbfaf7'), { p: [0, 0, -0.012], s: [0.115, 0.13, 0.05] }));
    open.add(mesh(sphere(32), glossy('#120b08'), { s: spec.sclera ? [0.088, 0.102, 0.056] : [0.09 * es, 0.105 * es, 0.055] }));
    open.add(mesh(sphere(16), flat('#ffffff'), { p: [0.03 * es, 0.04 * es, 0.045], s: [0.03 * es, 0.03 * es, 0.02] }));
    open.add(mesh(sphere(12), flat('#ffffff'), { p: [-0.025 * es, -0.035 * es, 0.047], s: [0.013 * es, 0.013 * es, 0.01] }));
    eye.add(open);
    const closed = mesh(torus(Math.PI, 0.22), fabric('#1a0f0a'), { p: [0, 0, 0.04], s: [0.075, 0.06, 0.06] });
    closed.visible = false;
    eye.add(closed);
    eye.userData.open = open;
    eye.userData.closed = closed;
    face.add(eye);
    eyes.push(eye);
    if ((spec.blush || !spec.patches) && spec.id !== 'penguin') {
      const bx = spec.patches ? R[0] * 0.64 : R[0] * 0.55;
      const bs = spec.blushSize || 1;
      face.add(mesh(sphere(20), new THREE.MeshStandardMaterial({ color: BLUSH, transparent: true, opacity: 0.45, roughness: 1 }), { p: onFace(sx * bx, -0.16, -0.02), s: [0.075 * bs, 0.045 * bs, 0.03] }));
    }
  }

  // Tears (cry)
  const tears = [-1, 1].map((sx) => {
    const t = mesh(sphere(12), glossy('#7fd3ff', { transparent: true, opacity: 0.85 }), { p: onFace(sx * (eyeX + 0.03), eyeY - 0.14, 0.01), s: [0.022, 0.034, 0.02] });
    t.visible = false;
    face.add(t);
    return t;
  });

  // Brows: cream spots on the fox (as on the sheet), shaped brows otherwise;
  // they only move/appear for surprised, angry and sad.
  const brows = [-1, 1].map((sx) => {
    const b = mesh(capsule(0.022, 0.08), fabric(spec.brows || spec.furDark), { p: onFace(sx * eyeX, eyeY + 0.16, -0.005), r: [0, 0, Math.PI / 2] });
    b.userData.base = b.position.clone();
    b.userData.sx = sx;
    b.visible = !!spec.brows;
    face.add(b);
    return b;
  });

  // Mouths (one is shown at a time)
  const mouthGroup = new THREE.Group();
  mouthGroup.position.set(...mouthAt);
  face.add(mouthGroup);
  const dark = fabric('#3a1714');
  const smile = mesh(torus(Math.PI, 0.3), dark, { s: [0.045, 0.04, 0.04], r: [0, 0, Math.PI] });
  const open = new THREE.Group();
  open.add(mesh(sphere(20), fabric('#4a1a1a'), { s: [0.07, 0.055, 0.03] }));
  open.add(mesh(sphere(16), fabric('#ff8795'), { p: [0, -0.022, 0.012], s: [0.045, 0.026, 0.022] }));
  if (spec.teeth === 'fangs') for (const sx of [-1, 1]) open.add(mesh(cone(8), flat('#ffffff'), { p: [sx * 0.04, 0.03, 0.022], s: [0.012, 0.028, 0.01], r: [0, 0, Math.PI] }));
  else if (spec.teeth) for (const sx of [-1, 1]) open.add(mesh(roundedBox(0.024, 0.026, 0.01, 0.005), flat('#ffffff'), { p: [sx * 0.014, 0.036, 0.022] }));
  const oh = new THREE.Group();
  oh.add(mesh(sphere(16), fabric('#4a1a1a'), { s: [0.035, 0.045, 0.025] }));
  const frown = mesh(torus(Math.PI, 0.3), dark, { p: [0, -0.02, 0], s: [0.04, 0.03, 0.04] });
  mouthGroup.add(smile, open, oh, frown);
  const mouths = { group: mouthGroup, smile, open, o: oh, frown };

  // Whiskers
  if (spec.whiskers) {
    for (const sx of [-1, 1]) {
      for (let i = 0; i < 2; i++) face.add(mesh(capsule(0.004, 0.16), flat('#5a4032'), { p: onFace(sx * 0.2, -0.13 - i * 0.04, 0.02), r: [0, 0, Math.PI / 2 + sx * (i - 0.5) * 0.25] }));
    }
  }

  // Ears
  const ears = [];
  const ear = (sx) => {
    const g = new THREE.Group();
    if (spec.ears === 'fox' || spec.ears === 'cat') {
      const h = spec.ears === 'cat' ? 0.32 : 0.5;
      const w = spec.ears === 'cat' ? 0.2 : 0.25;
      g.position.set(...at(sx * R[0] * 0.56, R[1] * 0.72, 0.04));
      g.rotation.set(-0.12, sx * -0.18, sx * -0.34);
      g.add(mesh(cone(18), fabric(spec.fur), { p: [0, h / 2, 0], s: [w, h, 0.1] }));
      g.add(mesh(cone(18), fabric(spec.inner), { p: [0, h / 2 - 0.035, 0.05], s: [w * 0.62, h * 0.74, 0.04] }));
      // white fluff inside the base of the ear
      g.add(mesh(cone(10), fabric(spec.face), { p: [sx * -0.04, 0.1, 0.075], s: [0.06, 0.16, 0.03], r: [0, 0, sx * 0.4] }));
      g.add(mesh(cone(10), fabric(spec.face), { p: [sx * 0.02, 0.08, 0.078], s: [0.05, 0.13, 0.03], r: [0, 0, sx * -0.2] }));
    } else if (spec.ears === 'round') {
      g.position.set(...at(sx * R[0] * 0.68, R[1] * 0.86, -0.03));
      g.rotation.z = sx * -0.35;
      g.add(mesh(sphere(24), fabric(spec.earColor), { s: [0.19, 0.18, 0.11] }));
      if (spec.inner) g.add(mesh(sphere(16), fabric(spec.inner), { p: [0, 0, 0.05], s: [0.09, 0.08, 0.05] }));
    } else if (spec.ears === 'long') {
      g.position.set(...at(sx * 0.2, R[1] * 0.8, -0.02));
      g.rotation.set(-0.1, sx * -0.1, sx * -0.18);
      g.add(mesh(capsule(0.155, 0.42), fabric(spec.fur), { p: [0, 0.36, 0], s: [1, 1, 0.48] }));
      g.add(mesh(capsule(0.1, 0.36), fabric(spec.inner), { p: [0, 0.35, 0.052], s: [1, 1, 0.3] }));
    } else return;
    head.add(g);
    ears.push(g);
  };
  ear(-1);
  ear(1);

  // Tufts, spikes
  if (spec.tuft === 'fox') {
    for (let i = 0; i < 3; i++) head.add(mesh(cone(10), fabric(spec.fur), { p: at((i - 1) * 0.06, R[1] * 0.98, 0.1), s: [0.06, 0.13, 0.06], r: [0.3, 0, (i - 1) * -0.5] }));
  }
  if (spec.tuft === 'panda') {
    for (let i = 0; i < 3; i++) head.add(mesh(cone(8), fabric(spec.furDark), { p: at((i - 1) * 0.045, R[1] + 0.02, 0.05), s: [0.035, 0.1, 0.035], r: [0.2, 0, (i - 1) * -0.55] }));
  }
  if (spec.tuft === 'chick') {
    for (let i = 0; i < 3; i++) head.add(mesh(cone(8), fabric(spec.fur), { p: at((i - 1) * 0.05, R[1] + 0.04, 0), s: [0.04, 0.16, 0.04], r: [0, 0, (i - 1) * 0.5] }));
  }
  if (spec.crest) {
    // rounded orange spikes from the forehead over the top and down the back
    const spikes = [
      [-0.42, 0.11, 0.24],
      [0.05, 0.14, 0.3],
      [0.5, 0.13, 0.27],
      [0.95, 0.11, 0.22],
      [1.38, 0.09, 0.18],
      [1.78, 0.075, 0.14],
    ];
    for (const [phi, rad, h] of spikes) {
      const y = R[1] * Math.cos(phi);
      const z = -R[2] * Math.sin(phi);
      head.add(mesh(kit.spike(), kit.vinyl(spec.spikes), { p: at(0, y - Math.cos(phi) * 0.03, z + Math.sin(phi) * 0.03), s: [rad * 2.2, h * 1.15, rad * 1.7], r: [-phi, 0, 0] }));
    }
    for (const sx of [-1, 1]) {
      head.add(mesh(kit.spike(), kit.vinyl(spec.spikes), { p: at(sx * R[0] * 0.86, 0.2, -0.06), s: [0.17, 0.18, 0.14], r: [0, 0, sx * -1.05] }));
      head.add(mesh(kit.spike(), kit.vinyl(spec.spikes), { p: at(sx * R[0] * 0.93, 0.02, -0.05), s: [0.14, 0.15, 0.12], r: [0, 0, sx * -1.35] }));
    }
  } else if (spec.spikes) {
    for (let i = 0; i < 3; i++) head.add(mesh(cone(8), plastic(spec.spikes), { p: at(0, R[1] - i * 0.14, -0.26 - i * 0.12), s: [0.07, 0.14, 0.07], r: [-0.6 - i * 0.35, 0, 0] }));
  }

  // Accessories
  if (spec.accessory === 'headphones') {
    head.add(mesh(torus(Math.PI, 0.1), plastic('#1a1a1d'), { p: at(0, 0.0, -0.08), s: [R[0] + 0.04, R[1] + 0.05, 0.6], r: [0.18, 0, 0] }));
    for (const sx of [-1, 1]) {
      const cup = new THREE.Group();
      cup.position.set(...at(sx * (R[0] + 0.02), -0.02, -0.02));
      cup.rotation.y = sx * Math.PI / 2;
      cup.add(mesh(cylinder(), plastic('#1a1a1d'), { s: [0.17, 0.12, 0.17], r: [Math.PI / 2, 0, 0] }));
      cup.add(mesh(torus(Math.PI * 2, 0.2), plastic('#2a2a2e'), { p: [0, 0, 0.06], s: [0.14, 0.14, 0.14] }));
      const logo = new THREE.Mesh(kit.logoGeo, kit.logoMat);
      logo.position.set(0, 0, 0.065);
      logo.scale.set(0.14, 0.14, 1);
      cup.add(logo);
      head.add(cup);
    }
  }
  if (spec.accessory === 'bow') {
    for (const sx of [-1, 1]) head.add(mesh(cone(4), plastic(ORANGE), { p: at(sx * 0.09 + 0.25, R[1] * 0.78, 0.18), s: [0.08, 0.13, 0.05], r: [0, 0, sx * Math.PI / 2] }));
    head.add(mesh(sphere(12), plastic(ORANGE), { p: at(0.25, R[1] * 0.78, 0.18), s: [0.04, 0.04, 0.04] }));
  }
  if (spec.accessory === 'glasses') {
    for (const sx of [-1, 1]) face.add(mesh(torus(Math.PI * 2, 0.12), plastic('#1a1a1d'), { p: onFace(sx * eyeX, eyeY, 0.03), s: [0.11, 0.11, 0.11] }));
    face.add(mesh(capsule(0.012, 0.1), plastic('#1a1a1d'), { p: onFace(0, eyeY + 0.02, 0.04), r: [0, 0, Math.PI / 2] }));
  }
  if (spec.accessory === 'beanie') {
    head.add(mesh(sphere(32), fabric(ORANGE), { p: at(0, 0.16, -0.03), s: [R[0] * 1.0, R[1] * 0.86, R[2] * 1.02] }));
    head.add(mesh(torus(Math.PI * 2, 0.14), fabric('#e0661a'), { p: at(0, 0.14, -0.03), s: [R[0] * 0.95, R[0] * 0.95, R[2] * 0.9], r: [Math.PI / 2 + 0.1, 0, 0] }));
    head.add(mesh(sphere(16), fabric('#fff4ea'), { p: at(0, R[1] + 0.12, -0.05), s: [0.1, 0.1, 0.1] }));
  }

  return { eyes, face, mouths, brows, ears, tears, R };
}

// ─── Props (laptop, tablet) ─────────────────────────────────────────
function buildProps(kit) {
  const { plastic, roundedBox } = kit;
  const laptop = new THREE.Group();
  laptop.add(mesh(roundedBox(0.62, 0.04, 0.42, 0.02), plastic('#2b2c31'), {}));
  const lid = new THREE.Group();
  lid.position.set(0, 0.02, -0.2);
  lid.add(mesh(roundedBox(0.62, 0.42, 0.03, 0.02), plastic('#2b2c31'), { p: [0, 0.21, 0] }));
  const logo = new THREE.Mesh(kit.logoGeo, kit.logoMat);
  logo.position.set(0, 0.21, -0.02);
  logo.rotation.y = Math.PI;
  logo.scale.set(0.16, 0.16, 1);
  lid.add(logo);
  lid.rotation.x = -0.25;
  laptop.add(lid);
  laptop.visible = false;

  const tablet = new THREE.Group();
  tablet.add(mesh(roundedBox(0.46, 0.34, 0.03, 0.03), plastic('#2b2c31'), {}));
  const tl = new THREE.Mesh(kit.logoGeo, kit.logoMat);
  tl.position.set(0, 0, -0.02);
  tl.rotation.y = Math.PI;
  tl.scale.set(0.14, 0.14, 1);
  tablet.add(tl);
  tablet.visible = false;

  const { cylinder, sphere, torus, fabric } = kit;
  const coffee = new THREE.Group();
  coffee.add(mesh(cylinder(), plastic('#f4f2ee'), { s: [0.075, 0.2, 0.075] }));
  coffee.add(mesh(cylinder(), plastic(ORANGE), { p: [0, -0.01, 0], s: [0.079, 0.08, 0.079] }));
  coffee.add(mesh(cylinder(), plastic('#2b2c31'), { p: [0, 0.11, 0], s: [0.08, 0.025, 0.08] }));
  coffee.visible = false;

  const book = new THREE.Group();
  for (const sx of [-1, 1]) {
    book.add(mesh(roundedBox(0.26, 0.02, 0.34, 0.01), plastic('#1c1c1f'), { p: [sx * 0.13, 0, 0], r: [0, 0, sx * -0.28] }));
    book.add(mesh(roundedBox(0.24, 0.02, 0.31, 0.01), plastic('#f3efe6'), { p: [sx * 0.125, 0.018, 0], r: [0, 0, sx * -0.28] }));
  }
  const bookLogo = new THREE.Mesh(kit.logoGeo, kit.logoMat);
  bookLogo.position.set(0.13, -0.05, 0);
  bookLogo.rotation.set(Math.PI / 2, 0, 0.28);
  bookLogo.scale.set(0.14, 0.14, 1);
  book.add(bookLogo);
  book.visible = false;

  const bowl = new THREE.Group();
  bowl.add(mesh(sphere(24), plastic('#f4f2ee'), { s: [0.18, 0.1, 0.18] }));
  bowl.add(mesh(cylinder(), plastic('#f2c46b'), { p: [0, 0.035, 0], s: [0.15, 0.02, 0.15] }));
  for (let i = 0; i < 4; i++) bowl.add(mesh(torus(Math.PI, 0.15), fabric('#f7d27a'), { p: [(i - 1.5) * 0.05, 0.05, 0], s: [0.04, 0.05, 0.04] }));
  const bowlLogo = new THREE.Mesh(kit.logoGeo, kit.logoMat);
  bowlLogo.position.set(0, -0.01, 0.18);
  bowlLogo.scale.set(0.09, 0.09, 1);
  bowl.add(bowlLogo);
  bowl.visible = false;

  const skate = new THREE.Group();
  skate.add(mesh(roundedBox(0.4, 0.035, 0.95, 0.017), plastic(ORANGE), {}));
  for (const [x, z] of [[-0.14, -0.32], [0.14, -0.32], [-0.14, 0.32], [0.14, 0.32]]) {
    skate.add(mesh(cylinder(), plastic('#f4f2ee'), { p: [x, -0.06, z], s: [0.045, 0.04, 0.045], r: [0, 0, Math.PI / 2] }));
  }
  skate.visible = false;

  const phone = new THREE.Group();
  phone.add(mesh(roundedBox(0.16, 0.3, 0.025, 0.02), plastic('#1c1c1f'), {}));
  const phoneLogo = new THREE.Mesh(kit.logoGeo, kit.logoMat);
  phoneLogo.position.set(0, 0, -0.015);
  phoneLogo.rotation.y = Math.PI;
  phoneLogo.scale.set(0.09, 0.09, 1);
  phone.add(phoneLogo);
  phone.visible = false;

  const carrot = new THREE.Group();
  carrot.add(mesh(kit.cone(20), plastic('#ff7a1a'), { s: [0.12, 0.55, 0.12], r: [Math.PI, 0, 0] }));
  for (let i = 0; i < 3; i++) carrot.add(mesh(kit.cone(8), fabric('#5bb04a'), { p: [(i - 1) * 0.04, 0.32, 0], s: [0.035, 0.18, 0.035], r: [0, 0, (i - 1) * 0.5] }));
  carrot.visible = false;

  const pompom = () => {
    const g = new THREE.Group();
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const b = (i % 3) * 0.6 - 0.6;
      g.add(mesh(kit.cone(6), plastic(i % 2 ? ORANGE : '#1c1c1f'), { p: [Math.cos(a) * 0.06, Math.sin(a) * 0.06, b * 0.05], s: [0.035, 0.16, 0.035], r: [b, 0, a - Math.PI / 2] }));
    }
    g.visible = false;
    return g;
  };

  return { laptop, tablet, coffee, book, bowl, skate, phone, carrot, pomL: pompom(), pomR: pompom() };
}

// Sunglasses for the 'cool' pose (sized to the head's front).
function buildShades(kit, R) {
  const { plastic, roundedBox } = kit;
  const g = new THREE.Group();
  const z = R[2] + 0.02;
  for (const sx of [-1, 1]) g.add(mesh(roundedBox(0.22, 0.13, 0.03, 0.05), plastic('#0b0b0d', { roughness: 0.1 }), { p: [sx * R[0] * 0.34, 0.53, z - 0.03], r: [0, sx * 0.3, 0] }));
  g.add(mesh(roundedBox(0.12, 0.025, 0.02, 0.01), plastic('#0b0b0d'), { p: [0, 0.56, z] }));
  g.visible = false;
  return g;
}

// Headphones to put on for listening to music (fits any head size).
function buildHeadphones(kit, R) {
  const { plastic, torus, cylinder } = kit;
  const g = new THREE.Group();
  g.position.set(0, 0.5, 0);
  g.add(mesh(torus(Math.PI, 0.1), plastic('#1a1a1d'), { p: [0, 0, -0.06], s: [R[0] + 0.04, R[1] + 0.05, 0.6], r: [0.18, 0, 0] }));
  for (const sx of [-1, 1]) {
    const cup = new THREE.Group();
    cup.position.set(sx * (R[0] + 0.02), -0.02, -0.02);
    cup.rotation.y = (sx * Math.PI) / 2;
    cup.add(mesh(cylinder(), plastic(ORANGE), { s: [0.16, 0.11, 0.16], r: [Math.PI / 2, 0, 0] }));
    cup.add(mesh(cylinder(), plastic('#1a1a1d'), { p: [0, 0, 0.056], s: [0.12, 0.01, 0.12], r: [Math.PI / 2, 0, 0] }));
    g.add(cup);
  }
  g.visible = false;
  return g;
}

// ─── A mascot ───────────────────────────────────────────────────────
export class Mascot {
  constructor(spec, kit, index) {
    this.spec = spec;
    this.index = index;
    this.root = new THREE.Group(); // world position & facing
    this.bob = new THREE.Group(); // hops, breathing, sitting height
    this.root.add(this.bob);
    this.body = new THREE.Group(); // lean
    this.bob.add(this.body);

    const { fabric, plastic, sphere, capsule, cone, torus, cylinder } = kit;
    const hoodie = fabric(HOODIE, { sheenColor: new THREE.Color('#3a3a44') });
    const robot = !!spec.robot;

    // Legs: shorts + fur (or robot limbs) + feet or sneakers
    this.legs = [-1, 1].map((sx) => {
      const leg = new THREE.Group();
      leg.position.set(sx * 0.17, 0.3, 0);
      if (spec.shorts) leg.add(mesh(capsule(0.14, 0.06), hoodie, { p: [0, -0.03, 0] }));
      leg.add(mesh(capsule(spec.pants || spec.crop ? 0.14 : 0.11, 0.14), robot ? plastic(spec.fur) : spec.pants ? hoodie : spec.vinyl ? kit.vinyl(spec.feet) : fabric(spec.shorts ? spec.face : spec.feet), { p: [0, -0.13, 0] }));
      if (robot) {
        leg.add(mesh(torus(Math.PI * 2, 0.3), plastic('#1a1a1d'), { p: [0, -0.02, 0], s: [0.115, 0.115, 0.115], r: [Math.PI / 2, 0, 0] }));
        leg.add(mesh(torus(Math.PI * 2, 0.3), plastic(ORANGE), { p: [0, -0.13, 0], s: [0.118, 0.118, 0.118], r: [Math.PI / 2, 0, 0] }));
        leg.add(mesh(sphere(10), kit.glow('#4fb6ff'), { p: [sx * 0.1, -0.08, 0.06], s: [0.022, 0.022, 0.022] }));
      }
      if (spec.sneakers) {
        const shoe = new THREE.Group();
        shoe.position.set(0, -0.25, 0.05);
        const black = spec.sneakers === 'black';
        shoe.add(mesh(sphere(20), plastic(black ? '#1a1a1d' : '#f4f2ee'), { s: [0.15, 0.09, 0.2] }));
        shoe.add(mesh(sphere(16), plastic(black ? '#f4f2ee' : '#1a1a1d'), { p: [0, 0.03, -0.02], s: [0.13, 0.07, 0.14] }));
        shoe.add(mesh(cylinder(), plastic(black ? '#f4f2ee' : ORANGE), { p: [0, -0.07, 0.01], s: [0.15, 0.03, 0.19] }));
        if (black) shoe.add(mesh(torus(Math.PI * 2, 0.2), plastic(ORANGE), { p: [0, -0.035, 0.01], s: [0.145, 0.185, 0.1], r: [Math.PI / 2, 0, 0] }));
        leg.add(shoe);
      } else if (robot) {
        const shoe = new THREE.Group();
        shoe.position.set(0, -0.25, 0.05);
        shoe.add(mesh(kit.roundedBox(0.26, 0.15, 0.36, 0.07), plastic(spec.fur), {}));
        shoe.add(mesh(kit.roundedBox(0.27, 0.05, 0.37, 0.02), plastic('#1a1a1d'), { p: [0, -0.07, 0] }));
        shoe.add(mesh(kit.roundedBox(0.2, 0.03, 0.1, 0.015), plastic(ORANGE), { p: [0, 0.03, 0.14] }));
        leg.add(shoe);
      } else if (spec.vinyl) {
        leg.add(mesh(sphere(32), kit.vinyl(spec.feet), { p: [0, -0.24, 0.05], s: [0.16, 0.09, 0.2] }));
        for (let t = -1; t <= 1; t++) leg.add(mesh(sphere(16), kit.vinyl(spec.feet), { p: [t * 0.06, -0.26, 0.22], s: [0.045, 0.045, 0.045] }));
      } else {
        leg.add(mesh(sphere(20), fabric(spec.feet), { p: [0, -0.25, 0.06], s: [0.14, 0.08, 0.18] }));
        if (spec.pads) leg.add(mesh(sphere(14), fabric(spec.pads), { p: [0, -0.3, 0.1], s: [0.07, 0.025, 0.08] }));
      }
      this.body.add(leg);
      return leg;
    });

    // Hoodie body with the logo on the chest, hood behind the head
    this.torso = new THREE.Group();
    this.body.add(this.torso);
    const skin = (c) => (spec.vinyl ? kit.vinyl(c) : fabric(c));
    if (spec.crop) {
      this.torso.add(mesh(sphere(48), skin(spec.fur), { p: [0, 0.5, 0], s: [0.5, 0.43, 0.45] }));
      this.torso.add(mesh(sphere(48), skin(spec.face), { p: [0, 0.44, 0.03], s: [0.38, 0.32, 0.44] }));
      this.torso.add(mesh(sphere(40), hoodie, { p: [0, 0.76, 0], s: [0.5, 0.4, 0.44] }));
    } else {
      this.torso.add(mesh(sphere(40), hoodie, { p: [0, 0.66, 0], s: [0.5, 0.5, 0.44] }));
    }
    this.torso.add(mesh(torus(Math.PI * 2, 0.3), hoodie, { p: [0, 1.04, -0.04], s: [0.3, 0.3, 0.28], r: [Math.PI / 2, 0, 0] }));
    this.torso.add(mesh(sphere(32), hoodie, { p: [0, 1.12, -0.3], s: [0.36, 0.3, 0.2], r: [0.4, 0, 0] })); // hood
    const strings = spec.cuffs || spec.strings === 'orange' ? plastic(ORANGE) : fabric('#e8e6e1');
    for (const sx of [-1, 1]) this.torso.add(mesh(capsule(0.012, 0.13), strings, { p: [sx * 0.07, 0.9, 0.39] }));
    const logo = new THREE.Mesh(kit.logoGeo, kit.logoMat);
    logo.position.set(0, 0.68, 0.442);
    logo.scale.set(0.28, 0.28, 1);
    this.torso.add(logo);
    if (!spec.crop) this.torso.add(mesh(kit.roundedBox(0.3, 0.15, 0.03, 0.03), fabric('#111114'), { p: [0, 0.44, 0.39], r: [0.42, 0, 0] }));
    if (spec.crop) logo.position.set(0, 0.8, 0.43);
    if (spec.accents) {
      for (const sx of [-1, 1]) this.torso.add(mesh(capsule(0.014, 0.16), plastic(ORANGE), { p: [sx * 0.34, 0.62, 0.3], r: [0.5, sx * 0.4, sx * 0.5] }));
    }
    if (spec.crest) {
      for (let i = 0; i < 3; i++) this.torso.add(mesh(kit.spike(), kit.vinyl(spec.spikes), { p: [0, 0.98 - i * 0.2, -0.43 + i * 0.02], s: [0.18, 0.18, 0.15], r: [-Math.PI / 2 + 0.2, 0, 0] }));
    }
    if (spec.backpack) {
      const pack = new THREE.Group();
      pack.position.set(0, 0.7, -0.52);
      pack.add(mesh(kit.roundedBox(0.52, 0.56, 0.24, 0.1), fabric('#101013'), {}));
      pack.add(mesh(kit.roundedBox(0.36, 0.2, 0.08, 0.05), fabric('#18181b'), { p: [0, -0.12, -0.13] }));
      const packLogo = new THREE.Mesh(kit.logoGeo, kit.logoMat);
      packLogo.position.set(0, 0.07, -0.125);
      packLogo.rotation.y = Math.PI;
      packLogo.scale.set(0.26, 0.26, 1);
      pack.add(packLogo);
      this.torso.add(pack);
      // straps over the shoulders, visible on the chest
      for (const sx of [-1, 1]) {
        const strap = plastic(spec.strapColor || ORANGE);
        this.torso.add(mesh(capsule(0.035, 0.36), strap, { p: [sx * 0.25, 0.76, 0.35], s: [1, 1, 0.45], r: [-0.42, 0, sx * 0.08] }));
        this.torso.add(mesh(capsule(0.035, 0.4), strap, { p: [sx * 0.26, 0.99, -0.06], s: [1, 1, 0.45], r: [Math.PI / 2 - 0.25, 0, 0] }));
      }
    }
    if (spec.accessory === 'scarf') {
      this.torso.add(mesh(torus(Math.PI * 2, 0.35), fabric(ORANGE), { p: [0, 1.02, 0], s: [0.3, 0.3, 0.3], r: [Math.PI / 2, 0, 0] }));
      this.torso.add(mesh(capsule(0.06, 0.22), fabric(ORANGE), { p: [0.14, 0.86, 0.32], r: [0.3, 0, 0.2] }));
    }

    // Tails
    if (spec.tail === 'fox') {
      // A big fluffy tail curling up, white at the tip.
      const tail = new THREE.Group();
      tail.position.set(0.05, 0.36, -0.36);
      const pts = [
        [0, 0, 0, 0.13],
        [0.1, 0.08, -0.14, 0.18],
        [0.2, 0.2, -0.24, 0.22],
        [0.27, 0.36, -0.28, 0.22],
        [0.3, 0.52, -0.26, 0.19],
        [0.3, 0.66, -0.2, 0.14],
      ];
      pts.forEach(([x, y, z, r], i) => tail.add(mesh(sphere(24), fabric(i >= 4 ? spec.face : spec.fur), { p: [x, y, z], s: [r, r * 1.1, r] })));
      this.body.add(tail);
      this.tail = tail;
    } else if (spec.tail === 'cotton') {
      const tail = new THREE.Group();
      tail.position.set(0, 0.36, -0.44);
      tail.add(mesh(sphere(24), fabric(spec.face), { s: [0.13, 0.13, 0.12] }));
      this.body.add(tail);
      this.tail = tail;
    } else if (spec.tail === 'dino') {
      const tail = new THREE.Group();
      tail.position.set(0, 0.3, -0.34);
      // many overlapping segments along a curve read as one smooth tail
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0.03, -0.05, -0.28),
        new THREE.Vector3(0.1, -0.04, -0.52),
        new THREE.Vector3(0.2, 0.04, -0.7),
        new THREE.Vector3(0.28, 0.16, -0.78),
      ]);
      const n = 12;
      for (let i = 0; i <= n; i++) {
        const u = i / n;
        const pt = curve.getPoint(u);
        const r = 0.25 * (1 - u) + 0.05 * u;
        tail.add(mesh(sphere(32), kit.vinyl(spec.fur), { p: [pt.x, pt.y, pt.z], s: [r, r * 0.92, r] }));
        if (i % 3 === 1) tail.add(mesh(kit.spike(), kit.vinyl(spec.spikes), { p: [pt.x, pt.y + r * 0.82, pt.z], s: [r * 0.9, r * 0.9, r * 0.75], r: [-0.3 - u * 0.4, 0, 0] }));
      }
      this.body.add(tail);
      this.tail = tail;
    }

    // Arms (pivot at the shoulder)
    this.arms = [-1, 1].map((sx) => {
      const arm = new THREE.Group();
      arm.position.set(sx * 0.43, 0.9, 0);
      arm.add(mesh(capsule(0.1, 0.26), robot ? plastic(spec.fur) : hoodie, { p: [0, -0.2, 0] }));
      if (robot) {
        arm.add(mesh(sphere(20), plastic('#1a1a1d'), { p: [0, -0.02, 0], s: [0.1, 0.09, 0.1] }));
        arm.add(mesh(torus(Math.PI * 2, 0.32), plastic('#1a1a1d'), { p: [0, -0.2, 0], s: [0.105, 0.105, 0.105], r: [Math.PI / 2, 0, 0] }));
        arm.add(mesh(torus(Math.PI * 2, 0.3), plastic(ORANGE), { p: [0, -0.31, 0], s: [0.105, 0.105, 0.105], r: [Math.PI / 2, 0, 0] }));
      }
      if (spec.cuffs) arm.add(mesh(torus(Math.PI * 2, 0.32), plastic(ORANGE), { p: [0, -0.33, 0], s: [0.1, 0.1, 0.1], r: [Math.PI / 2, 0, 0] }));
      const handMat = robot ? plastic('#1c1c1f') : spec.vinyl ? kit.vinyl(spec.fur) : fabric(spec.id === 'panda' ? '#151515' : spec.cuffs ? spec.furDark : spec.id === 'penguin' || spec.id === 'chick' ? spec.fur : spec.fur);
      arm.add(mesh(sphere(20), handMat, { p: [0, -0.4, 0.01], s: [0.11, 0.11, 0.11] }));
      arm.rotation.z = sx * 0.18;
      this.torso.add(arm);
      return arm;
    });

    // Head (pivot at the neck)
    this.head = new THREE.Group();
    this.head.position.set(0, 1.02, 0);
    this.torso.add(this.head);
    this.parts = buildHead(spec, kit, this.head);

    // Props
    const props = buildProps(kit);
    this.laptop = props.laptop;
    this.laptop.position.set(0, 0.36, 0.52);
    this.bob.add(this.laptop);
    this.tablet = props.tablet;
    this.tablet.position.set(0, 0.62, 0.55);
    this.tablet.rotation.x = -0.55;
    this.tablet.rotation.y = Math.PI;
    this.torso.add(this.tablet);
    // coffee in the right hand
    this.coffee = props.coffee;
    this.coffee.position.set(0, -0.46, 0.1);
    this.arms[1].add(this.coffee);
    // book and noodle bowl in the lap (when sitting)
    this.book = props.book;
    this.book.position.set(0, 0.42, 0.5);
    this.book.rotation.x = -0.75;
    this.bob.add(this.book);
    this.bowl = props.bowl;
    this.bowl.position.set(0, 0.4, 0.46);
    this.bob.add(this.bowl);
    // phone and a pom-pom in the hands, carrot hugged to the chest,
    // headphones on the head
    this.phone = props.phone;
    this.phone.position.set(0, -0.5, 0.12);
    this.phone.rotation.x = Math.PI / 2 - 0.2;
    this.arms[1].add(this.phone);
    this.pomL = props.pomL;
    this.pomL.position.set(0, -0.46, 0);
    this.arms[0].add(this.pomL);
    this.pomR = props.pomR;
    this.pomR.position.set(0, -0.46, 0);
    this.arms[1].add(this.pomR);
    this.carrot = props.carrot;
    this.carrot.position.set(0.02, 0.72, 0.5);
    this.carrot.rotation.set(0.2, 0, -0.5);
    this.torso.add(this.carrot);
    if (!robot) {
      this.shades = buildShades(kit, spec.head);
      this.head.add(this.shades);
    }
    if (!robot && spec.accessory !== 'headphones') {
      this.phones = buildHeadphones(kit, spec.head);
      this.head.add(this.phones);
    }
    // skateboard under the feet
    this.skate = props.skate;
    this.skate.position.set(0, 0.09, 0);
    this.root.add(this.skate);

    this.shadow = null;

    // ── pose state: current (c) and target (t) ──
    const pose = () => ({
      x: 0, z: 0, yaw: 0, lean: 0, headYaw: 0, headPitch: 0, headTilt: 0,
      eyes: 1, eyeX: 0, eyeY: 0, mouth: 0, hop: 0, sit: 0,
      armL: [0, 0], armR: [0, 0], // [raise (x rot), spread (z rot)]
    });
    this.c = pose();
    this.t = pose();
    this.t.expr = spec.expr || 'smile';
    this.prop = 'none';
    this.expr = { closedL: 0, closedR: 0, wide: 1, brow: 0 };
    this.walkPhase = Math.random() * 10;
    this.speed = 0;
    this.blinkAt = 1 + Math.random() * 4;
    this.blink = 1;
    this.breathOffset = Math.random() * 10;
    this.wave = 0;
    this.talk = 0;
    this.nod = 0;
    this.squash = 0;
    this.happy = 0;
  }

  // Set the word in this mascot's speech bubble.
  say(text) {
    this.bubbleText = text;
  }

  // Expression by name (see EXPRESSIONS); null = the character's own default.
  setExpression(name) {
    this.t.expr = name || this.spec.expr || 'smile';
  }

  place(x, z) {
    this.c.x = this.t.x = x;
    this.c.z = this.t.z = z;
    this.root.position.set(x, 0, z);
  }

  update(dt, t, scale) {
    const c = this.c;
    const tg = this.t;
    const k = (rate) => 1 - Math.exp(-rate * dt);

    // ── locomotion: walk toward target x/z ──
    const dx = tg.x - c.x;
    const dz = tg.z - c.z;
    const dist = Math.hypot(dx, dz);
    const maxSpeed = 1.1 * scale;
    let moving = false;
    if (dist > 0.02 * scale && c.sit < 0.2) {
      moving = true;
      this.speed = Math.min(maxSpeed, this.speed + dt * 2.2 * scale);
      const step = Math.min(dist, this.speed * dt);
      c.x += (dx / dist) * step;
      c.z += (dz / dist) * step;
      c.yaw = dampAngle(c.yaw, Math.atan2(dx, dz), k(8));
    } else {
      this.speed = Math.max(0, this.speed - dt * 3 * scale);
      c.yaw = dampAngle(c.yaw, tg.yaw, k(5));
    }
    const skating = this.prop === 'skate';
    const walk = skating ? 0 : this.speed / maxSpeed;
    this.walkPhase += dt * (7 + 4 * walk) * (moving && !skating ? 1 : 0);

    // ── ease every joint ──
    for (const key of ['lean', 'headYaw', 'headPitch', 'headTilt', 'eyeX', 'eyeY', 'mouth', 'hop', 'sit']) {
      c[key] += (tg[key] - c[key]) * k(key === 'hop' ? 14 : key === 'sit' ? 5 : 6);
    }
    c.eyes += (tg.eyes - c.eyes) * k(tg.eyes < c.eyes ? 9 : 4);
    for (const a of ['armL', 'armR']) {
      c[a][0] += (tg[a][0] - c[a][0]) * k(7);
      c[a][1] += (tg[a][1] - c[a][1]) * k(7);
    }

    // ── expression ──
    const ex = EXPRESSIONS[tg.expr] || EXPRESSIONS.smile;
    const e = this.expr;
    e.closedL += ((ex.eyes === 'happy' ? 1 : 0) - e.closedL) * k(10);
    e.closedR += ((ex.eyes === 'happy' || ex.eyes === 'wink' ? 1 : 0) - e.closedR) * k(10);
    e.wide += ((ex.wide || 1) - e.wide) * k(8);

    // ── blinking ──
    this.blinkAt -= dt;
    if (this.blinkAt <= 0) {
      this.blink = 0;
      this.blinkAt = 2.2 + Math.random() * 4;
    }
    this.blink = Math.min(1, this.blink + dt * 9);
    const blinking = this.blink < 0.5 ? this.blink * 2 : (1 - this.blink) * 2;
    const eyeOpen = Math.max(0.06, Math.min(c.eyes, 1 - blinking));

    // ── apply to the rig ──
    const breath = Math.sin(t * 2.1 + this.breathOffset);
    const stride = Math.sin(this.walkPhase);
    this.root.position.set(c.x, 0, c.z);
    this.root.rotation.y = c.yaw;
    const walkBob = Math.abs(Math.cos(this.walkPhase)) * 0.06 * walk;
    this.bob.position.y = c.hop / scale + walkBob + breath * 0.004 - c.sit * 0.2 + (skating ? 0.12 : 0);
    this.squash += ((this.happy > 0 ? Math.abs(Math.sin(t * 12)) * 0.05 * this.happy : 0) - this.squash) * k(10);
    this.bob.scale.set(1 + this.squash * 0.5, 1 + breath * 0.012 - this.squash, 1 + this.squash * 0.5);
    this.body.rotation.x = c.lean + walk * 0.08 - c.sit * 0.08;
    this.body.rotation.z = stride * 0.045 * walk + Math.sin(t * 0.9 + this.breathOffset) * 0.012;

    // legs swing when walking, fold forward when sitting
    this.legs[0].rotation.x = stride * 0.55 * walk - c.sit * 1.45;
    this.legs[1].rotation.x = -stride * 0.55 * walk - c.sit * 1.45;

    const swing = stride * 0.45 * walk;
    const [aL, aR] = this.arms;
    aL.rotation.x = -c.armL[0] - swing;
    aL.rotation.z = -0.18 - c.armL[1];
    aR.rotation.x = -c.armR[0] + swing;
    aR.rotation.z = 0.18 + c.armR[1] + Math.sin(t * 14) * this.wave * 0.35;

    this.head.rotation.set(c.headPitch + Math.sin(t * 7) * this.nod * 0.08, c.headYaw, c.headTilt + breath * 0.01);

    const P = this.parts;
    P.eyes.forEach((eye, i) => {
      const closedAmt = i === 0 ? e.closedL : e.closedR;
      const open = eye.userData.open;
      const closed = eye.userData.closed;
      const rb = eye.userData.robot;
      if (rb) {
        // glowing eye shape by expression: ^ happy, > < laugh, O surprised,
        // slanted lines angry / sad, flat line closed or blinking
        let shape = 'arc';
        if (ex.eyes === 'happy' && tg.expr === 'laugh') shape = 'chev';
        else if (ex.eyes === 'wink' && i === 1) shape = 'chev';
        else if (tg.expr === 'surprised') shape = 'ring';
        else if (ex.brow === 'angry' || ex.brow === 'sad') shape = 'line';
        if (eyeOpen < 0.35) shape = 'line';
        rb.arc.visible = shape === 'arc';
        rb.ring.visible = shape === 'ring';
        rb.line.visible = shape === 'line';
        rb.chev.visible = shape === 'chev';
        const tilt = ex.brow === 'angry' ? 0.45 * rb.sx : ex.brow === 'sad' ? -0.35 * rb.sx : 0;
        rb.line.rotation.z = Math.PI / 2 + (eyeOpen < 0.35 ? 0 : tilt);
        rb.line.position.y = ex.brow === 'sad' ? -0.015 : 0;
      } else if (closed) {
        open.scale.set(e.wide, Math.max(0.04, eyeOpen * e.wide * (1 - closedAmt)), 1);
        closed.visible = closedAmt > 0.5 && c.eyes > 0.5;
      }
      eye.userData.baseX ??= eye.position.x;
      eye.userData.baseY ??= eye.position.y;
      eye.position.x = eye.userData.baseX + c.eyeX * 0.02;
      eye.position.y = eye.userData.baseY + c.eyeY * 0.016;
    });

    // brows
    for (const b of P.brows) {
      const sx = b.userData.sx;
      const want = ex.brow;
      if (!this.spec.brows) b.visible = !!want;
      const tilt = want === 'angry' ? 0.5 * sx : want === 'sad' ? -0.4 * sx : 0;
      const lift = want === 'up' ? 0.05 : want === 'angry' ? -0.02 : 0;
      b.rotation.z = Math.PI / 2 + tilt;
      b.position.y = b.userData.base.y + lift;
    }

    if (P.tears) for (const tr of P.tears) tr.visible = !!ex.tears;

    // mouth: talking opens it; the expression picks the shape
    if (P.mouths) {
      const talking = this.talk > 0 ? Math.max(0, Math.sin(t * 16 + this.index)) * this.talk : 0;
      const open = Math.max(c.mouth, talking);
      const shape = open > 0.25 && ex.mouth !== 'o' ? 'open' : ex.mouth;
      const M = P.mouths;
      M.smile.visible = shape === 'smile';
      M.open.visible = shape === 'open';
      M.o.visible = shape === 'o';
      M.frown.visible = shape === 'frown';
      const big = ex.big || 1;
      M.open.scale.set(big, (0.75 + open * 0.6) * big, 1);
    }

    // props
    this.laptop.visible = this.prop === 'laptop' && c.sit > 0.5;
    this.tablet.visible = this.prop === 'tablet';
    this.coffee.visible = this.prop === 'coffee';
    this.book.visible = this.prop === 'book' && c.sit > 0.5;
    this.bowl.visible = this.prop === 'bowl' && c.sit > 0.5;
    this.skate.visible = this.prop === 'skate';
    this.phone.visible = this.prop === 'phone';
    this.carrot.visible = this.prop === 'carrot';
    this.pomL.visible = this.pomR.visible = this.prop === 'cheer';
    if (this.phones) this.phones.visible = this.prop === 'music';
    if (this.shades) this.shades.visible = this.prop === 'shades';

    if (this.tail) this.tail.rotation.y = Math.sin(t * 3 + this.index) * 0.3;
    for (const [i, ear] of P.ears.entries()) ear.rotation.x = -0.08 + Math.sin(t * 2 + i + this.index) * 0.03;

    if (this.shadow) {
      this.shadow.position.set(c.x, 0.002, c.z);
      const s = scale * (1.25 - Math.min(0.6, c.hop / (3 * scale)));
      this.shadow.scale.set(s, s, 1);
      this.shadow.material.opacity = 0.55 * (1 - Math.min(0.7, c.hop / (4 * scale)));
    }
  }

  // Head/eye angles needed to look at a world point.
  lookAt(point) {
    const headY = (this.root.scale.y || 1) * (1.52 - this.c.sit * 0.2) + this.c.hop;
    const worldYaw = Math.atan2(point.x - this.c.x, point.z - this.c.z);
    const flatDist = Math.hypot(point.x - this.c.x, point.z - this.c.z);
    const pitch = Math.atan2(point.y - headY, flatDist);
    const rel = clamp(wrap(worldYaw - this.c.yaw), -1.0, 1.0);
    this.t.headYaw = rel * 0.8;
    this.t.headPitch = clamp(-pitch * 0.75, -0.55, 0.35);
    this.t.eyeX = clamp(rel * 1.4, -1, 1);
    this.t.eyeY = clamp(pitch * 1.6, -1, 1);
    return worldYaw;
  }

  neutralArms() {
    this.t.armL = [0, 0];
    this.t.armR = [0, 0];
    this.wave = 0;
  }
}

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
export function dampAngle(a, b, f) {
  return a + wrap(b - a) * f;
}
