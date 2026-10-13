// components/mascots/mascots.js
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
// a big white-tipped tail. The duck (centre of the line-up, so it shows
// on every screen size) follows the AakaarIO duck sheet.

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

// A damped spring (semi-implicit Euler, sub-stepped for stability).
// freq: oscillations per second; zeta: 1 = no overshoot, < 1 = settles
// with a little follow-through, which is what makes motion feel physical.
class Spring {
  constructor(x = 0) {
    this.x = x;
    this.v = 0;
  }
  step(target, dt, freq, zeta) {
    const w = 2 * Math.PI * freq;
    const n = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.v += (w * w * (target - this.x) - 2 * zeta * w * this.v) * h;
      this.x += this.v * h;
    }
    return this.x;
  }
}

// Smooth pseudo-random drift in [-1, 1] (sum of incommensurate sines).
const drift = (t, seed) => Math.sin(t * 0.37 + seed) * 0.55 + Math.sin(t * 0.83 + seed * 2.1) * 0.3 + Math.sin(t * 1.71 + seed * 3.7) * 0.15;

// ─── The ten characters ─────────────────────────────────────────────
// head: ellipsoid radii [x, y, z] — a different shape per species.
export const SPECIES = [
  { id: 'fox', name: 'Kit', fur: '#f07a26', furDark: '#c9561a', face: '#fff3e6', feet: '#fff3e6', head: [0.6, 0.5, 0.5], ears: 'fox', inner: '#ffb4a8', snout: 'fox', cheeks: 'fluff', tuft: 'fox', brows: '#fff3e6', tail: 'fox', accessory: 'headphones', sneakers: true, cuffs: true, shorts: true, expr: 'happy' },
  { id: 'panda', name: 'Bao', fur: '#f7f5f1', furDark: '#151515', face: '#f7f5f1', feet: '#151515', head: [0.63, 0.54, 0.54], ears: 'round', earColor: '#151515', patches: '#151515', nose: '#151515', blush: true, sclera: true, tuft: 'panda', sneakers: 'black', pants: true, backpack: true, strings: 'orange', expr: 'happy' },
  { id: 'bunny', name: 'Mochi', fur: '#fbf6f3', furDark: '#e9dcd6', face: '#ffffff', feet: '#fbf6f3', head: [0.58, 0.52, 0.52], ears: 'long', inner: '#ff9fb2', nose: '#ff8fa3', cheeks: 'puffy', blush: true, teeth: true, pads: '#ffb3c1', tail: 'cotton', backpack: true, strings: 'orange', expr: 'happy' },
  { id: 'cat', name: 'Remy', fur: '#f2b27a', furDark: '#d98e52', face: '#fff1e2', feet: '#f2b27a', head: [0.64, 0.47, 0.5], ears: 'cat', inner: '#ffb89a', snout: 'small', nose: '#e8796b', cheeks: 'round', whiskers: true, accessory: 'glasses', expr: 'smile' },
  // Duck follows the AakaarIO duck sheet: pear head with a feather tuft,
  // flat duck bill, cropped hoodie over a plump yellow body, feathered wings
  // from rolled cuffs, a little tail and webbed feet (buildDuckHead etc.).
  { id: 'duck', name: 'Sunny', duck: true, fur: '#ffc31f', furDark: '#f2a400', face: '#fff1d6', feet: '#ff7a12', head: [0.68, 0.53, 0.6], bill: '#ff7a12', strings: 'orange', backpack: true, strapColor: '#ff7a12', expr: 'happy' },
  { id: 'dino', name: 'Rex', fur: '#a6d65e', furDark: '#86b845', face: '#f2e3b3', feet: '#a6d65e', head: [0.64, 0.58, 0.56], jowls: true, vinyl: true, eyeSize: 0.78, eyeSpread: 0.4, blushSize: 1.5, snout: 'nostrils', spikes: '#ff8a1f', crest: true, blush: true, teeth: 'fangs', crop: true, tail: 'dino', expr: 'happy' },
  // Penguin follows the AakaarIO penguin sheet: its own sculpted head with a
  // painted-in face mask, orange "A" headphones, hoodie + backpack, flat
  // flippers and webbed feet (see buildPenguinHead / Mascot penguin branches).
  { id: 'penguin', name: 'Pip', penguin: true, fur: '#1b1c21', furDark: '#121317', face: '#f8f6f2', feet: '#ff8a1f', head: [0.58, 0.52, 0.5], beak: '#ff8a1f', accessory: 'headphones', expr: 'happy' },
  { id: 'bear', name: 'Coco', fur: '#8b5a3c', furDark: '#6e452c', face: '#d9a57c', feet: '#8b5a3c', head: [0.6, 0.54, 0.54], ears: 'round', earColor: '#8b5a3c', inner: '#d9a57c', snout: 'bear', nose: '#2a1a12', expr: 'smile' },
  { id: 'husky', name: 'Luna', fur: '#8c929c', furDark: '#5d636c', face: '#f4f4f2', feet: '#f4f4f2', head: [0.58, 0.5, 0.5], ears: 'fox', inner: '#f4f4f2', snout: 'fox', mask: 'husky', cheeks: 'fluff', accessory: 'beanie', expr: 'happy' },
  { id: 'robot', name: 'Bolt', robot: true, fur: '#f3f1ec', furDark: '#d9d6d0', face: '#101114', feet: '#f3f1ec', head: [0.64, 0.53, 0.56], backpack: true, strapColor: '#1a1a1d', accents: true, expr: 'happy' },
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

// ─── Penguin ────────────────────────────────────────────────────────
// Smooth shared helpers for the penguin's sculpted parts.
const smoothstep = (a, b, v) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// Writes a per-vertex colour attribute from fn(x, y, z, color) using the
// geometry's current positions.
function paintVertices(geo, fn) {
  const pos = geo.attributes.position;
  const cols = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    fn(pos.getX(i), pos.getY(i), pos.getZ(i), c);
    cols[i * 3] = c.r;
    cols[i * 3 + 1] = c.g;
    cols[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
}

// Soft extruded plush piece from a 2D outline (flipper, foot).
function plushExtrude(shape, depth, bevel) {
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.85, bevelSegments: 5, curveSegments: 18 });
  g.translate(0, 0, -depth / 2);
  g.computeVertexNormals();
  return g;
}

