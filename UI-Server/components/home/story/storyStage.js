// The story's scene: one transparent Three.js canvas behind the hero's and the
// chapters' text. It draws what beatsAt() (beats.js) says for the position it is
// given, with the shared mascot rig (components/mascots) easing into each pose.
//
//   const stage = await createStoryStage(host, frame, { at, onLost, onBack })
//   stage.setProgress(at, px) position on the story, in chapters (chapters.js),
//                             and how far the first chapter still is from the top
//   stage.setPointer(x, y)    pointer, in px from the canvas's top left
//   stage.setActive(on)       draws nothing while off
//   stage.dispose()
//
// frame is an empty element inside the host: the part of the screen the scene
// is fitted to. On phones the hero has no scene, so there the first island
// arrives with the page, from below.
//
// It is ready once what is on screen at the start is built. The other islands
// and mascots follow one by one while the browser is idle, nearest first. A
// piece that cannot be built is left out, and the rest of the story goes on.
//
// Drawing is on demand: every frame while the scroll moves, at most 30 fps for
// breathing and blinking. Loaded with import(), so Three.js stays out of the
// first load. Throws without WebGL.

import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { createKit, Mascot, SPECIES } from '@/components/mascots/mascots';
import { beatsAt } from './beats';
import { DOT, footing } from './ground';
import { lighten } from './lighten';
import { createPlayground } from './playground';

const CAMERA = new THREE.Vector3(1, Math.sqrt(2 / 3), 1).normalize(); // isometric
const RIGHT = new THREE.Vector3(1, 0, -1).normalize();
const UP = new THREE.Vector3().crossVectors(CAMERA, RIGHT).normalize();
const IDLE = 1000 / 30;
const SETTLE = 700; // ms at full rate after the last scroll, while poses ease in
const WARM = 1; // the layer for drawing something once, unseen

// The mascots, and the island at which each is first seen. Phones have fewer in
// the finale: the ones marked there stay out of it.
const CAST = [
  { id: 'robot', near: 0 },
  { id: 'panda', near: 2, phoneFinale: false },
  { id: 'fox', near: 3 },
  { id: 'dino', near: 4, phoneFinale: false },
  { id: 'bunny', near: 4, phoneFinale: false },
  { id: 'penguin', near: 5 },
  { id: 'bear', near: 6 },
  { id: 'cat', near: 6 },
  { id: 'duck', near: 7, phone: false },
  { id: 'husky', near: 7, phone: false },
];

// Lets the page breathe between the slow steps of building the scene.
const pause = () => new Promise((resolve) => setTimeout(resolve));
const idle = () =>
  new Promise((resolve) => {
    if (window.requestIdleCallback) requestIdleCallback(resolve, { timeout: 400 });
    else setTimeout(resolve, 60); // Safari
  });

