// ORION's sign in ribbed glass: a star in a ring, two thinner rings round it and
// a few balls on their way along them, before a grainy orange mesh that the
// pointer drags about. One canvas as
// big as the panel, all of it opaque, so the page has one plain picture to lay
// down. No lights and no textures: each part has a small shader of its own.
//
//   const scene = await createScene(host, panel, { onLost, onBack })  // throws without WebGL
//   scene.dispose()
//
// Draws only while it is on the screen, with fewer pixels where frames come late,
// and leans a little towards the pointer.

import * as THREE from 'three';

const TAU = Math.PI * 2;
const PHONE = 768; // px of the window, as in orion.module.css

// ── shaders ──────────────────────────────────────────────────────────────

// Colours of the glass, round and round: orange, butter, white, pink, coral.
const PALETTE = `
vec3 glass(float t) {
  t = fract(t) * 6.0;
  vec3 a = vec3(1.00, 0.42, 0.04), b = vec3(1.00, 0.70, 0.27), c = vec3(1.00, 0.95, 0.86);
  vec3 d = vec3(1.00, 0.72, 0.74), e = vec3(0.80, 0.70, 0.98), f = vec3(1.00, 0.45, 0.33);
  vec3 col = mix(a, b, smoothstep(0.0, 1.0, t));
  col = mix(col, c, smoothstep(1.0, 2.0, t));
  col = mix(col, d, smoothstep(2.0, 3.0, t));
  col = mix(col, e, smoothstep(3.0, 4.0, t));
  col = mix(col, f, smoothstep(4.0, 5.0, t));
  return mix(col, a, smoothstep(5.0, 6.0, t));
}`;

// The mesh behind the sign. Hard-edged patches of colour over warm paper, with
// a coarse grain. The pointer bends it as it bends the badge's (badgeMesh.js):
// where it moves it drags the colours along, and each drag swings back like
// jelly; where it rests the colours turn slowly round it.
const DRAGS = 8; // how many are remembered
const APART = 28; // px between two of them
const SWING = 7.5; // how fast one swings, radians a second
const SETTLE = 2.2; // how fast it calms down
const REACH = 150; // px round the pointer that move with it
const PULL = 80; // px: no drag pulls further, or the colours tear

const AIR = {
  vertexShader: `
varying vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 1.0, 1.0); }`,
  fragmentShader: `
varying vec2 vUv;
uniform float time;
uniform float aspect;
uniform float tall; // 1 on phones: the colour is at the bottom, not at the right
uniform vec2 size; // of the panel, in px
uniform vec3 pointer; // where, in px, and how much it is there
uniform vec4 drags[${DRAGS}]; // where, and how far the colours are pulled, in px
// a patch with an edge, not a glow
float spot(vec2 p, vec2 at, vec2 size) { return 1.0 - smoothstep(0.18, 1.25, length((p - at) / size)); }
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec2 px = vUv * size;

  // turned round the pointer, most in the middle
  vec2 d = px - pointer.xy;
  float turn = pointer.z * 1.5 * exp(-dot(d, d) / ${(REACH * REACH * 1.6).toFixed(1)});
  float sn = sin(turn);
  float cs = cos(turn);
  px = pointer.xy + mat2(cs, -sn, sn, cs) * d * (1.0 - 0.2 * turn);

  // dragged along
  vec2 pull = vec2(0.0);
  for (int i = 0; i < ${DRAGS}; i++) {
    vec2 e = px - drags[i].xy;
    pull += drags[i].zw * exp(-dot(e, e) / ${(REACH * REACH).toFixed(1)});
  }
  px -= pull;

  // across: from the words' side to the sign's side
  vec2 uv = px / size;
  vec2 p = mix(uv, vec2(1.0 - uv.y, uv.x), tall);
  float t = time * 0.12;
  p += 0.07 * vec2(sin(p.y * 5.0 + t * 1.7) + sin(p.y * 9.0 - t), cos(p.x * 4.0 - t * 1.3) + sin(p.x * 7.0 + t * 0.8));
  p += 0.018 * vec2(sin(p.y * 23.0 - t * 2.1), cos(p.x * 19.0 + t * 1.6));
  vec3 col = vec3(1.0, 0.957, 0.906);
  col = mix(col, vec3(1.00, 0.80, 0.60), smoothstep(0.38, 0.74, p.x + 0.12 * sin(p.y * 3.0 + t)));
  col = mix(col, vec3(1.00, 0.52, 0.16), 0.97 * spot(p, vec2(1.00, 0.08 + 0.06 * sin(t)), vec2(0.42, 0.55)));
  col = mix(col, vec3(1.00, 0.34, 0.18), 0.88 * spot(p, vec2(1.04, 0.72 + 0.07 * cos(t * 1.2)), vec2(0.27, 0.36)));
  col = mix(col, vec3(1.00, 0.62, 0.68), 0.85 * spot(p, vec2(0.62 + 0.03 * sin(t * 1.4), 1.02), vec2(0.26, 0.30)));
  col = mix(col, vec3(0.80, 0.70, 1.00), 0.72 * spot(p, vec2(0.50, -0.06 + 0.04 * cos(t)), vec2(0.22, 0.24)));
  col = mix(col, vec3(1.00, 0.93, 0.80), 0.70 * spot(p, vec2(0.74, 0.50), vec2(0.17, 0.26)));

  // grain: fine specks over coarser ones two pixels wide
  float grain = 0.6 * (hash(gl_FragCoord.xy) - 0.5) + 0.4 * (hash(floor(gl_FragCoord.xy * 0.5) + 31.0) - 0.5);
  gl_FragColor = vec4(col + grain * 0.15, 1.0);
}`,
};

