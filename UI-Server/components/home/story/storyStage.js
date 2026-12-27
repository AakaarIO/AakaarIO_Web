// The story's scene: one transparent Three.js canvas behind the hero's and the
// chapters' text. It draws what beatsAt() (beats.js) says for the position it is
// given, with the shared mascot rig (components/mascots) easing into each pose.
//
//   const stage = await createStoryStage(host, frame)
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
// Drawing is on demand: every frame while the scroll moves, at most 30 fps for
// breathing and blinking. Loaded with import(), so Three.js stays out of the
// first load. Throws without WebGL.

import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { createKit, Mascot, SPECIES } from '@/components/mascots/mascots';
import { beatsAt, DOT, footing, ISLANDS } from './beats';
import { buildPlayground } from './playground';

const CAMERA = new THREE.Vector3(1, Math.sqrt(2 / 3), 1).normalize(); // isometric
const RIGHT = new THREE.Vector3(1, 0, -1).normalize();
const UP = new THREE.Vector3().crossVectors(CAMERA, RIGHT).normalize();
const EYES = 0.75; // the camera looks this far above the ground
const IDLE = 1000 / 30;
const STOPS = ISLANDS.length - 1;
const SETTLE = 700; // ms at full rate after the last scroll, while poses ease in

// Lets the page breathe between the slow steps of building the scene.
const pause = () => new Promise((resolve) => setTimeout(resolve));