export async function createStoryStage(host, frame, { at: startAt = 0, onLost, onBack } = {}) {
  const phone = window.matchMedia('(max-width: 47.99em)');
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
  let ratio = Math.min(window.devicePixelRatio || 1, phone.matches ? 1.25 : 1.5);
  renderer.setPixelRatio(ratio);
  let gone = false;

  // The driver only finishes a shader when it is first used. One at a time, so
  // the page never waits for all of them together.
  const finished = new WeakSet();
  const finishShaders = async () => {
    for (const program of [...renderer.info.programs]) {
      if (finished.has(program)) continue;
      finished.add(program);
      await pause();
      if (gone) return;
      program.getUniforms();
    }
  };

  // ── light ──────────────────────────────────────────────────────────────

  const scene = new THREE.Scene();
  let light = null; // from all around, rendered from a small model room
  const lightRoom = (room = new RoomEnvironment()) => {
    light?.dispose();
    const pmrem = new THREE.PMREMGenerator(renderer);
    light = pmrem.fromScene(room);
    scene.environment = light.texture;
    pmrem.dispose();
    room.dispose();
  };
  {
    // Nearly all of the time this takes is its shaders, so those come first.
    const room = new RoomEnvironment();
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
    renderer.setRenderTarget(target); // shaders differ for a texture and for the screen
    const compiled = renderer.compileAsync(room, new THREE.PerspectiveCamera());
    renderer.setRenderTarget(null);
    await compiled;
    await finishShaders();
    await pause();
    lightRoom(room);
    target.dispose();
  }
  scene.environmentIntensity = 0.34;
  const sky = new THREE.HemisphereLight('#ffffff', '#fff1ea', 0.87);
  const sun = new THREE.DirectionalLight('#fff8f0', 0.68);
  sun.position.set(-1, 6, 5);
  scene.add(sky, sun);
  for (const lamp of [sky, sun]) lamp.layers.enable(WARM);
  await pause();

  // ── the dot ────────────────────────────────────────────────────────────

  const world = createPlayground(scene);
  const dot = new THREE.Mesh(
    new THREE.SphereGeometry(DOT, 48, 36),
    new THREE.MeshStandardMaterial({ color: '#ff6b00', roughness: 0.85, envMapIntensity: 0.5 })
  );
  scene.add(dot);
  const dotShadow = world.shadow(scene, null, 0.3);
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.9, 1, 48).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, depthWrite: false })
  );
  scene.add(ring);

  // ── the mascots ────────────────────────────────────────────────────────

  const logo = new THREE.TextureLoader().load('/assets/aakaar-mark.png');
  logo.colorSpace = THREE.SRGBColorSpace;
  const kit = createKit(logo);
  const cast = {};
  const join = (id) => {
    const group = new THREE.Group();
    const mascot = new Mascot(SPECIES.find((s) => s.id === id), kit, 0);
    mascot.nameIn = Infinity; // Bolt's screen keeps its face: no text in the scene
    // The rig's glowing parts are set for a dark room; here they keep their colour.
    mascot.root.traverse(({ material }) => {
      if (material?.emissiveIntensity > 1) {
        material.color.set('#000000');
        material.emissiveIntensity = 1;
      }
    });
    group.add(mascot.root);
    mascot.shadow = world.shadow(group, null, 0.7);
    mascot.fresh = true;
    const enter = () => {
      cast[id] = mascot;
      scene.add(group);
    };
    const leave = () => {
      delete cast[id];
      scene.remove(group);
    };
    const then = () => {
      try {
        lighten(mascot);
      } catch (error) {
        console.warn(`Story: ${id} stays in parts`, error); // looks the same, takes more to draw
      }
    };
    return { things: [group], enter, leave, then };
  };
  // things for their hands, from the scenes: Kit's brush
  const equip = () => {
    for (const part of world.made) {
      for (const [id, thing] of Object.entries(part?.gear || {})) {
        if (cast[id] && !thing.parent) cast[id].arms[1].add(thing);
      }
    }
  };

  // ── camera ─────────────────────────────────────────────────────────────

  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 120);
  camera.position.copy(CAMERA).multiplyScalar(60);
  camera.lookAt(0, 0, 0);
  let width = 1;
  let height = 1;
  let box = { x: 0, y: 0, width: 1, height: 1 };
  let stale = true; // the canvas has a new size to take on
  let ahead = 0; // px the first chapter still has to come up
  const measure = () => {
    stale = false;
    width = Math.max(1, host.clientWidth);
    height = Math.max(1, host.clientHeight);
    box = { x: frame.offsetLeft, y: frame.offsetTop, width: frame.offsetWidth, height: frame.offsetHeight };
    renderer.setSize(width, height, false);
  };
  const aim = ({ look, wide, tall }) => {
    const scale = Math.min(box.width / wide, box.height / tall); // px per world unit
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2 + (phone.matches ? Math.max(0, ahead) : 0);
    camera.position.copy(CAMERA).multiplyScalar(60).add(look);
    camera.left = -x / scale;
    camera.right = (width - x) / scale;
    camera.top = y / scale;
    camera.bottom = (y - height) / scale;
    camera.updateProjectionMatrix();
    return scale;
  };
  const away = new THREE.Vector3();
  const inView = (place, look) => {
    away.subVectors(place, look);
    const x = away.dot(RIGHT);
    const y = away.dot(UP);
    return x > camera.left - 1.5 && x < camera.right + 1.5 && y > camera.bottom - 3 && y < camera.top + 1;
  };

  // ── putting a pose on the rig ──────────────────────────────────────────

  // The rig walks at its own pace; here the scroll sets the place, so the step
  // cycle is driven by the ground covered instead.
  const step = new THREE.Vector3();
  const put = (mascot, pose, place, dt) => {
    step.set(place.x - mascot.c.x, 0, place.z - mascot.c.z);
    mascot.place(place.x, place.z);
    if (step.length() > 1.5 || mascot.fresh) {
      // a jump down the page, not a walk
      step.setScalar(0);
      mascot.c.yaw = pose.yaw;
      mascot.fresh = false;
    }
    if (pose.glide) step.setScalar(0); // carried along by its island
    const speed = step.length() / dt;
    mascot.speed = Math.min(speed, 1);
    mascot.walkPhase += Math.min((step.length() / 0.34) * Math.PI, dt * 16);
    mascot.t.yaw = speed > 0.3 && !pose.lean ? Math.atan2(step.x, step.z) : pose.yaw;
    [mascot.t.armL, mascot.t.armR] = pose.arms;
    mascot.t.lean = pose.lean || 0;
    mascot.t.hop = pose.hop || 0;
    mascot.t.sit = pose.sit || 0;
    mascot.elev = pose.elev || 0;
    mascot.nod = pose.nod || 0;
    mascot.wave = pose.wave || 0;
    mascot.setExpression(pose.expression);
    mascot.t.headYaw = mascot.t.headPitch = mascot.t.eyeX = mascot.t.eyeY = 0;
  };

  const pointer = { x: 0, y: 0, seen: false };
  const target = new THREE.Vector3();
  const head = new THREE.Vector3();
  const lookAtPointer = (mascot, scale, amount) => {
    if (!pointer.seen || amount <= 0) return;
    head.copy(mascot.root.position);
    head.y += 1.5;
    target.copy(head).project(camera);
    const dx = pointer.x - ((target.x + 1) / 2) * width;
    const dy = pointer.y - ((1 - target.y) / 2) * height;
    target.copy(head).addScaledVector(CAMERA, 3).addScaledVector(RIGHT, dx / scale).addScaledVector(UP, -dy / scale);
    mascot.lookAt(target);
    for (const joint of ['headYaw', 'headPitch', 'eyeX', 'eyeY']) mascot.t[joint] *= amount;
  };

  const FINALE = 7;
  const place = new THREE.Vector3();
  const hand = new THREE.Vector3();
  const draw = (at, dt, now, beats = beatsAt(at)) => {
    if (stale) measure();
    const small = phone.matches;
    const scale = aim(beats);
    // phones have no scene in the hero, so Bolt is there before the page is
    if (small && at < 1) beats.cast.robot = beatsAt(1).cast.robot;

    for (const { id, phoneFinale = true, phone: onPhone = true } of CAST) {
      const mascot = cast[id];
      if (!mascot) continue;
      const pose = beats.cast[id];
      const out = small && (!onPhone || (!phoneFinale && at > FINALE - 0.3));
      if (pose) place.copy(pose.spot).add(beats.shift[pose.on]);
      const seen = !!pose && !out && inView(place, beats.look);
      mascot.root.visible = mascot.shadow.visible = seen;
      if (!seen) {
        mascot.fresh = true;
        continue;
      }
      pose.glide = at > FINALE - 0.3;
      put(mascot, pose, place, dt);
      if (pose.look === 'dot') mascot.lookAt(dot.position);
      else if (pose.look) mascot.lookAt(target.copy(pose.look).add(beats.shift[pose.on]));
      else lookAtPointer(mascot, scale, small ? 0 : pose.pointer || 0);
      mascot.update(dt, now, 1);
      mascot.shadow.scale.setScalar(0.48 + 0.24 * footing(pose.spot)); // smaller on the stones
      mascot.shadow.material.opacity = 0.34;
    }

    dot.position.copy(beats.dot.spot);
    const { squash = 0, held = 0, by } = beats.dot;
    if (held && cast[by]) {
      const arm = cast[by].arms[0];
      arm.updateWorldMatrix(true, false);
      arm.localToWorld(hand.set(0, -0.46, 0.02));
      hand.y += DOT + 0.09;
      dot.position.lerp(hand, held);
    }
    dot.scale.set(1 + squash * 0.18, 1 - squash * 0.28, 1 + squash * 0.18);
    dot.position.y -= squash * DOT * 0.28;
    const lift = THREE.MathUtils.clamp(dot.position.y - DOT, 0, 2);
    dotShadow.position.set(dot.position.x, 0.02, dot.position.z);
    dotShadow.scale.setScalar(0.32 + lift * 0.1);
    dotShadow.material.opacity = (0.4 / (1 + lift * 1.6)) * (lift < 0.05 ? 1 : footing(dot.position));

    ring.visible = !!beats.ring && beats.ring.k > 0 && beats.ring.k < 1;
    if (ring.visible) {
      ring.position.copy(beats.ring.spot).setY(0.025);
      ring.scale.setScalar(0.2 + beats.ring.k * 0.7);
      ring.material.opacity = 1 - beats.ring.k;
    }

    world.show(beats, { cast, now, firstHidden: small && at < FINALE - 0.5 });
    renderer.render(scene, camera);
  };

  // ── building, one piece at a time ──────────────────────────────────────

  let at = startAt;
  const jobs = [
    ...world.made.map((_, i) => ({ near: i, make: () => world.build(i) })),
    { near: 2, make: () => ({ things: [ring], enter() {}, leave() {} }) }, // there already; its shader is not
    ...CAST.filter(({ phone: onPhone = true }) => onPhone || !phone.matches).map(({ id, near }) => ({ id, near, make: () => join(id) })),
  ];
  // Sends something to the GPU before it is needed: drawn once, by itself and
  // very small, and then drawn over in the same go.
  const everywhere = new THREE.OrthographicCamera(-200, 200, 200, -200, 0.1, 600);
  everywhere.position.copy(CAMERA).multiplyScalar(300);
  everywhere.lookAt(0, 0, 0);
  everywhere.layers.set(WARM);
  const warm = (things) => {
    const hidden = [];
    for (const thing of things) {
      thing.traverse((o) => {
        o.layers.enable(WARM);
        if (!o.visible) hidden.push(o);
        o.visible = true;
      });
    }
    renderer.setViewport(0, 0, 4, 4);
    try {
      renderer.render(scene, everywhere);
    } finally {
      renderer.setViewport(0, 0, width, height);
    }
    for (const o of hidden) o.visible = false;
    for (const thing of things) thing.traverse((o) => o.layers.disable(WARM));
  };
  const make = async (job) => {
    const { things, enter, leave, then } = job.make();
    await pause();
    then?.();
    await pause();
    if (gone) return;
    for (const thing of things) await renderer.compileAsync(thing, camera, scene);
    await finishShaders();
    await pause();
    if (gone) return;
    enter();
    try {
      equip();
      warm(things);
      draw(at, 1 / 60, performance.now() / 1000);
    } catch (error) {
      leave(); // or it would stop every frame from here on
      throw error;
    }
  };
  const attempt = async (job) => {
    try {
      await make(job);
      return true;
    } catch (error) {
      if (!gone) console.warn(`Story: ${job.id || `piece ${job.near}`} is left out`, error);
      return false;
    }
  };
  const nearest = () => jobs.sort((a, b) => Math.abs(a.near - at) - Math.abs(b.near - at))[0];

  measure();
  const first = Math.max(1, Math.round(at));
  const atStart = ({ near, id }) => near === first || (first === 1 && (id === 'robot' || (near === 0 && !phone.matches)));
  const starting = jobs.filter(atStart); // none when the page opens below the story
  let failed = 0;
  for (const job of starting) {
    jobs.splice(jobs.indexOf(job), 1);
    if (!(await attempt(job))) failed += 1;
  }
  if (failed && failed === starting.length) throw new Error('Story: nothing could be built'); // the pictures stay
  const canvas = renderer.domElement;
  host.appendChild(canvas);

  let complete = false; // everything is built, not only started
  (async () => {
    while (jobs.length && !gone) {
      // soon needed: next turn; otherwise when the browser has nothing else to do
      await (Math.abs(nearest().near - at) < 1.2 ? pause() : idle());
      if (gone) return;
      const job = nearest();
      jobs.splice(jobs.indexOf(job), 1);
      await attempt(job);
    }
    complete = !gone;
  })();

  // ── when to draw ───────────────────────────────────────────────────────

  let movedAt = 0;
  let last = 0;
  let raf = 0;
  let ticked = 0;
  let beat = 1000 / 60; // the screen's own frame time: 33 ms on a phone saving power
  let slow = 0;
  let wasBelow = false;
  const tick = (now) => {
    raf = requestAnimationFrame(tick);
    const wait = now - ticked;
    ticked = now;
    if (wait > 3) beat = Math.min(beat * 1.02, wait);
    const moving = now - movedAt < SETTLE;
    const gap = now - last;
    if (!moving && gap < IDLE - 2 && !stale) return;
    // On phones, nothing to draw while the first island is still below the screen.
    const below = phone.matches && ahead > height - box.y;
    if (below && wasBelow && !stale) return;
    wasBelow = below;
    last = now;
    // frames that keep coming late while scrolling: draw fewer pixels
    if (moving && wait < 200) {
      slow = wait > Math.max(24, beat * 1.6) ? slow + 1 : Math.max(0, slow - 0.5);
      if (slow > 24 && ratio > 0.8) {
        slow = 0;
        ratio = Math.max(0.75, ratio * 0.8);
        renderer.setPixelRatio(ratio);
      }
    }
    draw(at, Math.min(gap / 1000, 1 / 20) || 1 / 60, now / 1000);
  };

  const resized = new ResizeObserver(() => {
    stale = true;
  });
  resized.observe(host);
  resized.observe(frame);

  const lost = () => {
    canvas.style.setProperty('opacity', '0');
    onLost?.();
  };
  const restored = () => {
    lightRoom(); // three.js restores everything else itself
    canvas.style.removeProperty('opacity');
    onBack?.();
  };
  canvas.addEventListener('webglcontextlost', lost);
  canvas.addEventListener('webglcontextrestored', restored);

  return {
    setProgress(next, px) {
      if (next === at) return;
      at = next;
      ahead = px;
      movedAt = performance.now();
    },
    setPointer(x, y) {
      Object.assign(pointer, { x, y, seen: true });
    },
    setActive(on) {
      cancelAnimationFrame(raf);
      raf = on ? requestAnimationFrame(tick) : 0;
      if (on) movedAt = performance.now();
    },
    // For capture.js: whether every piece is there, and the scene once every
    // pose has settled, with beats of its own if it brings them. The canvas can
    // be read until the current task ends.
    get complete() {
      return complete;
    },
    still(where, beats) {
      for (let i = 0; i < 180; i += 1) draw(where, 1 / 60, i / 60, beats);
      return canvas;
    },
    dispose() {
      gone = true;
      cancelAnimationFrame(raf);
      resized.disconnect();
      canvas.removeEventListener('webglcontextlost', lost);
      canvas.removeEventListener('webglcontextrestored', restored);
      scene.traverse((o) => {
        o.geometry?.dispose();
        for (const m of [o.material].flat().filter(Boolean)) {
          if (!m.map?.userData.shared) m.map?.dispose();
          m.dispose();
        }
      });
      kit.dispose();
      light.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
}
