// arixStage.js — the 3D Arix for the editor canvas.
//
// Reuses the real AakaarIO fox from components/mascots (same Mascot rig and
// materials as the sign-in page: hoodie with the logo, headphones, sneakers,
// white-tipped tail) in a small, transparent WebGL strip.
//
// Arix has a life of his own on that strip. He strolls to a spot, then does
// something — sketches on his tablet, sips coffee, scrolls his phone, sits
// down with his laptop or a book, nods along to music, stretches, looks
// around, hops, skateboards across, does a little yoga or a round of games —
// then strolls on. Never the same thing twice in a row. And he reacts to the
// editor:
//
//   working   (the AI is busy)   sits down and types on his laptop
//   celebrate (a change landed)  cheers with pom-poms
//   listen    (hovered / chat)   stands and gives you his full attention
//   nap       (no input ~75s)    yawns, curls up and sleeps; wakes with a
//                                stretch as soon as you do something
//
// Mascot.update() does the walk cycle, turning, breathing and blinking; this
// file only sets targets (the same approach as the sign-in stage).
//
// Loaded lazily (import()) by Arix.jsx so Three.js stays out of the editor's
// main bundle. Throws if WebGL is unavailable — the caller falls back to the
// flat SVG fox.
//
//   const stage = createArixStage(host, { reducedMotion, onFrame, onActivity })
//   stage.setMood('idle' | 'thinking' | 'happy')
//   stage.wave()
//   stage.poke()               the user did something (wakes him up)
//   stage.setPaused(bool)      stop and listen (hovered / chatting)
//   stage.setRoutine(bool)     idle activities on/off (/settings) — off, he
//                              stands calmly in his corner
//   stage.dispose()
//
// onFrame(px) receives the fox's horizontal centre in host pixels each frame,
// so the DOM hit area and speech bubble can follow him. onActivity({ id,
// label }) fires when what he's doing changes (e.g. to show "Zz" or a title).

import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { createKit, Mascot, SPECIES, hopArc } from '@/components/mascots/mascots';

const VIEW_H = 2.45; // world units visible vertically (the fox is ~2 tall)
const EDGE = 0.6; // keep the walk this far from the strip's ends
const rand = (a, b) => a + Math.random() * (b - a);

function shadowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(0,0,0,0.8)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createArixStage(host, { reducedMotion = false, onFrame, onActivity } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.setClearColor(0x000000, 0);
  renderer.domElement.style.cssText = 'display:block;width:100%;height:100%;pointer-events:none';
  renderer.domElement.setAttribute('aria-hidden', 'true');
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.35;

  // Same warm look as the sign-in room: soft sky, front key, orange rims.
  scene.add(new THREE.HemisphereLight('#fff3e6', '#1a0c06', 0.75));
  const key = new THREE.DirectionalLight('#fff1e2', 1.7);
  key.position.set(3, 7, 12);
  scene.add(key);
  const rimL = new THREE.DirectionalLight('#ff7a1a', 2.4);
  rimL.position.set(-7, 5, -7);
  scene.add(rimL);
  const rimR = new THREE.DirectionalLight('#ff8a2a', 1.9);
  rimR.position.set(7, 4, -6);
  scene.add(rimR);

  // Orthographic so the walk is a true straight line at a constant size.
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
  camera.position.set(0, 2.1, 10);
  camera.lookAt(0, 1.02, 0);

  const logoTex = new THREE.TextureLoader().load('/assets/aakaar-mark.png');
  logoTex.colorSpace = THREE.SRGBColorSpace;
  const kit = createKit(logoTex);
  const fox = new Mascot(SPECIES.find((s) => s.id === 'fox'), kit, 0);
  fox.groundFn = () => ({ y: 0, tx: 0, tz: 0 });
  fox.pace = 0.85;
  fox.stride = 1;
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(0.95, 0.55),
    new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false, opacity: 0.45 }),
  );
  shadow.rotation.x = -Math.PI / 2;
  fox.shadow = shadow;
  scene.add(shadow);
  scene.add(fox.root);

  let halfW = 2;
  let width = 1;
  const resize = () => {
    width = Math.max(1, host.clientWidth);
    const height = Math.max(1, host.clientHeight);
    renderer.setSize(width, height, false);
    halfW = (VIEW_H / 2) * (width / height);
    camera.left = -halfW;
    camera.right = halfW;
    camera.top = VIEW_H / 2;
    camera.bottom = -VIEW_H / 2;
    camera.updateProjectionMatrix();
  };
  resize();
  const ro = new ResizeObserver(resize);
  ro.observe(host);

  // ── behaviour ─────────────────────────────────────────────────────────
  const ends = () => Math.max(0.2, halfW - EDGE);
  const NAP_AFTER = 75; // seconds without user input

  // Back to a plain standing pose (props away, sitting / lying undone).
  const neutral = () => {
    fox.prop = 'none';
    Object.assign(fox.t, { sit: 0, lie: 0, spread: 0, crouch: 0, hop: 0, lean: 0, recline: 0, mouth: 0, eyes: 1, eyeX: 0, eyeY: 0, headTilt: 0, headYaw: 0, headPitch: 0.05 });
    fox.nod = 0;
    fox.kick = 0;
    fox.talk = 0;
    fox.happy = 0;
    fox.legSit = 1.45;
    fox.breathRate = 1;
    fox.breathDepth = 1;
    fox.pace = 0.85;
    fox.neutralArms();
    fox.setExpression(null);
  };
  const faceViewer = (yaw = 0) => {
    fox.t.x = fox.c.x;
    fox.t.yaw = yaw;
  };

  // Laptop typing in bursts, eyes following the lines (also used for "working").
  const typing = (t, dt) => {
    const burst = Math.sin(t * 2.7) > -0.4;
    fox.t.armL = [0.95 + (burst ? Math.max(0, Math.sin(t * 19)) * 0.07 : 0), -0.27];
    fox.t.armR = [0.95 + (burst ? Math.max(0, Math.sin(t * 23 + 1.3)) * 0.07 : 0), -0.27];
    fox.t.headPitch = 0.3;
    fox.t.eyeY = -0.5;
    fox.t.eyeX = ((t * 0.9) % 1) * 0.6 - 0.3;
    if (burst) fox.screenScroll += dt * 0.04;
  };

  // Each activity: a label (for the UI), how long, how often, whether he
  // sits or travels, and pose(t, dt, task) — called every frame while it
  // runs. In the last ~0.7s props go away and he gets up (see the loop).
  const ACTIVITIES = {
    sketch: {
      label: 'Sketching ideas', dur: [6, 9], weight: 1.5,
      pose(t) {
        fox.prop = 'tablet';
        const glance = t % 5 > 4; // looks up at you now and then
        fox.t.armL = [1.1, -0.45];
        fox.t.armR = [1.15 + Math.sin(t * 9) * 0.06, -0.32 + Math.sin(t * 5.3) * 0.05];
        fox.t.headPitch = glance ? 0 : 0.3;
        fox.t.eyeY = glance ? 0 : -0.5;
        fox.t.eyeX = glance ? 0 : Math.sin(t * 2.1) * 0.3;
        fox.setExpression(glance ? 'happy' : t % 7 > 6 ? 'thinking' : 'smile');
      },
    },
    coffee: {
      label: 'Coffee break', dur: [5, 7], weight: 1.1,
      pose(t) {
        fox.prop = 'coffee';
        const sip = Math.floor(t / 2) % 2 === 1 && t % 2 < 0.9;
        fox.t.armR = sip ? [2.25, -0.55] : [1.35, -0.25];
        fox.t.armL = [0.45, -0.05];
        fox.t.headPitch = sip ? -0.12 : 0;
        fox.t.headYaw = sip ? 0 : Math.sin(t * 0.8) * 0.35;
        fox.setExpression(sip ? 'laugh' : 'happy');
      },
    },
    phone: {
      label: 'Checking messages', dur: [5, 8], weight: 0.9,
      pose(t, dt) {
        fox.prop = 'phone';
        const flick = t % 1.15 < 0.2;
        if (flick) fox.screenScroll += dt * 1.4;
        fox.t.armR = [1.5 + (flick ? 0.05 : 0), -0.45];
        fox.t.armL = [1.15, -0.5];
        fox.t.headPitch = 0.34;
        fox.t.eyeY = -0.6;
        fox.t.eyeX = Math.sin(t * 2.3) * 0.2;
        fox.setExpression(t % 4 > 3.2 ? 'surprised' : 'smile');
      },
    },
    laptop: {
      label: 'Designing on his laptop', dur: [7, 11], weight: 1.2, sits: true,
      pose(t, dt) {
        fox.prop = 'laptop';
        typing(t, dt);
        fox.setExpression('smile');
      },
    },
    read: {
      label: 'Reading up on design', dur: [6, 9], weight: 0.8, sits: true,
      pose(t) {
        fox.prop = 'book';
        fox.t.armL = [0.95, -0.35];
        fox.t.armR = [0.95, -0.35];
        fox.t.headPitch = 0.34;
        fox.setExpression(Math.floor(t / 2.4) % 3 === 2 ? 'surprised' : 'smile');
      },
    },
    music: {
      label: 'Listening to music', dur: [5, 8], weight: 0.9,
      pose(t) {
        fox.nod = 1;
        fox.t.headTilt = Math.sin(t * 3.5) * 0.12;
        fox.t.hop = hopArc(t, 1.75, 0.035);
        fox.t.armL = [0.4 + Math.max(0, Math.sin(t * 5.5)) * 0.25, 0.2];
        fox.t.armR = [0.4 + Math.max(0, Math.sin(t * 5.5 + Math.PI)) * 0.25, 0.2];
        fox.setExpression(Math.floor(t / 2) % 2 ? 'wink' : 'happy');
      },
    },
    stretch: {
      label: 'Stretching', dur: [2.6, 2.6], weight: 0.6,
      pose(t) {
        const up = t > 0.3 && t < 2.1;
        fox.t.armL = up ? [3.0, 0.3] : [0.4, 0];
        fox.t.armR = up ? [3.0, 0.3] : [0.4, 0];
        fox.t.mouth = t > 0.5 && t < 1.7 ? 0.8 : 0;
        fox.t.eyes = up ? 0.35 : 1;
        fox.t.headPitch = up ? -0.2 : 0.05;
        fox.setExpression('smile');
      },
    },
    look: {
      label: 'Looking around', dur: [3, 4], weight: 0.7,
      pose(t) {
        fox.t.armR = [2.35, -0.15]; // shading his eyes
        fox.t.armL = [0.3, 0];
        fox.t.headYaw = Math.sin(t * 1.4) * 0.6;
        fox.t.eyeX = Math.sin(t * 1.4) * 0.5;
        fox.t.headPitch = -0.05;
        fox.setExpression(t % 3 > 2.4 ? 'surprised' : 'smile');
      },
    },
    hop: {
      label: 'Bouncing around', dur: [2.2, 2.2], weight: 0.5,
      pose(t) {
        fox.t.hop = hopArc(t, 1.35, 0.17);
        fox.t.armL = [1.4, 0.6];
        fox.t.armR = [1.4, 0.6];
        fox.setExpression('laugh');
      },
    },
    skate: {
      label: 'Skateboarding', dur: [3.5, 6], weight: 0.8, moves: true,
      pose(t, dt, task) {
        fox.prop = 'skate';
        fox.pace = 1.8;
        fox.t.armL = [0.4, 0.9];
        fox.t.armR = [0.4, 0.9];
        fox.t.lean = 0.06;
        fox.setExpression(t > 0.4 ? 'laugh' : 'happy');
        task.dir ??= fox.c.x > 0 ? -1 : 1;
        fox.t.x = task.dir * ends();
        if (Math.abs(fox.c.x - fox.t.x) < 0.08) task.done = true;
      },
    },
    yoga: {
      label: 'Doing yoga', dur: [6, 8], weight: 0.3, sits: true,
      pose(t) {
        fox.legSit = 1.1;
        fox.t.spread = 0.55;
        fox.t.armL = [0.55, 0.6];
        fox.t.armR = [0.55, 0.6];
        fox.t.eyes = t > 1 ? 0.04 : 1;
        fox.breathRate = 0.5;
        fox.breathDepth = 2.2;
        fox.setExpression('smile');
      },
    },
    game: {
      label: 'Playing a quick game', dur: [5, 7], weight: 0.4, sits: true,
      pose(t) {
        fox.prop = 'gamepad';
        fox.t.armL = [1.05 + Math.sin(t * 17) * 0.05, -0.42];
        fox.t.armR = [1.05 + Math.cos(t * 15) * 0.05, -0.42];
        fox.t.headPitch = 0.24;
        fox.t.lean = 0.06 + Math.sin(t * 1.3) * 0.04;
        const beat = Math.floor(t / 1.8) % 5;
        fox.setExpression(beat === 2 ? 'surprised' : beat === 4 ? 'laugh' : 'thinking');
        fox.t.mouth = beat === 2 ? 0.35 : 0;
      },
    },
  };

  // Situations that override his routine.
  const SPECIAL = {
    working: { label: 'Working on your request' },
    celebrate: { label: 'Celebrating', dur: 2.6 },
    nap: { label: 'Taking a nap' },
    wake: { label: 'Waking up', dur: 2.2 },
    listen: { label: 'Listening' },
  };

  let task = null; // { id, t, dur, ...per-task state }
  let paused = false;
  let routineOn = true;
  let mood = 'idle';
  let lastInput = 0;
  let waveUntil = 0;
  const recent = [];

  const report = () => {
    const def = ACTIVITIES[task?.id] || SPECIAL[task?.id];
    onActivity?.(def ? { id: task.id, label: def.label } : null);
  };
  const begin = (id, dur = Infinity) => {
    neutral();
    task = { id, t: 0, dur };
    report();
  };

  // Something to do, weighted, never one of the last two.
  const pickActivity = () => {
    const pool = Object.entries(ACTIVITIES).filter(([id]) => !recent.includes(id));
    let r = Math.random() * pool.reduce((s, [, a]) => s + a.weight, 0);
    for (const [id, a] of pool) {
      r -= a.weight;
      if (r <= 0) return id;
    }
    return pool[0][0];
  };
  const startActivity = (id) => {
    const a = ACTIVITIES[id];
    recent.push(id);
    if (recent.length > 2) recent.shift();
    begin(id, rand(a.dur[0], a.dur[1]));
    if (!a.moves) faceViewer(rand(-0.3, 0.3));
  };
  // Stroll to a new spot well away from where he is.
  const stroll = () => {
    begin('walk');
    let x = 0;
    for (let i = 0; i < 6; i += 1) {
      x = rand(-ends(), ends());
      if (Math.abs(x - fox.c.x) > ends() * 0.6) break;
    }
    task.toX = x;
  };

  const startWave = (now, secs = 1.6) => {
    waveUntil = now + secs;
    fox.setExpression(Math.random() < 0.4 ? 'wink' : 'happy');
    fox.t.armR = [2.7, 0.35];
    fox.wave = 1;
    fox.happy = 0.3;
  };

  fox.place(reducedMotion ? 0 : rand(-1, 1) * ends() * 0.6, 0);
  if (reducedMotion) begin('listen');
  else stroll();

  const clock = new THREE.Clock();
  let raf = 0;
  const frame = () => {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(clock.getDelta(), 1 / 20);
    const now = clock.elapsedTime;
    task.t += dt;
    const ending = task.t > task.dur - 0.7;

    if (waveUntil && now > waveUntil) {
      waveUntil = 0;
      fox.neutralArms();
      fox.happy = 0;
      fox.setExpression(null);
    }

    // What should he be doing? The editor's situation first, then his routine.
    const want = mood === 'thinking' ? 'working' : paused || !routineOn ? 'listen' : null;
    if (want) {
      if (task.id !== want) begin(want);
    } else if (task.id === 'working' || task.id === 'listen') {
      if (reducedMotion) {
        if (task.id !== 'listen') begin('listen');
      } else stroll();
    } else if (!reducedMotion && !['nap', 'wake', 'celebrate'].includes(task.id) && now - lastInput > NAP_AFTER) {
      begin('nap');
    }

    switch (task.id) {
      case 'working':
        faceViewer();
        fox.t.sit = 1;
        fox.prop = 'laptop';
        typing(task.t, dt);
        fox.setExpression(Math.floor(task.t / 3) % 3 === 2 ? 'thinking' : 'smile');
        break;
      case 'listen':
        faceViewer();
        fox.t.headTilt = paused ? Math.sin(now * 0.9) * 0.06 : 0;
        break;
      case 'celebrate': {
        faceViewer();
        fox.prop = ending ? 'none' : 'cheer';
        const up = Math.sin(task.t * 6) > 0;
        fox.t.armL = up ? [2.8, 0.55] : [1.6, 0.8];
        fox.t.armR = up ? [1.6, 0.8] : [2.8, 0.55];
        fox.t.hop = ending ? 0 : hopArc(task.t, 6 / Math.PI, 0.12);
        fox.setExpression('laugh');
        if (task.t > task.dur) stroll();
        break;
      }
      case 'nap':
        faceViewer((task.lieYaw ??= Math.random() < 0.5 ? -0.15 : 0.15));
        if (task.t < 1.8) {
          // a big yawn, hand to the mouth, then down he goes
          fox.t.sit = 1;
          fox.t.armR = [2.15, -0.55];
          fox.t.armL = [0.4, 0.1];
          fox.t.mouth = task.t > 0.3 && task.t < 1.5 ? 0.9 : 0;
          fox.t.eyes = 0.4;
        } else {
          fox.t.lie = 1;
          fox.t.sit = 0.65; // knees drawn up
          fox.t.mouth = 0;
          fox.t.eyes = 0.04;
          fox.breathRate = 0.42;
          fox.breathDepth = 2.6;
          fox.t.armL = [1.25, -0.55];
          fox.t.armR = [1.25, -0.55];
          fox.t.headPitch = 0.15;
        }
        fox.setExpression('smile');
        break;
      case 'wake': {
        // sits up, a long stretch with a yawn, blinks awake, waves hello
        const up = task.t > 0.3 && task.t < 1.6;
        fox.t.armL = up ? [3.0, 0.3] : [0.4, 0];
        fox.t.armR = up ? [3.0, 0.3] : [0.4, 0];
        fox.t.mouth = task.t > 0.4 && task.t < 1.4 ? 0.8 : 0;
        fox.t.eyes = task.t < 0.5 ? 0.3 : 1;
        fox.setExpression('smile');
        if (task.t > task.dur) {
          stroll();
          startWave(now);
        }
        break;
      }
      case 'walk':
        fox.t.x = task.toX;
        if (Math.abs(fox.c.x - task.toX) < 0.05) {
          // Arrived: usually do something; sometimes just stop and say hi.
          const r = Math.random();
          if (r < 0.78) startActivity(pickActivity());
          else {
            begin('pause', rand(1.6, 2.6));
            faceViewer();
            if (r < 0.9) startWave(now);
          }
        }
        break;
      case 'pause':
        if (task.t > task.dur) stroll();
        break;
      default: {
        const a = ACTIVITIES[task.id];
        if (!a) {
          stroll();
          break;
        }
        if (ending && !a.moves) {
          // wrap up: put things away and get up before walking on
          fox.prop = 'none';
          fox.t.sit = 0;
          fox.t.spread = 0;
          fox.t.hop = 0;
          fox.t.eyes = 1;
          fox.nod = 0;
          fox.breathRate = 1;
          fox.breathDepth = 1;
        } else {
          if (a.sits) fox.t.sit = 1;
          a.pose(task.t, dt, task);
        }
        if (task.done || task.t > task.dur + (a.sits ? 0.9 : 0.2)) stroll();
      }
    }

    fox.update(dt, now, 1);
    renderer.render(scene, camera);
    onFrame?.(((fox.c.x / halfW) * 0.5 + 0.5) * width);
  };
  frame();

  return {
    setMood(next) {
      if (next === 'happy') {
        mood = 'idle';
        if (!paused && !reducedMotion) begin('celebrate', SPECIAL.celebrate.dur);
        else startWave(clock.elapsedTime, 2.2);
        return;
      }
      mood = next;
    },
    wave() {
      startWave(clock.elapsedTime);
    },
    poke() {
      lastInput = clock.elapsedTime;
      if (task?.id === 'nap') begin('wake', SPECIAL.wake.dur);
    },
    setRoutine(on) {
      routineOn = !!on;
    },
    setPaused(v) {
      paused = !!v;
      if (paused) lastInput = clock.elapsedTime;
    },
    dispose() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      renderer.dispose();
      pmrem.dispose();
      scene.traverse((o) => {
        o.geometry?.dispose?.();
        const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
        mats.forEach((m) => {
          m.map?.dispose?.();
          m.dispose?.();
        });
      });
      renderer.domElement.remove();
    },
  };
}
