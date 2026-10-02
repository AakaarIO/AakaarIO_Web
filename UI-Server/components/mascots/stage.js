// components/mascots/stage.js
//
// The 3D mascot layer (used by <MascotScene />): renderer, camera, light,
// floor, the mascots, and the director that runs their behaviour.
//
// Behaviour is a state machine per mascot — a queue of tasks
// (IDLE → WALK → INTERACT/TALK → RETURN → IDLE) that the director fills with
// controlled randomness — plus page-wide modes that override it:
//
//   normal    the director runs: walks, looking around, talking, waving,
//             high-fives, hugs, glances at the card
//   email     everyone stops, turns and looks at the email field; eyes follow
//             the caret; one points at the form; a few react to each other
//   password  everyone glances at the field, closes their eyes and turns
//             away; some cover their eyes; eyes reopen after it loses focus
//   google    (per mascot) one random mascot notices the Google button,
//             walks over, jumps to touch it, inspects it, reacts, looks back,
//             the others react, and it returns to the group
//
// Public states (play) and reactions (react) on top of that:
//
//   play(state, who)  idle · happy · thinking · excited · wave · working ·
//                     sleeping · surprised · error · success · celebrate
//                     who: 'one' (default, a random free mascot) | 'all' |
//                     a mascot id ('duck') | an index
//   react(event)      'success' the nearest few respond (a thumbs-up, a wave,
//                     a small bounce) · 'error' the nearest one looks confused ·
//                     'google' / 'github' the nearest free mascot walks to the
//                     card, draws a logo card from its hoodie pocket, presents
//                     it toward the button, puts it back and walks home ·
//                     'welcome' a staggered hello · 'notice' a few glance at
//                     the card
//
// Each species has a personality (PERSONALITY) that weights its idle
// choices and walking pace; the robot is anchored in the middle and comes
// back there after anything it does. No speech bubbles: conversation is
// body language (nods, gestures, looking at each other).
//   lookAt(target)    'email' | 'password' | 'card' | any setTarget() name;
//                     'none' returns to normal behaviour
//
// The room: the page background is a picture of a cosy studio (sofas, a
// desk, a glowing ring on the floor). The 3D camera reproduces the
// picture's own camera, so the mascots stand on its floor, and the
// furniture is mapped as SPOTS they walk to, climb onto and use: sit and
// read on the sofas, work at the desk chair, perch on the desk swinging
// their legs, play games on the rug, skate round the ring.
//
// It's interactive: hover a mascot and it notices you; click one and it
// reacts (a twirl, a wave, a laugh); click a sofa, the chair or the desk
// and someone goes to sit there; click the floor and someone walks over.
// Elements marked data-mascot-block (the sign-in card) and form controls
// never count as clicks on the room.
//
// Options: energy 'calm' (sign-in) | 'lively' (sign-up: more frequent,
// livelier beats and a welcome wave), lineup: ids to show (default all).
// Rendering adapts: lower pixel ratio on small or struggling devices, and
// it steps down further if frames run long.
//
// createStage(container, options) →
//   { setMode, setTarget, typing, google, play, react, lookAt, dispose }

import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EXPRESSIONS, Mascot, SPECIES, clamp, createKit, hopArc } from './mascots';

// The background picture (public/assets/login-room.webp), drawn with
// background-size: cover, centred (.backdrop in login.module.css). Its
// camera, measured from the picture: level (verticals stay vertical, so the
// horizon is the middle row), focal length from the floor ring's ellipse.
// Sizes are in the picture's pixels.
const ROOM = { w: 1672, h: 941, focal: 2145, horizon: 470.5 };
const CAM_H = 4.4; // camera height; a mascot is 2.1 tall at scale 1
const CAM_Z = 33; // the floor ring's centre ends up near z = 0
const ROOM_FOV = THREE.MathUtils.radToDeg(2 * Math.atan(ROOM.h / 2 / ROOM.focal));
// The floor anyone can walk on (picture fractions u, v): in front of the
// desk, the window bench and the sofas, short of the blurred foreground.
const FLOOR = [
  [0.155, 0.73], [0.24, 0.725], [0.3, 0.7], [0.5, 0.685], [0.72, 0.685], [0.78, 0.7], [0.83, 0.745],
  [0.86, 0.79], [0.87, 0.86], [0.8, 0.93], [0.6, 0.95], [0.35, 0.95], [0.22, 0.905], [0.165, 0.84], [0.155, 0.78],
];
// Furniture. (u, v): the seat in the picture; fv: the floor right under
// it; from: where to get on (on the walkable floor); face: which way the
// sitter faces (0 = out at the viewer; the desk chair is swivelled round to
// face the room, its tall back would hide a small mascot facing the desk);
// legs: how far
// the legs come up when seated (1.45 straight out, lower dangles).
const SPOTS = [
  { id: 'sofa-l1', kind: 'sofa', u: 0.168, v: 0.636, fv: 0.715, from: [0.17, 0.738], face: 0.3, legs: 1.3 },
  { id: 'sofa-l2', kind: 'sofa', u: 0.218, v: 0.642, fv: 0.715, from: [0.222, 0.738], face: 0.12, legs: 1.3 },
  { id: 'sofa-r', kind: 'sofa', u: 0.838, v: 0.652, fv: 0.735, from: [0.815, 0.758], face: -0.3, legs: 1.3 },
  { id: 'pouf', kind: 'pouf', u: 0.878, v: 0.706, fv: 0.78, from: [0.845, 0.805], face: -0.35, legs: 1.2 },
  { id: 'chair', kind: 'chair', u: 0.596, v: 0.598, fv: 0.665, from: [0.596, 0.7], face: 0.15, legs: 1.45 },
  { id: 'desk-l', kind: 'desk', u: 0.536, v: 0.552, fv: 0.665, from: [0.536, 0.7], face: 0.1, legs: 0.45 },
  { id: 'desk-r', kind: 'desk', u: 0.72, v: 0.552, fv: 0.668, from: [0.72, 0.7], face: -0.1, legs: 0.45 },
  { id: 'rug-l', kind: 'rug', u: 0.27, v: 0.745, fv: 0.745, from: [0.27, 0.745], face: 0.25, legs: 1.45 },
  { id: 'rug-r', kind: 'rug', u: 0.79, v: 0.775, fv: 0.775, from: [0.79, 0.775], face: -0.3, legs: 1.45 },
];
// What there is to do at each kind of spot.
const SPOT_ACTS = {
  sofa: ['sit', 'read', 'sleep', 'phone', 'music', 'laptop', 'eat', 'gamepad', 'coffee'],
  pouf: ['sit', 'music', 'phone', 'gamepad', 'coffee'],
  chair: ['work', 'work', 'spin', 'phone'],
  desk: ['swing', 'phone', 'music', 'coffee'],
  rug: ['gamepad', 'read', 'sit', 'music'],
};
// Where everyone stands around between activities (picture u, v); the
// robot's is the first: front and centre on the ring.
const HOMES = [
  [0.49, 0.85], [0.33, 0.8], [0.64, 0.8], [0.4, 0.9], [0.58, 0.9], [0.25, 0.86],
  [0.74, 0.86], [0.43, 0.75], [0.56, 0.75], [0.3, 0.74], [0.68, 0.74],
];
// Picture (u, v) on the floor → world (x, z).
function floorAt(u, v) {
  const D = (CAM_H * ROOM.focal) / Math.max(1, v * ROOM.h - ROOM.horizon);
  return { x: ((u * ROOM.w - ROOM.w / 2) * D) / ROOM.focal, z: CAM_Z - D };
}
// World (x, z) on the floor → picture (u, v).
function pictureAt(x, z) {
  const D = Math.max(0.5, CAM_Z - z);
  return [(ROOM.w / 2 + (x * ROOM.focal) / D) / ROOM.w, (ROOM.horizon + (CAM_H * ROOM.focal) / D) / ROOM.h];
}
const TARGET_Z = 6; // plane the UI "lives" on, in front of the mascots
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => t * t * (3 - 2 * t);

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (list) => list[Math.floor(Math.random() * list.length)];

function radialTexture(inner, outer, size = 256) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, inner);
  grad.addColorStop(1, outer);
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Speech bubble with a short word (or dots while thinking).
const bubbleCache = new Map();
function bubbleTexture(text = '•••') {
  if (bubbleCache.has(text)) return bubbleCache.get(text);
  const c = document.createElement('canvas');
  c.width = 220;
  c.height = 120;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(255,255,255,0.97)';
  g.beginPath();
  g.roundRect(8, 8, 204, 80, 34);
  g.fill();
  g.beginPath();
  g.moveTo(74, 84);
  g.lineTo(62, 112);
  g.lineTo(100, 84);
  g.fill();
  g.fillStyle = '#1a1a1d';
  g.font = '700 38px "Geist", system-ui, -apple-system, "Segoe UI", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 110, 50);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  bubbleCache.set(text, tex);
  return tex;
}

const CHAT = ['Hi!', 'Hey!', 'Nice!', 'Ship it!', 'Cool!', 'Haha', 'Yes!', 'Build?', 'Wow', 'Ooh!', '•••'];
const HELLO = ['Hi!', 'Hello!', 'Hey!', 'Welcome!'];

// `inspect`: a species id (e.g. 'fox') shows just that mascot, large, on a
// slow turntable cycling through its expressions — a model sheet in 3D.
// Personality → how a mascot spends its free time. Weights for the
// director's choices (pair up, greet, an activity, go and use the
// furniture, wander, look around / at the card, go home), the activities
// and furniture it likes, and its walking pace. `anchor` keeps a mascot at
// its home spot (the robot holds the middle; it only leaves for the desk).
export const PERSONALITY = {
  duck: { trait: 'friendly', pace: 1.0, w: { pair: 0.34, greet: 0.14, act: 0.14, spot: 0.26, wander: 0.08, look: 0.06, home: 0.04 }, acts: ['happy', 'coffee', 'dance', 'jacks', 'gamepad', 'phone'], likes: ['sofa', 'rug'] },
  fox: { trait: 'curious', pace: 1.05, w: { pair: 0.22, greet: 0.06, act: 0.14, spot: 0.24, wander: 0.22, look: 0.12, home: 0.04 }, acts: ['think', 'phone', 'run', 'juggle', 'music', 'stretch'], likes: ['desk', 'pouf'] },
  panda: { trait: 'calm', pace: 0.8, w: { pair: 0.16, greet: 0.06, act: 0.2, spot: 0.42, wander: 0.05, look: 0.08, home: 0.05 }, acts: ['read', 'eat', 'sleep', 'yoga', 'stretch', 'laptop'], likes: ['sofa'] },
  bunny: { trait: 'energetic', pace: 1.2, w: { pair: 0.28, greet: 0.12, act: 0.2, spot: 0.18, wander: 0.18, look: 0.02, home: 0.02 }, acts: ['jacks', 'dance', 'carrot', 'skate', 'run', 'cheer'], likes: ['pouf', 'rug'] },
  cat: { trait: 'playful', pace: 1.05, w: { pair: 0.2, greet: 0.06, act: 0.26, spot: 0.3, wander: 0.14, look: 0.02, home: 0.02 }, acts: ['cool', 'phone', 'dance', 'skate', 'yoga', 'sleep'], likes: ['desk', 'sofa'] },
  dino: { trait: 'confident', pace: 0.95, w: { pair: 0.28, greet: 0.1, act: 0.22, spot: 0.24, wander: 0.1, look: 0.04, home: 0.02 }, acts: ['cool', 'juggle', 'dance', 'squats', 'gamepad'], likes: ['rug', 'chair'] },
  penguin: { trait: 'quiet', pace: 0.85, w: { pair: 0.12, greet: 0.04, act: 0.24, spot: 0.36, wander: 0.08, look: 0.12, home: 0.04 }, acts: ['read', 'music', 'yoga', 'phone', 'sleep', 'laptop'], likes: ['sofa', 'pouf'] },
  bear: { trait: 'helpful', pace: 0.9, w: { pair: 0.3, greet: 0.14, act: 0.16, spot: 0.24, wander: 0.08, look: 0.06, home: 0.02 }, acts: ['squats', 'stretch', 'coffee', 'eat', 'sleep', 'thumbs'], likes: ['sofa', 'rug'] },
  husky: { trait: 'lively', pace: 1.15, w: { pair: 0.28, greet: 0.1, act: 0.2, spot: 0.18, wander: 0.2, look: 0.02, home: 0.02 }, acts: ['run', 'juggle', 'jacks', 'skate', 'phone'], likes: ['rug', 'pouf'] },
  robot: { trait: 'technical', pace: 0.9, anchor: true, w: { pair: 0.2, greet: 0.08, act: 0.36, spot: 0.16, wander: 0, look: 0.2, home: 0 }, acts: ['laptop', 'tablet', 'dance', 'squats', 'think'], likes: ['chair'], strict: true },
};
const DEFAULT_PERSONALITY = { trait: 'friendly', pace: 1, w: { pair: 0.3, greet: 0.12, act: 0.2, spot: 0.2, wander: 0.1, look: 0.05, home: 0.03 }, acts: ['happy', 'think', 'coffee'], likes: [] };
const ACT_DUR = {
  gamepad: [6, 9],
  jacks: [5, 7], stretch: [8, 9], squats: [5, 7], dance: [6, 9], run: [9, 13], yoga: [9, 12], juggle: [8, 11],
  sit: [4, 6], laptop: [9, 14], tablet: [4, 6], think: [2.4, 3.4], excited: [1.4, 1.4], point: [2, 2], sleep: [12, 18],
  coffee: [4.5, 6.5], read: [5, 7], eat: [4, 6], skate: [9, 13], thumbs: [2, 2], celebrate: [1.8, 1.8],
  phone: [9, 14], carrot: [3, 4.5], cheer: [2.6, 2.6], music: [4.5, 7], cool: [3, 4], love: [2.4, 2.4], happy: [2.2, 3],
};

export const MASCOT_STATES = ['idle', 'happy', 'thinking', 'excited', 'wave', 'working', 'sleeping', 'surprised', 'error', 'success', 'celebrate'];
const STATE_TASKS = {
  idle: { type: 'idle', dur: 3 },
  happy: { type: 'happy', dur: 2.4 },
  thinking: { type: 'think', dur: 2.8 },
  excited: { type: 'excited', dur: 1.6 },
  wave: { type: 'greet', dur: 2.4 },
  working: { type: 'laptop', dur: 6 },
  sleeping: { type: 'sleep', dur: 6 },
  surprised: { type: 'surprised', dur: 1.8 },
  error: { type: 'confused', dur: 2.2 },
  success: { type: 'thumbs', dur: 2 },
  celebrate: { type: 'celebrate', dur: 1.8 },
};

