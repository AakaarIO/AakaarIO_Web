// components/login/stage.js
//
// The 3D layer of the sign-in page: renderer, camera, light, floor, the
// mascots, and the director that runs their behaviour.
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
// createStage(container, options) → { setMode, setTarget, typing, google, dispose }

import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { EXPRESSIONS, Mascot, SPECIES, clamp, createKit } from './mascots';

const FOV = 30;
const DIST = 18;
const LENS = 1.7; // full frustum height / visible height (lens shift)
const GROUND_AT = 0.9; // floor line, as a fraction of the screen height (floor shows below it)
const TARGET_Z = 6; // plane the UI "lives" on, in front of the mascots

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (list) => list[Math.floor(Math.random() * list.length)];

// Alpha ramp for alphaMap (which reads the colour channel): stops are
// [position 0..1, opacity 0..1], painted as greys. Canvas top = texture v 1.
function rampTexture(stops, vertical = true, size = 256) {
  const c = document.createElement('canvas');
  c.width = vertical ? 4 : size;
  c.height = vertical ? size : 4;
  const g = c.getContext('2d');
  const grad = vertical ? g.createLinearGradient(0, 0, 0, size) : g.createLinearGradient(0, 0, size, 0);
  for (const [at, o] of stops) {
    const v = Math.round(o * 255);
    grad.addColorStop(at, `rgb(${v},${v},${v})`);
  }
  g.fillStyle = grad;
  g.fillRect(0, 0, c.width, c.height);
  return new THREE.CanvasTexture(c);
}

