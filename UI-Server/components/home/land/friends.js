// Kit and Bolt on the footer's hill, in 3D: the same rig and light as the story
// (story/studio.js) on a canvas not much bigger than they are. They follow the
// pointer, or the dot while it is away; they answer a press and nod off at night
// when nobody is about. Loaded with import() when the footer is near.
//
//   const friends = await createFriends(host, { onLost, onBack })  // throws without WebGL
//   friends.look(x, y, isDot, high)   px on the screen; look(null): nothing to see
//   friends.greet('fox' | 'robot' | 'both')
//   friends.cheer()
//   friends.setNight(bool)
//   friends.setActive(bool)           draws only while active, at 30 fps when calm
//   friends.dispose()
//
// The canvas reaches above the host, which is as big as their picture, so there
// is room to jump (.friends in home.module.css).

import * as THREE from 'three';
import { hopArc } from '@/components/mascots/mascots';
import { lighten } from '../story/lighten';
import { spot, TO_VIEWER } from '../story/ground';
import { createBuilder } from '../story/solids';
import { createStudio, pause } from '../story/studio';

const CAMERA = new THREE.Vector3(1, Math.sqrt(2 / 3), 1).normalize(); // isometric, as in the story
const RIGHT = new THREE.Vector3(1, 0, -1).normalize();
const UP = new THREE.Vector3().crossVectors(CAMERA, RIGHT).normalize();
// what the picture shows (FOOTER in story/capture.js)
const WIDE = 3.9;
const LOW = -(WIDE * 0.75) / 2;
const LOOK = spot([0.02, 0], 0.84);

const IDLE = 1000 / 30;
const SITTING = [[0, 0.15], [0, 0.15]];
const JUMP = 1.5; // jumps per second
const CAST = [
  { id: 'fox', at: spot([-0.72, 0]), yaw: TO_VIEWER + 0.16, says: 'laugh' },
  { id: 'robot', at: spot([0.7, 0]), yaw: TO_VIEWER - 0.16, says: 'happy' },
];
const DAY = { sky: 0.87, sun: 0.68, room: 0.34, tint: new THREE.Color('#ffffff') };
const NIGHT = { sky: 0.62, sun: 0.22, room: 0.2, tint: new THREE.Color('#aeb8ff') };