// A band swept along a circle. uv.x is along it, uv.y round its edge.
const BAND = {
  vertexShader: `
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vAlong;
varying vec3 vToEye;
attribute vec3 along;
void main() {
  vec4 at = modelViewMatrix * vec4(position, 1.0);
  vUv = uv;
  vNormal = normalMatrix * normal;
  vAlong = normalMatrix * along;
  vToEye = -at.xyz;
  gl_Position = projectionMatrix * at;
}`,
  fragmentShader: `
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vAlong;
varying vec3 vToEye;
uniform float time;
uniform float ribs;
uniform float shift;
uniform float clear; // 0 solid, 1 only the ribs' edges
${PALETTE}
void main() {
  vec3 n = normalize(gl_FrontFacing ? vNormal : -vNormal);
  vec3 eye = normalize(vToEye);
  float turn = vUv.x * ribs * ${TAU.toFixed(5)};
  // ribs too small to see blur into their middle, or they flicker
  float seen = 1.0 - smoothstep(1.2, 3.0, fwidth(turn));
  vec3 rib = normalize(n + normalize(vAlong) * cos(turn) * 0.75 * seen);
  float edge = pow(1.0 - max(dot(rib, eye), 0.0), 1.6);
  vec3 col = glass(vUv.x * 2.0 + shift + edge * 0.42 + sin(vUv.y * ${TAU.toFixed(5)}) * 0.10 + time * 0.035);
  vec3 half1 = normalize(normalize(vec3(-0.5, 0.9, 0.7)) + eye);
  vec3 half2 = normalize(normalize(vec3(0.9, -0.1, 0.6)) + eye);
  float shine = pow(max(dot(rib, half1), 0.0), 38.0) + 0.45 * pow(max(dot(rib, half2), 0.0), 22.0);
  float groove = mix(1.0, 0.80 + 0.20 * smoothstep(-1.0, 0.1, sin(turn)), seen);
  col = col * groove * (gl_FrontFacing ? 1.0 : 0.86) + shine * vec3(1.0, 0.97, 0.92) * 0.85;
  float lines = smoothstep(0.55, 0.95, abs(cos(turn * 0.5))) * seen + 0.35 * (1.0 - seen);
  float alpha = mix(0.80 + 0.20 * edge, max(lines, edge * 0.5) * 0.85, clear);
  gl_FragColor = vec4(col, clamp(alpha + shine * 0.4, 0.0, 1.0));
}`,
};