// Studio cove: a strip across x whose profile runs from the floor up a
// quarter circle of radius r into a short wall. v = 0 at the floor, 1 at
// the top; normals face the viewer (up at the floor, forward on the wall).
function coveGeometry(r, wall, segs = 32) {
  const pos = [];
  const nor = [];
  const uv = [];
  const idx = [];
  const rows = [];
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * (Math.PI / 2);
    rows.push([-r * Math.sin(a), r * (1 - Math.cos(a)), Math.cos(a), Math.sin(a)]);
  }
  rows.push([-r, r + wall, 0, 1]);
  const total = rows.length - 1;
  rows.forEach(([z, y, ny, nz], i) => {
    for (const x of [-0.5, 0.5]) {
      pos.push(x, y, z);
      nor.push(0, ny, nz);
      uv.push(x + 0.5, i / total);
    }
    if (i > 0) {
      const k = i * 2;
      idx.push(k - 2, k - 1, k, k - 1, k + 1, k);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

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
export function createStage(container, { reducedMotion = false, onGoogleTouch, inspect = null, angle = null } = {}) {
  // ─── Renderer & scene ─────────────────────────────────────────────
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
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

  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 200);

  // Light: warm key from the front, soft sky, and orange rims from behind.
  scene.add(new THREE.HemisphereLight('#fff3e6', '#140a05', 0.55));
  const key = new THREE.DirectionalLight('#fff1e2', 1.7);
  key.position.set(3, 7, 12);
  scene.add(key);
  const rimL = new THREE.DirectionalLight('#ff7a1a', 3.2);
  rimL.position.set(-7, 5, -7);
  scene.add(rimL);
  const rimR = new THREE.DirectionalLight('#ff8a2a', 2.6);
  rimR.position.set(7, 4, -6);
  scene.add(rimR);
  const under = new THREE.PointLight('#ff6a00', 6, 12, 1.6);
  scene.add(under);

  // Studio floor: a glossy mirror (real reflections of the mascots), a dark
  // gloss layer that fades the reflection with distance, a warm orange
  // pool of light, and a gentle curve (cove) up into the back wall.
  const pr = Math.min(window.devicePixelRatio || 1, 1.5);
  const mirror = new Reflector(new THREE.PlaneGeometry(1, 1), {
    clipBias: 0.003,
    textureWidth: 512,
    textureHeight: 512,
    color: 0x7f7f7f, // neutral: the shader overlays this, so strength is set by blending below
  });
  mirror.rotation.x = -Math.PI / 2;
  // reflections are added onto the background image's floor (dark areas add
  // nothing), so the picture shows through everywhere else
  // (adds colour but leaves the canvas alpha untouched, so on the
  // transparent canvas it composites as pure light over the page)
  mirror.material.transparent = true;
  mirror.material.blending = THREE.CustomBlending;
  mirror.material.blendEquation = THREE.AddEquation;
  // reflections at ~20% strength: a soft sheen, not a mirror
  mirror.material.blendSrc = THREE.ConstantColorFactor;
  mirror.material.blendColor = new THREE.Color(0.2, 0.2, 0.2);
  mirror.material.blendDst = THREE.OneFactor;
  mirror.material.blendSrcAlpha = THREE.ZeroFactor;
  mirror.material.blendDstAlpha = THREE.OneFactor;
  mirror.material.depthWrite = false;
  scene.add(mirror);

  // darkens the mirror: clear just behind/under the feet, murkier toward
  // the camera and the back, like a polished studio floor
  // (texture runs from the back edge at the top to the front at the bottom;
  // the row stands a few percent in from the back)
  const glossTex = rampTexture([
    [0, 0.6],
    [0.05, 0.12],
    [0.18, 0.35],
    [0.42, 0.82],
    [1, 0.96],
  ]);
  const gloss = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: '#0a0707', transparent: true, alphaMap: glossTex, depthWrite: false }));
  gloss.rotation.x = -Math.PI / 2;
  gloss.visible = false; // the background image is the floor now

  const glowTex = radialTexture('rgba(255,120,30,0.85)', 'rgba(255,110,20,0)');
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  floor.rotation.x = -Math.PI / 2;
  floor.visible = false; // the image's own glow is used

  // the cove: the floor curving gently up into the back wall; glossy and
  // dark, fading out toward the top so the page background takes over
  const coveFade = rampTexture([
    [0, 0],
    [0.45, 0.55],
    [0.75, 0.92],
    [1, 1],
  ]);
  const cove = new THREE.Mesh(
    new THREE.BufferGeometry(),
    new THREE.MeshPhysicalMaterial({ color: '#0e0a09', roughness: 0.38, metalness: 0.1, clearcoat: 0.35, clearcoatRoughness: 0.3, envMapIntensity: 0.12, transparent: true, alphaMap: coveFade, depthWrite: false })
  );
  cove.visible = false; // the image's horizon replaces the 3D curve
  const backGlow = new THREE.PointLight('#ff6a10', 70, 12, 1.6);
  scene.add(backGlow);
  const shadowTex = radialTexture('rgba(0,0,0,0.85)', 'rgba(0,0,0,0)', 128);
  const shadowGeo = new THREE.PlaneGeometry(0.9, 0.55);


  // ─── Mascots ──────────────────────────────────────────────────────
  const logoTex = new THREE.TextureLoader().load('/assets/aakaar-mark.png');
  logoTex.colorSpace = THREE.SRGBColorSpace;
  logoTex.anisotropy = 4;
  const kit = createKit(logoTex);

  const mascots = SPECIES.map((spec, i) => {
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
    scene.add(m.root);
    return m;
  });

  // ─── Layout ───────────────────────────────────────────────────────
  const L = { w: 1, h: 1, V: 1, Wv: 1, scale: 1, count: 10, minX: -1, maxX: 1 };
  let active = mascots;

  function layout() {
    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    L.w = w;
    L.h = h;
    renderer.setSize(w, h, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';

    camera.aspect = w / (h * LENS);
    camera.setViewOffset(w, h * LENS, 0, 0, w, h);
    const fullH = 2 * DIST * Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    L.V = fullH / LENS;
    L.Wv = L.V * (w / h);
    const camY = (GROUND_AT - 0.5 * LENS) * L.V;
    camera.position.set(0, camY, DIST);
    camera.lookAt(0, camY, 0);
    camera.updateProjectionMatrix();

    L.count = w < 480 ? 5 : w < 820 ? 7 : 10;
    const slot = (L.Wv * 0.96) / L.count;
    // Sized so the heads stay below a card centred on the screen.
    const heightFrac = w < 820 ? 0.16 : h < 760 ? 0.15 : 0.17;
    L.scale = Math.min((heightFrac * L.V) / 2.1, slot / 1.35);
    L.minX = -L.Wv / 2 + 0.55 * L.scale;
    L.maxX = L.Wv / 2 - 0.55 * L.scale;

    // Keep an even mix of characters on narrow screens.
    const order = L.count === 10 ? mascots : mascots.filter((_, i) => i % Math.ceil(10 / L.count) === 0 || i === 4).slice(0, L.count);
    const one = inspect && mascots.find((m) => m.spec.id === inspect);
    active = one ? [one] : order;
    if (one) L.scale = (0.62 * L.V) / 2.1;
    mascots.forEach((m) => {
      const on = active.includes(m);
      m.root.visible = on;
      m.shadow.visible = on;
      m.bubble.visible = on;
    });
    active.forEach((m, i) => {
      m.root.scale.setScalar(L.scale);
      m.home = one ? { x: 0, z: 0 } : { x: -L.Wv * 0.48 + slot * (i + 0.5), z: rand(-0.06, 0.06) * L.scale };
      m.place(m.home.x, m.home.z);
      m.t.yaw = rand(-0.25, 0.25);
      m.queue = [];
      m.task = null;
    });

    // floor runs from the cove to well in front of the camera's view
    const back = 1.6 * L.scale;
    const front = DIST * 0.8;
    const depth = back + front;
    const midZ = (front - back) / 2;
    mirror.scale.set(L.Wv * 1.6, depth, 1);
    mirror.position.set(0, 0, midZ);
    mirror.getRenderTarget().setSize(Math.round(w * pr * 0.5), Math.round(h * pr * 0.5));
    gloss.scale.set(L.Wv * 1.6, depth, 1);
    gloss.position.set(0, 0.002, midZ);
    floor.scale.set(L.Wv * 1.3, L.scale * 6, 1);
    floor.position.set(0, 0.004, -0.4 * L.scale);
    // cove: radius r, starting where the floor ends
    const r = 2.6 * L.scale;
    cove.geometry.dispose();
    cove.geometry = coveGeometry(r, 3 * L.scale);
    cove.scale.set(L.Wv * 1.6, 1, 1);
    cove.position.set(0, 0, -back);
    under.position.set(0, 0.4 * L.scale, 2.2 * L.scale);
    under.distance = L.Wv;
    backGlow.position.set(0, 0.9 * L.scale, -back + 0.3 * L.scale);
    backGlow.distance = L.Wv * 0.9;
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
  let lastGoogle = -1;
  let pointer = null;

  function setMode(next) {
    if (next === mode) return;
    const prev = mode;
    mode = next;
    modeT = 0;
    for (const m of active) {
      m.noticeAt = rand(0, next === 'password' ? 0.35 : 0.75);
      m.curious = Math.random() < 0.45;
      m.cover = Math.random() < 0.3;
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
      pointer = c ? active.filter((m) => m !== googleOne).sort((a, b) => Math.abs(a.c.x - c.x) - Math.abs(b.c.x - c.x))[1] || null : null;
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

  function google() {
    if (googleOne) return;
    const pool = active.filter((_, i) => i !== lastGoogle);
    const m = pick(pool);
    lastGoogle = active.indexOf(m);
    googleOne = m;
    m.queue = [];
    m.task = null;
    m.g = { phase: 'notice', t: 0, touched: false };
  }

  // ─── Tasks (normal mode) ──────────────────────────────────────────
  const inBounds = (x) => clamp(x, L.minX, L.maxX);
  const headPoint = (m) => new THREE.Vector3(m.c.x, (1.5 * L.scale) + m.c.hop, m.c.z);
  const facing = (m, x, z) => Math.atan2(x - m.c.x, z - m.c.z);

  function faceCamera(m, spread = 0.22) {
    m.t.yaw = rand(-spread, spread);
  }

  function startTask(m, task) {
    m.task = { t: 0, ...task };
    if (task.type === 'idle') {
      m.t.x = m.c.x;
      m.t.z = m.c.z;
      faceCamera(m);
      m.task.nextLook = 0;
    }
    if (task.type === 'walk') {
      m.t.x = inBounds(task.x);
      m.t.z = task.z ?? m.c.z;
      m.t.headYaw = 0;
      m.t.headPitch = 0;
      m.neutralArms();
    }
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
      case 'walk':
        done = Math.hypot(m.t.x - m.c.x, m.t.z - m.c.z) < 0.03 * L.scale;
        break;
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
      case 'sit':
      case 'laptop':
      case 'sleep': {
        const ending = task.t > task.dur - 0.6;
        m.t.sit = ending ? 0 : 1;
        m.t.yaw = task.type === 'laptop' ? 0 : m.t.yaw;
        m.prop = task.type === 'laptop' && !ending ? 'laptop' : 'none';
        if (task.type === 'laptop') {
          // typing: hands on the keys, looking down at the screen
          m.t.armL = [0.95 + Math.sin(task.t * 13) * 0.06, -0.25];
          m.t.armR = [0.95 + Math.cos(task.t * 11) * 0.06, -0.25];
          m.t.headPitch = 0.3;
          m.t.headYaw = 0;
          m.setExpression(Math.floor(task.t / 2.5) % 2 ? 'thinking' : 'happy');
        } else if (task.type === 'sleep') {
          m.t.armL = [0.45, -0.1];
          m.t.armR = [0.45, -0.1];
          m.t.headPitch = 0.38;
          m.t.headTilt = 0.18;
          m.t.eyes = ending ? 1 : 0.04;
          m.setExpression('smile');
          m.say('Zz');
          m.bubbleOn = !ending && task.t > 1;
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
      case 'skate': {
        // glide along the row on a skateboard, arms out for balance
        m.prop = 'skate';
        m.t.armL = [0.4, 0.9];
        m.t.armR = [0.4, 0.9];
        m.t.lean = 0.05;
        m.setExpression(task.t > 0.4 ? 'laugh' : 'happy');
        if (!task.set) {
          task.set = true;
          const [lo, hi] = freeSpan(m);
          task.x = Math.abs(hi - m.c.x) > Math.abs(lo - m.c.x) ? hi : lo;
          m.t.x = task.x;
        }
        done = Math.abs(m.c.x - task.x) < 0.04 * L.scale || task.t > 6;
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
      case 'confused': {
        m.t.headTilt = 0.32;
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
        m.t.hop = Math.abs(Math.sin(task.t * 7)) * 0.28 * L.scale;
        m.t.mouth = 0.9;
        m.say('Yay!');
        m.bubbleOn = task.t < task.dur - 0.3;
        done = task.t > task.dur;
        break;
      }
      case 'phone': {
        // selfie: phone held up, a wink
        m.t.yaw = 0;
        m.prop = task.t < task.dur - 0.3 ? 'phone' : 'none';
        m.t.armR = [2.05, -0.3];
        m.t.headTilt = -0.15;
        m.setExpression(Math.floor(task.t / 1.5) % 2 ? 'wink' : 'happy');
        if (!task.said && task.t > 0.8) {
          task.said = true;
          m.say('Selfie!');
        }
        m.bubbleOn = task.t > 0.8 && task.t < 2.2;
        done = task.t > task.dur;
        break;
      }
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
        m.t.hop = Math.abs(Math.sin(task.t * 6)) * 0.12 * L.scale;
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
        m.t.hop = Math.abs(Math.sin(task.t * 8)) * 0.22 * L.scale;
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
      case 'lookCard': {
        const p = world('card');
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
      case 'hug': {
        if (!partner) {
          done = true;
          break;
        }
        m.t.yaw = facing(m, partner.c.x, partner.c.z);
        m.lookAt(headPoint(partner));
        if (!partnerReady) {
          task.t = 0; // wait for the partner to arrive
          task.waited = (task.waited || 0) + dt;
          done = task.waited > 6;
          break;
        }
        if (task.type === 'talk') {
          const n = Math.floor(task.t / 1.4);
          const turn = n % 2 === task.side;
          if (turn && task.said !== n) {
            task.said = n;
            m.say(pick(CHAT));
          }
          m.talk = turn ? 1 : 0;
          m.nod = turn ? 0 : 0.6;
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
          if (task.t > 0.55 && task.t < 0.75) m.t.x = partner.c.x + (m.c.x < partner.c.x ? -1.18 : 1.18) * L.scale;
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
          if (close) m.t.x = partner.c.x + (m.c.x < partner.c.x ? -1.16 : 1.16) * L.scale;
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
      m.prop = 'none';
      m.setExpression(null);
      if (task.type !== 'idle') m.neutralArms();
      m.task = null;
    }
  }

  // ─── Director: controlled randomness for normal mode ──────────────
  let nextBeat = 1.2;
  let pairId = 0;
  // Neighbours in the row, and the space a mascot can walk in without
  // reaching them (everyone stands in one row, so nobody passes through).
  const byX = () => [...active].filter((m) => m !== googleOne).sort((a, b) => a.c.x - b.c.x);
  function neighbours(m) {
    const row = byX();
    const i = row.indexOf(m);
    return [row[i - 1], row[i + 1]].filter(Boolean);
  }
  function freeSpan(m) {
    const row = byX();
    const i = row.indexOf(m);
    const gap = 1.2 * L.scale;
    const lo = row[i - 1] ? Math.max(row[i - 1].c.x, row[i - 1].t.x) + gap : L.minX;
    const hi = row[i + 1] ? Math.min(row[i + 1].c.x, row[i + 1].t.x) - gap : L.maxX;
    return [Math.max(L.minX, lo), Math.min(L.maxX, hi)];
  }
  const free = (m) => m !== googleOne && !m.queue.length && (!m.task || m.task.type === 'idle');

  function direct(dt) {
    nextBeat -= dt;
    if (nextBeat > 0) return;
    nextBeat = rand(0.9, 2.1);
    const idle = active.filter(free);
    if (!idle.length) return;
    const busyPairs = active.filter((m) => m.task?.partner || m.queue.some((q) => q.partner)).length / 2;
    const m = pick(idle);
    const roll = Math.random();

    if (roll < 0.48 && busyPairs < 3) {
      // Pair up: meet, interact, separate.
      const near = neighbours(m).filter((o) => idle.includes(o) && Math.abs(o.c.x - m.c.x) < 4.2 * L.scale);
      if (near.length) {
        const o = pick(near);
        const kind = pick(['talk', 'talk', 'talk', 'talk', 'wave', 'wave', 'highfive', 'highfive', 'hug']);
        // Half the distance between them; heads are ~1.1 wide, so never closer.
        const gap = (kind === 'hug' ? 0.6 : kind === 'talk' ? 0.8 : 0.7) * L.scale;
        const mid = inBounds((m.c.x + o.c.x) / 2);
        const [a, b] = m.c.x < o.c.x ? [m, o] : [o, m];
        const id = ++pairId;
        const z = 0;
        const dur = kind === 'talk' ? rand(4.5, 7.5) : kind === 'hug' ? 2.6 : kind === 'wave' ? 2.4 : 2;
        a.queue.push({ type: 'walk', x: mid - gap, z }, { type: kind, partner: b, pairId: id, dur, side: 0 }, { type: 'walk', x: a.c.x - rand(0.2, 0.8) * L.scale });
        b.queue.push({ type: 'walk', x: mid + gap, z }, { type: kind, partner: a, pairId: id, dur, side: 1 }, { type: 'walk', x: b.c.x + rand(0.2, 0.8) * L.scale });
        a.task = null;
        b.task = null;
        return;
      }
    }
    if (roll < 0.62) {
      m.queue.push({ type: 'greet', dur: rand(2.2, 3) });
      m.task = null;
      return;
    }
    if (roll < 0.76) {
      const kind = pick(['sit', 'laptop', 'laptop', 'tablet', 'think', 'excited', 'point', 'sleep', 'coffee', 'coffee', 'read', 'eat', 'skate', 'thumbs', 'confused', 'celebrate', 'phone', 'carrot', 'cheer', 'music', 'music', 'cool', 'cool', 'love', 'cry']);
      const dur = {
        sit: rand(4, 6), laptop: rand(5, 8), tablet: rand(4, 6), think: rand(2.4, 3.4), excited: 1.4, point: 2, sleep: rand(5, 7),
        coffee: rand(4.5, 6.5), read: rand(5, 7), eat: rand(4, 6), skate: 6, thumbs: 2, confused: 2.4, celebrate: 1.8,
        phone: rand(3, 4.5), carrot: rand(3, 4.5), cheer: 2.6, music: rand(4.5, 7), cool: rand(3, 4), love: 2.4, cry: 3,
      }[kind];
      m.queue.push({ type: kind, dur });
      m.task = null;
      return;
    }
    if (roll < 0.88) {
      // Wander within the free space between the two neighbours.
      const [lo, hi] = freeSpan(m);
      if (hi - lo < 0.2 * L.scale) return;
      m.queue.push({ type: 'walk', x: rand(lo, hi), z: rand(-0.06, 0.06) * L.scale });
      m.task = null;
      return;
    }
    if (roll < 0.94) {
      m.queue.push({ type: 'lookCard', dur: rand(1.5, 2.8) });
      m.task = null;
      return;
    }
    // Drift back toward home so the line never bunches up for long.
    const [lo, hi] = freeSpan(m);
    m.queue.push({ type: 'walk', x: clamp(m.home.x, lo, hi), z: m.home.z });
    m.task = null;
  }

  // ─── Email / password behaviour ───────────────────────────────────
  const standUp = (m) => {
    m.t.sit = 0;
    m.prop = 'none';
  };

  function runEmail(m, dt) {
    if (modeT < m.noticeAt) return runTask(m, dt);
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
    if (modeT < m.noticeAt) return runTask(m, dt);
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
    // Eyes closed, turned politely away from the form.
    const away = field ? (m.c.x < field.x ? -1 : 1) : 1;
    m.t.eyes = 0.04;
    m.t.yaw = away * 0.62;
    m.t.headYaw = away * 0.25;
    m.t.headPitch = 0.22;
    m.t.headTilt = away * 0.08;
    m.t.eyeX = 0;
    m.t.eyeY = 0;
    m.t.lean = 0.04;
    m.t.mouth = 0;
    if (m.cover) {
      m.t.armL = [2.45, -0.62];
      m.t.armR = [2.45, -0.62];
    } else m.neutralArms();
  }

  // ─── Google: one mascot goes to look ──────────────────────────────
  function runGoogle(m, dt) {
    const g = m.g;
    g.t += dt;
    const zFront = 1.2 * L.scale;
    const btn = world('google', zFront);
    const next = (phase) => {
      g.phase = phase;
      g.t = 0;
    };
    m.talk = 0;
    m.bubbleOn = false;
    standUp(m);

    switch (g.phase) {
      case 'notice':
        m.setExpression('surprised');
        if (btn) m.lookAt(btn);
        m.t.eyes = 1;
        m.t.headTilt = 0.15;
        m.t.mouth = 0.35;
        if (g.t > 0.7) next('walk');
        break;
      case 'walk':
        m.setExpression('happy');
        m.t.headTilt = 0;
        m.t.mouth = 0;
        if (btn) {
          m.t.x = inBounds(btn.x);
          m.t.z = zFront;
        }
        if (Math.hypot(m.t.x - m.c.x, m.t.z - m.c.z) < 0.05 * L.scale) next('ready');
        break;
      case 'ready':
        m.t.yaw = 0;
        if (btn) m.lookAt(btn);
        m.squash = 0.12;
        if (g.t > 0.35) {
          // Chibi arms are short: a raised hand is ~1.3 body units up.
          const reach = 1.3 * L.scale;
          g.apex = btn ? clamp(btn.y - reach, 0.4 * L.scale, L.V * 0.8) : 1.2 * L.scale;
          next('jump');
        }
        break;
      case 'jump': {
        const dur = 0.5 + Math.sqrt(g.apex / L.scale) * 0.32;
        const u = Math.min(1, g.t / dur);
        m.t.hop = g.apex * 4 * u * (1 - u);
        m.c.hop = m.t.hop;
        m.t.armR = [2.5, 0.1];
        m.t.armL = [0.6, 0.3];
        if (btn) m.lookAt(btn);
        if (!g.touched && u > 0.45) {
          g.touched = true;
          onGoogleTouch?.();
        }
        if (u >= 1) {
          m.t.hop = 0;
          m.c.hop = 0;
          m.squash = 0.14;
          next('inspect');
        }
        break;
      }
      case 'inspect':
        m.neutralArms();
        m.setExpression('thinking');
        m.t.armR = [2.05, -0.55];
        if (btn) m.lookAt(btn);
        m.t.headTilt = 0.28;
        m.t.mouth = 0.25;
        if (g.t > 1.1) next('react');
        break;
      case 'react':
        m.setExpression('laugh');
        m.happy = 1;
        m.t.headTilt = 0;
        m.t.mouth = 0.9;
        m.t.eyes = 0.3;
        m.t.armL = [2.6, 0.5];
        m.t.armR = [2.6, 0.5];
        m.t.hop = Math.abs(Math.sin(g.t * 9)) * 0.18 * L.scale;
        if (g.t > 0.9) {
          m.happy = 0;
          m.t.hop = 0;
          m.t.eyes = 1;
          m.neutralArms();
          next('lookBack');
        }
        break;
      case 'lookBack': {
        m.setExpression('happy');
        const others = active.filter((o) => o !== m);
        const o = others.sort((a, b) => Math.abs(a.c.x - m.c.x) - Math.abs(b.c.x - m.c.x))[0];
        if (o) {
          m.t.yaw = facing(m, o.c.x, o.c.z);
          m.lookAt(headPoint(o));
        }
        m.t.mouth = 0.5;
        m.talk = 0.8;
        if (g.t > 1.2) {
          m.talk = 0;
          m.t.mouth = 0;
          next('return');
        }
        break;
      }
      case 'return':
        m.setExpression(null);
        m.t.x = m.home.x;
        m.t.z = m.home.z;
        m.t.headYaw = 0;
        m.t.headPitch = 0;
        if (Math.hypot(m.t.x - m.c.x, m.t.z - m.c.z) < 0.05 * L.scale) {
          m.g = null;
          googleOne = null;
          m.task = null;
        }
        break;
      default:
        break;
    }
  }

  // Everyone else watches, and reacts when the chosen one celebrates.
  function watchGoogle(m) {
    const g = googleOne.g;
    if (!g || g.phase === 'return') return false;
    if (mode !== 'normal') return false;
    m.t.x = m.c.x;
    m.t.z = m.c.z;
    m.lookAt(headPoint(googleOne));
    m.t.yaw = clamp(facing(m, googleOne.c.x, googleOne.c.z), -0.9, 0.9);
    const cheer = (g.phase === 'lookBack' || g.phase === 'react') && m.index % 3 === 0;
    m.t.armR = cheer ? [2.6, 0.3] : [0, 0];
    m.wave = cheer ? 1 : 0;
    m.t.mouth = g.phase === 'react' ? 0.6 : 0;
    m.happy = g.phase === 'react' && m.index % 2 === 0 ? 0.5 : 0;
    standUp(m);
    m.setExpression(g.phase === 'react' || g.phase === 'lookBack' ? (m.index % 2 ? 'laugh' : 'happy') : g.phase === 'jump' ? 'surprised' : null);
    m.talk = 0;
    m.bubbleOn = false;
    return true;
  }

  // ─── Personal space: never pass through each other ────────────────
  // Heads are ~1.1 units wide, so bodies keep at least that far apart in
  // x/z (walking past means stepping around). Both the position and the
  // resting target move, so nobody fights their way back in.
  function separate() {
    const min = 1.14 * L.scale;
    for (let i = 0; i < active.length; i++) {
      for (let j = i + 1; j < active.length; j++) {
        const a = active[i];
        const b = active[j];
        if (a === googleOne || b === googleOne) continue;
        const dx = b.c.x - a.c.x;
        const dz = b.c.z - a.c.z;
        const d = Math.hypot(dx, dz);
        if (d >= min) continue;
        const nx = d > 1e-4 ? dx / d : 1;
        const nz = d > 1e-4 ? dz / d : 0;
        const push = (min - d) * 0.5;
        for (const [m, sgn] of [[a, -1], [b, 1]]) {
          m.c.x = inBounds(m.c.x + nx * push * sgn);
          m.c.z = clamp(m.c.z + nz * push * sgn, -0.12 * L.scale, 0.12 * L.scale);
          if (m.task?.type !== 'walk') {
            m.t.x = inBounds(m.t.x + nx * push * sgn);
            m.t.z = clamp(m.t.z + nz * push * sgn, -0.12 * L.scale, 0.12 * L.scale);
          }
        }
      }
    }
  }

  // ─── Loop ─────────────────────────────────────────────────────────
  let last = 0;
  function frame(now) {
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016;
    last = now;
    clock += dt;
    modeT += dt;

    if (mode === 'normal' && !reducedMotion && !inspect) direct(dt);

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
      if (m === googleOne && m.g) runGoogle(m, dt);
      else if (mode === 'email') runEmail(m, dt);
      else if (mode === 'password') runPassword(m, dt);
      else if (m.resumeAt && modeT < m.resumeAt) {
        /* eyes stay closed a moment longer */
      } else if (googleOne && watchGoogle(m)) {
        /* watching */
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
        } else runTask(m, dt);
      }
      m.update(dt, clock, L.scale);

      const b = m.bubble;
      if (m.bubbleText && b.material.map !== bubbleTexture(m.bubbleText)) b.material.map = bubbleTexture(m.bubbleText);
      const target = m.bubbleOn ? 1 : 0;
      b.material.opacity += (target - b.material.opacity) * Math.min(1, dt * 10);
      b.position.set(m.c.x + 0.45 * L.scale, 2.45 * L.scale + m.c.hop, m.c.z + 0.3 * L.scale);
      const bs = 0.8 * L.scale * (0.85 + b.material.opacity * 0.15);
      b.scale.set(bs, bs * 0.545, 1);
    }
    separate();
    renderer.render(scene, camera);
  }

  layout();
  renderer.setAnimationLoop(frame);

  const ro = new ResizeObserver(() => layout());
  ro.observe(container);

  return {
    setMode,
    typing,
    google,
    setTarget(name, rect) {
      targets[name] = rect;
    },
    dispose() {
      renderer.setAnimationLoop(null);
      ro.disconnect();
      kit.dispose();
      logoTex.dispose();
      glowTex.dispose();
      glossTex.dispose();
      coveFade.dispose();
      mirror.dispose();
      shadowTex.dispose();
      bubbleCache.forEach((t) => t.dispose());
      bubbleCache.clear();
      shadowGeo.dispose();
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