// Penguin head: one seamless pear-shaped head (wide cheeks, as on the
// sheet) whose white face mask is painted into the vertex colours — two
// lobes over the eyes meeting in a dip on the forehead, flowing down over
// the cheeks and chin. No separate patch, so no seam and no "ball on a ball".
function buildPenguinHead(spec, kit, head) {
  const { fabric, glossy, plastic, flat, cone, torus, capsule } = kit;
  const R = spec.head;
  const C = [0, 0.5, 0];
  const at = (x, y, z) => [C[0] + x, C[1] + y, C[2] + z];
  const face = new THREE.Group();
  head.add(face);
  const eyes = [];

  const black = new THREE.Color(spec.fur);
  const white = new THREE.Color(spec.face);
  const geo = new THREE.SphereGeometry(1, 192, 144);
  const pos = geo.attributes.position;
  const unit = [];
  for (let i = 0; i < pos.count; i++) {
    const x0 = pos.getX(i), y0 = pos.getY(i), z0 = pos.getZ(i);
    unit.push([x0, y0, z0]);
    const w = pearWidth(y0);
    pos.setX(i, x0 * w);
    pos.setZ(i, z0 * (1 + (w - 1) * 0.6));
  }
  let vi = 0;
  paintVertices(geo, (x, y, z, c) => {
    const [x0, y0, z0] = unit[vi++];
    // heart-shaped mask: two lobes round the eyes + a rounded lower face;
    // the crown, sides and back of the head stay black
    const lobe = (sx) => 1 - ((x0 - sx * 0.27) / 0.3) ** 2 - ((y0 - 0.06) / 0.36) ** 2;
    const low = 1 - (x0 / 0.6) ** 2 - ((y0 + 0.3) / 0.5) ** 2;
    const d = Math.max(lobe(-1), lobe(1), low);
    const m = smoothstep(-0.14, 0.14, d) * smoothstep(0.32, 0.5, z0);
    c.copy(black).lerp(white, m);
  });
  geo.computeVertexNormals();
  head.add(mesh(geo, fabric('#ffffff', { vertexColors: true, sheenColor: new THREE.Color('#9a9aa6') }), { p: at(0, 0, 0), s: R }));
  head.userData.ownGeometry = geo;

  // a point on the head surface from unit-sphere face coords (u, v)
  const onHead = (u, v, out = 0) => {
    const x = u * R[0] * pearWidth(v);
    const y = v * R[1];
    return at(x, y, pearZ(R, x, y) + out);
  };

  // Tuft: three soft feathers on the crown, leaning back
  [[-0.06, 0.13, -0.5], [0.0, 0.17, -0.15], [0.07, 0.12, 0.35]].forEach(([x, h, rz]) => {
    head.add(mesh(kit.spike(), fabric(spec.fur), { p: at(x, R[1] * 0.93, 0.02), s: [0.07, h, 0.06], r: [-0.35, 0, rz] }));
  });

  // Eyes: big, glossy black with two catch-lights; ^ when closed
  const eyeU = 0.3;
  const eyeV = 0.08;
  for (const sx of [-1, 1]) {
    const eye = new THREE.Group();
    eye.position.set(...onHead(sx * eyeU, eyeV, -0.025));
    eye.rotation.y = sx * 0.32;
    const open = new THREE.Group();
    open.add(mesh(kit.sphere(32), glossy('#0d0a09'), { s: [0.1, 0.12, 0.055] }));
    open.add(mesh(kit.sphere(16), flat('#ffffff'), { p: [0.034, 0.048, 0.046], s: [0.034, 0.036, 0.02] }));
    open.add(mesh(kit.sphere(12), flat('#ffffff'), { p: [-0.03, -0.042, 0.048], s: [0.015, 0.015, 0.01] }));
    eye.add(open);
    const closed = mesh(torus(Math.PI, 0.22), fabric('#16110e'), { p: [0, 0, 0.04], s: [0.08, 0.065, 0.06] });
    closed.visible = false;
    eye.add(closed);
    eye.userData.open = open;
    eye.userData.closed = closed;
    face.add(eye);
    eyes.push(eye);
    // pink blush under each eye
    face.add(mesh(kit.sphere(20), new THREE.MeshStandardMaterial({ color: BLUSH, transparent: true, opacity: 0.55, roughness: 1 }), { p: onHead(sx * 0.5, -0.2, -0.018), s: [0.085, 0.05, 0.03], r: [0, sx * 0.5, 0] }));
  }

  // Beak: a short upper beak and a hinged lower beak that opens to smile,
  // with a little mouth behind it
  const beakMat = plastic(spec.beak);
  const beakBase = onHead(0, -0.12, -0.01);
  const upper = mesh(cone(24), beakMat, { p: [beakBase[0], beakBase[1] + 0.014, beakBase[2] + 0.06], s: [0.11, 0.16, 0.07], r: [Math.PI / 2 + 0.32, 0, 0] });
  face.add(upper);
  const hinge = new THREE.Group();
  hinge.position.set(beakBase[0], beakBase[1] - 0.025, beakBase[2] + 0.005);
  hinge.add(mesh(cone(20), beakMat, { p: [0, -0.006, 0.05], s: [0.078, 0.11, 0.045], r: [Math.PI / 2 + 0.55, 0, 0] }));
  face.add(hinge);
  const inside = mesh(kit.sphere(16), fabric('#b8283f'), { p: [beakBase[0], beakBase[1] - 0.022, beakBase[2] + 0.025], s: [0.062, 0.035, 0.024] });
  face.add(inside);

  // Tears (cry) and brows (only shown for surprised / angry / sad)
  const tears = [-1, 1].map((sx) => {
    const t = mesh(kit.sphere(12), glossy('#7fd3ff', { transparent: true, opacity: 0.85 }), { p: onHead(sx * (eyeU + 0.04), eyeV - 0.26, 0.01), s: [0.024, 0.036, 0.02] });
    t.visible = false;
    face.add(t);
    return t;
  });
  const brows = [-1, 1].map((sx) => {
    const b = mesh(capsule(0.022, 0.09), fabric('#121317'), { p: onHead(sx * eyeU, eyeV + 0.27, 0.004), r: [0, 0, Math.PI / 2] });
    b.userData.base = b.position.clone();
    b.userData.sx = sx;
    b.visible = false;
    face.add(b);
    return b;
  });

  // Headphones: an orange band over the crown with a black padded top,
  // and rounded black cups with an orange rim and the "A" logo outside
  const halfW = R[0] * pearWidth(0) + 0.045;
  const band = (from, to, radius, mat, lift = 0) => {
    const pts = [];
    for (let i = 0; i <= 24; i++) {
      const th = from + ((to - from) * i) / 24;
      pts.push(new THREE.Vector3(Math.cos(th) * (halfW + lift), 0.5 + Math.sin(th) * (R[1] + 0.05 + lift), -0.05));
    }
    head.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, radius, 12, false), mat));
  };
  band(0.05, Math.PI - 0.05, 0.03, plastic(ORANGE));
  band(0.55, Math.PI - 0.55, 0.042, fabric('#1a1a1e'), 0.022);
  const cupGeo = new THREE.LatheGeometry(
    [[0, -0.08], [0.11, -0.08], [0.145, -0.068], [0.16, -0.035], [0.162, 0.03], [0.148, 0.064], [0.12, 0.08], [0, 0.08]].map(([r, y]) => new THREE.Vector2(r, y)),
    40
  );
  for (const sx of [-1, 1]) {
    const cup = new THREE.Group();
    cup.position.set(sx * (halfW + 0.03), 0.5 - 0.03, -0.04);
    cup.add(mesh(cupGeo, plastic('#18181b'), { r: [0, 0, Math.PI / 2] }));
    cup.add(mesh(torus(Math.PI * 2, 0.14), plastic(ORANGE), { p: [sx * 0.078, 0, 0], s: [0.135, 0.135, 0.135], r: [0, Math.PI / 2, 0] }));
    const logo = new THREE.Mesh(kit.logoGeo, kit.logoMat);
    logo.position.set(sx * 0.083, 0, 0);
    logo.rotation.y = (sx * Math.PI) / 2;
    logo.scale.set(0.16, 0.16, 1);
    cup.add(logo);
    head.add(cup);
  }

  // Mouth handles for the rig: the beak replaces the drawn mouths.
  const none = () => {
    const o = new THREE.Object3D();
    face.add(o);
    return o;
  };
  const mouths = { group: face, smile: none(), open: none(), o: none(), frown: none(), beak: { hinge, inside } };
  return { eyes, face, mouths, brows, ears: [], tears, R };
}

// Penguin body: shaped hoodie (with orange hem piping, drawstrings, chest
// logo, pocket, hood and backpack) over a white-fronted belly.
function buildPenguinBody(spec, kit) {
  const { fabric, plastic, capsule, torus, roundedBox } = kit;
  const g = new THREE.Group();
  const hoodie = fabric(HOODIE, { sheenColor: new THREE.Color('#3a3a44') });
  const DEPTH = 0.86; // hoodie front-to-back squash

  // Hoodie silhouette (radius by height), lathed then squashed front-to-back
  const prof = [[0, 0.4], [0.44, 0.4], [0.5, 0.44], [0.525, 0.52], [0.525, 0.64], [0.505, 0.76], [0.455, 0.88], [0.37, 0.98], [0.27, 1.05], [0.0, 1.08]];
  const radiusAt = (y) => {
    for (let i = 1; i < prof.length; i++) {
      const [r0, y0] = prof[i - 1];
      const [r1, y1] = prof[i];
      if (y <= y1) return r0 + ((r1 - r0) * (y - y0)) / (y1 - y0);
    }
    return 0;
  };
  const hoodieGeo = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 64);
  g.add(mesh(hoodieGeo, hoodie, { s: [1, 1, DEPTH] }));
  const front = (y) => radiusAt(y) * DEPTH;

  // Belly: black egg with a white front, peeking out under the hem
  const belly = new THREE.SphereGeometry(1, 64, 48);
  const black = new THREE.Color(spec.fur);
  const white = new THREE.Color(spec.face);
  paintVertices(belly, (x, y, z, c) => c.copy(black).lerp(white, smoothstep(-0.05, 0.35, z) * smoothstep(0.95, 0.6, Math.abs(x))));
  g.add(mesh(belly, fabric('#ffffff', { vertexColors: true, sheenColor: new THREE.Color('#9a9aa6') }), { p: [0, 0.37, 0.01], s: [0.45, 0.32, 0.41] }));

  // Orange piping round the hem
  g.add(mesh(torus(Math.PI * 2, 0.045), plastic(ORANGE), { p: [0, 0.415, 0], s: [radiusAt(0.42) + 0.005, (radiusAt(0.42) + 0.005) * DEPTH, 0.5], r: [Math.PI / 2, 0, 0] }));

  // Chest logo, kangaroo pocket, drawstrings
  const logo = new THREE.Mesh(kit.logoGeo, kit.logoMat);
  logo.position.set(0, 0.72, front(0.72) + 0.006);
  logo.rotation.x = -0.12;
  logo.scale.set(0.27, 0.27, 1);
  g.add(logo);
  g.add(mesh(roundedBox(0.32, 0.14, 0.035, 0.03), fabric('#111114'), { p: [0, 0.53, front(0.53) - 0.004], r: [0.04, 0, 0] }));
  g.add(mesh(capsule(0.006, 0.28), plastic(ORANGE), { p: [0, 0.6, front(0.6) + 0.012], r: [0, 0, Math.PI / 2] }));
  for (const sx of [-1, 1]) g.add(mesh(capsule(0.012, 0.13), plastic(ORANGE), { p: [sx * 0.075, 0.9, front(0.9) + 0.01], r: [-0.55, 0, 0] }));

  // Hood resting behind the neck
  g.add(mesh(kit.sphere(32), hoodie, { p: [0, 1.06, -0.3], s: [0.34, 0.24, 0.2], r: [0.5, 0, 0] }));

  // Backpack with straps over the shoulders and the logo on its flap
  const pack = new THREE.Group();
  pack.position.set(0, 0.72, -front(0.72) - 0.1);
  pack.add(mesh(roundedBox(0.46, 0.5, 0.2, 0.09), fabric('#101013'), {}));
  pack.add(mesh(roundedBox(0.34, 0.2, 0.07, 0.045), fabric('#18181b'), { p: [0, -0.1, -0.11] }));
  pack.add(mesh(torus(Math.PI * 2, 0.06), plastic(ORANGE), { p: [0, -0.1, -0.148], s: [0.15, 0.08, 0.3] }));
  const packLogo = new THREE.Mesh(kit.logoGeo, kit.logoMat);
  packLogo.position.set(0, 0.08, -0.106);
  packLogo.rotation.y = Math.PI;
  packLogo.scale.set(0.22, 0.22, 1);
  pack.add(packLogo);
  g.add(pack);
  const strapMat = fabric('#141417');
  for (const sx of [-1, 1]) {
    const x = sx * 0.23;
    const pts = [[x, 0.8, -front(0.8) - 0.02], [x, 0.98, -0.3], [x * 1.05, 1.03, 0], [x, 0.94, front(0.94) * 0.95], [x * 0.95, 0.78, front(0.78) + 0.01]].map((p) => new THREE.Vector3(...p));
    g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 32, 0.03, 8, false), strapMat));
  }

  return { group: g, radiusAt, DEPTH };
}