export async function createFriends(host, { onLost, onBack } = {}) {
  const studio = await createStudio(Math.min(window.devicePixelRatio || 1, 2));
  const { renderer, scene } = studio;
  const camera = new THREE.OrthographicCamera(-WIDE / 2, WIDE / 2, 1, LOW, 0.1, 120);
  camera.position.copy(CAMERA).multiplyScalar(60).add(LOOK);
  camera.lookAt(LOOK);

  const { shadow } = createBuilder();
  const cast = CAST.map((who) => {
    const mascot = studio.mascot(who.id);
    scene.add(mascot.root);
    mascot.shadow = shadow(scene, null, 0.7);
    mascot.place(who.at.x, who.at.z);
    mascot.c.yaw = mascot.t.yaw = who.yaw;
    mascot.t.sit = 1;
    try {
      lighten(mascot);
    } catch {
      // looks the same, takes more to draw
    }
    return { ...who, mascot, jumps: 0, from: 0, wave: 0 };
  });
  await pause();
  await renderer.compileAsync(scene, camera);
  await studio.finishShaders();

  // ── a frame ────────────────────────────────────────────────────────────

  const gaze = { x: 0, y: 0, on: false, isDot: false, high: false, at: 0 };
  const point = new THREE.Vector3();
  let night = false;
  let dark = 0; // 0 by day, 1 by night
  let clock = 0; // s it has been running
  let waveAt = 1.2; // when Bolt waves next
  let stale = true;

  const measure = () => {
    stale = false;
    const width = host.clientWidth;
    const height = canvas.clientHeight;
    renderer.setSize(width, height, false);
    camera.top = LOW + (WIDE * height) / width;
    camera.updateProjectionMatrix();
  };

  const draw = (dt) => {
    if (stale) measure();
    clock += dt;
    dark += ((night ? 1 : 0) - dark) * (1 - Math.exp(-2.4 * dt));
    studio.sky.intensity = THREE.MathUtils.lerp(DAY.sky, NIGHT.sky, dark);
    studio.sun.intensity = THREE.MathUtils.lerp(DAY.sun, NIGHT.sun, dark);
    scene.environmentIntensity = THREE.MathUtils.lerp(DAY.room, NIGHT.room, dark);
    studio.sky.color.lerpColors(DAY.tint, NIGHT.tint, dark);
    studio.sun.color.lerpColors(DAY.tint, NIGHT.tint, dark);

    const quietFor = clock - gaze.at;
    const asleep = night && !gaze.isDot && quietFor > 5;
    if (gaze.on) {
      const { left, top, width } = canvas.getBoundingClientRect();
      const unit = WIDE / width;
      point.copy(LOOK)
        .addScaledVector(CAMERA, 3)
        .addScaledVector(RIGHT, (gaze.x - left) * unit - WIDE / 2)
        .addScaledVector(UP, camera.top - (gaze.y - top) * unit);
    }
    if (!asleep && clock > waveAt) {
      cast[1].wave = clock + 2.6;
      waveAt = clock + 11 + Math.random() * 6;
    }

    for (const [i, one] of cast.entries()) {
      const { mascot, says } = one;
      const { t } = mascot;
      const jumping = one.jumps > 0 && clock < one.from + one.jumps / JUMP;
      const time = clock - one.from;
      if (!jumping) one.jumps = 0;
      const waving = clock < one.wave;
      t.sit = jumping ? 0 : 1;
      t.hop = jumping && time > 0.12 ? hopArc(time - 0.12, JUMP, 0.42) : 0;
      [t.armL, t.armR] = jumping ? [[2.5, 0.35], [2.5, 0.35]] : waving ? [SITTING[0], [0, 2.3]] : SITTING;
      mascot.wave = waving && !jumping ? 1 : 0;
      mascot.kick = asleep || jumping ? 0 : 0.35; // legs swinging
      t.eyes = asleep ? 0 : 1;
      mascot.breathRate = asleep ? 0.55 : 1;
      mascot.breathDepth = asleep ? 2.2 : 1;
      t.headTilt = asleep ? (i ? 0.16 : -0.16) : 0;
      mascot.setExpression(jumping ? 'laugh' : gaze.high ? 'surprised' : asleep ? 'smile' : waving || one.id === 'robot' ? says : gaze.isDot ? 'happy' : says);
      if (gaze.on && !asleep) mascot.lookAt(point);
      else {
        t.headYaw = t.eyeX = t.eyeY = 0;
        t.headPitch = asleep ? 0.3 : 0;
      }
      mascot.update(dt, clock, 1);
      mascot.shadow.material.opacity = 0.34;
      mascot.shadow.scale.setScalar(0.72 - Math.min(0.25, mascot.c.hop * 0.4));
    }
    renderer.render(scene, camera);
  };

  // ── when to draw ───────────────────────────────────────────────────────

  let raf = 0;
  let timer = 0;
  let last = 0;
  let fullUntil = 0;
  const frame = () => {
    raf = requestAnimationFrame(tick);
  };
  const tick = (now) => {
    // Calm: asks for a frame only when one is due. Every frame asked for makes
    // the browser look at the whole page.
    if (now < fullUntil) frame();
    else timer = setTimeout(frame, IDLE - 10);
    draw(Math.min((now - last) / 1000, 1 / 20) || 1 / 60);
    last = now;
  };
  const stop = () => {
    clearTimeout(timer);
    cancelAnimationFrame(raf);
  };
  const lively = (seconds) => {
    fullUntil = Math.max(fullUntil, performance.now() + seconds * 1000);
  };
  const jump = (one, jumps, after = 0) => {
    if (one.jumps) return;
    Object.assign(one, { jumps, from: clock + after, wave: 0 });
    lively(jumps / JUMP + after + 1);
  };

  const canvas = renderer.domElement;
  host.append(canvas);
  const resized = new ResizeObserver(() => {
    stale = true;
  });
  resized.observe(host);
  for (let i = 0; i < 90; i += 1) for (const { mascot } of cast) mascot.update(1 / 60, i / 60, 1); // already sitting
  draw(1 / 60);

  const lost = () => onLost?.();
  const restored = () => {
    studio.relight(); // three.js restores everything else itself
    onBack?.();
  };
  canvas.addEventListener('webglcontextlost', lost);
  canvas.addEventListener('webglcontextrestored', restored);

  return {
    look(x, y, isDot = false, high = false) {
      const on = x !== null;
      if (on && (x !== gaze.x || y !== gaze.y || isDot)) gaze.at = clock;
      Object.assign(gaze, { on, isDot, high });
      if (on) Object.assign(gaze, { x, y });
      if (isDot) lively(0.4);
    },
    greet(who) {
      gaze.at = clock;
      for (const [i, one] of cast.entries()) {
        if (who === 'both' || who === one.id) jump(one, 2, who === 'both' ? i * 0.16 : 0);
        else if (one.id === 'robot') one.wave = clock + 1.8;
      }
    },
    cheer() {
      gaze.at = clock;
      cast.forEach((one, i) => jump(one, 3, i * 0.18));
    },
    setNight(on) {
      night = on;
      gaze.at = clock;
    },
    setActive(on) {
      stop();
      last = performance.now();
      if (on) frame();
    },
    dispose() {
      stop();
      resized.disconnect();
      canvas.removeEventListener('webglcontextlost', lost);
      canvas.removeEventListener('webglcontextrestored', restored);
      studio.dispose();
      canvas.remove();
    },
  };
}