export function createStage(container, { reducedMotion = false, onGoogleTouch, onSocialPresent, inspect = null, angle = null, energy = 'calm', lineup = null, bubbles = false } = {}) {
  if (inspect === 'chick') inspect = 'duck'; // old id
  const lively = energy === 'lively';
  // Small screens and low-memory / coarse-pointer devices start on the
  // lighter quality tier: lower pixel ratio.
  const lowEnd = window.innerWidth < 640 || (navigator.deviceMemory && navigator.deviceMemory <= 4) || matchMedia('(pointer: coarse)').matches;
  const PR_STEPS = [1.5, 1.25, 1];
  let prStep = lowEnd ? 2 : 0;
  const pixelRatio = () => Math.min(window.devicePixelRatio || 1, PR_STEPS[prStep]);
  // ─── Renderer & scene ─────────────────────────────────────────────
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(pixelRatio());
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.setClearColor(0x000000, 0);
  renderer.domElement.setAttribute('aria-hidden', 'true');
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  scene.environmentIntensity = 0.32;

  const camera = new THREE.PerspectiveCamera(ROOM_FOV, ROOM.w / ROOM.h, 0.1, 300);

  // Light: warm key from the front, soft sky, orange rims from behind, and
  // warm pools where the picture has lamps (left sofa lamps, desk lamp).
  scene.add(new THREE.HemisphereLight('#fff3e6', '#1a0c06', 0.6));
  const key = new THREE.DirectionalLight('#fff1e2', 1.6);
  key.position.set(3, 7, 12);
  scene.add(key);
  const rimL = new THREE.DirectionalLight('#ff7a1a', 3.0);
  rimL.position.set(-7, 5, -7);
  scene.add(rimL);
  const rimR = new THREE.DirectionalLight('#ff8a2a', 2.4);
  rimR.position.set(7, 4, -6);
  scene.add(rimR);
  const under = new THREE.PointLight('#ff6a00', 30, 20, 1.6); // the floor ring's glow
  under.position.set(0, 0.6, 0);
  scene.add(under);
  const lampL = new THREE.PointLight('#ffb060', 60, 22, 1.6);
  const lampL0 = floorAt(0.08, 0.72);
  lampL.position.set(lampL0.x, 2.2, lampL0.z);
  scene.add(lampL);
  const lampD = new THREE.PointLight('#ffa040', 50, 24, 1.6);
  const lampD0 = floorAt(0.57, 0.665);
  lampD.position.set(lampD0.x, 4.2, lampD0.z + 1);
  scene.add(lampD);

  // The floor is the picture's own (flat, y = 0); mascots perched on
  // furniture carry their own height (Mascot.elev).
  const ground = () => ({ y: 0, tx: 0, tz: 0 });

  // Click feedback: a ring of light that spreads on the floor and fades.
  const ripple = new THREE.Mesh(
    new THREE.RingGeometry(0.82, 1, 48),
    new THREE.MeshBasicMaterial({ color: '#ffa04d', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending })
  );
  ripple.rotation.x = -Math.PI / 2;
  ripple.visible = false;
  scene.add(ripple);
  let rippleT = 1;
  const shadowTex = radialTexture('rgba(0,0,0,0.85)', 'rgba(0,0,0,0)', 128);
  const shadowGeo = new THREE.PlaneGeometry(0.9, 0.55);


  // ─── Mascots ──────────────────────────────────────────────────────
  const logoTex = new THREE.TextureLoader().load('/assets/aakaar-mark.png');
  logoTex.colorSpace = THREE.SRGBColorSpace;
  logoTex.anisotropy = 4;
  const kit = createKit(logoTex);

  // Only build the characters this page shows.
  const specs = lineup ? lineup.map((id) => SPECIES.find((s) => s.id === id)).filter(Boolean) : SPECIES;
  const mascots = specs.map((spec, i) => {
    const m = new Mascot(spec, kit, i);
    const sh = new THREE.Mesh(shadowGeo, new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.55 }));
    sh.rotation.x = -Math.PI / 2;
    m.shadow = sh;
    scene.add(sh);
    const bubble = new THREE.Sprite(new THREE.SpriteMaterial({ map: bubbleTexture(), transparent: true, depthWrite: false, opacity: 0 }));
    m.bubble = bubble;
    scene.add(bubble);
    m.queue = [];
    m.task = null;
    m.home = { x: 0, z: 0 };
    m.groundFn = ground;
    m.persona = PERSONALITY[spec.id] || DEFAULT_PERSONALITY;
    m.pace = m.persona.pace;
    m.stride = 1.5; // the room is big: longer, brisker strides
    m.anchor = !!m.persona.anchor;
    m.cooldown = 0; // last time it presented a social token (clock seconds)
    scene.add(m.root);
    return m;
  });

  // Provider logos for the pocket token (drawn once, as canvas textures).
  function logoTexture(draw) {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    draw(c.getContext('2d'));
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }
  const tokenTex = {
    google: logoTexture((g) => {
      // the four-colour "G"
      g.lineWidth = 46;
      const arc = (from, to, color) => {
        g.strokeStyle = color;
        g.beginPath();
        g.arc(128, 128, 82, from, to);
        g.stroke();
      };
      arc(-0.25 * Math.PI, 0.02 * Math.PI, '#4285F4');
      arc(0.02 * Math.PI, 0.72 * Math.PI, '#34A853');
      arc(0.72 * Math.PI, 1.22 * Math.PI, '#FBBC05');
      arc(1.22 * Math.PI, 1.75 * Math.PI, '#EA4335');
      g.fillStyle = '#4285F4';
      g.fillRect(128, 105, 105, 46);
    }),
    github: logoTexture((g) => {
      // a simple Octocat silhouette in a circle
      g.fillStyle = '#181717';
      g.beginPath();
      g.arc(128, 128, 112, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.ellipse(128, 132, 62, 54, 0, 0, Math.PI * 2);
      g.fill();
      g.beginPath();
      g.moveTo(74, 104);
      g.lineTo(78, 52);
      g.lineTo(112, 84);
      g.closePath();
      g.moveTo(182, 104);
      g.lineTo(178, 52);
      g.lineTo(144, 84);
      g.closePath();
      g.fill();
      g.fillRect(110, 176, 36, 46);
      g.fillStyle = '#181717';
      g.beginPath();
      g.arc(108, 134, 9, 0, Math.PI * 2);
      g.arc(148, 134, 9, 0, Math.PI * 2);
      g.fill();
    }),
  };

  // ─── Layout ───────────────────────────────────────────────────────
  const L = { w: 1, h: 1, scale: 1, count: 10 };
  // the part of the picture on screen (cover-fitted), as picture fractions
  const vis = { u0: 0, u1: 1, v0: 0, v1: 1 };
  // the walkable floor and the furniture, in world units
  const floorPoly = FLOOR.map(([u, v]) => floorAt(u, v));
  const ringC = floorAt(0.49, 0.815);
  const ringR = 7.8;
  const spots = SPOTS.map((s) => {
    const base = floorAt(s.u, s.fv);
    const D = CAM_Z - base.z;
    const from = floorAt(s.from[0], s.from[1]);
    return { ...s, seat: { x: base.x, z: base.z, y: Math.max(0, CAM_H - ((s.v * ROOM.h - ROOM.horizon) * D) / ROOM.focal) }, from, taken: null, on: true };
  });
  let active = mascots;
  let placed = false;
  let pr = pixelRatio();

  function layout() {
    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    // A hidden or not-yet-sized container (e.g. opened in a background tab)
    // reports 0×0; laying out then would give every mascot a zero scale.
    // Wait for the ResizeObserver to report a real size instead.
    if (!w || !h) return;
    L.w = w;
    L.h = h;
    pr = pixelRatio();
    renderer.setPixelRatio(pr);
    renderer.setSize(w, h, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';

    // The picture's camera, showing just the part of the picture that
    // background-size: cover puts on screen.
    const k = Math.max(w / ROOM.w, h / ROOM.h);
    const iw = ROOM.w * k;
    const ih = ROOM.h * k;
    const ox = (iw - w) / 2;
    const oy = (ih - h) / 2;
    camera.fov = ROOM_FOV;
    camera.aspect = ROOM.w / ROOM.h;
    camera.position.set(0, CAM_H, CAM_Z);
    camera.rotation.set(0, 0, 0);
    camera.setViewOffset(iw, ih, ox, oy, w, h);
    camera.updateProjectionMatrix();
    vis.u0 = ox / iw;
    vis.u1 = (ox + w) / iw;
    vis.v0 = oy / ih;
    vis.v1 = (oy + h) / ih;

    L.count = Math.min(mascots.length, w < 480 ? 4 : w < 640 ? 5 : w < 820 ? 7 : 10);
    L.scale = 1;
    // furniture that's off screen (narrow windows crop the picture) is off limits
    const margin = 0.03;
    spots.forEach((s) => {
      s.on = s.u > vis.u0 + margin && s.u < vis.u1 - margin && s.fv < vis.v1;
    });

    // Keep an even mix on narrow screens; the centre slot and the robot always stay.
    const centre = Math.floor(mascots.length / 2) - (mascots.length % 2 ? 0 : 1);
    let order = L.count >= mascots.length ? mascots : mascots.filter((m, i) => i % Math.ceil(mascots.length / L.count) === 0 || i === centre || m.anchor);
    if (order.length > L.count) order = [...order.filter((m) => m.anchor), ...order.filter((m) => !m.anchor)].slice(0, L.count);
    const one = inspect && mascots.find((m) => m.spec.id === inspect);
    const next = one ? [one] : order;
    if (one) L.scale = 4; // big, in the middle of the ring
    // On a resize, whoever stays on screen carries on from where they are
    // (nudged back on screen if the window got narrower); only mascots that
    // just appeared start at home.
    const kept = new Set(placed ? active.filter((m) => next.includes(m)) : []);
    for (const m of placed ? active : []) {
      if (kept.has(m)) continue;
      if (m.perch?.spot.taken === m) m.perch.spot.taken = null;
      m.perch = null;
      m.elev = 0;
    }
    placed = true;
    active = next;
    mascots.forEach((m) => {
      const on = active.includes(m);
      m.root.visible = on;
      m.shadow.visible = on;
      m.bubble.visible = on;
    });
    // Homes: the robot front and centre on the ring, the rest spread over
    // the visible floor.
    const homes = HOMES.filter(([u]) => u > vis.u0 + 0.05 && u < vis.u1 - 0.05).map(([u, v]) => floorAt(u, v));
    const anchors = active.filter((m) => m.anchor);
    const others = active.filter((m) => !m.anchor);
    const centreHome = floorAt(0.49, 0.85);
    const pool = homes.filter((p) => p.x !== centreHome.x || p.z !== centreHome.z);
    anchors.forEach((m) => (m.home = { ...centreHome }));
    others.forEach((m, i) => {
      const p = pool[i] || pool[i % Math.max(1, pool.length)] || centreHome;
      const [x, z] = inTerritory(p.x + rand(-0.3, 0.3), p.z + rand(-0.6, 0.6));
      m.home = { x, z };
    });
    active.forEach((m) => {
      m.root.scale.setScalar(L.scale);
      if (one) m.home = { x: ringC.x, z: ringC.z };
      if (kept.has(m)) {
        if (!m.perch) {
          [m.c.x, m.c.z] = inTerritory(m.c.x, m.c.z);
          [m.t.x, m.t.z] = inTerritory(m.t.x, m.t.z);
        }
        return;
      }
      m.perch = null;
      m.elev = 0;
      m.legSit = 1.45;
      m.kick = 0;
      m.flair = null;
      m.place(m.home.x, m.home.z);
      m.t.yaw = rand(-0.25, 0.25);
      m.queue = [];
      m.task = null;
    });
    // spread anyone who landed on top of someone else
    if (kept.size < active.length) for (let i = 0; i < 4; i++) separate();
  }

  // ─── Screen → world ───────────────────────────────────────────────
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  function screenToWorld(sx, sy, z = TARGET_Z) {
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((sx - r.left) / r.width) * 2 - 1, -((sy - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -z);
    const out = new THREE.Vector3();
    ray.ray.intersectPlane(plane, out);
    return out;
  }

  // DOM targets (card, email, password, caret, google), in screen px.
  const targets = {};
  const world = (name, z) => {
    const r = targets[name];
    if (!r) return null;
    return screenToWorld(r.x + r.w / 2, r.y + r.h / 2, z);
  };

  // ─── Modes ────────────────────────────────────────────────────────
  let mode = 'normal';
  let modeT = 0;
  let clock = 0;
  let googleOne = null;
  let pointer = null;

  function setMode(next) {
    if (next === mode) return;
    const prev = mode;
    mode = next;
    modeT = 0;
    const field = world(next === 'password' ? 'password' : 'email');
    const byNear = field ? [...active].sort((a, b) => Math.abs(a.c.x - field.x) - Math.abs(b.c.x - field.x)) : active;
    for (const m of active) {
      const rank = byNear.indexOf(m) / Math.max(1, active.length - 1);
      m.noticeAt = rand(0.15, next === 'password' ? 0.5 : 0.9) + rank * 0.35; // nearer ones notice first
      m.curious = Math.random() < 0.45;
      m.cover = Math.random() < 0.3;
      // email: the nearer ~60% turn to watch; the rest carry on and glance
      m.watches = next !== 'email' || rank < 0.6 || Math.random() < 0.2;
      // password: close eyes · turn away · cover eyes · look down
      const r = Math.random();
      m.pwStyle = r < 0.32 ? 'close' : r < 0.6 ? 'away' : r < 0.8 ? 'cover' : 'down';
      m.reactUntil = 0;
      m.talk = 0;
      m.nod = 0;
      if (next !== 'normal') m.queue = [];
      if (prev === 'password' && next !== 'password') m.resumeAt = rand(0.1, 0.9);
      else m.resumeAt = 0;
    }
    // One mascot near the form points at it while typing.
    if (next === 'email') {
      const c = world('email');
      pointer = c ? active.filter((m) => m !== googleOne && m.watches).sort((a, b) => Math.abs(a.c.x - c.x) - Math.abs(b.c.x - c.x))[1] || null : null;
    } else pointer = null;
  }

  function typing() {
    if (mode !== 'email') return;
    // Now and then, one or two react to each other.
    if (Math.random() < 0.18) {
      const m = pick(active.filter((x) => x !== pointer && x !== googleOne));
      if (m && m.reactUntil < clock) {
        m.reactUntil = clock + rand(0.7, 1.2);
        const others = active.filter((x) => x !== m);
        m.reactTo = others.sort((a, b) => Math.abs(a.c.x - m.c.x) - Math.abs(b.c.x - m.c.x))[0];
      }
    }
  }

  // Social login: the nearest free mascot (not the last one used, not one
  // mid-interaction) walks to the card and presents the provider's token.
  let lastPresenter = null;
  function present(provider = 'google') {
    if (googleOne) return;
    const btn = world(provider, 0) || world('card', 0);
    const onFloor = (m) => !m.perch && m.task?.type !== 'perch' && !m.queue.some((q) => q.type === 'perch');
    const ok = active.filter((m) => m !== lastPresenter && onFloor(m) && !m.task?.partner && clock - m.cooldown > 6);
    const pool = ok.length ? ok : active.filter((m) => m !== lastPresenter && onFloor(m));
    const bx = btn ? btn.x : 0;
    const m = [...pool].sort((a, b) => Math.hypot(a.c.x - bx, a.c.z) - Math.hypot(b.c.x - bx, b.c.z))[0];
    if (!m) return;
    lastPresenter = m;
    googleOne = m;
    m.cooldown = clock;
    m.queue = [];
    m.task = null;
    m.setToken(tokenTex[provider] || tokenTex.google);
    m.g = { provider, phase: 'notice', t: 0, touched: false, from: { x: m.c.x, z: m.c.z } };
  }
  const google = () => present('google');

  // ─── Tasks (normal mode) ──────────────────────────────────────────
  // Distance for personal space. Depth counts for less (DEPTH_W): two
  // mascots lined up front-to-back overlap on screen even when they're a
  // body apart, so they need much more room that way than side by side.
  const DEPTH_W = 0.55;
  const spacing = (dx, dz) => Math.hypot(dx, dz * DEPTH_W);
  function inPoly(x, z) {
    let inside = false;
    for (let i = 0, j = floorPoly.length - 1; i < floorPoly.length; j = i++) {
      const a = floorPoly[i];
      const b = floorPoly[j];
      if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
    }
    return inside;
  }
  // Keep a point on the walkable floor, and on screen (narrow windows crop
  // the picture's sides).
  function inTerritory(x, z) {
    if (!inPoly(x, z)) {
      // nearest point on the floor's edge, nudged a little inside
      let best = null;
      let bd = Infinity;
      for (let i = 0, j = floorPoly.length - 1; i < floorPoly.length; j = i++) {
        const a = floorPoly[j];
        const b = floorPoly[i];
        const ex = b.x - a.x;
        const ez = b.z - a.z;
        const t = clamp(((x - a.x) * ex + (z - a.z) * ez) / (ex * ex + ez * ez || 1), 0, 1);
        const px = a.x + ex * t;
        const pz = a.z + ez * t;
        const d = Math.hypot(px - x, pz - z);
        if (d < bd) {
          bd = d;
          best = [px, pz];
        }
      }
      const c = floorAt(0.5, 0.82);
      const n = Math.hypot(c.x - best[0], c.z - best[1]) || 1;
      x = best[0] + ((c.x - best[0]) / n) * 0.3;
      z = best[1] + ((c.z - best[1]) / n) * 0.3;
    }
    // on screen: keep the body inside the visible slice of the picture
    let [u, v] = pictureAt(x, z);
    const vMax = vis.v1 - 0.03;
    if (v > vMax) {
      z = floorAt(u, vMax).z;
      v = vMax;
    }
    const D = CAM_Z - z;
    const pad = (0.7 * L.scale * ROOM.focal) / D / ROOM.w; // half a body, in picture widths
    u = clamp(u, vis.u0 + pad, vis.u1 - pad);
    x = ((u * ROOM.w - ROOM.w / 2) * D) / ROOM.focal;
    return [x, z];
  }
  // An open spot on the floor: away from everyone (where they are and where
  // they're heading), and a decent walk from here.
  function openSpot(m, minWalk = 1.5) {
    let best = null;
    let bestScore = -Infinity;
    for (let i = 0; i < 16; i++) {
      const [x, z] = inTerritory(...randomFloor());
      let clear = Infinity;
      for (const o of active) {
        if (o === m || o.perch) continue;
        clear = Math.min(clear, spacing(o.c.x - x, o.c.z - z), spacing(o.t.x - x, o.t.z - z));
      }
      const walk = Math.hypot(x - m.c.x, z - m.c.z);
      const score = Math.min(clear, 3 * L.scale) + (walk > minWalk * L.scale ? 0.5 * L.scale : 0) - Math.max(0, walk - 10 * L.scale) * 0.15;
      if (score > bestScore) {
        bestScore = score;
        best = [x, z];
      }
    }
    return best;
  }
  // A random point of the walkable floor (in the picture, so it's spread
  // evenly on screen rather than bunched at the back).
  function randomFloor() {
    for (let i = 0; i < 30; i++) {
      const p = floorAt(rand(0.16, 0.86), rand(0.7, 0.94));
      if (inPoly(p.x, p.z)) return [p.x, p.z];
    }
    return [ringC.x, ringC.z];
  }
  const headPoint = (m) => new THREE.Vector3(m.c.x, (m.elev || 0) + (1.5 - m.c.sit * 0.2) * L.scale + m.c.hop, m.c.z);
  const facing = (m, x, z) => Math.atan2(x - m.c.x, z - m.c.z);

  function faceCamera(m, spread = 0.22) {
    m.t.yaw = rand(-spread, spread);
  }

  function startTask(m, task) {
    // up on the furniture: climb down first, then do it
    if (m.perch && task.type !== 'perch' && task.type !== 'getDown') {
      m.queue.unshift(task);
      task = { type: 'getDown' };
    }
    m.task = { t: 0, ...task };
    m.pace = m.persona.pace; // (skating speeds it up for the ride)
    if (task.type !== 'perch' && task.type !== 'getDown') {
      m.t.lie = 0;
      m.t.recline = 0;
      m.t.spread = 0;
      m.t.bend = 0;
      m.t.crouch = 0;
      m.kickL = 0;
      m.kickR = 0;
      m.breathRate = 1;
      m.breathDepth = 1;
      if (!m.perch) m.legSit = 1.45;
    }
    if (B.owner === m && task.type !== 'juggle') ballEnd(); // a juggle cut short drops the ball
    if (task.type === 'idle') {
      m.t.x = m.c.x;
      m.t.z = m.c.z;
      faceCamera(m);
      m.task.nextLook = 0;
    }
    if (task.type === 'walk') {
      [m.t.x, m.t.z] = inTerritory(task.x, task.z ?? m.c.z);
      m.t.headYaw = 0;
      m.t.headPitch = 0;
      m.neutralArms();
    }
  }

  // ─── Activity routines ────────────────────────────────────────────
  // Longer activities are a run of varied segments (scroll · text · a
  // laugh · a call …), planned once per task, so nothing loops mechanically.
  function segment(task, plan) {
    if (!task.segs) {
      task.segs = [];
      for (let at = 0; at < task.dur + 30; ) {
        const s = plan(task.segs.length);
        task.segs.push({ ...s, at });
        at += s.len;
      }
    }
    let cur = task.segs[0];
    for (const s of task.segs) {
      if (s.at > task.t) break;
      cur = s;
    }
    return [cur.mode, task.t - cur.at];
  }

  // On the phone: thumb-scrolling with pauses to read, two-thumb texting,
  // laughing at something, a call held to the ear (pacing about when
  // standing), a selfie.
  function phonePose(m, task, dt, seated) {
    const ending = task.t > task.dur - 0.5;
    const [mode, t] = segment(task, (i) => {
      if (i === 0) return { mode: 'scroll', len: rand(2.5, 4) };
      const r = Math.random();
      if (r < 0.3) return { mode: 'scroll', len: rand(2.5, 4.5) };
      if (r < 0.5) return { mode: 'text', len: rand(2, 3.2) };
      if (r < 0.64) return { mode: 'laugh', len: 1.5 };
      if (r < 0.86) return { mode: 'call', len: rand(4.5, 7) };
      return { mode: 'selfie', len: 2.6 };
    });
    m.prop = ending ? 'none' : 'phone';
    m.talk = 0;
    m.nod = 0;
    m.happy = 0;
    m.t.mouth = 0;
    m.t.headTilt = 0;
    m.pace = m.persona.pace;
    if (!seated && mode !== 'call') {
      m.t.x = m.c.x;
      m.t.z = m.c.z;
      m.t.yaw = task.faceYaw ??= rand(-0.35, 0.35);
    }
    switch (mode) {
      case 'scroll': {
        // a quick flick of the thumb, then a pause to read
        const flick = t % 1.15 < 0.2;
        if (flick) m.screenScroll += dt * 1.4;
        m.t.armR = [1.5 + (flick ? 0.05 : 0), -0.45];
        m.t.armL = [1.15, -0.5]; // the other hand cradles it
        m.t.headPitch = 0.34;
        m.t.headYaw = 0.05;
        m.t.eyeY = -0.6;
        m.t.eyeX = Math.sin(t * 2.3) * 0.2;
        m.setExpression(t % 4 > 3.2 ? 'surprised' : 'smile');
        break;
      }
      case 'text':
        m.t.armR = [1.55 + Math.max(0, Math.sin(t * 24)) * 0.05, -0.5];
        m.t.armL = [1.55 + Math.max(0, Math.sin(t * 21 + 1)) * 0.05, -0.5];
        m.t.headPitch = 0.36;
        m.t.eyeY = -0.6;
        m.t.mouth = 0.08;
        m.setExpression('thinking');
        break;
      case 'laugh':
        m.t.armR = [1.45, -0.45];
        m.t.armL = [0.8, -0.3];
        m.t.headPitch = -0.08;
        m.t.lean = -0.06;
        m.happy = 0.7;
        m.t.mouth = 0.7;
        m.setExpression('laugh');
        break;
      case 'call': {
        m.t.armR = [2.45, -0.38]; // phone to the ear
        m.t.headTilt = 0.16;
        m.t.headPitch = 0.05;
        const speaking = Math.floor(t / 1.6) % 2 === 0;
        m.talk = speaking ? 0.8 : 0;
        m.nod = speaking ? 0.2 : 0.5;
        m.t.armL = speaking ? [0.6 + Math.sin(t * 4) * 0.25, 0.25] : [0.2, 0.05];
        m.setExpression(speaking ? 'happy' : 'smile');
        if (!seated) {
          // pacing slowly back and forth while talking
          if (!task.paceA) {
            task.paceA = [m.c.x, m.c.z];
            task.paceB = inTerritory(m.c.x + pick([-1, 1]) * 1.8 * L.scale, m.c.z + rand(-0.8, 0.8));
          }
          const p = Math.floor(t / 2.8) % 2 ? task.paceA : task.paceB;
          m.t.x = p[0];
          m.t.z = p[1];
          m.pace = 0.4;
        }
        break;
      }
      default: // selfie: arm out and up, head tilted, a wink for the photo
        m.t.armR = [2.55, 0.5];
        m.t.armL = t > 0.8 && t < 2 ? [2.3, 0.35] : [0.2, 0];
        m.t.headTilt = -0.18;
        m.t.headYaw = 0.25;
        m.setExpression(t > 0.9 && t < 1.8 ? 'wink' : 'happy');
        m.happy = t > 0.9 && t < 1.8 ? 0.3 : 0;
    }
  }

  // On the laptop: the lid opens, then bursts of typing (each hand on its
  // own rhythm, eyes along the line), reading and scrolling, thinking with
  // a hand on the chin, a stretch, a little fist pump when it works.
  function laptopPose(m, task, dt) {
    const ending = task.t > task.dur - 0.9; // closes the lid before leaving
    const [mode, t] = segment(task, (i) => {
      if (i === 0) return { mode: 'open', len: 0.9 };
      const r = Math.random();
      if (r < 0.45) return { mode: 'type', len: rand(2.2, 4.2) };
      if (r < 0.7) return { mode: 'read', len: rand(1.8, 3) };
      if (r < 0.85) return { mode: 'think', len: rand(1.5, 2.4) };
      if (r < 0.93) return { mode: 'stretch', len: 2.2 };
      return { mode: 'yes', len: 1.3 };
    });
    m.prop = ending ? 'none' : 'laptop';
    m.t.headYaw = 0;
    m.happy = 0;
    m.t.mouth = 0;
    m.t.recline = 0;
    m.t.lean = 0;
    m.t.headTilt = 0;
    switch (ending ? 'open' : mode) {
      case 'open':
        m.t.armL = [0.8, -0.25];
        m.t.armR = [0.8, -0.25];
        m.t.headPitch = 0.2;
        m.setExpression('smile');
        break;
      case 'type': {
        const burst = Math.sin(t * 2.7) > -0.4;
        const kL = burst ? Math.max(0, Math.sin(t * 19)) * 0.07 : 0;
        const kR = burst ? Math.max(0, Math.sin(t * 23 + 1.3)) * 0.07 : 0;
        m.t.armL = [0.95 + kL, -0.27];
        m.t.armR = [0.95 + kR, -0.27];
        m.t.headPitch = 0.3;
        m.t.eyeY = -0.5;
        m.t.eyeX = ((t * 0.9) % 1) * 0.6 - 0.3;
        if (burst) m.screenScroll += dt * 0.04;
        m.setExpression('smile');
        break;
      }
      case 'read':
        m.t.armR = [0.92 + Math.sin(t * 3) * 0.02, -0.15]; // on the touchpad
        m.t.armL = [0.7, -0.15];
        m.t.headPitch = 0.28;
        m.t.lean = 0.08; // leaning in to read
        m.t.eyeY = -0.4;
        m.t.eyeX = ((t * 1.4) % 1) * 0.7 - 0.35;
        if (t % 1.5 < 0.4) m.screenScroll += dt * 0.12;
        m.setExpression(t % 3 > 2.4 ? 'surprised' : 'smile');
        break;
      case 'think':
        m.t.armR = [2.05, -0.55];
        m.t.armL = [0.9, -0.25];
        m.t.headTilt = 0.14;
        m.t.headPitch = -0.05;
        m.t.eyeX = 0.5;
        m.t.eyeY = 0.7;
        m.setExpression('thinking');
        break;
      case 'stretch':
        m.t.armL = [3.0, 0.25];
        m.t.armR = [3.0, 0.25];
        m.t.recline = 0.5;
        m.t.headPitch = -0.2;
        m.t.mouth = t > 0.3 && t < 1.3 ? 0.75 : 0; // and a yawn
        m.setExpression('happy');
        break;
      default: // it works!
        m.t.armR = [2.3 + Math.sin(t * 9) * 0.15, 0.1];
        m.t.armL = [0.95, -0.27];
        m.setExpression('laugh');
        m.happy = 0.5;
    }
  }

  // Asleep: a yawn, then curled up on its side (floor) or sunk back into
  // the seat; slow deep breaths, z's floating up, on a seat the head
  // sometimes drops and jerks back up; then it wakes with a big stretch.
  function sleepPose(m, task, dt, where) {
    const seat = where === 'seat';
    const t = task.t;
    const wakeAt = task.dur - 2.6;
    m.prop = 'none';
    m.t.headYaw = 0;
    if (t < 1.8) {
      // a big yawn, hand to the mouth
      if (!seat) m.t.sit = 1;
      m.t.armR = [2.15, -0.55];
      m.t.armL = [0.4, 0.1];
      m.t.mouth = t > 0.3 && t < 1.5 ? 0.9 : 0;
      m.t.eyes = 0.4;
      m.t.headPitch = -0.15;
      m.setExpression('smile');
      return;
    }
    if (t < wakeAt) {
      if (seat) m.t.recline = 1;
      else {
        m.t.lie = 1;
        m.t.sit = 0.65; // knees drawn up
        m.t.yaw = task.lieYaw ??= pick([-0.15, 0.15]);
      }
      m.breathRate = 0.42;
      m.breathDepth = 2.6;
      m.t.eyes = 0.04;
      m.t.mouth = 0;
      m.setExpression('smile');
      m.t.armL = seat ? [0.4, -0.15] : [1.25, -0.55];
      m.t.armR = seat ? [0.4, -0.15] : [1.25, -0.55];
      m.t.headTilt = seat ? 0.32 : 0.05;
      m.t.headPitch = seat ? 0.3 : 0.15;
      if (seat) {
        task.nod ??= rand(0, 4);
        const c = (t + task.nod) % 8.5;
        if (c > 7.7) {
          m.t.headPitch = -0.06; // nodding off: the head jerks back up
          m.t.eyes = c < 7.95 ? 0.45 : 0.04;
        }
      }
      task.nextZ = (task.nextZ ?? 1) - dt;
      if (task.nextZ <= 0) {
        task.nextZ = rand(1.1, 1.7);
        spawnZ(m);
      }
      return;
    }
    // waking: sit up, a long stretch with a yawn, blink awake
    const w = t - wakeAt;
    m.t.lie = 0;
    m.t.recline = 0;
    m.breathRate = 1;
    m.breathDepth = 1;
    if (!seat) m.t.sit = 1;
    m.t.eyes = w < 0.5 ? 0.3 : 1;
    const up = w > 0.4 && w < 1.8;
    m.t.armL = up ? [3.0, 0.3] : [0.4, 0];
    m.t.armR = up ? [3.0, 0.3] : [0.4, 0];
    m.t.mouth = w > 0.5 && w < 1.6 ? 0.8 : 0;
    m.t.headPitch = up ? -0.2 : 0;
    m.t.headTilt = 0;
    m.setExpression(w < 1.8 ? 'smile' : 'happy');
  }

  // ─── Floating z's over sleepers ───────────────────────────────────
  const zTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    g.font = '800 52px "Geist", system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineWidth = 6;
    g.strokeStyle = 'rgba(40,20,10,0.55)';
    g.strokeText('z', 32, 34);
    g.fillStyle = '#ffe2c4';
    g.fillText('z', 32, 34);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  })();
  const zs = Array.from({ length: 14 }, () => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: zTex, transparent: true, depthWrite: false, opacity: 0 }));
    s.visible = false;
    s.userData = { life: 1 };
    scene.add(s);
    return s;
  });
  const headW = new THREE.Vector3();
  function spawnZ(m) {
    const s = zs.find((z) => z.userData.life >= 1);
    if (!s) return;
    m.head.getWorldPosition(headW);
    s.position.set(headW.x + 0.3 * L.scale, headW.y + 0.35 * L.scale, headW.z + 0.2);
    s.userData = { life: 0, x: s.position.x, drift: rand(0.6, 1.2) };
    s.visible = true;
  }
  function stepZ(dt) {
    for (const s of zs) {
      const u = s.userData;
      if (u.life >= 1) continue;
      u.life = Math.min(1, u.life + dt / 2.6);
      s.position.y += dt * 0.45 * L.scale;
      s.position.x = u.x + Math.sin(u.life * 5) * 0.12 * L.scale + u.life * u.drift * 0.3 * L.scale;
      const sc = (0.2 + u.life * 0.3) * L.scale;
      s.scale.set(sc, sc, 1);
      s.material.opacity = Math.min(1, u.life * 5) * (1 - u.life) * 0.9;
      s.visible = u.life < 1;
    }
  }

  // ─── Screen glow ──────────────────────────────────────────────────
  // One soft cool light from the nearest laptop or phone screen onto its
  // user's face (a single light, always present, so shaders never rebuild).
  const screenLight = new THREE.PointLight('#a9c8ff', 0, 2, 1.5);
  scene.add(screenLight);
  const scrW = new THREE.Vector3();
  function stepScreenLight(dt) {
    let best = null;
    for (const m of active) {
      const lap = m.laptop.visible && m.lidAmt > 0.6;
      if (!lap && m.prop !== 'phone') continue;
      if (!best || m.c.z > best.m.c.z) best = { m, lap };
    }
    const want = best ? (best.lap ? 3 : 1.6) * (0.92 + 0.08 * Math.sin(clock * 11)) : 0;
    screenLight.intensity += (want - screenLight.intensity) * Math.min(1, dt * 6);
    if (!best) return;
    (best.lap ? best.m.laptop.userData.screen : best.m.phone.userData.screen).getWorldPosition(scrW);
    best.m.head.getWorldPosition(headW);
    screenLight.position.lerpVectors(scrW, headW, 0.3);
    screenLight.distance = 1.8 * L.scale;
  }

  // ─── The ball: gravity, bounces, rolling friction, spin ───────────
  const GRAV = 40; // world units/s² (a mascot is ~0.5 m tall at 2.1 units)
  const FRICTION = 0.9; // rolling: speed decays by e^(-FRICTION·t), so it stops after v/FRICTION
  const ballR = 0.24;
  const ballTex = (() => {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = '#f6f4ef';
    g.fillRect(0, 0, 256, 128);
    g.fillStyle = '#ff7a1a';
    for (const [x, y] of [[32, 30], [96, 90], [160, 30], [224, 90], [0, 90], [256, 90]]) {
      g.beginPath();
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
        g.lineTo(x + Math.cos(a) * 18, y + Math.sin(a) * 18);
      }
      g.fill();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  })();
  const ball = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 18), new THREE.MeshStandardMaterial({ map: ballTex, roughness: 0.42 }));
  ball.visible = false;
  scene.add(ball);
  const ballShadow = new THREE.Mesh(shadowGeo, new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0 }));
  ballShadow.rotation.x = -Math.PI / 2;
  scene.add(ballShadow);
  const B = { on: false, owner: null, target: null, pair: null, p: new THREE.Vector3(), v: new THREE.Vector3(), size: 0 };
  const spinAxis = new THREE.Vector3();
  function ballStart(m, height) {
    B.on = true;
    B.owner = m;
    B.target = m;
    B.pair = null;
    B.p.set(m.c.x + Math.sin(m.c.yaw) * 0.5 * L.scale, height, m.c.z + Math.cos(m.c.yaw) * 0.5 * L.scale);
    B.v.set(0, 0, 0);
  }
  function ballEnd() {
    B.on = false;
    B.owner = null;
    B.target = null;
    B.pair = null;
  }
  function ballStep(dt) {
    B.size += ((B.on ? 1 : 0) - B.size) * Math.min(1, dt * 10);
    ball.visible = ballShadow.visible = B.size > 0.02;
    if (!ball.visible) return;
    const r = ballR * L.scale;
    if (B.on) {
      B.v.y -= GRAV * L.scale * dt;
      B.p.addScaledVector(B.v, dt);
      if (B.p.y < r) {
        B.p.y = r;
        // bounce, losing energy; small ones die out and it rolls
        B.v.y = B.v.y < -1.5 * L.scale ? -B.v.y * 0.55 : 0;
      }
      if (B.p.y <= r + 0.001) {
        const f = Math.exp(-FRICTION * dt);
        B.v.x *= f;
        B.v.z *= f;
      }
      // off the walkable floor: it bounces back off the furniture
      if (!inPoly(B.p.x, B.p.z)) {
        const [x, z] = inTerritory(B.p.x, B.p.z);
        B.p.x = x;
        B.p.z = z;
        B.v.x *= -0.4;
        B.v.z *= -0.4;
      }
      // spin from rolling
      const sp = Math.hypot(B.v.x, B.v.z);
      if (sp > 1e-3) {
        spinAxis.set(B.v.z, 0, -B.v.x).normalize();
        ball.rotateOnWorldAxis(spinAxis, (sp / r) * dt);
      }
    }
    ball.position.copy(B.p);
    ball.scale.setScalar(r * B.size);
    ballShadow.position.set(B.p.x, 0.003, B.p.z);
    const lift = Math.max(0, B.p.y - r) / L.scale;
    ballShadow.scale.setScalar(r * 1.6 * (1 - Math.min(0.5, lift * 0.25)));
    ballShadow.material.opacity = 0.5 * B.size * (1 - Math.min(0.7, lift * 0.35));
  }

  // Passing the ball: whoever it's heading to runs to where it will stop,
  // gets behind it facing the partner, traps it if it's fast, and kicks it
  // back (sometimes lofted); the other waits in a ready stance.
  function ballGame(m, task, partner, ready, dt) {
    if (!ready) {
      m.t.x = m.c.x;
      m.t.z = m.c.z;
      m.lookAt(headPoint(partner));
      task.t = 0;
      task.waited = (task.waited || 0) + dt;
      task.done = task.waited > 6;
      return;
    }
    task.spot ??= [m.c.x, m.c.z];
    if (task.side === 0 && !task.served) {
      task.served = true;
      if (B.on) {
        task.done = true;
        return;
      }
      ballStart(m, ballR * L.scale);
      B.pair = [m, partner];
    }
    if (!B.on || !B.pair?.includes(m)) {
      if (task.served || task.t > 1) task.done = true;
      return;
    }
    const ending = task.t > task.dur;
    m.lookAt(B.p);
    m.t.crouch = 0;
    if (task.kickT != null) {
      task.kickT += dt;
      const k = Math.sin(Math.min(1, task.kickT / 0.34) * Math.PI);
      m.kickR = k;
      m.t.armL = [0.4, 0.8];
      m.t.armR = [0.3, 0.6];
      m.t.lean = -0.08 * k;
      if (!task.hit && task.kickT > 0.1) {
        task.hit = true;
        const dx = partner.c.x - B.p.x;
        const dz = partner.c.z - B.p.z;
        const d = Math.hypot(dx, dz) || 1;
        const ang = Math.atan2(dx, dz) + rand(-0.12, 0.12);
        const lofted = Math.random() < 0.25;
        const v = d * FRICTION * (lofted ? 0.75 : 1.05);
        B.v.set(Math.sin(ang) * v, lofted ? 7 * L.scale : 0.6, Math.cos(ang) * v);
        B.target = partner;
      }
      if (task.kickT > 0.34) {
        task.kickT = null;
        task.hit = false;
        m.kickR = 0;
        m.t.lean = 0;
      }
      return;
    }
    if (B.target === m) {
      const speed = Math.hypot(B.v.x, B.v.z);
      // where it will come to rest, approached from behind (facing the partner)
      const [rx, rz] = inTerritory(B.p.x + B.v.x / FRICTION, B.p.z + B.v.z / FRICTION);
      const dx = partner.c.x - rx;
      const dz = partner.c.z - rz;
      const d = Math.hypot(dx, dz) || 1;
      [m.t.x, m.t.z] = inTerritory(rx - (dx / d) * 0.55 * L.scale, rz - (dz / d) * 0.55 * L.scale);
      m.t.yaw = Math.atan2(dx, dz);
      m.pace = 1.6; // hurrying after it (a jog)
      m.t.armL = [0.2, 0.2];
      m.t.armR = [0.2, 0.2];
      const foot = Math.hypot(B.p.x - (m.c.x + Math.sin(m.c.yaw) * 0.5 * L.scale), B.p.z - (m.c.z + Math.cos(m.c.yaw) * 0.5 * L.scale));
      if (speed > 1.5 && foot < 0.6 * L.scale && B.p.y < 0.5 * L.scale) {
        B.v.x *= 0.2; // first touch: trap it
        B.v.z *= 0.2;
      }
      const set = Math.hypot(m.c.x - m.t.x, m.c.z - m.t.z) < 0.4 * L.scale && foot < 0.7 * L.scale;
      if (set && ending && speed < 1.2) {
        ballEnd(); // scoops it up: game over
        task.done = true;
        return;
      }
      if (set && speed < 1.5 && B.p.y < 0.45 * L.scale && Math.abs(wrapA(m.c.yaw - m.t.yaw)) < 0.5) task.kickT = 0;
      m.setExpression('happy');
    } else {
      // ready stance at its spot, watching the ball come
      m.t.x = task.spot[0];
      m.t.z = task.spot[1];
      m.t.crouch = 0.15;
      m.t.armL = [0.3, 0.5];
      m.t.armR = [0.3, 0.5];
      m.t.yaw = facing(m, B.p.x, B.p.z);
      m.setExpression(Math.hypot(B.v.x, B.v.z) > 3 ? 'surprised' : 'smile');
    }
    if (task.t > task.dur + 12) {
      task.done = true;
      ballEnd();
    }
  }
  const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));

  // Thumbs on a game controller: hands up in front, little twitches, and a
  // face that follows the game (focus, a gasp, a laugh).
  function gamePose(m, t) {
    m.t.armL = [1.05 + Math.sin(t * 17) * 0.05, -0.42];
    m.t.armR = [1.05 + Math.cos(t * 15) * 0.05, -0.42];
    m.t.headPitch = 0.24;
    m.t.headYaw = Math.sin(t * 0.7) * 0.06;
    m.t.lean = 0.06 + Math.sin(t * 1.3) * 0.04; // leaning into the game
    const beat = Math.floor(t / 1.8) % 5;
    m.setExpression(beat === 2 ? 'surprised' : beat === 4 ? 'laugh' : 'thinking');
    m.t.mouth = beat === 2 ? 0.35 : 0;
  }

  // What a mascot does once it's sitting on a piece of furniture.
  function seatPose(m, act, task, s, dt) {
    const t = task.t;
    const ending = t > task.dur - 0.5;
    m.kick = 0;
    m.t.lean = 0;
    m.t.yaw = s.face;
    m.prop = 'none';
    if (act !== 'sleep') {
      m.t.recline = 0;
      m.breathRate = 1;
      m.breathDepth = 1;
    }
    const lookAround = () => {
      task.nextLook = (task.nextLook ?? 0) - dt;
      if (task.nextLook <= 0) {
        task.nextLook = rand(1.5, 3);
        m.t.headYaw = rand(-0.6, 0.6);
        m.t.headPitch = rand(-0.12, 0.08);
        m.t.eyeX = clamp(m.t.headYaw, -1, 1);
      }
    };
    switch (act) {
      case 'work': {
        // at the laptop in the desk chair, swivelling gently; now and then
        // a look up at the visitor
        laptopPose(m, task, dt);
        m.t.yaw = s.face + Math.sin(t * 0.5) * 0.18;
        if (t % 9 > 7.4 && t % 9 < 8.6 && t < task.dur - 1) m.lookAt(camera.position);
        break;
      }
      case 'spin': {
        // spinning round and round in the office chair, legs out
        const spinning = t > 0.6 && t < Math.min(5.5, task.dur - 1.4);
        m.t.yaw = spinning ? m.c.yaw + 1.1 : s.face;
        m.kick = 0.3;
        m.t.armL = [0.6, 0.8];
        m.t.armR = [0.6, 0.8];
        m.t.headPitch = -0.1;
        m.setExpression(spinning ? 'laugh' : 'happy');
        m.happy = spinning ? 0.4 : 0;
        break;
      }
      case 'swing': {
        // perched on the desk, legs swinging, looking around
        m.kick = 1;
        m.t.armL = [0.25, 0.35];
        m.t.armR = [0.25, 0.35];
        lookAround();
        m.setExpression(Math.floor(t / 3) % 2 ? 'happy' : 'smile');
        break;
      }
      case 'gamepad':
        m.prop = ending ? 'none' : 'gamepad';
        gamePose(m, t);
        break;
      case 'laptop':
        laptopPose(m, task, dt);
        break;
      case 'read':
        m.prop = ending ? 'none' : 'book';
        m.t.armL = [0.95, -0.35];
        m.t.armR = [0.95, -0.35];
        m.t.headPitch = 0.34;
        m.t.headYaw = 0;
        m.setExpression(Math.floor(t / 2.4) % 3 === 2 ? 'surprised' : 'smile');
        break;
      case 'eat': {
        m.prop = ending ? 'none' : 'bowl';
        const bite = t % 1.6 < 0.7;
        m.t.armL = [0.9, -0.35];
        m.t.armR = bite ? [1.95, -0.55] : [1.0, -0.3];
        m.t.headPitch = bite ? 0.05 : 0.25;
        m.t.mouth = bite ? 0.7 : 0;
        m.setExpression(bite ? 'happy' : 'laugh');
        break;
      }
      case 'sleep':
        sleepPose(m, task, dt, 'seat');
        break;
      case 'phone':
        phonePose(m, task, dt, true);
        m.kick = s.kind === 'desk' ? 0.4 : 0;
        break;
      case 'music':
        m.prop = ending ? 'none' : 'music';
        m.nod = 1;
        m.kick = 0.6;
        m.t.headTilt = Math.sin(t * 3.5) * 0.12;
        m.t.armL = [0.4, 0.2];
        m.t.armR = [0.4, 0.2];
        m.setExpression(Math.floor(t / 2) % 2 ? 'wink' : 'happy');
        break;
      case 'coffee': {
        m.prop = ending ? 'none' : 'coffee';
        const sip = Math.floor(t / 2) % 2 === 1 && t % 2 < 0.9;
        m.t.armR = sip ? [2.25, -0.55] : [1.35, -0.25];
        m.t.armL = [0.45, -0.05];
        m.t.headPitch = sip ? -0.12 : 0;
        m.kick = s.kind === 'desk' ? 0.5 : 0;
        m.setExpression(sip ? 'laugh' : 'happy');
        if (!sip) lookAround();
        break;
      }
      default:
        // just sitting, comfy, looking around the room
        m.t.armL = [0.5, -0.05];
        m.t.armR = [0.5, -0.05];
        lookAround();
        m.setExpression(Math.floor(t / 4) % 2 ? 'happy' : 'smile');
    }
  }

  // How long a walk has made no progress (someone in the way): seconds.
  function stalled(task, away, dt) {
    if (task.best == null || away < task.best - 0.04) {
      task.best = away;
      task.stall = 0;
    } else task.stall += dt;
    return task.stall;
  }

  function runTask(m, dt) {
    if (!m.task) {
      if (m.queue.length) startTask(m, m.queue.shift());
      else startTask(m, { type: 'idle', dur: rand(2, 5) });
    }
    const task = m.task;
    task.t += dt;
    const partner = task.partner;
    const partnerReady = !partner || (partner.task && partner.task.pairId === task.pairId);
    let done = false;

    switch (task.type) {
      case 'idle': {
        task.nextLook -= dt;
        if (task.nextLook <= 0) {
          task.nextLook = rand(1.2, 2.6);
          m.t.headYaw = rand(-0.7, 0.7);
          m.t.headPitch = rand(-0.15, 0.1);
          m.t.headTilt = rand(-0.12, 0.12);
          m.t.eyeX = clamp(m.t.headYaw, -1, 1);
          m.t.eyeY = 0;
        }
        m.neutralArms();
        m.t.lean = 0;
        done = task.t > task.dur;
        break;
      }
      case 'walk': {
        const away = Math.hypot(m.t.x - m.c.x, m.t.z - m.c.z);
        // someone standing on the spot: close enough counts
        done = away < 0.03 * L.scale || (away < 1.6 * L.scale && stalled(task, away, dt) > 1.5);
        break;
      }
      case 'greet': {
        // Wave hello at the person at the screen.
        m.t.yaw = 0;
        m.lookAt(new THREE.Vector3(0, 1.5 * L.scale, 30));
        const on = task.t > 0.3 && task.t < task.dur - 0.3;
        if (on && !task.said) {
          task.said = true;
          task.face = Math.random() < 0.45 ? 'wink' : 'happy';
          m.say(pick(HELLO));
        }
        m.setExpression(on ? task.face : null);
        m.t.armR = on ? [2.7, 0.35] : [0, 0];
        m.wave = on ? 1 : 0;
        m.talk = on && task.t < 1.2 ? 0.7 : 0;
        m.t.mouth = on ? 0.45 : 0;
        m.happy = on ? 0.2 : 0;
        m.bubbleOn = on && task.t < 1.5;
        done = task.t > task.dur;
        break;
      }
      case 'perch': {
        // walk to the furniture, climb on, use it (see seatPose)
        const s = task.spot;
        task.phase ||= 'go';
        if (task.phase === 'go') {
          m.t.x = s.from.x;
          m.t.z = s.from.z;
          const away = Math.hypot(s.from.x - m.c.x, s.from.z - m.c.z);
          if (task.t > 40 && away > 1.5 * L.scale) {
            done = true; // couldn't get there: give up (frees the spot)
            break;
          }
          if (away < 0.08 * L.scale || task.t > 40 || (away < 1.0 * L.scale && stalled(task, away, dt) > 1.2)) {
            task.phase = 'climb';
            task.t = 0;
            task.fx = m.c.x;
            task.fz = m.c.z;
            m.perch = { spot: s, fx: m.c.x, fz: m.c.z };
            m.legSit = s.legs;
            m.neutralArms();
          }
          break;
        }
        if (task.phase === 'climb') {
          // a hop up and back onto the seat, turning to sit
          const p = clamp(task.t / (s.seat.y > 0.05 ? 0.75 : 0.45), 0, 1);
          const e = smooth(p);
          m.c.x = m.t.x = lerp(task.fx, s.seat.x, e);
          m.c.z = m.t.z = lerp(task.fz, s.seat.z, e);
          m.elev = s.seat.y * e + (s.seat.y > 0.05 ? Math.sin(Math.PI * p) * 0.5 * L.scale : 0);
          m.t.yaw = s.face;
          m.t.sit = p > 0.55 ? 1 : 0;
          m.t.armL = [0.4, 0.5];
          m.t.armR = [0.4, 0.5];
          if (p >= 1) {
            task.phase = 'stay';
            task.t = 0;
            m.neutralArms();
          }
          break;
        }
        m.c.x = m.t.x = s.seat.x;
        m.c.z = m.t.z = s.seat.z;
        m.elev = s.seat.y;
        m.t.sit = 1;
        seatPose(m, task.act, task, s, dt);
        done = task.t > task.dur;
        break;
      }
      case 'getDown': {
        // hop back down to where it got on
        const P = m.perch;
        if (!P) {
          done = true;
          break;
        }
        const s = P.spot;
        const high = s.seat.y > 0.05;
        const p = clamp(task.t / (high ? 0.6 : 0.4), 0, 1);
        const e = smooth(p);
        m.prop = 'none';
        m.kick = 0;
        m.t.sit = 0;
        m.c.x = m.t.x = lerp(s.seat.x, P.fx, e);
        m.c.z = m.t.z = lerp(s.seat.z, P.fz, e);
        m.elev = s.seat.y * (1 - e) + (high ? Math.sin(Math.PI * p) * 0.35 * L.scale : 0);
        if (high) m.t.yaw = facing(m, P.fx + (P.fx - s.seat.x), P.fz + (P.fz - s.seat.z) + 0.01);
        m.t.armL = high ? [0.5, 0.6] : [0, 0];
        m.t.armR = high ? [0.5, 0.6] : [0, 0];
        if (p >= 1) {
          m.elev = 0;
          m.legSit = 1.45;
          if (s.taken === m) s.taken = null;
          m.perch = null;
          done = true;
        }
        break;
      }
      case 'jacks': {
        // jumping jacks: arms and legs out on one jump, in on the next
        const open = 0.5 - 0.5 * Math.cos(task.t * 1.4 * Math.PI * 2);
        m.t.yaw = 0;
        m.t.armL = [0.2, 2.45 * open];
        m.t.armR = [0.2, 2.45 * open];
        m.t.spread = open;
        m.t.hop = hopArc(task.t, 2.8, 0.13 * L.scale);
        const tired = task.t > task.dur * 0.6;
        m.setExpression(tired ? 'laugh' : 'happy');
        m.t.mouth = tired ? 0.4 : 0.1; // puffing a bit by the end
        done = task.t > task.dur;
        break;
      }
      case 'stretch': {
        // reach up on tiptoe · bend left · bend right · touch the toes · shake out
        const t = task.t;
        m.t.yaw = 0;
        m.t.bend = 0;
        m.t.lean = 0;
        m.t.hop = 0;
        m.happy = 0;
        if (t < 2.2) {
          m.t.armL = [3.05, 0.15];
          m.t.armR = [3.05, 0.15];
          m.t.hop = 0.03 * L.scale;
          m.t.headPitch = -0.25;
          m.t.eyes = 0.3;
          m.t.mouth = t > 0.6 && t < 1.6 ? 0.6 : 0;
          m.setExpression('happy');
        } else if (t < 5.4) {
          const left = t < 3.8;
          m.t.bend = left ? 0.3 : -0.3;
          m.t.armL = left ? [3.0, 0.55] : [2.9, 0.05];
          m.t.armR = left ? [2.9, 0.05] : [3.0, 0.55];
          m.t.headTilt = left ? 0.15 : -0.15;
          m.t.eyes = 1;
          m.t.mouth = 0;
          m.setExpression('smile');
        } else if (t < 7) {
          m.t.lean = 0.7;
          m.t.armL = [0.65, 0];
          m.t.armR = [0.65, 0];
          m.t.headPitch = 0.35;
          m.t.headTilt = 0;
          m.setExpression('thinking');
        } else {
          m.t.armL = [0.3 + Math.sin(t * 18) * 0.15, 0.3];
          m.t.armR = [0.3 + Math.cos(t * 17) * 0.15, 0.3];
          m.t.headPitch = 0;
          m.happy = 0.3;
          m.setExpression('laugh');
        }
        done = t > task.dur;
        break;
      }
      case 'squats': {
        // down with arms out front, breathing out on the way up
        const c = 0.5 - 0.5 * Math.cos(task.t * 0.7 * Math.PI * 2);
        const rising = Math.sin(task.t * 0.7 * Math.PI * 2) < 0;
        m.t.yaw = 0;
        m.t.crouch = c;
        m.t.armL = [0.3 + 1.3 * c, 0.05];
        m.t.armR = [0.3 + 1.3 * c, 0.05];
        m.t.headPitch = -0.1 * c;
        m.t.mouth = rising && c < 0.6 ? 0.35 : 0;
        m.setExpression(c > 0.7 ? 'thinking' : 'happy');
        done = task.t > task.dur;
        break;
      }
      case 'dance': {
        // on the beat: little bounces, hips swaying, a step to each side,
        // arms swapping; the robot pops into sharp poses instead
        const beat = task.t * 2.2;
        const b = Math.floor(beat);
        if (!task.base) task.base = [m.c.x, m.c.z];
        const side = Math.floor(beat / 2) % 2 ? 1 : -1;
        [m.t.x, m.t.z] = inTerritory(task.base[0] + side * 0.25 * L.scale, task.base[1]);
        m.pace = 0.7;
        m.t.yaw = b % 16 >= 13 ? m.c.yaw + 1.3 : Math.sin((beat * Math.PI) / 4) * 0.35;
        m.t.hop = hopArc(task.t, 2.2, 0.05 * L.scale);
        if (m.spec.robot) {
          const poses = [[[1.57, 0], [0, 0]], [[0, 0], [1.57, 0]], [[1.57, 1.4], [1.57, 1.4]], [[2.9, 0.2], [0.2, 0]]];
          [m.t.armL, m.t.armR] = poses[b % 4];
          m.t.bend = 0;
          m.t.headTilt = b % 2 ? 0.2 : -0.2;
        } else {
          const up = b % 2;
          m.t.armL = up ? [2.6, 0.45] : [0.7, 0.7];
          m.t.armR = up ? [0.7, 0.7] : [2.6, 0.45];
          m.t.bend = Math.sin(beat * Math.PI) * 0.16;
          m.t.headTilt = Math.sin(beat * Math.PI) * 0.12;
        }
        m.happy = 0.3;
        m.setExpression(b % 6 < 3 ? 'laugh' : 'wink');
        done = task.t > task.dur;
        break;
      }
      case 'yoga': {
        // cross-legged on the floor, hands on the knees, eyes closed, slow
        // deep breaths
        const ending = task.t > task.dur - 1.2;
        m.t.yaw = 0;
        m.t.sit = ending ? 0 : 1;
        m.legSit = 1.1;
        m.t.spread = ending ? 0 : 0.55;
        m.t.armL = [0.55, 0.6];
        m.t.armR = [0.55, 0.6];
        m.t.eyes = task.t > 1 && !ending ? 0.04 : 1;
        m.breathRate = ending ? 1 : 0.5;
        m.breathDepth = ending ? 1 : 2.2;
        m.t.headPitch = 0.04;
        m.setExpression('smile');
        done = task.t > task.dur;
        break;
      }
      case 'juggle': {
        // keepy-uppy: the ball is dropped, then kicked up foot to foot
        if (!task.set) {
          task.set = true;
          if (B.on) {
            done = true;
            break;
          }
          m.t.yaw = 0;
          ballStart(m, 1.0 * L.scale);
          task.kicks = 0;
        }
        if (B.owner !== m) {
          done = true;
          break;
        }
        m.t.x = m.c.x;
        m.t.z = m.c.z;
        const fx = m.c.x + Math.sin(m.c.yaw) * 0.45 * L.scale;
        const fz = m.c.z + Math.cos(m.c.yaw) * 0.45 * L.scale;
        B.v.x += (fx - B.p.x) * 6 * dt; // little corrections keep it over the feet
        B.v.z += (fz - B.p.z) * 6 * dt;
        B.v.x *= Math.exp(-2 * dt);
        B.v.z *= Math.exp(-2 * dt);
        m.lookAt(B.p);
        if (task.t > task.dur) {
          // catch it to finish
          m.t.armL = [1.3, -0.3];
          m.t.armR = [1.3, -0.3];
          if (B.v.y < 0 && B.p.y < 1.3 * L.scale) {
            ballEnd();
            done = true;
          }
          break;
        }
        m.t.armL = [0.35, 0.75];
        m.t.armR = [0.35, 0.75];
        if (!task.kicking && B.v.y < 0 && B.p.y < 0.55 * L.scale) {
          task.kicking = 0.001;
          task.foot = task.kicks++ % 2;
        }
        if (task.kicking) {
          task.kicking += dt;
          const k = Math.sin(Math.min(1, task.kicking / 0.32) * Math.PI) * 0.7;
          if (task.foot) m.kickL = k;
          else m.kickR = k;
          if (!task.hit && task.kicking > 0.08) {
            task.hit = true;
            B.v.y = Math.sqrt(2 * GRAV * L.scale * rand(1.0, 1.7) * L.scale);
            B.v.x += rand(-0.3, 0.3);
            B.v.z += rand(-0.2, 0.2);
          }
          if (task.kicking > 0.32) {
            task.kicking = 0;
            task.hit = false;
            m.kickL = 0;
            m.kickR = 0;
          }
        }
        m.setExpression(task.kicks > 6 ? 'laugh' : 'happy');
        break;
      }
      case 'twirl': {
        // a happy spin on the spot with a little hop (someone clicked it)
        const spin = task.t < 1.25;
        m.t.yaw = spin ? m.c.yaw + 1.4 : 0;
        m.t.hop = spin ? hopArc(task.t, 1.6, 0.16 * L.scale) : 0;
        m.t.armL = [1.0, 0.9];
        m.t.armR = [1.0, 0.9];
        m.setExpression('laugh');
        m.happy = 0.6;
        m.t.mouth = 0.6;
        done = task.t > task.dur;
        break;
      }
      case 'sit':
      case 'laptop':
      case 'gamepad':
      case 'sleep': {
        const ending = task.t > task.dur - 0.6;
        m.t.sit = ending ? 0 : 1;
        m.t.yaw = task.type === 'laptop' || task.type === 'gamepad' ? 0 : m.t.yaw;
        m.prop = task.type === 'gamepad' && !ending ? 'gamepad' : 'none';
        if (task.type === 'gamepad') gamePose(m, task.t);
        else if (task.type === 'laptop') {
          m.t.sit = 1;
          laptopPose(m, task, dt);
        } else if (task.type === 'sleep') {
          sleepPose(m, task, dt, 'floor');
          if (!ending) m.t.sit = m.t.lie > 0.5 ? 0.65 : 1;
        } else {
          m.t.armL = [0.5, -0.05];
          m.t.armR = [0.5, -0.05];
          m.setExpression('happy');
        }
        done = task.t > task.dur;
        break;
      }
      case 'coffee': {
        m.prop = task.t < task.dur - 0.3 ? 'coffee' : 'none';
        const sip = Math.floor(task.t / 2) % 2 === 1 && task.t % 2 < 0.9;
        m.t.armR = sip ? [2.25, -0.55] : [1.35, -0.25];
        m.t.headPitch = sip ? -0.12 : 0;
        m.setExpression(sip ? 'laugh' : 'happy');
        done = task.t > task.dur;
        break;
      }
      case 'read':
      case 'eat': {
        const ending = task.t > task.dur - 0.6;
        m.t.sit = ending ? 0 : 1;
        m.t.yaw = 0;
        m.prop = ending ? 'none' : task.type === 'read' ? 'book' : 'bowl';
        m.t.headYaw = 0;
        if (task.type === 'read') {
          m.t.armL = [0.95, -0.35];
          m.t.armR = [0.95, -0.35];
          m.t.headPitch = 0.34;
          m.setExpression(Math.floor(task.t / 2.4) % 3 === 2 ? 'surprised' : 'smile');
        } else {
          const bite = task.t % 1.6 < 0.7;
          m.t.armL = [0.9, -0.35];
          m.t.armR = bite ? [1.95, -0.55] : [1.0, -0.3];
          m.t.headPitch = bite ? 0.05 : 0.25;
          m.t.mouth = bite ? 0.7 : 0;
          m.setExpression(bite ? 'happy' : 'laugh');
        }
        done = task.t > task.dur;
        break;
      }
      case 'skate':
      case 'run': {
        // laps of the glowing ring: on a skateboard (arms out for balance,
        // leaning into the curve) or jogging (the rig's running gait)
        const skate = task.type === 'skate';
        m.prop = skate ? 'skate' : 'none';
        if (skate) {
          m.t.armL = [0.4, 0.9];
          m.t.armR = [0.4, 0.9];
        } else m.neutralArms();
        m.setExpression(task.t > 0.4 ? (skate ? 'laugh' : 'happy') : 'happy');
        if (!skate) m.t.mouth = task.t > task.dur * 0.5 ? 0.3 : 0.1;
        if (!task.set) {
          task.set = true;
          task.dir = Math.random() < 0.5 ? 1 : -1;
          task.ang = Math.atan2(m.c.x - ringC.x, m.c.z - ringC.z);
          task.pace = m.pace;
        }
        m.pace = skate ? 1.8 : 2.3;
        const ending = task.t > task.dur;
        if (!ending) {
          task.ang += (task.dir * m.speed * dt) / ringR;
          const ahead = task.ang + task.dir * 0.35;
          m.t.x = ringC.x + Math.sin(ahead) * ringR;
          m.t.z = ringC.z + Math.cos(ahead) * ringR;
          m.t.lean = skate ? 0.06 : 0;
          m.t.headTilt = skate ? -task.dir * 0.12 : 0;
        } else if (!task.stop) {
          task.stop = true;
          m.t.x = m.c.x + Math.sin(m.c.yaw) * 0.8;
          m.t.z = m.c.z + Math.cos(m.c.yaw) * 0.8;
        }
        done = ending && (Math.hypot(m.t.x - m.c.x, m.t.z - m.c.z) < 0.05 * L.scale || task.t > task.dur + 2);
        if (ending) m.pace = task.pace;
        if (done) m.t.lean = 0;
        break;
      }
      case 'thumbs': {
        m.t.yaw = 0;
        m.lookAt(new THREE.Vector3(0, 1.5 * L.scale, 30));
        m.t.armR = [1.55, 0.35];
        m.setExpression('wink');
        if (!task.said) {
          task.said = true;
          m.say('Nice!');
        }
        m.bubbleOn = task.t > 0.3 && task.t < 1.6;
        done = task.t > task.dur;
        break;
      }
      case 'happy': {
        // smiling, a small bounce, wings/arms slightly raised
        m.t.yaw = 0;
        m.lookAt(new THREE.Vector3(0, 1.5 * L.scale, 30));
        m.setExpression(task.t % 2.4 < 1.6 ? 'happy' : 'smile');
        m.happy = 0.35;
        m.t.hop = hopArc(task.t, 1.4, 0.06 * L.scale);
        m.t.armL = [0.55, 0.35];
        m.t.armR = [0.55, 0.35];
        done = task.t > task.dur;
        break;
      }
      case 'surprised': {
        m.setExpression('surprised');
        m.t.lean = -0.08;
        m.t.headPitch = -0.08;
        m.t.mouth = 0.35;
        m.t.armL = [0.9, 0.5];
        m.t.armR = [0.9, 0.5];
        done = task.t > task.dur;
        break;
      }
      case 'confused': {
        // subtle: a tilt and a small "hmm?" shake, not a big gesture
        m.t.headYaw = task.t < 0.9 ? Math.sin(task.t * 9) * 0.16 * (1 - task.t / 0.9) : 0;
        m.t.headTilt = 0.32;
        if (task.t < 0.8) {
          // a small shrug before the hand-to-chin
          m.t.armL = [0.35, 0.55];
          m.t.armR = [0.35, 0.55];
          m.setExpression('thinking');
          done = false;
          break;
        }
        m.t.armR = [2.05, -0.55];
        m.setExpression('thinking');
        m.say('?');
        m.bubbleOn = task.t > 0.3 && task.t < task.dur - 0.3;
        done = task.t > task.dur;
        break;
      }
      case 'celebrate': {
        m.t.yaw = 0;
        m.t.armL = [2.8, 0.55];
        m.t.armR = [2.8, 0.55];
        m.setExpression('laugh');
        m.happy = 1;
        m.t.hop = hopArc(task.t, 7 / Math.PI, 0.28 * L.scale);
        m.t.mouth = 0.9;
        m.say('Yay!');
        m.bubbleOn = task.t < task.dur - 0.3;
        done = task.t > task.dur;
        break;
      }
      case 'phone':
        phonePose(m, task, dt, false);
        done = task.t > task.dur;
        break;
      case 'carrot': {
        m.t.yaw = 0;
        m.prop = task.t < task.dur - 0.3 ? 'carrot' : 'none';
        m.t.armL = [1.2, -0.6];
        m.t.armR = [1.2, -0.6];
        m.t.headTilt = 0.18;
        m.setExpression('laugh');
        m.happy = 0.4;
        done = task.t > task.dur;
        break;
      }
      case 'cheer': {
        m.t.yaw = 0;
        m.prop = task.t < task.dur - 0.3 ? 'cheer' : 'none';
        const up = Math.sin(task.t * 6) > 0;
        m.t.armL = up ? [2.8, 0.55] : [1.6, 0.8];
        m.t.armR = up ? [1.6, 0.8] : [2.8, 0.55];
        m.t.hop = hopArc(task.t, 6 / Math.PI, 0.12 * L.scale);
        m.setExpression('laugh');
        m.say('Go!');
        m.bubbleOn = task.t > 0.4 && task.t < 2;
        done = task.t > task.dur;
        break;
      }
      case 'music': {
        m.prop = task.t < task.dur - 0.3 ? 'music' : 'none';
        m.nod = 1;
        m.t.headTilt = Math.sin(task.t * 3.5) * 0.12;
        m.setExpression(Math.floor(task.t / 2) % 2 ? 'wink' : 'happy');
        m.say('\u266A');
        m.bubbleOn = task.t % 2.4 < 1.3;
        done = task.t > task.dur;
        break;
      }
      case 'cool': {
        // sunglasses on, arms crossed
        m.t.yaw = 0;
        m.prop = task.t < task.dur - 0.3 ? 'shades' : 'none';
        m.t.armL = [1.25, -0.72];
        m.t.armR = [1.3, -0.68];
        m.t.headTilt = 0.1;
        m.setExpression('happy');
        if (!task.said) {
          task.said = true;
          m.say('Cool');
        }
        m.bubbleOn = task.t > 0.5 && task.t < 1.8;
        done = task.t > task.dur;
        break;
      }
      case 'love': {
        m.t.yaw = 0;
        m.t.armL = [1.7, -0.45];
        m.t.armR = [1.7, -0.45];
        m.setExpression('love');
        m.happy = 0.3;
        m.say('\u2764');
        m.bubbleOn = task.t > 0.3 && task.t < task.dur - 0.3;
        done = task.t > task.dur;
        break;
      }
      case 'cry': {
        // a little sniff, then cheer up
        const better = task.t > task.dur * 0.6;
        m.setExpression(better ? 'happy' : 'cry');
        m.t.armR = better ? [0, 0] : [2.1, -0.5];
        m.t.headPitch = better ? 0 : 0.15;
        done = task.t > task.dur;
        break;
      }
      case 'tablet': {
        m.t.yaw = 0;
        m.prop = task.t < task.dur - 0.3 ? 'tablet' : 'none';
        m.t.armL = [1.25, -0.3];
        m.t.armR = [1.25, -0.3];
        m.t.headPitch = 0.28;
        m.t.headYaw = 0;
        m.setExpression(Math.floor(task.t / 2) % 2 ? 'surprised' : 'happy');
        done = task.t > task.dur;
        break;
      }
      case 'think': {
        // paw on the chin, eyes up
        m.t.armR = [2.05, -0.55];
        m.t.headTilt = 0.16;
        m.t.headPitch = -0.12;
        m.t.eyeX = 0.6;
        m.t.eyeY = 0.8;
        m.setExpression('thinking');
        if (task.t > 0.6 && !task.said) {
          task.said = true;
          m.say('Hmm');
        }
        m.bubbleOn = task.t > 0.6 && task.t < 2;
        done = task.t > task.dur;
        break;
      }
      case 'excited': {
        m.t.yaw = 0;
        m.t.armL = [2.75, 0.5];
        m.t.armR = [2.75, 0.5];
        m.setExpression('laugh');
        m.happy = 1;
        m.t.hop = hopArc(task.t, 8 / Math.PI, 0.22 * L.scale);
        m.t.mouth = 0.8;
        done = task.t > task.dur;
        break;
      }
      case 'point': {
        const p = world('card');
        if (p) {
          m.t.yaw = clamp(facing(m, p.x, p.z), -0.6, 0.6);
          m.lookAt(p);
        }
        m.t.armR = [2.2, 0.25];
        m.setExpression('happy');
        done = task.t > task.dur;
        break;
      }
      case 'lookMate': {
        const o = task.mate && task.mate !== m ? task.mate : null;
        if (o) {
          m.t.yaw = facing(m, o.c.x, o.c.z) * 0.7;
          m.lookAt(headPoint(o));
        }
        m.setExpression('happy');
        m.nod = 0.4;
        done = task.t > task.dur;
        break;
      }
      case 'lookUser': {
        // the visitor has been still a while: one mascot looks out at them
        m.t.yaw = 0;
        m.lookAt(new THREE.Vector3(camera.position.x, camera.position.y, camera.position.z));
        m.setExpression(task.t > 0.6 ? 'smile' : null);
        m.t.headTilt = task.t > 0.6 ? 0.1 : 0;
        done = task.t > task.dur;
        break;
      }
      case 'lookCard': {
        const p = world(task.target || 'card');
        if (p) {
          m.t.yaw = clamp(facing(m, p.x, p.z), -0.6, 0.6);
          m.lookAt(p);
        }
        done = task.t > task.dur;
        break;
      }
      case 'talk':
      case 'wave':
      case 'highfive':
      case 'game':
      case 'ball':
      case 'hug': {
        if (!partner) {
          done = true;
          break;
        }
        if (task.type === 'ball') {
          ballGame(m, task, partner, partnerReady, dt);
          done = !!task.done;
          break;
        }
        m.t.yaw = facing(m, partner.c.x, partner.c.z);
        m.lookAt(headPoint(partner));
        // arrived: plant the feet — talking happens standing still
        m.t.x = m.c.x;
        m.t.z = m.c.z;
        if (!partnerReady) {
          task.t = 0; // wait for the partner to arrive
          task.waited = (task.waited || 0) + dt;
          done = task.waited > 6;
          break;
        }
        if (task.type === 'game') {
          // side by side on the floor, controllers out; at the end one
          // wins (arms up) and the other groans, then laughs
          const ending = task.t > task.dur - 1.8;
          m.t.yaw = task.side === 0 ? 0.3 : -0.3;
          m.t.sit = 1;
          m.prop = ending ? 'none' : 'gamepad';
          if (!ending) gamePose(m, task.t + task.side * 0.7);
          else if (task.win) {
            m.t.armL = [2.6, 0.5];
            m.t.armR = [2.6, 0.5];
            m.setExpression('laugh');
            m.happy = 0.8;
            m.t.mouth = 0.8;
            m.t.headPitch = -0.1;
          } else {
            const groan = task.t < task.dur - 0.9;
            m.t.armL = groan ? [0.6, -0.2] : [0.5, 0];
            m.t.armR = groan ? [2.0, -0.5] : [0.5, 0];
            m.setExpression(groan ? 'cry' : 'laugh');
            m.t.headPitch = groan ? 0.2 : 0;
            m.lookAt(headPoint(partner));
          }
          done = task.t > task.dur;
        } else if (task.type === 'talk') {
          const n = Math.floor(task.t / 1.4);
          const turn = n % 2 === task.side;
          if (turn && task.said !== n) {
            task.said = n;
            m.say(pick(CHAT));
          }
          m.talk = turn ? 1 : 0;
          m.nod = turn ? 0.25 : 0.6; // the listener nods, the speaker bobs a little
          m.t.headTilt = turn ? Math.sin(task.t * 1.7) * 0.06 : (task.side ? -0.08 : 0.08);
          // speaker beams or laughs; the listener smiles, sometimes winks
          m.setExpression(turn ? (n % 3 === 2 ? 'laugh' : 'happy') : n % 4 === 1 ? 'wink' : null);
          // talk with the hands
          m.t.armR = turn ? [0.7 + Math.sin(task.t * 5) * 0.35, 0.25] : [0, 0];
          m.t.armL = turn && n % 3 === 0 ? [0.5 + Math.sin(task.t * 4) * 0.25, 0.2] : [0, 0];
          m.t.mouth = turn ? 0.2 : 0.05;
          m.happy = turn ? 0.15 : 0;
          m.bubbleOn = turn && task.t % 1.4 < 1.1;
          done = task.t > task.dur;
        } else if (task.type === 'wave') {
          const on = task.t < task.dur - 0.4;
          if (on && !task.said) {
            task.said = true;
            m.say(pick(HELLO));
          }
          m.t.armR = on ? [2.7, 0.35] : [0, 0];
          m.wave = on ? 1 : 0;
          m.t.mouth = on ? 0.5 : 0;
          m.talk = on ? 0.6 : 0;
          m.setExpression(on ? 'happy' : null);
          m.bubbleOn = on && task.t < 1.4;
          done = task.t > task.dur;
        } else if (task.type === 'highfive') {
          const arm = task.side === 0 ? 'armR' : 'armL';
          if (task.t < 1.3) m.t[arm] = [2.75, 0.05];
          if (task.t > 0.55 && task.t < 0.75) [m.t.x, m.t.z] = besideOf(m, partner, 1.18);
          if (task.t > 0.7 && task.t < 1.1) {
            m.setExpression('laugh');
            m.happy = 1;
            m.t.mouth = 0.8;
            m.t.hop = 0.12 * L.scale;
          } else {
            m.happy = 0;
            m.t.hop = 0;
          }
          if (task.t > 1.3) {
            m.neutralArms();
            m.t.mouth = 0;
          }
          done = task.t > 1.8;
        } else if (task.type === 'hug') {
          const close = task.t > 0.3 && task.t < task.dur - 0.5;
          if (close) [m.t.x, m.t.z] = besideOf(m, partner, 1.16);
          m.t.armL = close ? [1.35, -0.55] : [0, 0];
          m.t.armR = close ? [1.35, -0.55] : [0, 0];
          m.setExpression(close ? 'laugh' : null);
          m.t.headTilt = close ? (m.c.x < partner.c.x ? -0.18 : 0.18) : 0;
          m.happy = close ? 0.4 : 0;
          done = task.t > task.dur;
        }
        break;
      }
      default:
        done = true;
    }
    if (done) {
      m.talk = 0;
      m.nod = 0;
      m.wave = 0;
      m.happy = 0;
      m.bubbleOn = false;
      m.t.mouth = 0;
      m.t.hop = 0;
      m.t.eyes = 1;
      m.t.headTilt = 0;
      m.t.sit = 0;
      m.t.lean = 0;
      m.kick = 0;
      m.t.lie = 0;
      m.t.recline = 0;
      m.t.spread = 0;
      m.t.bend = 0;
      m.t.crouch = 0;
      m.kickL = 0;
      m.kickR = 0;
      m.breathRate = 1;
      m.breathDepth = 1;
      if (!m.perch) m.legSit = 1.45;
      m.prop = 'none';
      m.setExpression(null);
      if (task.type !== 'idle') m.neutralArms();
      m.task = null;
    }
  }

  // ─── Director: controlled randomness for normal mode ──────────────
  let nextBeat = 1.2;
  let pairId = 0;
  // Nearby mascots, by distance on the floor.
  function neighbours(m) {
    return active
      .filter((o) => o !== m && o !== googleOne)
      .sort((a, b) => Math.hypot(a.c.x - m.c.x, a.c.z - m.c.z) - Math.hypot(b.c.x - m.c.x, b.c.z - m.c.z))
      .slice(0, 3);
  }
  // A spot `gap` body-widths from `partner`, on the side `m` is coming from.
  function besideOf(m, partner, gap) {
    let ux = m.c.x - partner.c.x;
    let uz = m.c.z - partner.c.z;
    const d = Math.hypot(ux, uz) || 1;
    ux /= d;
    uz /= d;
    return inTerritory(partner.c.x + ux * gap * L.scale, partner.c.z + uz * gap * L.scale);
  }
  const free = (m) => m !== googleOne && !m.queue.length && (!m.task || m.task.type === 'idle');

  // ─── Furniture ────────────────────────────────────────────────────
  // A spot is taken while someone is on it or on the way to it (checked
  // live, so a plan that got interrupted frees it again).
  function spotFree(s) {
    const o = s.taken;
    if (!o || !active.includes(o)) return true;
    const using = o.perch?.spot === s || (o.task?.type === 'perch' && o.task.spot === s) || o.queue.some((q) => q.spot === s);
    if (!using) s.taken = null;
    return !using;
  }
  // Send `m` to a piece of furniture (a given one, or one it likes).
  function goToSpot(m, want = null, act = null) {
    let s = want;
    if (!s) {
      const pool = spots.filter((x) => x.on && spotFree(x));
      const liked = pool.filter((x) => m.persona.likes?.includes(x.kind));
      if (m.persona.strict && !liked.length) return false;
      s = pick(liked.length && (m.persona.strict || Math.random() < 0.75) ? liked : pool);
    }
    if (!s || !spotFree(s)) return false;
    const acts = SPOT_ACTS[s.kind];
    const fav = acts.filter((a) => m.persona.acts.includes(a));
    s.taken = m;
    m.queue = [{ type: 'perch', spot: s, act: act || pick(fav.length && Math.random() < 0.6 ? fav : acts), dur: s.kind === 'chair' ? rand(12, 20) : rand(8, 16) }];
    m.task = null;
    return true;
  }
  // Two sit down side by side on the floor and play a game.
  function startGame(a, b) {
    const [l, r] = a.c.x < b.c.x ? [a, b] : [b, a];
    const gap = 1.0 * L.scale;
    const anchorOne = l.anchor ? l : r.anchor ? r : null;
    let cx;
    let cz;
    if (anchorOne) {
      cx = anchorOne.c.x + (anchorOne === l ? gap : -gap);
      cz = anchorOne.c.z;
    } else [cx, cz] = inTerritory((l.c.x + r.c.x) / 2, (l.c.z + r.c.z) / 2);
    const spotL = anchorOne === l ? [l.c.x, l.c.z] : inTerritory(cx - gap, cz);
    const spotR = anchorOne === r ? [r.c.x, r.c.z] : inTerritory(cx + gap, cz);
    const id = ++pairId;
    const dur = rand(7, 10);
    const win = Math.random() < 0.5;
    const leaveL = l.anchor ? [l.home.x, l.home.z] : openSpot(l, 0.8);
    const leaveR = r.anchor ? [r.home.x, r.home.z] : openSpot(r, 0.8);
    l.queue.push({ type: 'walk', x: spotL[0], z: spotL[1] }, { type: 'game', partner: r, pairId: id, dur, side: 0, win }, { type: 'walk', x: leaveL[0], z: leaveL[1] });
    r.queue.push({ type: 'walk', x: spotR[0], z: spotR[1] }, { type: 'game', partner: l, pairId: id, dur, side: 1, win: !win }, { type: 'walk', x: leaveR[0], z: leaveR[1] });
    l.task = null;
    r.task = null;
  }
  // Two pass a ball back and forth, ~4.5 apart.
  function startBall(a, b) {
    const [l, r] = a.c.x < b.c.x ? [a, b] : [b, a];
    const half = 2.25 * L.scale;
    let spotL;
    let spotR;
    if (l.anchor || r.anchor) {
      const an = l.anchor ? l : r;
      const other = inTerritory(an.c.x + (an === l ? 2 : -2) * half, an.c.z);
      spotL = an === l ? [l.c.x, l.c.z] : other;
      spotR = an === r ? [r.c.x, r.c.z] : other;
    } else {
      const [cx, cz] = inTerritory((l.c.x + r.c.x) / 2, (l.c.z + r.c.z) / 2);
      spotL = inTerritory(cx - half, cz);
      spotR = inTerritory(cx + half, cz);
    }
    const id = ++pairId;
    const dur = rand(12, 18);
    const leaveL = l.anchor ? [l.home.x, l.home.z] : openSpot(l, 0.8);
    const leaveR = r.anchor ? [r.home.x, r.home.z] : openSpot(r, 0.8);
    l.queue.push({ type: 'walk', x: spotL[0], z: spotL[1] }, { type: 'ball', partner: r, pairId: id, dur, side: 0 }, { type: 'walk', x: leaveL[0], z: leaveL[1] });
    r.queue.push({ type: 'walk', x: spotR[0], z: spotR[1] }, { type: 'ball', partner: l, pairId: id, dur, side: 1 }, { type: 'walk', x: leaveR[0], z: leaveR[1] });
    l.task = null;
    r.task = null;
  }
  const ringOnScreen = () => vis.u0 < 0.17 && vis.u1 > 0.82;

  function direct(dt) {
    nextBeat -= dt;
    if (nextBeat > 0) return;
    nextBeat = lively ? rand(0.5, 1.2) : rand(0.9, 2.1);
    const idle = active.filter(free);
    if (!idle.length) return;
    const busyPairs = active.filter((m) => m.task?.partner || m.queue.some((q) => q.partner)).length / 2;
    const m = pick(idle);
    const W = m.persona.w;
    const tot = W.pair + W.greet + W.act + (W.spot || 0) + W.wander + W.look + W.home;
    let roll = Math.random() * tot;
    const choose = (k) => (roll -= W[k]) < 0;
    // anchored mascots that have strayed always come back first
    if (m.anchor && Math.hypot(m.c.x - m.home.x, m.c.z - m.home.z) > 0.15 * L.scale) {
      m.queue.push({ type: 'walk', x: m.home.x, z: m.home.z });
      m.task = null;
      return;
    }
    const pairChosen = choose('pair');
    if (pairChosen && busyPairs < 3) {
      // Pair up: meet (keeping a comfortable distance), interact, separate.
      const near = neighbours(m).filter((o) => idle.includes(o) && Math.hypot(o.c.x - m.c.x, o.c.z - m.c.z) < 4.2 * L.scale);
      if (near.length) {
        const o = pick(near);
        // conversations are body language at a comfortable distance — no contact
        const kind = pick(['talk', 'talk', 'talk', 'wave', 'game', 'game', 'ball', 'ball']);
        if (kind === 'game') {
          startGame(m, o);
          return;
        }
        if (kind === 'ball' && !B.on) {
          startBall(m, o);
          return;
        }
        // Half the distance between them; heads are ~1.1 wide, so never closer.
        const gap = (kind === 'talk' ? 0.85 : 0.95) * L.scale;
        const [a, b] = m.c.x < o.c.x ? [m, o] : [o, m];
        // an anchored mascot (the robot) stays put; the other comes to it
        const anchorOne = a.anchor ? a : b.anchor ? b : null;
        const [mx, mz] = anchorOne ? [anchorOne.c.x + (anchorOne === a ? 1 : -1) * gap, anchorOne.c.z] : inTerritory((a.c.x + b.c.x) / 2, (a.c.z + b.c.z) / 2);
        let ux = b.c.x - a.c.x;
        let uz = b.c.z - a.c.z;
        const ud = Math.hypot(ux, uz) || 1;
        ux /= ud;
        uz /= ud;
        const id = ++pairId;
        const dur = kind === 'talk' ? rand(4.5, 7.5) : kind === 'hug' ? 2.6 : kind === 'wave' ? 2.4 : 2;
        const leaveA = a.anchor ? [a.home.x, a.home.z] : openSpot(a, 0.8);
        const leaveB = b.anchor ? [b.home.x, b.home.z] : openSpot(b, 0.8);
        const spotA = a.anchor ? [a.c.x, a.c.z] : [mx - ux * gap, mz - uz * gap];
        const spotB = b.anchor ? [b.c.x, b.c.z] : anchorOne ? [mx, mz] : [mx + ux * gap, mz + uz * gap];
        if (anchorOne === b) [spotA[0], spotA[1]] = [mx, mz];
        a.queue.push({ type: 'walk', x: spotA[0], z: spotA[1] }, { type: kind, partner: b, pairId: id, dur, side: 0 }, { type: 'walk', x: leaveA[0], z: leaveA[1] });
        b.queue.push({ type: 'walk', x: spotB[0], z: spotB[1] }, { type: kind, partner: a, pairId: id, dur, side: 1 }, { type: 'walk', x: leaveB[0], z: leaveB[1] });
        a.task = null;
        b.task = null;
        return;
      }
    }
    if (pairChosen || choose('greet')) {
      m.queue.push({ type: lively && Math.random() < 0.35 ? 'excited' : 'greet', dur: rand(2.2, 3) });
      m.task = null;
      return;
    }
    if (choose('act')) {
      let kind = pick(m.persona.acts);
      if ((kind === 'skate' || kind === 'run') && (!ringOnScreen() || m.anchor)) kind = 'stretch';
      if (kind === 'juggle' && B.on) kind = 'jacks';
      const [a, b] = ACT_DUR[kind] || [2.5, 3.5];
      m.queue.push({ type: kind, dur: rand(a, b) });
      m.task = null;
      return;
    }
    if (choose('spot') && goToSpot(m)) return;
    if (choose('wander') && !m.anchor) {
      // an open spot anywhere on the floor (sometimes far back, behind the card)
      const [x, z] = openSpot(m);
      m.queue.push({ type: 'walk', x, z });
      m.task = null;
      return;
    }
    if (choose('look')) {
      m.queue.push({ type: 'lookCard', dur: rand(1.5, 2.8) });
      m.task = null;
      return;
    }
    // drift back toward home now and then, so the group keeps its shape
    m.queue.push({ type: 'walk', x: m.home.x, z: m.home.z });
    m.task = null;
  }

  // ─── Email / password behaviour ───────────────────────────────────
  // (on the furniture they stay seated and just look)
  const standUp = (m) => {
    if (!m.perch) m.t.sit = 0;
    m.prop = 'none';
    m.kick = 0;
    m.t.lie = 0;
    m.t.recline = 0;
    m.t.crouch = 0;
    m.t.spread = 0;
    m.t.bend = 0;
    m.breathRate = 1;
    m.breathDepth = 1;
  };
  // climbing on or off furniture finishes before anything else
  const climbing = (m) => m.task && (m.task.type === 'getDown' || (m.task.type === 'perch' && m.task.phase === 'climb'));

  function runEmail(m, dt) {
    if (modeT < m.noticeAt || !m.watches || climbing(m)) return runTask(m, dt);
    standUp(m);
    m.setExpression(m === pointer ? 'happy' : m.curious ? 'surprised' : null);
    m.t.x = m.c.x;
    m.t.z = m.c.z;
    m.talk = 0;
    m.bubbleOn = false;
    const caret = world('caret') || world('email');
    if (!caret) return;
    if (m.reactUntil > clock && m.reactTo) {
      m.t.yaw = facing(m, m.reactTo.c.x, m.reactTo.c.z) * 0.6;
      m.lookAt(headPoint(m.reactTo));
      m.nod = 0.8;
      m.t.mouth = 0.4;
      return;
    }
    m.nod = 0;
    m.t.mouth = m.curious ? 0.15 : 0;
    m.t.yaw = clamp(facing(m, caret.x, caret.z), -0.9, 0.9);
    m.lookAt(caret);
    m.t.lean = m.curious ? 0.2 : 0.06;
    m.t.eyes = 1;
    if (m === pointer) {
      m.t.armR = [2.35, 0.25];
      m.t.headTilt = -0.12;
    } else m.neutralArms();
  }

  function runPassword(m, dt) {
    if (modeT < m.noticeAt || climbing(m)) return runTask(m, dt);
    standUp(m);
    m.setExpression('smile');
    m.t.x = m.c.x;
    m.t.z = m.c.z;
    m.talk = 0;
    m.nod = 0;
    m.bubbleOn = false;
    const field = world('password');
    const glance = modeT < m.noticeAt + 0.45;
    if (glance && field) {
      m.lookAt(field);
      m.t.yaw = clamp(facing(m, field.x, field.z), -0.8, 0.8);
      return;
    }
    // Gentle, varied privacy: close eyes · turn away · cover eyes · look down.
    const away = field ? (m.c.x < field.x ? -1 : 1) : 1;
    const style = m.pwStyle || 'close';
    m.t.eyeX = 0;
    m.t.eyeY = style === 'down' ? -1 : 0;
    m.t.lean = 0.03;
    m.t.mouth = 0;
    m.t.eyes = style === 'down' ? 0.45 : 0.04;
    m.t.yaw = style === 'away' ? away * 0.6 : clamp(m.t.yaw, -0.25, 0.25);
    m.t.headYaw = style === 'away' ? away * 0.22 : 0;
    m.t.headPitch = style === 'down' ? 0.34 : 0.16;
    m.t.headTilt = style === 'close' ? away * 0.06 : 0;
    if (style === 'cover') {
      m.t.armL = [2.45, -0.62];
      m.t.armR = [2.45, -0.62];
    } else m.neutralArms();
  }

  // ─── Social login: present a token from the hoodie pocket ─────────
  function runPresent(m, dt) {
    const g = m.g;
    g.t += dt;
    const btn = world(g.provider, 1.5 * L.scale) || world('card', 1.5 * L.scale);
    const next = (phase) => {
      g.phase = phase;
      g.t = 0;
    };
    m.talk = 0;
    m.bubbleOn = false;
    standUp(m);
    const lookBtn = () => btn && m.lookAt(btn);

    switch (g.phase) {
      case 'notice': // stop, look at the button, a small "oh"
        m.t.x = m.c.x;
        m.t.z = m.c.z;
        m.setExpression('surprised');
        lookBtn();
        m.t.headTilt = 0.1;
        if (g.t > 0.6) next('approach');
        break;
      case 'approach': { // walk to a comfortable spot in front of the card
        m.setExpression('happy');
        m.t.headTilt = 0;
        // just in front of the card, under the button
        const r = targets[g.provider] || targets.card;
        const u = r ? vis.u0 + ((r.x + r.w / 2) / L.w) * (vis.u1 - vis.u0) : 0.5;
        const p = floorAt(u, 0.79);
        const [tx, tz] = inTerritory(p.x, p.z);
        m.t.x = tx;
        m.t.z = tz;
        if (Math.hypot(tx - m.c.x, tz - m.c.z) < 0.08 * L.scale || g.t > 9) next('reach');
        break;
      }
      case 'reach': // turn to the card, hand into the hoodie pocket
        m.t.x = m.c.x;
        m.t.z = m.c.z;
        m.t.yaw = btn ? clamp(Math.atan2(btn.x - m.c.x, 6), -0.5, 0.5) : 0;
        lookBtn();
        m.t.armR = [0.55, -0.45];
        m.t.headPitch = 0.12;
        if (g.t > 0.55) next('draw');
        break;
      case 'draw': // the token comes out and is lifted toward the button
        m.prop = 'token';
        m.t.armR = [1.95, 0.12];
        m.t.headPitch = 0;
        lookBtn();
        if (g.t > 0.5) {
          if (!g.touched) {
            g.touched = true;
            if (g.provider === 'google') onGoogleTouch?.();
            onSocialPresent?.(g.provider);
          }
          next('present');
        }
        break;
      case 'present': // hold it up, a small presenting nod
        m.prop = 'token';
        m.t.armR = [1.95 + Math.sin(g.t * 3) * 0.04, 0.12];
        m.t.armL = [0.35, 0.3];
        m.setExpression('happy');
        m.nod = g.t > 0.3 && g.t < 0.9 ? 0.5 : 0;
        lookBtn();
        if (g.t > 1.15) next('stow');
        break;
      case 'stow': // back into the pocket
        m.nod = 0;
        m.t.armR = [0.55, -0.45];
        m.t.armL = [0, 0];
        m.prop = g.t < 0.35 ? 'token' : 'none';
        if (g.t > 0.6) next('return');
        break;
      case 'return': // walk back to where it was
        m.neutralArms();
        m.setExpression(null);
        m.t.headYaw = 0;
        m.t.headPitch = 0;
        [m.t.x, m.t.z] = inTerritory(m.anchor ? m.home.x : g.from.x, m.anchor ? m.home.z : g.from.z);
        if (Math.hypot(m.t.x - m.c.x, m.t.z - m.c.z) < 0.06 * L.scale || g.t > 10) {
          m.g = null;
          googleOne = null;
          m.task = null;
        }
        break;
      default:
        break;
    }
  }

  // Nearby mascots glance over at the presenter; the rest carry on.
  function watchGoogle(m) {
    const g = googleOne.g;
    if (!g || g.phase === 'return' || g.phase === 'approach' || mode !== 'normal') return false;
    if (Math.hypot(m.c.x - googleOne.c.x, m.c.z - googleOne.c.z) > 3.2 * L.scale) return false;
    if (m.task && m.task.type !== 'idle') return false;
    m.lookAt(headPoint(googleOne));
    m.setExpression(g.phase === 'present' ? 'happy' : null);
    return true;
  }

  // ─── Steering: walk around whoever is in the way ───────────────────
  // For each mascot on the move, anyone ahead within a couple of body
  // widths adds a sideways nudge (away from them, stronger the closer and
  // more directly ahead they are). Mascot.update() blends it into the
  // heading, so paths curve smoothly round each other instead of colliding.
  function steer() {
    const R = 3.0 * L.scale;
    for (const m of active) {
      m.avoid.x = 0;
      m.avoid.z = 0;
      const dx = m.t.x - m.c.x;
      const dz = m.t.z - m.c.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.4 * L.scale || m.perch) continue;
      const fx = dx / dist;
      const fz = dz / dist;
      for (const o of active) {
        if (o === m || o.perch) continue; // up on the furniture: not in the way
        const rx = o.c.x - m.c.x;
        const rz = o.c.z - m.c.z;
        const d = Math.hypot(rx, rz);
        if (spacing(rx, rz) > R || d < 1e-4 || d > dist + 0.8 * L.scale) continue;
        const ahead = (rx * fx + rz * fz) / d;
        if (ahead < 0.15) continue;
        let px = fz;
        let pz = -fx;
        if (px * rx + pz * rz > 0) {
          px = -px;
          pz = -pz;
        }
        const k = ahead * Math.max(0, 1 - spacing(rx, rz) / R) ** 1.4 * 2.0;
        m.avoid.x += px * k;
        m.avoid.z += pz * k;
      }
    }
  }

  // ─── Personal space: never pass through each other ────────────────
  // Heads are ~1.1 units wide, so bodies keep at least that far apart in
  // x/z (walking past means stepping around). Both the position and the
  // resting target move, so nobody fights their way back in.
  function separate() {
    const min = 1.55 * L.scale; // personal space: ~1.4× the widest head
    for (let i = 0; i < active.length; i++) {
      for (let j = i + 1; j < active.length; j++) {
        const a = active[i];
        const b = active[j];
        if (a.perch || b.perch) continue;
        const dx = b.c.x - a.c.x;
        const dz = b.c.z - a.c.z;
        const d = spacing(dx, dz);
        if (d >= min) continue;
        let nx = d > 1e-4 ? dx / d : 1;
        let nz = d > 1e-4 ? (dz * DEPTH_W) / d : 0;
        // lined up front-to-back: spread them sideways too, so both stay visible
        if (Math.abs(dx) < min * 0.35) {
          nx += (dx >= 0 ? 1 : -1) * 0.7;
          const n = Math.hypot(nx, nz) || 1;
          nx /= n;
          nz /= n;
        }
        const push = (min - d) * 0.5;
        const px = nx * push;
        const pz = (nz * push) / DEPTH_W;
        for (const [m, sgn] of [[a, -1], [b, 1]]) {
          [m.c.x, m.c.z] = inTerritory(m.c.x + px * sgn, m.c.z + pz * sgn);
          if (m.task?.type !== 'walk') [m.t.x, m.t.z] = inTerritory(m.t.x + px * sgn, m.t.z + pz * sgn);
        }
      }
    }
  }

  // ─── Public states & reactions ───────────────────────────────────
  function pickWho(who) {
    if (who === 'all') return [...active];
    if (typeof who === 'number') return active[who] ? [active[who]] : [];
    if (typeof who === 'string' && who !== 'one') return active.filter((m) => m.spec.id === who);
    const pool = active.filter((m) => m !== googleOne && !m.perch && (!m.task || m.task.type === 'idle' || m.task.type === 'walk'));
    const m = pick(pool.length ? pool : active.filter((x) => x !== googleOne));
    return m ? [m] : [];
  }

  // Queue a state on one or more mascots (replaces what they were doing).
  function play(state, who = 'one', { delay = 0 } = {}) {
    const base = STATE_TASKS[state];
    if (!base || reducedMotion) return;
    pickWho(who).forEach((m, i) => {
      if (m === googleOne) return;
      m.t.sit = 0;
      m.prop = 'none';
      m.queue = delay || i ? [{ type: 'idle', dur: delay + i * 0.12 }, { ...base }] : [{ ...base }];
      m.task = null;
    });
  }

  // Page-level events.
  let flash = 0;
  function react(event) {
    if (event === 'google') return present('google');
    if (reducedMotion) return;
    if (event === 'github') return present('github');
    if (event === 'success') {
      // a few nearby respond — not a party: a thumbs-up, a wave, a small
      // bounce, one turning to its neighbour; the rest look at the form
      setMode('normal');
      flash = 1;
      const card = world('card');
      const near = [...active].filter((m) => m !== googleOne).sort((a, b) => Math.hypot(a.c.x - (card?.x ?? 0), a.c.z) - Math.hypot(b.c.x - (card?.x ?? 0), b.c.z));
      near.forEach((m, i) => {
        if (m.perch) {
          // on the furniture: cheer from the seat
          setFlair(m, i % 2 ? 'wave' : 'cheer', 1.9, i * 0.09);
          return;
        }
        m.t.sit = 0;
        m.prop = 'none';
        const roles = [{ type: 'thumbs', dur: 1.8 }, { type: 'greet', dur: 1.9 }, { type: 'happy', dur: 1.8 }, { type: 'lookMate', dur: 1.6, mate: near[0] }];
        m.queue = [{ type: 'idle', dur: 0.05 + i * 0.09 }, i < roles.length ? roles[i] : { type: 'lookCard', dur: 1.4 }];
        m.task = null;
        m.overrideUntil = clock + 1.9 + i * 0.09;
      });
    } else if (event === 'error') {
      // just the nearest one: a tilt, a small shrug, back to idle
      const card = world('card');
      const m = [...active].filter((o) => o !== googleOne && !o.perch).sort((a, b) => Math.abs(a.c.x - (card?.x ?? 0)) - Math.abs(b.c.x - (card?.x ?? 0)))[0];
      if (m) {
        m.queue = [{ type: 'confused', dur: 2 }];
        m.task = null;
        m.overrideUntil = clock + 2.1;
        m.t.eyes = 1;
      }
    } else if (event === 'notice') {
      // the card has appeared: a few glance at it
      active.forEach((m) => {
        if (Math.random() < 0.45 && m !== googleOne && !m.perch) {
          m.queue = [{ type: 'idle', dur: rand(0, 0.6) }, { type: 'lookCard', dur: rand(1, 1.8) }];
          m.task = null;
        }
      });
    } else if (event === 'welcome') {
      active.forEach((m, i) => {
        if (m === googleOne) return;
        if (m.perch) return setFlair(m, 'wave', 2, 0.2 + i * 0.12);
        m.queue = [{ type: 'idle', dur: 0.2 + i * 0.12 }, { type: i % 2 ? 'greet' : 'happy', dur: 2.2 }];
        m.task = null;
      });
    }
  }

  // Where everyone should look: a form field, the card, or nothing.
  function lookAtTarget(name) {
    if (name === 'email' || name === 'password') return setMode(name);
    setMode('normal');
    if (!name || name === 'none') return;
    for (const m of active) {
      if (m === googleOne || m.perch || !targets[name]) continue;
      m.queue = [{ type: 'lookCard', dur: rand(1.2, 2), target: name }];
      m.task = null;
    }
  }

  // ─── Cursor & visitor awareness ───────────────────────────────────
  const cursor = { x: 0, y: 0, at: -10, nx: 0, ny: 0, blocked: false };
  let lastInput = 0;
  const onPointer = (e) => {
    cursor.x = e.clientX;
    cursor.y = e.clientY;
    cursor.at = clock;
    cursor.blocked = blockedAt(e.target);
    lastInput = clock;
    const r = container.getBoundingClientRect();
    cursor.nx = ((e.clientX - r.left) / Math.max(1, r.width)) * 2 - 1;
    cursor.ny = ((e.clientY - r.top) / Math.max(1, r.height)) * 2 - 1;
  };
  const onKey = () => {
    lastInput = clock;
  };
  window.addEventListener('pointermove', onPointer, { passive: true });
  window.addEventListener('keydown', onKey);
  const headScreen = new THREE.Vector3();
  // An idle mascot near the cursor follows it with its eyes and head.
  function followCursor(m) {
    if (clock - cursor.at > 2.5 || mode !== 'normal' || m === googleOne) return;
    if (m.task && !['idle', 'lookCard'].includes(m.task.type)) return;
    headScreen.copy(headPoint(m)).project(camera);
    const sx = (headScreen.x * 0.5 + 0.5) * L.w;
    const sy = (-headScreen.y * 0.5 + 0.5) * L.h;
    if (Math.hypot(sx - cursor.x, sy - cursor.y) > Math.max(220, L.w * 0.16)) return;
    m.lookAt(screenToWorld(cursor.x, cursor.y, m.c.z + 3 * L.scale));
  }
  let nextUserGlance = 6;
  function noticeIdleVisitor() {
    if (mode !== 'normal' || clock - lastInput < 6 || clock < nextUserGlance) return;
    nextUserGlance = clock + rand(7, 12);
    const pool = active.filter((m) => m !== googleOne && (!m.task || m.task.type === 'idle') && !m.queue.length);
    const m = pick(pool);
    if (m) {
      m.queue = [{ type: 'lookUser', dur: rand(1.6, 2.4) }];
      m.task = null;
    }
  }
  // ─── Flair: a quick gesture on top of whatever a mascot is doing ──
  // (a wave or a cheer from the sofa, a laugh when clicked). Starts after
  // `delay`, lasts `dur`, then hands the pose back to the task.
  function setFlair(m, kind, dur = 1.6, delay = 0) {
    m.flair = { kind, from: clock + delay, until: clock + delay + dur };
  }
  function applyFlair(m) {
    const f = m.flair;
    if (!f || clock < f.from) return;
    if (clock > f.until) {
      m.flair = null;
      m.wave = 0;
      m.happy = 0;
      m.t.mouth = 0;
      m.t.headTilt = 0;
      m.neutralArms();
      m.setExpression(null);
      return;
    }
    if (f.kind === 'notice') {
      // hovered: looks up at the pointer with a smile
      m.lookAt(screenToWorld(cursor.x, cursor.y, m.c.z + 3 * L.scale));
      m.setExpression('happy');
      m.t.headTilt = 0.12;
      return;
    }
    m.lookAt(camera.position);
    if (f.kind === 'wave') {
      m.t.armR = [2.7, 0.35];
      m.wave = 1;
      m.setExpression('happy');
      m.t.mouth = 0.4;
    } else if (f.kind === 'cheer') {
      m.t.armL = [2.7, 0.5];
      m.t.armR = [2.7, 0.5];
      m.setExpression('laugh');
      m.happy = 1;
      m.t.mouth = 0.8;
    } else if (f.kind === 'laugh') {
      m.t.armL = [0.85, -0.5];
      m.t.armR = [0.85, -0.5];
      m.setExpression('laugh');
      m.happy = 0.7;
      m.t.mouth = 0.7;
    } else if (f.kind === 'heart') {
      m.t.armL = [1.7, -0.45];
      m.t.armR = [1.7, -0.45];
      m.setExpression('love');
      m.happy = 0.3;
    }
  }

  // ─── Pointer: hover and click the room ────────────────────────────
  // The card, links and form controls are never clicks on the room.
  const BLOCK = 'a, button, input, textarea, select, label, form, [data-mascot-block]';
  const blockedAt = (el) => !!el?.closest?.(BLOCK);
  const tmpV = new THREE.Vector3();
  const toScreen = (x, y, z) => {
    tmpV.set(x, y, z).project(camera);
    return [(tmpV.x * 0.5 + 0.5) * L.w, (-tmpV.y * 0.5 + 0.5) * L.h];
  };
  const local = (cx, cy) => {
    const r = container.getBoundingClientRect();
    return [cx - r.left, cy - r.top];
  };
  // The mascot under a screen point (the one nearest the viewer wins).
  function mascotAt(sx, sy) {
    let hit = null;
    for (const m of active) {
      const y0 = (m.elev || 0) + m.c.hop;
      const [fx, fy] = toScreen(m.c.x, y0, m.c.z);
      const [, hy] = toScreen(m.c.x, y0 + (2.15 - m.c.sit * 0.4) * L.scale, m.c.z);
      const hw = (fy - hy) * 0.32;
      if (sx > fx - hw && sx < fx + hw && sy > hy && sy < fy + hw * 0.25 && (!hit || m.c.z > hit.c.z)) hit = m;
    }
    return hit;
  }
  // The piece of furniture under a screen point.
  function spotAt(sx, sy) {
    for (const s of spots) {
      if (!s.on) continue;
      const [x, y] = toScreen(s.seat.x, s.seat.y, s.seat.z);
      const [x2] = toScreen(s.seat.x + 1.1 * L.scale, s.seat.y, s.seat.z);
      const r = Math.abs(x2 - x);
      if (Math.abs(sx - x) < r && sy > y - r * 1.1 && sy < y + r * 0.7) return s;
    }
    return null;
  }
  // The walkable floor under a screen point, or null.
  const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  function floorUnder(sx, sy) {
    ndc.set((sx / L.w) * 2 - 1, -(sy / L.h) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const p = new THREE.Vector3();
    if (!ray.ray.intersectPlane(floorPlane, p) || !inPoly(p.x, p.z)) return null;
    return inTerritory(p.x, p.z);
  }
  function showRipple(x, z) {
    ripple.position.set(x, 0.02, z);
    rippleT = 0;
  }
  const available = (m) => m !== googleOne && !m.perch && !climbing(m) && !m.task?.partner && !m.queue.some((q) => q.partner);
  const nearestTo = (pool, x, z) => [...pool].sort((a, b) => Math.hypot(a.c.x - x, a.c.z - z) - Math.hypot(b.c.x - x, b.c.z - z))[0];

  // Clicked a mascot: it reacts (a twirl, a jump, a laugh); from a seat,
  // or while the form has everyone's attention, a wave or a cheer.
  const POKES = [{ type: 'twirl', dur: 1.9 }, { type: 'twirl', dur: 1.9 }, { type: 'excited', dur: 1.5 }, { type: 'happy', dur: 2 }, { type: 'love', dur: 2.2 }];
  function poke(m) {
    if (m === googleOne) return;
    if (reducedMotion || m.perch || mode !== 'normal' || climbing(m) || m.overrideUntil > clock) {
      setFlair(m, pick(['wave', 'laugh', 'heart', 'cheer']), 1.7);
      return;
    }
    m.flair = null;
    m.queue = [{ ...pick(POKES) }];
    m.task = null;
  }
  // Clicked a piece of furniture: the nearest free mascot goes to use it
  // (whoever is already there waves).
  function callToSpot(s) {
    showRipple(s.from.x, s.from.z);
    if (!spotFree(s)) {
      if (s.taken.perch?.spot === s) setFlair(s.taken, 'wave', 1.6);
      return;
    }
    const fits = (m) => !m.persona.strict || m.persona.likes.includes(s.kind);
    const pool = active.filter((m) => available(m) && fits(m));
    const m = nearestTo(pool.length ? pool : active.filter((o) => o !== googleOne && fits(o)), s.from.x, s.from.z);
    if (m && !reducedMotion) goToSpot(m, s);
  }
  // Clicked the floor: the nearest free mascot walks over and waves.
  function callTo(x, z) {
    showRipple(x, z);
    if (reducedMotion) return;
    const pool = active.filter((m) => available(m) && !m.anchor);
    const m = nearestTo(pool.length ? pool : active.filter((o) => o !== googleOne && !o.anchor), x, z);
    if (!m) return;
    m.queue = [{ type: 'walk', x, z }, { type: 'greet', dur: 2.2 }];
    m.task = null;
  }
  const onDown = (e) => {
    if ((e.button ?? 0) > 0 || inspect || blockedAt(e.target)) return;
    lastInput = clock;
    const [sx, sy] = local(e.clientX, e.clientY);
    const m = mascotAt(sx, sy);
    if (m) return poke(m);
    const s = spotAt(sx, sy);
    if (s) return callToSpot(s);
    const p = floorUnder(sx, sy);
    if (p) callTo(p[0], p[1]);
  };
  window.addEventListener('pointerdown', onDown);

  // Hover: the mascot under the pointer notices you (and sometimes waves);
  // mascots and furniture show a hand cursor.
  let hovered = null;
  let cursorStyle = '';
  function hover() {
    let m = null;
    let s = null;
    if (!inspect && clock - cursor.at < 8 && !cursor.blocked) {
      const [sx, sy] = local(cursor.x, cursor.y);
      m = mascotAt(sx, sy);
      if (!m) s = spotAt(sx, sy);
    }
    if (m !== hovered) {
      hovered = m;
      if (m && m !== googleOne && clock - (m.hoverAt ?? -10) > 4 && !m.flair) {
        m.hoverAt = clock;
        setFlair(m, Math.random() < 0.45 ? 'wave' : 'notice', 1.5);
      }
    }
    const want = m || s ? 'pointer' : '';
    if (want !== cursorStyle) {
      cursorStyle = want;
      document.body.style.cursor = want;
    }
  }

  // ─── Adaptive quality ─────────────────────────────────────────────
  // If frames keep running long (> ~24 ms on average for 2 s), drop the
  // floor reflections, then step the pixel ratio down.
  let slowFor = 0;
  let avgFrame = 16;
  function adapt(rawDt) {
    avgFrame += (rawDt * 1000 - avgFrame) * 0.05;
    slowFor = avgFrame > 24 ? slowFor + rawDt : 0;
    if (slowFor < 2) return;
    slowFor = 0;
    if (prStep < PR_STEPS.length - 1) {
      // resolution only — no relayout, so nobody jumps back to their spot
      prStep++;
      pr = pixelRatio();
      renderer.setPixelRatio(pr);
      renderer.setSize(L.w, L.h, false);
    }
  }

  // ─── Loop ─────────────────────────────────────────────────────────
  let last = 0;
  function frame(now) {
    if (last && now <= last) return; // a timestamp from the past: nothing to advance
    const raw = last ? (now - last) / 1000 : 0.016;
    const dt = Math.min(0.05, raw);
    last = now;
    if (raw < 0.25) adapt(raw); // ignore gaps from background tabs
    clock += dt;
    modeT += dt;

    if (mode === 'normal' && !reducedMotion && !inspect) direct(dt);

    if (!inspect) {
      steer();
      noticeIdleVisitor();
      hover();
    }
    for (const m of active) {
      if (inspect) {
        // turntable: rotate, cycle expressions, a wave now and then
        const names = Object.keys(EXPRESSIONS);
        m.t.yaw = angle != null ? THREE.MathUtils.degToRad(angle) : clock * 0.55;
        m.t.headYaw = 0;
        m.setExpression(names[Math.floor(clock / 2.2) % names.length]);
        const beat = Math.floor(clock / 6.6) % 3;
        m.t.armR = beat === 1 ? [2.7, 0.35] : [0, 0];
        m.wave = beat === 1 ? 1 : 0;
        m.update(dt, clock, L.scale);
        continue;
      }
      if (m === googleOne && m.g) runPresent(m, dt);
      else if (m.overrideUntil > clock) runTask(m, dt); // a success/error reaction in progress
      else if (mode === 'email') runEmail(m, dt);
      else if (mode === 'password') runPassword(m, dt);
      else if (m.resumeAt && modeT < m.resumeAt) {
        /* eyes stay closed a moment longer */
      } else if (googleOne && watchGoogle(m)) {
        /* glancing at the presenter */
      } else {
        if (m.resumeAt && modeT >= m.resumeAt) {
          m.resumeAt = 0;
          m.setExpression(null);
          m.t.eyes = 1;
          m.t.headPitch = 0;
          m.neutralArms();
          m.task = null;
        }
        if (reducedMotion) {
          m.t.x = m.c.x;
          m.t.headYaw = 0;
        } else {
          runTask(m, dt);
          followCursor(m);
        }
      }
      applyFlair(m);
      m.update(dt, clock, L.scale);

      const b = m.bubble;
      if (m.bubbleText && b.material.map !== bubbleTexture(m.bubbleText)) b.material.map = bubbleTexture(m.bubbleText);
      const target = bubbles && m.bubbleOn ? 1 : 0;
      b.material.opacity += (target - b.material.opacity) * Math.min(1, dt * 10);
      b.position.set(m.c.x + 0.45 * L.scale, (m.elev || 0) + 2.45 * L.scale + m.c.hop, m.c.z + 0.3 * L.scale);
      const bs = 0.8 * L.scale * (0.85 + b.material.opacity * 0.15);
      b.scale.set(bs, bs * 0.545, 1);
    }
    separate();
    ballStep(dt);
    stepZ(dt);
    stepScreenLight(dt);
    // a soft orange light accent after a successful sign-in
    flash = Math.max(0, flash - dt * 0.8);
    under.intensity = 30 + flash * 40;
    // click ripple: spreads and fades
    rippleT = Math.min(1, rippleT + dt / 0.8);
    ripple.visible = rippleT < 1;
    ripple.scale.setScalar((0.4 + rippleT * 1.4) * L.scale);
    ripple.material.opacity = 0.9 * (1 - rippleT) ** 1.5;
    renderer.render(scene, camera);
  }

  layout();
  renderer.setAnimationLoop(frame);
  if (!inspect) setTimeout(() => react(lively ? 'welcome' : 'notice'), 900);

  const ro = new ResizeObserver(() => layout());
  ro.observe(container);

  return {
    setMode,
    typing,
    google,
    play,
    react,
    present,
    lookAt: lookAtTarget,
    setTarget(name, rect) {
      targets[name] = rect;
    },
    dispose() {
      renderer.setAnimationLoop(null);
      window.removeEventListener('pointermove', onPointer);
      window.removeEventListener('pointerdown', onDown);
      document.body.style.cursor = '';
      window.removeEventListener('keydown', onKey);
      Object.values(tokenTex).forEach((t) => t.dispose());
      ro.disconnect();
      kit.dispose();
      logoTex.dispose();
      shadowTex.dispose();
      bubbleCache.forEach((t) => t.dispose());
      bubbleCache.clear();
      shadowGeo.dispose();
      zTex.dispose();
      ballTex.dispose();
      envTex.dispose();
      pmrem.dispose();
      scene.traverse((o) => {
        if (o.isMesh || o.isSprite) {
          if (o.material && !o.material.userData?.shared) o.material.dispose?.();
          o.geometry?.dispose?.();
        }
      });
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