// A flat penguin flipper (hangs down from the shoulder, tip at y ≈ -0.44).
function penguinFlipperGeometry() {
  const s = new THREE.Shape();
  s.moveTo(-0.075, 0);
  s.quadraticCurveTo(-0.12, -0.2, -0.065, -0.38);
  s.quadraticCurveTo(-0.02, -0.47, 0.035, -0.4);
  s.quadraticCurveTo(0.125, -0.2, 0.085, 0);
  s.quadraticCurveTo(0, 0.06, -0.075, 0);
  return plushExtrude(s, 0.035, 0.028);
}

// A webbed three-toe foot, flat on the ground, toes pointing +z.
function penguinFootGeometry() {
  const s = new THREE.Shape();
  s.moveTo(0, -0.08);
  s.quadraticCurveTo(0.115, -0.08, 0.115, 0.03);
  s.quadraticCurveTo(0.135, 0.12, 0.115, 0.165);
  s.quadraticCurveTo(0.09, 0.21, 0.065, 0.165);
  s.quadraticCurveTo(0.047, 0.135, 0.03, 0.175);
  s.quadraticCurveTo(0, 0.24, -0.03, 0.175);
  s.quadraticCurveTo(-0.047, 0.135, -0.065, 0.165);
  s.quadraticCurveTo(-0.09, 0.21, -0.115, 0.165);
  s.quadraticCurveTo(-0.135, 0.12, -0.115, 0.03);
  s.quadraticCurveTo(-0.115, -0.08, 0, -0.08);
  const g = plushExtrude(s, 0.03, 0.025);
  g.rotateX(Math.PI / 2); // lay flat, toes toward +z
  g.computeBoundingBox();
  g.translate(0, -g.boundingBox.min.y, 0); // sole at y = 0
  return g;
}

// A lathed body part from a (radius, height) profile, squashed front to
// back. front(y) gives the surface depth at height y, for placing details.
function lathePart(profile, depth = 0.88, segments = 64) {
  const geo = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments);
  geo.computeVertexNormals();
  const radiusAt = (y) => {
    for (let i = 1; i < profile.length; i++) {
      const [r0, y0] = profile[i - 1];
      const [r1, y1] = profile[i];
      if (y <= y1) return r0 + ((r1 - r0) * (y - y0)) / Math.max(1e-6, y1 - y0);
    }
    return 0;
  };
  return { geo, depth, radiusAt, front: (y) => radiusAt(y) * depth };
}

// Full-length hoodie silhouette: rounded hem, straight sides, shoulders, neck.
const HOODIE_FULL = [[0, 0.17], [0.3, 0.18], [0.42, 0.24], [0.49, 0.34], [0.52, 0.48], [0.52, 0.62], [0.5, 0.76], [0.45, 0.88], [0.37, 0.98], [0.27, 1.05], [0, 1.08]];
// Cropped hoodie (ends at the belly) with a slightly flared hem, and the
// plump lower body it sits on.
const HOODIE_CROP = [[0, 0.5], [0.5, 0.5], [0.555, 0.53], [0.56, 0.6], [0.53, 0.74], [0.47, 0.87], [0.38, 0.97], [0.27, 1.05], [0, 1.08]];
const LOWER_BODY = [[0, 0.09], [0.26, 0.1], [0.41, 0.15], [0.5, 0.26], [0.535, 0.4], [0.53, 0.55], [0.47, 0.66], [0, 0.7]];

// Duck bill: a sculpted rounded shape (not a slab) — attached to the face
// at z = 0, widening toward a rounded spatula tip at z = l, convex on top
// and curving slightly down at the end.
function duckBillGeometry(w, l, h) {
  const g = new THREE.SphereGeometry(1, 48, 32);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const f = (z + 1) / 2; // 0 at the face, 1 at the tip
    const widen = 0.78 + 0.38 * Math.sin(f * Math.PI * 0.62);
    pos.setXYZ(i, x * w * widen, y * h * (1 - 0.25 * f) - f * f * h * 0.6, f * l);
  }
  g.computeVertexNormals();
  return g;
}

// A plump wing with three rounded feather tips (hangs down, tips at -y).
function duckWingGeometry() {
  const s = new THREE.Shape();
  s.moveTo(-0.085, 0);
  s.quadraticCurveTo(-0.13, -0.14, -0.105, -0.25);
  s.quadraticCurveTo(-0.1, -0.33, -0.058, -0.31);
  s.quadraticCurveTo(-0.035, -0.365, 0.0, -0.33);
  s.quadraticCurveTo(0.035, -0.37, 0.062, -0.31);
  s.quadraticCurveTo(0.105, -0.3, 0.105, -0.235);
  s.quadraticCurveTo(0.125, -0.12, 0.09, 0);
  s.quadraticCurveTo(0, 0.05, -0.085, 0);
  return plushExtrude(s, 0.05, 0.034);
}

// Duck head: one seamless pear head (no patches), a tuft of feathers, big
// glossy eyes, blush, and a flat bill whose lower half opens on a tongue.
function buildDuckHead(spec, kit, head) {
  const { fabric, glossy, plastic, flat, torus, capsule } = kit;
  const R = spec.head;
  const C = [0, 0.5, 0];
  const at = (x, y, z) => [C[0] + x, C[1] + y, C[2] + z];
  const face = new THREE.Group();
  head.add(face);
  const eyes = [];
  const yellow = fabric(spec.fur, { sheenColor: new THREE.Color('#fff2b0') });

  head.add(mesh(kit.pear(), yellow, { p: at(0, 0, 0), s: R }));
  const onHead = (u, v, out = 0) => {
    const x = u * R[0] * pearWidth(v);
    const y = v * R[1];
    return at(x, y, pearZ(R, x, y) + out);
  };

  // Tuft: a little cluster of rounded feathers on the crown
  [[-0.09, 0.2, -0.6, 0.04], [-0.03, 0.27, -0.22, 0.0], [0.035, 0.28, 0.18, -0.02], [0.095, 0.2, 0.62, 0.03], [0.0, 0.18, 0.0, -0.1]].forEach(([x, h, rz, z]) => {
    head.add(mesh(kit.spike(), yellow, { p: at(x * 1.2, R[1] * 0.95, z), s: [0.17, h, 0.15], r: [-0.12, 0, rz] }));
  });

  // Eyes
  const eyeU = 0.33;
  const eyeV = 0.14;
  for (const sx of [-1, 1]) {
    const eye = new THREE.Group();
    eye.position.set(...onHead(sx * eyeU, eyeV, -0.025));
    eye.rotation.y = sx * 0.36;
    const open = new THREE.Group();
    open.add(mesh(kit.sphere(32), glossy('#0d0a09'), { s: [0.088, 0.1, 0.05] }));
    open.add(mesh(kit.sphere(16), flat('#ffffff'), { p: [0.03, 0.04, 0.042], s: [0.03, 0.032, 0.018] }));
    open.add(mesh(kit.sphere(12), flat('#ffffff'), { p: [-0.026, -0.036, 0.044], s: [0.013, 0.013, 0.01] }));
    eye.add(open);
    const closed = mesh(torus(Math.PI, 0.22), fabric('#16110e'), { p: [0, 0, 0.035], s: [0.075, 0.06, 0.06] });
    closed.visible = false;
    eye.add(closed);
    eye.userData.open = open;
    eye.userData.closed = closed;
    face.add(eye);
    eyes.push(eye);
    face.add(mesh(kit.sphere(20), new THREE.MeshStandardMaterial({ color: '#ff8a7a', transparent: true, opacity: 0.6, roughness: 1 }), { p: onHead(sx * 0.6, -0.08, -0.02), s: [0.085, 0.055, 0.03], r: [0, sx * 0.6, 0] }));
  }

  // Bill: upper half fixed, lower half on a hinge, tongue inside
  const billMat = kit.vinyl(spec.bill);
  const base = onHead(0, -0.12, -0.035);
  const upper = mesh(duckBillGeometry(0.19, 0.3, 0.075), billMat, { p: [base[0], base[1] + 0.03, base[2] - 0.02], r: [0.06, 0, 0] });
  face.add(upper);
  const hinge = new THREE.Group();
  hinge.position.set(base[0], base[1] - 0.03, base[2] + 0.005);
  hinge.add(mesh(duckBillGeometry(0.16, 0.24, 0.05), billMat, { p: [0, -0.015, -0.02], r: [0.12, 0, 0] }));
  face.add(hinge);
  const inside = new THREE.Group();
  inside.position.set(base[0], base[1] - 0.025, base[2] + 0.07);
  inside.add(mesh(kit.sphere(20), fabric('#8e1f2c'), { s: [0.1, 1, 0.09] }));
  inside.add(mesh(kit.sphere(16), fabric('#ff7f93'), { p: [0, -0.15, 0.03], s: [0.07, 0.6, 0.06] }));
  face.add(inside);

  const tears = [-1, 1].map((sx) => {
    const t = mesh(kit.sphere(12), glossy('#7fd3ff', { transparent: true, opacity: 0.85 }), { p: onHead(sx * (eyeU + 0.05), eyeV - 0.22, 0.01), s: [0.024, 0.036, 0.02] });
    t.visible = false;
    face.add(t);
    return t;
  });
  const brows = [-1, 1].map((sx) => {
    const b = mesh(capsule(0.02, 0.08), fabric('#b07400'), { p: onHead(sx * eyeU, eyeV + 0.24, 0.004), r: [0, 0, Math.PI / 2] });
    b.userData.base = b.position.clone();
    b.userData.sx = sx;
    b.visible = false;
    face.add(b);
    return b;
  });

  const none = () => {
    const o = new THREE.Object3D();
    face.add(o);
    return o;
  };
  const mouths = { group: face, smile: none(), open: none(), o: none(), frown: none(), beak: { hinge, inside } };
  return { eyes, face, mouths, brows, ears: [], tears, R };
}