const SOLID = {
  vertexShader: `
varying vec3 vNormal;
varying vec3 vToEye;
varying vec3 vAt;
void main() {
  vec4 at = modelViewMatrix * vec4(position, 1.0);
  vNormal = normalMatrix * normal;
  vToEye = -at.xyz;
  vAt = position;
  gl_Position = projectionMatrix * at;
}`,
  fragmentShader: `
varying vec3 vNormal;
varying vec3 vToEye;
varying vec3 vAt;
uniform float time;
uniform float shift;
uniform float plain; // 1: one orange, for the balls
${PALETTE}
void main() {
  vec3 n = normalize(vNormal);
  vec3 eye = normalize(vToEye);
  float edge = pow(1.0 - max(dot(n, eye), 0.0), 2.0);
  float light = 0.5 + 0.5 * dot(n, normalize(vec3(-0.5, 0.9, 0.7)));
  vec3 orange = mix(vec3(0.93, 0.30, 0.0), vec3(1.0, 0.66, 0.22), light);
  vec3 col = mix(glass(shift + dot(n, vec3(0.30, 0.22, 0.0)) + vAt.y * 0.10 + time * 0.03), orange, plain);
  col = mix(col, vec3(1.0, 0.96, 0.9), edge * 0.55);
  float shine = pow(max(dot(n, normalize(normalize(vec3(-0.5, 0.9, 0.7)) + eye)), 0.0), 46.0);
  gl_FragColor = vec4(col + shine * 0.7, 1.0);
}`,
};

// ── shapes ───────────────────────────────────────────────────────────────