export async function createStoryStage(host, frame) {
  const phone = window.matchMedia('(max-width: 47.99em)');
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
  let ratio = Math.min(window.devicePixelRatio || 1, phone.matches ? 1.25 : 1.5);
  renderer.setPixelRatio(ratio);

  await pause();

  const scene = new THREE.Scene();
  let room = null; // light from all around, rendered from a small model room
  const lightRoom = () => {
    room?.dispose();
    const pmrem = new THREE.PMREMGenerator(renderer);
    room = pmrem.fromScene(new RoomEnvironment());
    scene.environment = room.texture;
    pmrem.dispose();
  };
  lightRoom();
  scene.environmentIntensity = 0.34;
  scene.add(new THREE.HemisphereLight('#ffffff', '#fff1ea', 1.14));
  const sun = new THREE.DirectionalLight('#fff8f0', 0.68);
  sun.position.set(-1, 6, 5);
  scene.add(sun);
  await pause();

  const world = buildPlayground();
  scene.add(world.hero, world.chapters);
  await pause();

  const logo = new THREE.TextureLoader().load('/assets/aakaar-mark.png');
  logo.colorSpace = THREE.SRGBColorSpace;
  const kit = createKit(logo);
  const cast = (id) => {
    const mascot = new Mascot(SPECIES.find((s) => s.id === id), kit, 0);
    mascot.nameIn = Infinity; // Bolt's screen keeps its face: no text in the scene
    // The rig's glowing parts are set for a dark room; here they keep their colour.
    mascot.root.traverse(({ material }) => {
      if (material?.emissiveIntensity > 1) {
        material.color.set('#000000');
        material.emissiveIntensity = 1;
      }
    });
    mascot.shadow = world.shadow(new THREE.Vector3(), 0.7);
    mascot.shadow.material.opacity = 0;
    scene.add(mascot.root);
    return mascot;
  };
  const bolt = cast('robot');
  await pause();
  const bao = cast('panda');
  await pause();

  const dot = new THREE.Mesh(
    new THREE.SphereGeometry(DOT, 48, 36),
    new THREE.MeshStandardMaterial({ color: '#ff6b00', roughness: 0.85, envMapIntensity: 0.5 })
  );
  scene.add(dot);
  const dotShadow = world.shadow(new THREE.Vector3(), 0.3, 0.3);
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.9, 1, 48).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, depthWrite: false })
  );
  scene.add(ring);

  // ── camera ─────────────────────────────────────────────────────────────

  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 80);
  camera.position.copy(CAMERA).multiplyScalar(40);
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
    camera.position.copy(CAMERA).multiplyScalar(40).add(look);
    camera.position.y += EYES;
    camera.left = -x / scale;
    camera.right = (width - x) / scale;
    camera.top = y / scale;
    camera.bottom = (y - height) / scale;
    camera.updateProjectionMatrix();
    return scale;
  };

  // ── putting a pose on the rig ──────────────────────────────────────────

  // The rig walks at its own pace; here the scroll sets the place, so the step
  // cycle is driven by the ground covered instead.
  const step = new THREE.Vector3();
  const put = (mascot, pose, dt) => {
    step.set(pose.spot.x - mascot.c.x, 0, pose.spot.z - mascot.c.z);
    mascot.place(pose.spot.x, pose.spot.z);
    if (step.length() > 1.5) {
      // a jump down the page, not a walk
      step.setScalar(0);
      mascot.c.yaw = pose.yaw;
    }
    const speed = step.length() / dt;
    mascot.speed = Math.min(speed, 1);
    mascot.walkPhase += Math.min((step.length() / 0.34) * Math.PI, dt * 16);
    mascot.t.yaw = speed > 0.3 && !pose.lean ? Math.atan2(step.x, step.z) : pose.yaw;
    [mascot.t.armL, mascot.t.armR] = pose.arms;
    mascot.t.lean = pose.lean || 0;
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

  const hand = new THREE.Vector3();
  const draw = (at, dt, now) => {
    if (stale) measure();
    const beats = beatsAt(at);
    const scale = aim(beats);
    const first = !phone.matches; // phones have no scene in the hero
    world.hero.visible = first;

    if (!first && at < 1) beats.bolt = beatsAt(1).bolt;
    bolt.root.visible = bolt.shadow.visible = at < 2.5;
    if (bolt.root.visible) {
      put(bolt, beats.bolt, dt);
      if (beats.bolt.dot) bolt.lookAt(dot.position);
      else lookAtPointer(bolt, scale, first ? beats.bolt.pointer : 0);
      bolt.update(dt, now, 1);
      bolt.shadow.scale.setScalar(0.48 + 0.24 * footing(bolt.c)); // smaller on the stones
      bolt.shadow.material.opacity = 0.34;
    }
    bao.root.visible = bao.shadow.visible = at > 1.5;
    if (bao.root.visible) {
      put(bao, beats.bao, dt);
      if (beats.bao.dot) bao.lookAt(dot.position);
      bao.update(dt, now, 1);
      bao.shadow.scale.setScalar(0.72);
      bao.shadow.material.opacity = 0.34;
    }

    dot.position.copy(beats.dot.spot);
    if (beats.dot.held) {
      const arm = bolt.arms[0];
      arm.updateWorldMatrix(true, false);
      arm.localToWorld(hand.set(0, -0.46, 0.02));
      hand.y += DOT + 0.09;
      dot.position.lerp(hand, beats.dot.held);
    }
    const { squash } = beats.dot;
    dot.scale.set(1 + squash * 0.18, 1 - squash * 0.28, 1 + squash * 0.18);
    dot.position.y -= squash * DOT * 0.28;
    const lift = THREE.MathUtils.clamp(dot.position.y - DOT, 0, 2);
    dotShadow.position.set(dot.position.x, 0.02, dot.position.z);
    dotShadow.scale.setScalar(0.32 + lift * 0.1);
    dotShadow.material.opacity = (0.4 / (1 + lift * 1.6)) * (lift < 0.05 ? 1 : footing(dot.position));

    ring.visible = beats.dot.ring > 0 && beats.dot.ring < 1;
    ring.position.copy(beats.dot.ringSpot).setY(0.025);
    ring.scale.setScalar(0.2 + beats.dot.ring * 0.7);
    ring.material.opacity = 1 - beats.dot.ring;

    world.bubble.visible = beats.bubble > 0;
    world.bubble.scale.setScalar(Math.max(0.001, beats.bubble));
    world.drawPlan(beats.drawn);
    renderer.render(scene, camera);
  };

  // ── when to draw ───────────────────────────────────────────────────────

  let at = 0;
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

  const canvas = renderer.domElement;
  const lost = () => canvas.style.setProperty('opacity', '0');
  const restored = () => {
    lightRoom(); // three.js restores everything else itself
    canvas.style.removeProperty('opacity');
  };
  canvas.addEventListener('webglcontextlost', lost);
  canvas.addEventListener('webglcontextrestored', restored);

  measure();
  aim(beatsAt(0));
  await renderer.compileAsync(scene, camera);
  // The driver only finishes a shader when it is first used. One at a time, so
  // the page never waits for all of them together.
  for (const program of renderer.info.programs) {
    await pause();
    program.getUniforms();
  }
  // Draw every place once, unseen, so nothing is sent to the GPU mid-scroll.
  for (let place = 0; place <= STOPS; place += 1) {
    await pause();
    draw(place + 0.4, 1 / 60, 0);
  }
  host.appendChild(canvas);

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
    dispose() {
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
      room.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
}