// "Aakaar" in glowing orange, for the robot's visor (made once, shared).
let robotNameTex = null;
function robotNameTexture() {
  if (robotNameTex) return robotNameTex;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 216;
  const g = c.getContext('2d');
  g.font = '800 104px "Geist", "Inter", system-ui, -apple-system, "Segoe UI", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.shadowColor = 'rgba(255, 140, 40, 0.95)';
  g.shadowBlur = 26;
  g.fillStyle = '#ffb04a';
  g.fillText('Aakaar', 256, 112);
  g.shadowBlur = 0;
  g.fillStyle = '#ffd9a0';
  g.fillText('Aakaar', 256, 112);
  // faint scan lines, like the eyes' screen
  g.globalCompositeOperation = 'destination-out';
  g.fillStyle = 'rgba(0,0,0,0.22)';
  for (let y = 0; y < c.height; y += 6) g.fillRect(0, y, c.width, 2);
  robotNameTex = new THREE.CanvasTexture(c);
  robotNameTex.colorSpace = THREE.SRGBColorSpace;
  robotNameTex.userData.shared = true;
  return robotNameTex;
}

function buildHead(spec, kit, head) {
  if (spec.penguin) return buildPenguinHead(spec, kit, head);
  if (spec.duck) return buildDuckHead(spec, kit, head);
  const { fabric, glossy, plastic, glow, flat, sphere, cone, torus, capsule, cylinder, roundedBox } = kit;
  const C = [0, 0.5, 0];
  const at = (x, y, z) => [C[0] + x, C[1] + y, C[2] + z];
  const face = new THREE.Group();
  head.add(face);
  const eyes = [];

  // ── Robot (AakaarIO robot sheet): a boxy white helmet — a rounded box,
  // not a ball — with an orange panel set into the top, a flat dark visor
  // screen with a light rim and glowing orange eyes, chunky orange ear cups
  // with the logo, and a vent on the back ──
  if (spec.robot) {
    const R = spec.head; // half-extents of the helmet
    const W = R[0] * 2;
    const H = R[1] * 2;
    const D = R[2] * 2;
    head.add(mesh(roundedBox(W, H, D, 0.36), plastic(spec.fur), { p: at(0, 0, 0) }));
    // orange panel inset on the flat top (kept inside the rounded edges)
    // orange cap panel on top, raised a little so it reads from the front
    head.add(mesh(roundedBox(W - 0.34, 0.12, D - 0.34, 0.06), plastic(ORANGE), { p: at(0, R[1] - 0.03, -0.03) }));
    head.add(mesh(roundedBox(W - 0.6, 0.035, 0.06, 0.017), plastic('#d9d6cf'), { p: at(0, R[1] + 0.03, D / 2 - 0.26) }));
    // orange brow stripe across the forehead, above the visor (the bit of
    // the orange cap you see from the front)
    {
      const r = 0.36;
      const y = R[1] - 0.12;
      const zr = R[2] - r + Math.sqrt(Math.max(0, r * r - (y - (R[1] - r)) ** 2)); // helmet front at that height
      head.add(mesh(capsule(0.04, W - 0.72), plastic(ORANGE), { p: at(0, y, zr - 0.012), s: [1, 1, 0.55], r: [0, 0, Math.PI / 2] }));
    }
    // vent panel on the back
    head.add(mesh(roundedBox(0.4, 0.22, 0.05, 0.04), plastic('#141416'), { p: at(0, -0.02, -R[2] + 0.005) }));
    for (let i = 0; i < 3; i++) head.add(mesh(roundedBox(0.3, 0.02, 0.02, 0.008), plastic('#2a2a2e'), { p: at(0, -0.08 + i * 0.06, -R[2] - 0.02) }));
    // visor: light rim, then the dark glossy screen
    const front = R[2];
    face.add(mesh(roundedBox(W - 0.12, H - 0.32, 0.06, 0.2), plastic('#d6d3cc'), { p: at(0, -0.04, front - 0.01) }));
    face.add(mesh(roundedBox(W - 0.2, H - 0.4, 0.06, 0.17), glossy('#050608', { roughness: 0.05 }), { p: at(0, -0.04, front + 0.008) }));
    const screenZ = front + 0.042;
    // the visor can also show the name, glowing like the eyes
    const nameScreen = mesh(new THREE.PlaneGeometry(W - 0.32, (W - 0.32) * 0.42), new THREE.MeshBasicMaterial({ map: robotNameTexture(), transparent: true, opacity: 0, depthWrite: false, toneMapped: false }), { p: at(0, -0.04, screenZ - 0.004) });
    nameScreen.visible = false;
    face.add(nameScreen);
    for (const sx of [-1, 1]) {
      const eye = new THREE.Group();
      eye.position.set(...at(sx * 0.2, -0.04, screenZ));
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
      // ear cup: orange shell, dark face, orange ring, logo
      const cup = new THREE.Group();
      cup.position.set(...at(sx * (R[0] + 0.03), -0.02, 0));
      cup.rotation.y = (sx * Math.PI) / 2;
      cup.add(mesh(cylinder(), plastic(ORANGE), { s: [0.22, 0.13, 0.22], r: [Math.PI / 2, 0, 0] }));
      cup.add(mesh(cylinder(), plastic('#141416'), { p: [0, 0, 0.066], s: [0.16, 0.012, 0.16], r: [Math.PI / 2, 0, 0] }));
      cup.add(mesh(torus(Math.PI * 2, 0.12), plastic(ORANGE), { p: [0, 0, 0.074], s: [0.13, 0.13, 0.1] }));
      const logo = new THREE.Mesh(kit.logoGeo, kit.logoMat);
      logo.position.set(0, 0, 0.078);
      logo.scale.set(0.15, 0.15, 1);
      cup.add(logo);
      head.add(cup);
      // small orange arc over each ear, like a headset band stub
      head.add(mesh(torus(Math.PI * 0.55, 0.22), plastic(ORANGE), { p: at(sx * (R[0] + 0.035), 0.06, 0), s: [0.24, 0.24, 0.12], r: [0, sx * Math.PI / 2, Math.PI * 0.22] }));
    }
    return { eyes, face, mouths: null, brows: [], ears: [], tears: [], R, nameScreen };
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

// ─── Screens: glowing canvas textures (shared by every mascot) ─────
// The laptop shows a code editor that scrolls as its owner types; the
// phone a feed of cards that scrolls under the thumb.
const screenCache = {};
function screenTexture(kind) {
  if (screenCache[kind]) return screenCache[kind];
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const g = c.getContext('2d');
  if (kind === 'code') {
    g.fillStyle = '#12141b';
    g.fillRect(0, 0, 256, 512);
    const cols = ['#ff8a2a', '#7fb8ff', '#c8a2ff', '#9be29b', '#e6e6ea', '#5d6475'];
    let y = 10;
    let seed = 7;
    const r = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
    while (y < 504) {
      let x = 12 + Math.floor(r() * 4) * 14;
      const parts = 1 + Math.floor(r() * 4);
      for (let i = 0; i < parts && x < 240; i++) {
        const w = 14 + r() * 60;
        g.fillStyle = cols[Math.floor(r() * cols.length)];
        g.fillRect(x, y, Math.min(w, 244 - x), 7);
        x += w + 8;
      }
      y += 16;
    }
  } else {
    g.fillStyle = '#f4f2ee';
    g.fillRect(0, 0, 256, 512);
    for (let y = 8; y < 512; y += 96) {
      g.fillStyle = '#ffffff';
      g.fillRect(10, y, 236, 86);
      g.fillStyle = y % 192 < 96 ? '#ff8a2a' : '#7fb8ff';
      g.fillRect(18, y + 8, 70, 70);
      g.fillStyle = '#2b2c31';
      g.fillRect(98, y + 14, 130, 10);
      g.fillStyle = '#9a9aa2';
      g.fillRect(98, y + 34, 110, 8);
      g.fillRect(98, y + 50, 80, 8);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 0.5); // shows half the page; offset.y scrolls it
  screenCache[kind] = tex;
  return tex;
}

// each device scrolls on its own: a copy sharing the same canvas
function ownCopy(tex) {
  const t = tex.clone();
  t.needsUpdate = true;
  return t;
}

// ─── Props (laptop, tablet) ─────────────────────────────────────────
function buildProps(kit) {
  const { plastic, roundedBox } = kit;
  // Laptop on the lap: the hinge is at the far edge, so the screen faces
  // its owner (and lights the face) while we see the logo on the lid.
  const laptop = new THREE.Group();
  laptop.add(mesh(roundedBox(0.62, 0.04, 0.42, 0.02), plastic('#2b2c31'), {}));
  laptop.add(mesh(roundedBox(0.54, 0.008, 0.2, 0.004), plastic('#17181c'), { p: [0, 0.022, -0.04] })); // keys
  const lid = new THREE.Group();
  lid.position.set(0, 0.02, 0.2);
  lid.add(mesh(roundedBox(0.62, 0.42, 0.03, 0.02), plastic('#2b2c31'), { p: [0, 0.21, 0] }));
  const logo = new THREE.Mesh(kit.logoGeo, kit.logoMat);
  logo.position.set(0, 0.21, 0.018);
  logo.scale.set(0.16, 0.16, 1);
  lid.add(logo);
  const lapScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.54, 0.36), new THREE.MeshBasicMaterial({ map: ownCopy(screenTexture('code')), transparent: true }));
  lapScreen.position.set(0, 0.215, -0.017);
  lapScreen.rotation.y = Math.PI;
  lid.add(lapScreen);
  lid.rotation.x = 0.3; // open, leaning back a little
  laptop.add(lid);
  laptop.userData = { lid, screen: lapScreen };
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
  const phoneScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.135, 0.27), new THREE.MeshBasicMaterial({ map: ownCopy(screenTexture('feed')), transparent: true }));
  phoneScreen.position.z = 0.0135;
  phone.add(phoneScreen);
  phone.userData = { screen: phoneScreen };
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

  // game controller: dark body, two grips, orange buttons, the logo
  const gamepad = new THREE.Group();
  gamepad.add(mesh(roundedBox(0.4, 0.07, 0.17, 0.035), plastic('#1c1c1f'), {}));
  for (const sx of [-1, 1]) gamepad.add(mesh(kit.capsule(0.055, 0.1), plastic('#1c1c1f'), { p: [sx * 0.15, -0.01, -0.07], r: [Math.PI / 2 - 0.3, 0, sx * 0.35] }));
  gamepad.add(mesh(cylinder(), plastic('#3a3a40'), { p: [-0.1, 0.045, 0.01], s: [0.035, 0.03, 0.035] }));
  for (const [x, z] of [[0.09, 0.03], [0.13, 0], [0.09, -0.03], [0.05, 0]]) gamepad.add(mesh(cylinder(), plastic(ORANGE), { p: [x, 0.045, z], s: [0.018, 0.02, 0.018] }));
  const padLogo = new THREE.Mesh(kit.logoGeo, kit.logoMat);
  padLogo.position.set(0, 0.037, 0.04);
  padLogo.rotation.x = -Math.PI / 2;
  padLogo.scale.set(0.06, 0.06, 1);
  gamepad.add(padLogo);
  gamepad.visible = false;

  return { laptop, tablet, coffee, book, bowl, skate, phone, carrot, gamepad, pomL: pompom(), pomR: pompom() };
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
    this.root.rotation.order = 'XZY'; // yaw locally, then tilt to the ground's slope
    this.groundFn = null; // (x, z) → { y, tx, tz }: the surface under the feet (set by the stage)
    this.groundY = 0;
    this.elev = 0; // height above the floor when up on furniture (set by the stage)
    this.legSit = 1.45; // how far the legs come up when sitting (lower = dangling)
    this.kick = 0; // legs swinging while seated, 0..1
    this.kickL = 0; // a kick (ball games), 0..1 per leg, driven by the stage
    this.kickR = 0;
    this.breathRate = 1; // slower and deeper when asleep
    this.breathDepth = 1;
    this.breathPhase = Math.random() * 10;
    this.lidAmt = 0;
    this.screenScroll = 0; // how far the screen content has scrolled
    this.bob = new THREE.Group(); // hops, breathing, sitting height
    this.root.add(this.bob);
    this.body = new THREE.Group(); // lean
    this.bob.add(this.body);

    const { fabric, plastic, sphere, capsule, cone, torus, cylinder } = kit;
    const hoodie = fabric(HOODIE, { sheenColor: new THREE.Color('#3a3a44') });
    const robot = !!spec.robot;

    // Legs: shorts + fur (or robot limbs) + feet or sneakers
    const penguinFoot = spec.penguin || spec.duck ? penguinFootGeometry() : null;
    this.legs = [-1, 1].map((sx) => {
      const leg = new THREE.Group();
      leg.position.set(sx * 0.17, 0.3, 0);
      if (spec.duck) {
        // short orange legs and webbed feet under the plump body
        leg.position.x = sx * 0.19;
        leg.add(mesh(capsule(0.05, 0.12), kit.vinyl(spec.feet), { p: [0, -0.16, 0.01] }));
        leg.add(mesh(penguinFoot, kit.vinyl(spec.feet), { p: [sx * 0.015, -0.3, 0.07], s: [1.05, 1.1, 1.05], r: [0, sx * 0.25, 0] }));
        this.body.add(leg);
        return leg;
      }
      if (spec.penguin) {
        // short black stub hidden under the belly, wide webbed orange foot
        leg.add(mesh(capsule(0.09, 0.08), fabric(spec.fur), { p: [0, -0.14, 0] }));
        leg.add(mesh(penguinFoot, kit.vinyl(spec.feet), { p: [sx * 0.02, -0.3, 0.06], s: [1.15, 1, 1.15], r: [0, sx * 0.22, 0] }));
        this.body.add(leg);
        return leg;
      }
      if (spec.shorts) leg.add(mesh(capsule(0.14, 0.06), hoodie, { p: [0, -0.03, 0] }));
      leg.add(mesh(capsule(spec.pants || spec.crop ? 0.14 : 0.11, 0.14), robot ? plastic(spec.fur) : spec.pants ? hoodie : spec.vinyl ? kit.vinyl(spec.feet) : fabric(spec.shorts ? spec.face : spec.feet), { p: [0, -0.13, 0] }));
      if (robot) {
        leg.add(mesh(torus(Math.PI * 2, 0.3), plastic('#1a1a1d'), { p: [0, -0.02, 0], s: [0.115, 0.115, 0.115], r: [Math.PI / 2, 0, 0] }));
        leg.add(mesh(torus(Math.PI * 2, 0.3), plastic(ORANGE), { p: [0, -0.13, 0], s: [0.118, 0.118, 0.118], r: [Math.PI / 2, 0, 0] }));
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
        shoe.add(mesh(kit.roundedBox(0.27, 0.15, 0.37, 0.07), plastic(spec.fur), {}));
        shoe.add(mesh(kit.roundedBox(0.285, 0.06, 0.385, 0.025), plastic(ORANGE), { p: [0, -0.075, 0] }));
        shoe.add(mesh(kit.roundedBox(0.2, 0.025, 0.08, 0.012), plastic('#8d8c8a'), { p: [0, 0.055, 0.15] }));
        shoe.add(mesh(torus(Math.PI * 2, 0.22), plastic('#8d8c8a'), { p: [0, 0.085, -0.02], s: [0.12, 0.12, 0.1], r: [Math.PI / 2, 0, 0] }));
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
    if (spec.penguin) {
      this.torso.add(buildPenguinBody(spec, kit).group);
    } else {
    const cropped = spec.crop || spec.duck;
    const H = lathePart(cropped ? HOODIE_CROP : HOODIE_FULL, 0.88);
    if (cropped) {
      // plump lower body, belly colour painted on the front (one surface)
      const L = lathePart(LOWER_BODY, 0.92);
      const back = new THREE.Color(spec.fur);
      const belly = new THREE.Color(spec.face);
      paintVertices(L.geo, (x, y, z, col) => col.copy(back).lerp(belly, smoothstep(0.0, 0.3, z) * smoothstep(0.5, 0.25, Math.abs(x))));
      const mat = spec.vinyl ? kit.vinyl('#ffffff') : fabric('#ffffff', { sheenColor: new THREE.Color(spec.fur).lerp(new THREE.Color('#ffffff'), 0.5) });
      mat.vertexColors = true;
      this.torso.add(mesh(L.geo, mat, { s: [1, 1, L.depth] }));
      // ribbed hem band
      const hr = H.radiusAt(0.52);
      this.torso.add(mesh(torus(Math.PI * 2, 0.09), hoodie, { p: [0, 0.515, 0], s: [hr, hr * H.depth, 0.32], r: [Math.PI / 2, 0, 0] }));
    }
    this.torso.add(mesh(H.geo, hoodie, { s: [1, 1, H.depth] }));
    this.torso.add(mesh(sphere(32), hoodie, { p: [0, 1.06, -0.3], s: [0.36, 0.26, 0.2], r: [0.5, 0, 0] })); // hood
    const strings = spec.cuffs || spec.strings === 'orange' ? plastic(ORANGE) : fabric('#e8e6e1');
    for (const sx of [-1, 1]) {
      const sy = 0.88;
      this.torso.add(mesh(capsule(0.012, 0.14), strings, { p: [sx * 0.075, sy, H.front(sy) + 0.012], r: [-0.4, 0, 0] }));
      if (spec.duck) this.torso.add(mesh(sphere(14), strings, { p: [sx * 0.075, sy - 0.1, H.front(sy - 0.1) + 0.03], s: [0.028, 0.028, 0.028] }));
    }
    const logoY = cropped ? 0.74 : 0.68;
    const logo = new THREE.Mesh(kit.logoGeo, kit.logoMat);
    logo.position.set(0, logoY, H.front(logoY) + 0.006);
    logo.rotation.x = -0.1;
    logo.scale.set(cropped ? 0.26 : 0.28, cropped ? 0.26 : 0.28, 1);
    this.torso.add(logo);
    if (!cropped) this.torso.add(mesh(kit.roundedBox(0.3, 0.14, 0.03, 0.03), fabric('#111114'), { p: [0, 0.42, H.front(0.42) - 0.006], r: [0.12, 0, 0] }));
    if (spec.duck) {
      // little upturned tail feathers at the back
      [[-0.05, 0.15], [0.0, 0.19], [0.05, 0.15]].forEach(([x, h]) => this.torso.add(mesh(kit.spike(), fabric(spec.fur), { p: [x, 0.3, -0.42], s: [0.09, h, 0.08], r: [-1.05, 0, x * 4] })));
    }
    if (spec.accents) {
      for (const sx of [-1, 1]) this.torso.add(mesh(capsule(0.014, 0.16), plastic(ORANGE), { p: [sx * 0.34, 0.62, 0.3], r: [0.5, sx * 0.4, sx * 0.5] }));
    }
    if (spec.crest) {
      for (let i = 0; i < 3; i++) this.torso.add(mesh(kit.spike(), kit.vinyl(spec.spikes), { p: [0, 0.98 - i * 0.2, -H.front(0.98 - i * 0.2) + 0.03], s: [0.18, 0.18, 0.15], r: [-Math.PI / 2 + 0.2, 0, 0] }));
    }
    if (spec.backpack) {
      const pack = new THREE.Group();
      pack.position.set(0, 0.7, -H.front(0.7) - 0.1); // sits on the hoodie's back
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
        this.torso.add(mesh(capsule(0.035, 0.36), strap, { p: [sx * 0.25, 0.76, H.front(0.76) + 0.008], s: [1, 1, 0.45], r: [-0.3, 0, sx * 0.08] }));
        this.torso.add(mesh(capsule(0.035, 0.4), strap, { p: [sx * 0.26, 0.99, -0.06], s: [1, 1, 0.45], r: [Math.PI / 2 - 0.25, 0, 0] }));
      }
    }
    if (spec.accessory === 'scarf') {
      this.torso.add(mesh(torus(Math.PI * 2, 0.35), fabric(ORANGE), { p: [0, 1.02, 0], s: [0.3, 0.3, 0.3], r: [Math.PI / 2, 0, 0] }));
      this.torso.add(mesh(capsule(0.06, 0.22), fabric(ORANGE), { p: [0.14, 0.86, 0.32], r: [0.3, 0, 0.2] }));
    }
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
    const flipperGeo = spec.penguin ? penguinFlipperGeometry() : spec.duck ? duckWingGeometry() : null;
    this.arms = [-1, 1].map((sx) => {
      const arm = new THREE.Group();
      arm.position.set(sx * 0.43, 0.9, 0);
      if (spec.duck) {
        // short sleeve with a rolled cuff, plump yellow wing below it
        arm.position.set(sx * 0.5, 0.86, 0.02);
        arm.add(mesh(capsule(0.11, 0.06), hoodie, { p: [0, -0.07, 0] }));
        arm.add(mesh(torus(Math.PI * 2, 0.32), hoodie, { p: [0, -0.13, 0], s: [0.11, 0.11, 0.11], r: [Math.PI / 2, 0, 0] }));
        arm.add(mesh(flipperGeo, fabric(spec.fur, { sheenColor: new THREE.Color('#fff2b0') }), { p: [sx * 0.03, -0.1, 0.02], s: [sx, 1, 1], r: [0, sx * 0.75, sx * 0.25] }));
        arm.rotation.z = sx * 0.3;
        this.torso.add(arm);
        return arm;
      }
      if (spec.penguin) {
        // hoodie sleeve with an orange cuff, a flat black flipper below it
        arm.add(mesh(capsule(0.1, 0.12), hoodie, { p: [0, -0.1, 0] }));
        arm.add(mesh(torus(Math.PI * 2, 0.12), plastic(ORANGE), { p: [0, -0.2, 0], s: [0.098, 0.098, 0.1], r: [Math.PI / 2, 0, 0] }));
        arm.add(mesh(flipperGeo, fabric(spec.fur), { p: [sx * 0.02, -0.12, 0.02], s: [sx, 1, 1], r: [0, sx * 0.55, 0] }));
        arm.rotation.z = sx * 0.18;
        this.torso.add(arm);
        return arm;
      }
      arm.add(mesh(capsule(0.1, 0.26), robot ? plastic(spec.fur) : hoodie, { p: [0, -0.2, 0] }));
      if (robot) {
        arm.add(mesh(sphere(20), plastic('#1a1a1d'), { p: [0, -0.02, 0], s: [0.1, 0.09, 0.1] }));
        arm.add(mesh(torus(Math.PI * 2, 0.32), plastic('#1a1a1d'), { p: [0, -0.2, 0], s: [0.105, 0.105, 0.105], r: [Math.PI / 2, 0, 0] }));
        arm.add(mesh(torus(Math.PI * 2, 0.3), plastic(ORANGE), { p: [0, -0.31, 0], s: [0.105, 0.105, 0.105], r: [Math.PI / 2, 0, 0] }));
      }
      if (spec.cuffs) arm.add(mesh(torus(Math.PI * 2, 0.32), plastic(ORANGE), { p: [0, -0.33, 0], s: [0.1, 0.1, 0.1], r: [Math.PI / 2, 0, 0] }));
      const handMat = robot ? plastic('#1c1c1f') : spec.vinyl ? kit.vinyl(spec.fur) : fabric(spec.id === 'panda' ? '#151515' : spec.cuffs ? spec.furDark : spec.id === 'penguin' || spec.id === 'chick' ? spec.fur : spec.fur);
      if (robot) {
        const glove = new THREE.Group();
        glove.position.set(0, -0.41, 0.01);
        glove.add(mesh(kit.roundedBox(0.2, 0.2, 0.15, 0.07), handMat, {}));
        glove.add(mesh(capsule(0.04, 0.07), handMat, { p: [sx * -0.1, 0.02, 0.04], r: [0, 0, sx * 0.6] }));
        glove.add(mesh(torus(Math.PI * 2, 0.22), plastic(ORANGE), { p: [0, 0.1, 0], s: [0.105, 0.105, 0.1], r: [Math.PI / 2, 0, 0] }));
        arm.add(glove);
      } else arm.add(mesh(sphere(20), handMat, { p: [0, -0.4, 0.01], s: [0.11, 0.11, 0.11] }));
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
    // game controller held in both hands, tilted up toward the face
    this.gamepad = props.gamepad;
    this.gamepad.position.set(0, 0.6, 0.5);
    this.gamepad.rotation.x = 0.55;
    this.torso.add(this.gamepad);
    // skateboard under the feet
    this.skate = props.skate;
    this.skate.position.set(0, 0.09, 0);
    this.root.add(this.skate);

    // Social-login token: a small white card with a provider logo, drawn
    // from the hoodie pocket and held up in the right hand.
    this.token = new THREE.Group();
    this.token.add(mesh(kit.roundedBox(0.48, 0.34, 0.035, 0.05), plastic('#f6f5f2'), {}));
    this.tokenFace = new THREE.Mesh(kit.logoGeo, new THREE.MeshStandardMaterial({ transparent: true, roughness: 0.55, alphaTest: 0.05 }));
    this.tokenFace.position.z = 0.021;
    this.tokenFace.scale.set(0.26, 0.26, 1);
    this.token.add(this.tokenFace);
    this.token.position.set(0, -0.55, 0.14);
    this.token.visible = false;
    this.arms[1].add(this.token);

    this.shadow = null;

    // ── pose state: current (c) and target (t) ──
    const pose = () => ({
      x: 0, z: 0, yaw: 0, lean: 0, headYaw: 0, headPitch: 0, headTilt: 0,
      eyes: 1, eyeX: 0, eyeY: 0, mouth: 0, hop: 0, sit: 0,
      // lie: on its side (sleeping on the floor) · recline: sunk back into a
      // seat · spread: legs apart · bend: side bend · crouch: a squat
      lie: 0, recline: 0, spread: 0, bend: 0, crouch: 0,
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
    this.happy = 0;

    // motion state for the spring-driven rig (see update())
    const sp = (x = 0) => new Spring(x);
    this.springs = {
      headYaw: sp(), headPitch: sp(), headTilt: sp(),
      lean: sp(), sit: sp(), squash: sp(),
      lie: sp(), recline: sp(), spread: sp(), bend: sp(), crouch: sp(),
      armL0: sp(), armL1: sp(), armR0: sp(), armR1: sp(),
      tail: sp(), earL: sp(), earR: sp(),
    };
    this.yawVel = 0;
    this.pace = 1; // walking-speed multiplier (personality)
    this.stride = 1; // step length (and so speed) multiplier: bigger rooms, longer strides
    this.tokenAmt = 0;
    this.avoid = { x: 0, z: 0 }; // steering nudge from the stage (walk round others)
    this.gait = 0;
    this.accel = 0;
    this.happyAmt = 0;
    this.waveAmt = 0;
    this.prevHop = 0;
    this.prevVy = 0;
    this.prevAir = false;
    this.saccadeAt = 0.5 + Math.random();
    this.saccade = { x: 0, y: 0 };
    this.seed = Math.random() * 100;
    for (const leg of this.legs) leg.userData.baseY = leg.position.y;
  }

  // Clear all motion state back to a still rest pose at the current target.
  resetMotion() {
    const c = this.c;
    const tg = this.t;
    c.x = Number.isFinite(tg.x) ? tg.x : 0;
    c.z = Number.isFinite(tg.z) ? tg.z : 0;
    c.yaw = Number.isFinite(tg.yaw) ? tg.yaw : 0;
    c.hop = 0;
    this.yawVel = 0;
    this.speed = 0;
    this.gait = 0;
    this.accel = 0;
    this.prevHop = 0;
    this.prevVy = 0;
    this.prevAir = false;
    for (const sp of Object.values(this.springs)) {
      sp.x = 0;
      sp.v = 0;
    }
  }

  // Which logo the pocket token shows (a texture made by the stage).
  setToken(texture) {
    this.tokenFace.material.map = texture;
    this.tokenFace.material.needsUpdate = true;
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
    if (!(scale > 0) || !(dt > 0)) return;
    dt = Math.min(dt, 1 / 20); // a long frame (tab switch) shouldn't fling the rig
    // Self-heal: if anything ever went non-finite, settle back to a rest pose
    // instead of staying broken (NaN is sticky in springs and integrators).
    if (!Number.isFinite(this.c.yaw + this.yawVel + this.speed + this.c.hop + this.gait)) this.resetMotion();
    const c = this.c;
    const tg = this.t;
    const S = this.springs;
    const k = (rate) => 1 - Math.exp(-rate * dt);

    // ── locomotion ──
    // Arrive-steering: accelerate and decelerate within limits, slow down on
    // approach, and turn toward the goal before striding off (no walking
    // sideways). Facing is an angular spring, so turns ease in and settle
    // instead of snapping.
    const dx = tg.x - c.x;
    const dz = tg.z - c.z;
    const dist = Math.hypot(dx, dz);
    const maxSpeed = 1.0 * scale * this.pace * this.stride;
    const wantsToMove = dist > 0.02 * scale && c.sit < 0.2;
    let desiredYaw = tg.yaw;
    let targetSpeed = 0;
    // heading toward the goal, bent by the stage's avoidance nudge (fades
    // out on arrival so the final steps land exactly on the spot)
    let hx = dist > 1e-6 ? dx / dist : 0;
    let hz = dist > 1e-6 ? dz / dist : 0;
    const nudge = clamp(dist / (0.8 * scale), 0, 1);
    hx += this.avoid.x * nudge;
    hz += this.avoid.z * nudge;
    const hl = Math.hypot(hx, hz) || 1;
    hx /= hl;
    hz /= hl;
    if (wantsToMove) {
      desiredYaw = Math.atan2(hx, hz);
      const facing = Math.abs(wrap(desiredYaw - c.yaw));
      targetSpeed = Math.min(maxSpeed, dist * 2.0) * clamp(1.3 - facing, 0.08, 1);
    }
    const prevSpeed = this.speed;
    const accelLimit = (targetSpeed > this.speed ? 1.8 : 3.2) * scale;
    this.speed += clamp(targetSpeed - this.speed, -accelLimit * dt, accelLimit * dt);
    const step = Math.min(dist, this.speed * dt);
    // move along the current facing (blended with the heading), so the path
    // curves the way the body turns instead of sliding sideways
    const fx = Math.sin(c.yaw);
    const fz = Math.cos(c.yaw);
    const wf = 0.45 * nudge; // drop the facing blend on the last steps
    const mx = hx * (1 - wf) + fx * wf;
    const mz = hz * (1 - wf) + fz * wf;
    const ml = Math.hypot(mx, mz) || 1;
    c.x += (mx / ml) * step;
    c.z += (mz / ml) * step;
    this.accel += ((this.speed - prevSpeed) / Math.max(dt, 1e-4) / scale - this.accel) * k(8);
    {
      const w = 2 * Math.PI * (wantsToMove ? 1.35 : 1.1);
      this.yawVel += (w * w * wrap(desiredYaw - c.yaw) - 2 * 0.9 * w * this.yawVel) * dt;
      c.yaw = wrap(c.yaw + this.yawVel * dt);
    }

    // ── gait ──
    // Cadence rises with speed; small steps in place while turning on the
    // spot. `gait` eases the whole cycle in and out so starts/stops blend.
    const skating = this.prop === 'skate';
    const walk = skating ? 0 : clamp(this.speed / maxSpeed, 0, 1);
    const turnStep = skating ? 0 : clamp(Math.abs(this.yawVel) / 3.5, 0, 0.6) * (1 - walk);
    this.gait += (Math.max(walk, turnStep) - this.gait) * k(7);
    const G = this.gait;
    // Feet stay planted: the step cycle advances with the distance actually
    // walked (half a cycle per step of ~0.34 body units), not with time, so
    // the feet never slide; turning on the spot adds small steps.
    if (!skating) this.walkPhase += (step / (0.34 * scale * this.stride)) * Math.PI + Math.abs(this.yawVel) * dt * 0.9 * (1 - walk);
    const phi = this.walkPhase;
    const stride = Math.sin(phi);

    // ── joints: springs give ease-in, follow-through and settle ──
    c.eyeX += (tg.eyeX + this.saccade.x - c.eyeX) * k(24); // eyes lead (fast saccade)
    c.eyeY += (tg.eyeY + this.saccade.y - c.eyeY) * k(24);
    c.headYaw = S.headYaw.step(tg.headYaw, dt, 1.5, 0.72); // head follows the eyes
    c.headPitch = S.headPitch.step(tg.headPitch, dt, 1.6, 0.75);
    c.headTilt = S.headTilt.step(tg.headTilt, dt, 1.3, 0.7);
    // Running: past a brisk walk the gait changes: more forward lean,
    // arms pumping, knees up, a bouncier stride with a flight phase.
    const run = skating ? 0 : clamp((this.speed / (scale * this.stride) - 1.15) / 0.8, 0, 1);
    this.runAmt = (this.runAmt || 0) + (run - (this.runAmt || 0)) * k(5);
    const R = this.runAmt;
    const leanTarget = tg.lean + walk * 0.07 + R * 0.16 + clamp(this.accel * 0.05, -0.07, 0.09);
    c.lean = S.lean.step(leanTarget, dt, 1.4, 0.85);
    c.sit = S.sit.step(tg.sit, dt, 1.25, 0.92);
    c.lie = S.lie.step(tg.lie, dt, 0.7, 0.95);
    c.recline = S.recline.step(tg.recline, dt, 0.6, 0.95);
    c.spread = S.spread.step(tg.spread, dt, 3.2, 0.72);
    c.bend = S.bend.step(tg.bend, dt, 1.3, 0.8);
    c.crouch = S.crouch.step(tg.crouch, dt, 2.0, 0.78);
    c.mouth += (tg.mouth - c.mouth) * k(14);
    c.hop += (tg.hop - c.hop) * k(16);
    c.eyes += (tg.eyes - c.eyes) * k(tg.eyes < c.eyes ? 12 : 5);
    c.armL[0] = S.armL0.step(tg.armL[0], dt, 2.2, 0.6);
    c.armL[1] = S.armL1.step(tg.armL[1], dt, 2.2, 0.6);
    c.armR[0] = S.armR0.step(tg.armR[0], dt, 2.2, 0.6);
    c.armR[1] = S.armR1.step(tg.armR[1], dt, 2.2, 0.6);
    this.happyAmt += (this.happy - this.happyAmt) * k(5);
    this.waveAmt += (this.wave - this.waveAmt) * k(6);

    // idle micro-saccades: small eye jumps every so often
    this.saccadeAt -= dt;
    if (this.saccadeAt <= 0) {
      const still = G < 0.1 ? 1 : 0.3;
      this.saccade.x = (Math.random() - 0.5) * 0.35 * still;
      this.saccade.y = (Math.random() - 0.5) * 0.25 * still;
      this.saccadeAt = 0.7 + Math.random() * 1.8;
    }

    // ── expression ──
    const ex = EXPRESSIONS[tg.expr] || EXPRESSIONS.smile;
    const e = this.expr;
    e.closedL += ((ex.eyes === 'happy' ? 1 : 0) - e.closedL) * k(12);
    e.closedR += ((ex.eyes === 'happy' || ex.eyes === 'wink' ? 1 : 0) - e.closedR) * k(12);
    e.wide += ((ex.wide || 1) - e.wide) * k(9);

    // ── blinking: quick close, slower open; an occasional double blink; a
    // fast head turn triggers one, as it does in people ──
    this.blinkAt -= dt;
    if (this.blinkAt <= 0) {
      this.blink = 0;
      this.blinkAt = Math.random() < 0.18 ? 0.24 : 2.4 + Math.random() * 4.5;
    }
    if (Math.abs(S.headYaw.v) > 2.4 && this.blink >= 1 && this.blinkAt > 0.6) this.blink = 0;
    this.blink = Math.min(1, this.blink + dt * 6.5);
    const blinking = this.blink < 0.3 ? this.blink / 0.3 : Math.max(0, 1 - (this.blink - 0.3) / 0.7);
    const eyeOpen = Math.max(0.06, Math.min(c.eyes, 1 - blinking));

    // ── hops: squash & stretch with a bouncy landing ──
    // (hopping on and off furniture counts too, so those landings squash)
    const lift = c.hop + this.elev;
    const vy = (lift - this.prevHop) / dt / scale;
    const airborne = c.hop / scale > 0.008 || Math.abs(vy) > 0.6;
    if (this.prevAir && !airborne && this.prevVy < -0.25) S.squash.v -= Math.min(5, -this.prevVy * 2.2);
    const sq = clamp(S.squash.step(airborne ? clamp(vy * 0.05, -0.06, 0.1) : 0, dt, 3.2, 0.32), -0.14, 0.14);
    this.prevHop = lift;
    this.prevVy = vy;
    this.prevAir = airborne;

    // ── apply to the rig ──
    this.breathPhase += dt * 1.9 * this.breathRate; // ~3.3 s breath awake, slower asleep
    const breath = Math.sin(this.breathPhase + this.breathOffset) * this.breathDepth;
    const idle = (1 - G) * (1 - clamp(c.sit, 0, 1));
    const shift = Math.sin(t * 0.55 + this.breathOffset) * idle; // slow weight shift
    const happyBounce = Math.abs(Math.sin(t * 7.5)) * this.happyAmt;
    const g = this.groundFn ? this.groundFn(c.x, c.z) : null;
    this.groundY = g ? g.y : 0;
    this.root.position.set(c.x, this.groundY + this.elev, c.z);
    this.root.rotation.set(g ? g.tx : 0, c.yaw, g ? g.tz : 0);

    // two dips per stride (at each footfall), sway over the stance leg
    const walkBob = (0.5 - 0.5 * Math.cos(2 * phi)) * (0.04 + 0.08 * R) * G;
    // lying on its side: the body rolls 90° and rests its flank on the floor
    const lie = clamp(c.lie, 0, 1);
    this.bob.position.y = c.hop / scale + walkBob - c.sit * 0.2 - c.crouch * 0.2 + lie * 0.46 + (skating ? 0.12 : 0) + happyBounce * 0.02;
    this.bob.position.x = stride * 0.028 * G + shift * 0.012 + lie * 0.95;
    this.bob.position.z = -c.recline * 0.12;
    this.bob.scale.set(1 - sq * 0.5, 1 + sq, 1 - sq * 0.5);
    this.body.rotation.x = c.lean - c.sit * 0.08 - c.recline * 0.5 + c.crouch * 0.3;
    // banking: leans into a turn the faster it goes, like anything with momentum
    const bank = clamp(-this.yawVel * (this.speed / scale) * 0.06, -0.2, 0.2);
    this.body.rotation.z = -stride * 0.055 * G - shift * 0.02 + bank + c.bend + lie * (Math.PI / 2) + Math.sin(t * 7.5) * 0.03 * this.happyAmt;
    this.body.rotation.y = stride * 0.09 * G; // hips twist with the stride
    this.torso.rotation.y = -stride * 0.13 * G; // shoulders counter-twist
    this.torso.scale.set(1 + breath * 0.005, 1 + breath * 0.011, 1 + breath * 0.008); // breathe in the chest
    this.head.position.y = 1.02 + (this.breathDepth > 1 ? breath * 0.006 : 0); // asleep, the head rises and falls with it

    // legs: swing, and the swinging foot lifts clear of the ground
    for (const [i, leg] of this.legs.entries()) {
      const side = i === 0 ? 1 : -1;
      const swingPhase = side * Math.cos(phi);
      const swingLeg = Math.sin(t * 4.2 + i * Math.PI) * 0.32 * this.kick * clamp(c.sit, 0, 1);
      const kicking = i === 0 ? this.kickL : this.kickR;
      leg.rotation.x = side * stride * 0.5 * this.stride * (1 + 0.35 * R) * G - c.sit * this.legSit + swingLeg - kicking * 1.25 - c.crouch * 0.55;
      leg.rotation.z = side * shift * 0.03 - side * c.spread * 0.45;
      leg.position.y = leg.userData.baseY + Math.max(0, swingPhase) * (0.045 + 0.07 * R) * G;
    }

    // arms: counter-swing with a slight lag, spring-driven poses, smooth wave
    const swing = Math.sin(phi - 0.35) * (0.42 + 0.45 * R) * G;
    const pump = R * 0.55 * G; // running: arms bent forward, pumping
    const [aL, aR] = this.arms;
    aL.rotation.x = -c.armL[0] - swing - pump + breath * 0.015 * idle;
    aL.rotation.z = -0.18 - c.armL[1] - shift * 0.02 + R * 0.12 * G;
    aR.rotation.x = -c.armR[0] + swing - pump + breath * 0.015 * idle;
    aR.rotation.z = 0.18 + c.armR[1] + Math.sin(t * 10) * this.waveAmt * 0.32 - shift * 0.02 - R * 0.12 * G;

    // head: spring pose + gentle idle drift; steadier than the body while
    // walking (partly cancels the shoulder twist)
    const nx = drift(t, this.seed) * 0.035 * idle;
    const ny = drift(t * 0.8, this.seed + 7) * 0.02 * idle;
    this.head.rotation.set(
      c.headPitch + ny + Math.sin(t * 7) * this.nod * 0.08 + breath * 0.01,
      c.headYaw + nx + stride * 0.05 * G,
      c.headTilt + stride * 0.035 * G + breath * 0.006 + drift(t * 0.6, this.seed + 3) * 0.015 * idle
    );

    const P = this.parts;
    if (P.nameScreen) {
      this.nameIn ??= 6 + Math.random() * 6;
      this.nameIn -= dt;
      if (this.nameIn <= 0) {
        this.nameFor = 2.6;
        this.nameIn = 12 + Math.random() * 8;
      }
      this.nameFor = Math.max(0, (this.nameFor || 0) - dt);
      this.nameAmt = (this.nameAmt || 0) + ((this.nameFor > 0 ? 1 : 0) - (this.nameAmt || 0)) * k(7);
      P.nameScreen.visible = this.nameAmt > 0.02;
      P.nameScreen.material.opacity = this.nameAmt;
      P.nameScreen.scale.setScalar(0.92 + 0.08 * this.nameAmt);
    }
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
        // the name takes over the screen: eyes fade out, then back
        if ((this.nameAmt || 0) > 0.35) rb.arc.visible = rb.ring.visible = rb.line.visible = rb.chev.visible = false;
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
      if (M.beak) {
        // penguin: the lower beak drops open; "o" opens a little, frown tucks it
        const want = shape === 'open' ? 0.28 + open * 0.25 * big : shape === 'o' ? 0.2 : shape === 'frown' ? -0.06 : 0.03;
        const h = M.beak.hinge;
        h.rotation.x += (want - h.rotation.x) * k(12);
        M.beak.inside.scale.y = 0.004 + Math.max(0, h.rotation.x) * 0.12;
        M.beak.inside.visible = h.rotation.x > 0.06;
      }
    }

    // props
    // the lid opens once it's on the lap, and closes before it's put away
    const lapOn = this.prop === 'laptop' && c.sit > 0.5;
    this.lidAmt += ((lapOn ? 1 : 0) - this.lidAmt) * k(lapOn ? 3.5 : 9);
    this.laptop.visible = lapOn || this.lidAmt > 0.04;
    const LD = this.laptop.userData;
    LD.lid.rotation.x = -Math.PI / 2 + (Math.PI / 2 + 0.3) * this.lidAmt;
    LD.screen.visible = this.lidAmt > 0.6;
    if (this.laptop.visible || this.prop === 'phone') {
      const tex = this.prop === 'phone' ? this.phone.userData.screen.material.map : LD.screen.material.map;
      tex.offset.y = (this.screenScroll % 1 + 1) % 1;
    }
    this.tablet.visible = this.prop === 'tablet';
    this.coffee.visible = this.prop === 'coffee';
    this.book.visible = this.prop === 'book' && c.sit > 0.5;
    this.bowl.visible = this.prop === 'bowl' && c.sit > 0.5;
    this.skate.visible = this.prop === 'skate';
    this.phone.visible = this.prop === 'phone';
    this.carrot.visible = this.prop === 'carrot';
    this.gamepad.visible = this.prop === 'gamepad';
    // the token grows into the hand as it comes out of the pocket, and is
    // counter-rotated against the raised arm so its face points forward
    this.tokenAmt += ((this.prop === 'token' ? 1 : 0) - this.tokenAmt) * k(9);
    this.token.visible = this.tokenAmt > 0.02;
    this.token.scale.setScalar(0.25 + 0.75 * this.tokenAmt);
    this.token.rotation.set(c.armR[0] * 0.92, 0, -this.arms[1].rotation.z * 0.8);
    this.pomL.visible = this.pomR.visible = this.prop === 'cheer';
    if (this.phones) this.phones.visible = this.prop === 'music';
    if (this.shades) this.shades.visible = this.prop === 'shades';

    // tail and ears trail the body's motion (secondary follow-through)
    if (this.tail) this.tail.rotation.y = S.tail.step(-this.yawVel * 0.22 + stride * 0.28 * G + Math.sin(t * 2.4 + this.index) * 0.18 * (1 - G), dt, 1.8, 0.45);
    for (const [i, ear] of P.ears.entries()) {
      const sEar = i === 0 ? S.earL : S.earR;
      ear.rotation.x = sEar.step(-0.08 + Math.sin(t * 1.7 + i + this.index) * 0.03 + clamp(vy * 0.08, -0.25, 0.25) - walkBob * 2, dt, 2.6, 0.38);
    }

    if (this.shadow) {
      this.shadow.position.set(c.x, this.groundY + this.elev + 0.004, c.z);
      const s = scale * (1.25 - Math.min(0.6, c.hop / (3 * scale)));
      this.shadow.scale.set(s, s, 1);
      this.shadow.material.opacity = (this.elev > 0.05 ? 0.3 : 0.55) * (1 - Math.min(0.7, c.hop / (4 * scale)));
    }
  }

  // Head/eye angles needed to look at a world point.
  lookAt(point) {
    const headY = this.groundY + this.elev + (this.root.scale.y || 1) * (1.52 - this.c.sit * 0.2) + this.c.hop;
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

// Repeating jump height at `time`: a short pause on the ground (where the
// landing squash and push-off read), then a gravity parabola up to `apex`.
// `freq` = jumps per second.
export function hopArc(time, freq, apex) {
  const u = (((time * freq) % 1) + 1) % 1;
  const ground = 0.24;
  if (u < ground) return 0;
  const v = (u - ground) / (1 - ground);
  return apex * 4 * v * (1 - v);
}
export const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
export function dampAngle(a, b, f) {
  return a + wrap(b - a) * f;
}