// A flat band along a circle, turning over `twist` half times on its way.
function band({ radius, wide, thick, twist, steps = 420, sides = 20 }) {
  const positions = [];
  const uvs = [];
  const alongs = [];
  const index = [];
  const across = new THREE.Vector3();
  const over = new THREE.Vector3();
  const out = new THREE.Vector3();
  const up = new THREE.Vector3(0, 0, 1);
  for (let i = 0; i <= steps; i += 1) {
    const a = (i / steps) * TAU;
    const lean = (a * twist) / 2;
    out.set(Math.cos(a), Math.sin(a), 0);
    across.copy(out).multiplyScalar(Math.cos(lean)).addScaledVector(up, Math.sin(lean));
    over.copy(up).multiplyScalar(Math.cos(lean)).addScaledVector(out, -Math.sin(lean));
    for (let j = 0; j <= sides; j += 1) {
      const b = (j / sides) * TAU;
      const x = Math.cos(b) * wide;
      const y = Math.sin(b) * thick;
      positions.push(
        out.x * radius + across.x * x + over.x * y,
        out.y * radius + across.y * x + over.y * y,
        out.z * radius + across.z * x + over.z * y,
      );
      uvs.push(i / steps, j / sides);
      alongs.push(-out.y, out.x, 0);
      if (i < steps && j < sides) {
        const here = i * (sides + 1) + j;
        const next = here + sides + 1;
        index.push(here, next, here + 1, next, next + 1, here + 1);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('along', new THREE.Float32BufferAttribute(alongs, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

// Four long points with a ridge down each, as in ORION's own symbol.
function star(size) {
  const edge = [];
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * TAU + TAU / 4;
    const far = i % 2 ? 0.2 * size : size * (i % 4 ? 0.78 : 1);
    edge.push([Math.cos(a) * far, Math.sin(a) * far, 0]);
  }
  const positions = [];
  for (let i = 0; i < 8; i += 1) {
    const here = edge[i];
    const next = edge[(i + 1) % 8];
    positions.push(...here, ...next, 0, 0, 0.2 * size, ...next, ...here, 0, 0, -0.2 * size);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals(); // no shared corners, so every face is flat
  return geometry;
}

// ── the scene ────────────────────────────────────────────────────────────

export async function createScene(host, panel, { onLost, onBack } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'low-power' });
  let ratio = Math.min(window.devicePixelRatio || 1, 1.5);
  renderer.setPixelRatio(ratio);
  const canvas = renderer.domElement;
  const time = { value: 0 };
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 40);
  camera.position.z = 9;

  const shader = (parts, uniforms, more) =>
    new THREE.ShaderMaterial({ ...parts, uniforms: { time, ...Object.fromEntries(Object.entries(uniforms).map(([k, value]) => [k, { value }])) }, ...more });

  const air = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), shader(AIR, { aspect: 1, tall: 0, size: new THREE.Vector2(1, 1), pointer: new THREE.Vector3(), drags: Array.from({ length: DRAGS }, () => new THREE.Vector4()) }, { depthWrite: false, depthTest: false }));
  air.frustumCulled = false;
  air.renderOrder = -1;
  scene.add(air);

  const sign = new THREE.Group();
  scene.add(sign);
  // The far side of the glass first, then the near side.
  const glass = (geometry, uniforms) => {
    const group = new THREE.Group();
    [THREE.BackSide, THREE.FrontSide].forEach((side, i) => {
      const mesh = new THREE.Mesh(geometry, shader(BAND, uniforms, { side, transparent: true, depthWrite: i === 1 }));
      mesh.renderOrder = i + 1;
      group.add(mesh);
    });
    sign.add(group);
    return group;
  };
  const ring = glass(band({ radius: 1.18, wide: 0.36, thick: 0.1, twist: 2 }), { ribs: 84, shift: 0, clear: 0 });
  const orbit = glass(band({ radius: 1.72, wide: 0.15, thick: 0.02, twist: 1 }), { ribs: 72, shift: 0.45, clear: 1 });
  const thin = glass(band({ radius: 2.06, wide: 0.022, thick: 0.022, twist: 0, sides: 8 }), { ribs: 0, shift: 0.1, clear: 0 });
  orbit.rotation.set(1.02, 0.34, 0);
  thin.rotation.set(1.22, -0.36, 0);
  const middle = new THREE.Mesh(star(0.78), shader(SOLID, { shift: 0.08, plain: 0 }));
  sign.add(middle);
  const ballShape = new THREE.SphereGeometry(1, 32, 24);
  const ballLook = shader(SOLID, { shift: 0, plain: 1 });
  const balls = [
    { on: thin, radius: 2.06, size: 0.12, from: 0.4, speed: 0.16 },
    { on: thin, radius: 2.06, size: 0.07, from: 3.4, speed: 0.16 },
    { on: orbit, radius: 1.72, size: 0.095, from: 1.9, speed: -0.12 },
  ].map((ball) => {
    const mesh = new THREE.Mesh(ballShape, ballLook);
    mesh.scale.setScalar(ball.size);
    ball.on.add(mesh);
    return { ...ball, mesh };
  });

  // ── size ───────────────────────────────────────────────────────────────

  const resize = () => {
    const width = host.clientWidth;
    const height = host.clientHeight;
    if (!width || !height) return;
    const phone = window.innerWidth < PHONE;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    // the sign's place, as a part of the panel, and its size in px
    const [x, y] = phone ? [0.5, 0.765] : [0.725, 0.5];
    const across = phone ? Math.min(width * 0.96, 390) : Math.min(height * 0.96, width * 0.56);
    camera.setViewOffset(width, height, (0.5 - x) * width, (0.5 - y) * height, width, height);
    camera.updateProjectionMatrix();
    const pxPerUnit = height / (2 * Math.tan((camera.fov / 2) * (Math.PI / 180)) * camera.position.z);
    sign.scale.setScalar(across / pxPerUnit / 4.2);
    air.material.uniforms.aspect.value = width / height;
    air.material.uniforms.tall.value = phone ? 1 : 0;
    air.material.uniforms.size.value.set(width, height);
  };

  // ── movement ───────────────────────────────────────────────────────────

  const lean = { x: 0, y: 0, toX: 0, toY: 0 };
  // the pointer on the mesh, in px from the panel's left and bottom
  const pointer = { x: 0, y: 0, on: false, there: 0 };
  const drags = Array.from({ length: DRAGS }, () => ({ x: 0, y: 0, pullX: 0, pullY: 0, age: 99 }));
  let oldest = 0;
  const bend = (dt) => {
    pointer.there += ((pointer.on ? 1 : 0) - pointer.there) * (1 - Math.exp(-(pointer.on ? 5 : 2.6) * dt));
    air.material.uniforms.pointer.value.set(pointer.x, pointer.y, pointer.there);
    drags.forEach((drag, i) => {
      drag.age += dt;
      const now = Math.exp(-SETTLE * drag.age) * Math.cos(SWING * drag.age);
      air.material.uniforms.drags.value[i].set(drag.x, drag.y, drag.pullX * now, drag.pullY * now);
    });
  };
  const draw = (dt) => {
    time.value += dt;
    const t = time.value;
    bend(dt);
    const ease = 1 - Math.exp(-4 * dt);
    lean.x += (lean.toX - lean.x) * ease;
    lean.y += (lean.toY - lean.y) * ease;
    sign.rotation.set(-0.36 + lean.y * 0.26 + Math.sin(t * 0.31) * 0.05, 0.5 + lean.x * 0.38 + Math.sin(t * 0.23) * 0.09, 0.1);
    ring.rotation.z = t * 0.11;
    orbit.rotation.z = -t * 0.07;
    middle.rotation.set(0, Math.sin(t * 0.42) * 0.55, Math.sin(t * 0.27) * 0.07);
    for (const { mesh, radius, from, speed } of balls) {
      const a = from + t * speed;
      mesh.position.set(Math.cos(a) * radius, Math.sin(a) * radius, 0);
    }
    renderer.render(scene, camera);
  };

  let raf = 0;
  let last = 0;
  let seen = false;
  let lost = false;
  // Where frames keep coming late it draws fewer pixels.
  let counted = 0;
  let spent = 0;
  const watch = (gap) => {
    counted += 1;
    spent += Math.min(gap, 60);
    if (counted < 20) return;
    if (spent / counted > 19 && ratio > 1) {
      ratio = Math.max(1, ratio - 0.25);
      renderer.setPixelRatio(ratio);
      resize();
    }
    counted = spent = 0;
  };
  const tick = (now) => {
    raf = requestAnimationFrame(tick);
    const gap = now - last;
    last = now;
    watch(gap);
    draw(Math.min(gap / 1000, 0.05));
  };
  const sync = () => {
    const on = seen && !lost && !document.hidden;
    if (on && !raf) {
      last = performance.now();
      raf = requestAnimationFrame(tick);
    } else if (!on) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  };

  const onMove = (e) => {
    if (e.pointerType === 'touch') return;
    const box = panel.getBoundingClientRect();
    lean.toX = ((e.clientX - box.left) / box.width) * 2 - 1;
    lean.toY = ((e.clientY - box.top) / box.height) * 2 - 1;

    const x = e.clientX - box.left;
    const y = box.bottom - e.clientY;
    if (!pointer.on) {
      // just arrived: nothing to drag from yet
      Object.assign(pointer, { x, y, on: true });
      return;
    }
    const newest = drags[(oldest + DRAGS - 1) % DRAGS];
    const far = newest.age < 0.12 ? Math.hypot(x - newest.x, y - newest.y) : Infinity;
    if (far > APART) {
      const reach = (v) => Math.max(-PULL, Math.min(PULL, v * 1.3));
      Object.assign(drags[oldest], { x, y, pullX: reach(x - pointer.x), pullY: reach(y - pointer.y), age: 0 });
      oldest = (oldest + 1) % DRAGS;
      pointer.x = x;
      pointer.y = y;
    }
  };
  const onLeave = () => {
    lean.toX = lean.toY = 0;
    pointer.on = false;
  };
  const onContextLost = (e) => {
    e.preventDefault();
    lost = true;
    canvas.hidden = true;
    sync();
    onLost?.();
  };
  const onContextBack = () => {
    lost = false;
    canvas.hidden = false;
    sync();
    onBack?.();
  };

  resize();
  await renderer.compileAsync(scene, camera);
  draw(0);
  host.append(canvas);
  const resized = new ResizeObserver(() => {
    resize();
    if (!lost) draw(0);
  });
  resized.observe(host);
  const inView = new IntersectionObserver(([entry]) => {
    seen = entry.isIntersecting;
    sync();
  });
  inView.observe(host);
  panel.addEventListener('pointermove', onMove);
  panel.addEventListener('pointerleave', onLeave);
  canvas.addEventListener('webglcontextlost', onContextLost);
  canvas.addEventListener('webglcontextrestored', onContextBack);
  document.addEventListener('visibilitychange', sync);

  return {
    dispose() {
      cancelAnimationFrame(raf);
      resized.disconnect();
      inView.disconnect();
      panel.removeEventListener('pointermove', onMove);
      panel.removeEventListener('pointerleave', onLeave);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextBack);
      document.removeEventListener('visibilitychange', sync);
      scene.traverse((part) => {
        part.geometry?.dispose();
        part.material?.dispose();
      });
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
