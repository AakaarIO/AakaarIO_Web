// boltStage.js — Bolt, the AakaarIO robot, sitting on the corner of the
// prompt box and reacting to what you do.
//
// The same 3D robot as the sign-in page (components/mascots: white helmet
// with a screen face, the AakaarIO hoodie) in a small transparent WebGL
// canvas. He sits on the box's top edge with his legs over the side.
//
// Left alone, he has a little routine that loops:
//   rest    sits, legs swinging, glancing around
//   stroll  stands up, walks along the box's top edge, stops to look at
//           your text (and you — sometimes a wave), walks back, sits again
//   laptop  works on his laptop for a while, looking up at you now and then
//   music   listens to music: nods and sways to the beat, taps his knees,
//           legs swinging (the page floats ♪ notes over him)
//   jacks   (optional) stands up and does jumping jacks on his corner
//   skate   (optional) rides a skateboard along the box's edge and back,
//           arms out for balance, leaning into each turn
// The page tells him what's happening and he reacts — that always wins over
// the routine (mid-stroll he walks straight back to his corner first):
//
//   stage.setState('idle' | 'typing' | 'thinking' | 'error')
//   stage.react('wave' | 'nod' | 'cheer' | 'surprised')   one-off gestures
//   stage.setHover(bool)                                  looks at you, waves
//   stage.lookAt({ x, y } | null)   turn toward a point on screen (CSS px,
//                                   relative to his head) and
//                                   point at it — used while explaining it
//   stage.setWalkRoom(px)   how far left he may stroll (0 = no strolls)
//   stage.setRoutine(bool)  idle activities on/off (/settings) — off, he
//                           just rests on his corner
//   stage.dispose()
//
// Options: homeFromRight — where his corner is, in CSS px from the canvas's
// right edge; onFrame(px) — his x in canvas px every frame (for the click
// area and notes); onActivity(id | null) — 'stroll' / 'laptop' / 'music' /
// 'rest' while he's free to do his own thing, null otherwise; species — which
// mascot sits there ('robot' = Bolt; Deployer.io uses 'penguin' = Pip);
// routine — the idle activities in order (default: Bolt's; 'jacks' and
// 'skate' can be added); viewTop — the top of the view in world units
// (default VIEW_TOP); raise it, with a taller canvas, for headroom when the
// mascot stands, jumps or skates.
//
// World units: the seat (the box's top edge) is y = 0; the canvas shows
// [VIEW_BOTTOM, VIEW_TOP], so the caller lines the box edge up with
// SEAT_FRACTION of the canvas height from the top.
//
// Loaded lazily (import()) so Three.js stays out of the page's main bundle.
// Throws if WebGL is unavailable — the caller then simply hides Bolt.

import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { createKit, hopArc, Mascot, SPECIES } from '@/components/mascots/mascots';

export const VIEW_TOP = 2.05;
export const VIEW_BOTTOM = -0.32;
export const SEAT_FRACTION = VIEW_TOP / (VIEW_TOP - VIEW_BOTTOM); // where y = 0 falls, from the top

const rand = (a, b) => a + Math.random() * (b - a);

export const DEFAULT_ROUTINE = ['rest', 'stroll', 'laptop', 'rest', 'music'];

export function createBoltStage(host, { reducedMotion = false, homeFromRight = 56, onFrame, onActivity, species = 'robot', routine = DEFAULT_ROUTINE, viewTop = VIEW_TOP } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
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
  scene.environmentIntensity = 0.4;
  // Warm key light plus orange rims, like the sign-in room.
  scene.add(new THREE.HemisphereLight('#fff3e6', '#1a0c06', 0.8));
  const key = new THREE.DirectionalLight('#fff1e2', 1.8);
  key.position.set(3, 7, 12);
  scene.add(key);
  const rimL = new THREE.DirectionalLight('#ff7a1a', 2.2);
  rimL.position.set(-7, 5, -7);
  scene.add(rimL);
  const rimR = new THREE.DirectionalLight('#ff8a2a', 1.8);
  rimR.position.set(7, 4, -6);
  scene.add(rimR);

  // Orthographic + level camera: the frame is exactly [VIEW_BOTTOM, VIEW_TOP],
  // so the seat line is where the caller expects it.
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
  camera.position.set(0, 1.1, 10);
  camera.lookAt(0, 1.1, 0);
  camera.top = viewTop - 1.1;
  camera.bottom = VIEW_BOTTOM - 1.1;

  const logoTex = new THREE.TextureLoader().load('/assets/aakaar-mark.png');
  logoTex.colorSpace = THREE.SRGBColorSpace;
  const kit = createKit(logoTex);
  const bolt = new Mascot(SPECIES.find((s) => s.id === species) || SPECIES.find((s) => s.id === 'robot'), kit, 0);
  bolt.groundFn = () => ({ y: 0, tx: 0, tz: 0 });
  // Sitting on the edge, legs hanging over it (placed at home on resize).
  bolt.elev = 0;
  bolt.legSit = 1.0;
  bolt.t.sit = 1;
  bolt.c.sit = 1;
  bolt.t.yaw = -0.18; // turned a little toward the text (negative yaw = the viewer's left)

  scene.add(bolt.root);

  // His corner (`homeX`) sits homeFromRight px in from the canvas's right
  // edge; the rest of the canvas, to the left, is room to stroll.
  let halfW = 1;
  let scale = 1; // CSS px per world unit
  let homeX = 0;
  let placed = false;
  const resize = () => {
    const w = Math.max(1, host.clientWidth);
    const h = Math.max(1, host.clientHeight);
    renderer.setSize(w, h, false);
    halfW = ((viewTop - VIEW_BOTTOM) / 2) * (w / h);
    scale = h / (viewTop - VIEW_BOTTOM);
    camera.left = -halfW;
    camera.right = halfW;
    camera.updateProjectionMatrix();
    const was = homeX;
    homeX = halfW - homeFromRight / scale;
    // first time, or seated at home: keep him exactly on his corner
    if (!placed || Math.abs(bolt.c.x - was) < 0.05) bolt.place(homeX, 0);
    placed = true;
  };
  resize();
  const ro = new ResizeObserver(resize);
  ro.observe(host);

  // ── behaviour ──────────────────────────────────────────────────────
  let state = 'idle';
  let hover = false;
  let gesture = null; // { id, t, dur }
  let focus = null; // { yaw, pitch } while explaining something
  let lookUntil = 0;
  let look = { yaw: 0, pitch: 0 };

  // The idle routine loops through SEQ; a stroll is skipped when there's
  // no room to walk.
  const SEQ = routine.length ? routine : DEFAULT_ROUTINE;
  const DUR = { rest: [5, 9], laptop: [9, 13], music: [9, 13], jacks: [5, 7] }; // a stroll or a skate ends when he's back
  const MOVES = new Set(['stroll', 'skate']); // need room along the edge
  let walkMax = 0; // world units he may stroll to the left
  let routineOn = true;
  let seq = 0;
  const start = (id) => ({ id, t: 0, dur: DUR[id] ? rand(...DUR[id]) : Infinity, phase: 'up', pt: 0 });
  let act = start('rest');
  const next = () => {
    for (let i = 0; i < SEQ.length; i += 1) {
      seq = (seq + 1) % SEQ.length;
      if (!MOVES.has(SEQ[seq]) || walkMax > 0.6) break;
    }
    act = start(SEQ[seq]);
  };
  let reported;

  const neutralArms = () => {
    bolt.t.armL = [0.45, 0.12];
    bolt.t.armR = [0.45, 0.12];
  };
  neutralArms();

  const typing = (now, dt) => {
    const burst = Math.sin(now * 2.7) > -0.4;
    bolt.t.armL = [0.95 + (burst ? Math.max(0, Math.sin(now * 19)) * 0.07 : 0), -0.27];
    bolt.t.armR = [0.95 + (burst ? Math.max(0, Math.sin(now * 23 + 1.3)) * 0.07 : 0), -0.27];
    bolt.t.headPitch = 0.3;
    bolt.t.headYaw = 0;
    bolt.t.eyeY = -0.5;
    bolt.t.eyeX = ((now * 0.9) % 1) * 0.6 - 0.3;
    if (burst) bolt.screenScroll += dt * 0.04;
  };

  // One frame of a stroll along the edge. `free` false = interrupted: head
  // straight back to the corner and sit.
  const setPhase = (phase) => {
    act.phase = phase;
    act.pt = 0;
  };
  function strollFrame(dt, now, free) {
    act.pt += dt;
    if (!free && act.phase !== 'sit') setPhase(act.phase === 'up' && bolt.c.sit > 0.5 ? 'sit' : 'back');
    bolt.neutralArms();
    bolt.kick = 0;
    switch (act.phase) {
      case 'up': // stand up, ready to go
        bolt.t.sit = 0;
        bolt.t.x = bolt.c.x;
        bolt.t.headPitch = 0;
        bolt.setExpression('smile');
        if (act.pt > 0.6 && bolt.c.sit < 0.15) {
          act.toX = homeX - rand(Math.min(walkMax, 1.2), walkMax);
          setPhase('out');
        }
        break;
      case 'out': // walk along the edge
        bolt.t.sit = 0;
        bolt.t.x = act.toX;
        bolt.t.headYaw = 0;
        bolt.t.headPitch = 0.08;
        bolt.setExpression('smile');
        if (Math.abs(bolt.c.x - act.toX) < 0.04) setPhase('look');
        break;
      case 'look': // stop: read your text, then look up at you
        bolt.t.sit = 0;
        bolt.t.x = bolt.c.x;
        bolt.t.yaw = 0;
        act.lookDur ??= rand(1.8, 2.8);
        if (act.pt < act.lookDur * 0.55) {
          bolt.t.headYaw = -0.3;
          bolt.t.headPitch = 0.32;
          bolt.t.eyeY = -0.5;
          bolt.t.eyeX = -0.3 + Math.sin(now * 2.4) * 0.2;
          bolt.setExpression('thinking');
        } else {
          bolt.t.headYaw = 0;
          bolt.t.headPitch = 0;
          bolt.t.eyeX = 0;
          bolt.t.eyeY = 0;
          bolt.setExpression('happy');
          if ((act.waves ??= Math.random() < 0.35)) {
            bolt.t.armR = [2.7, 0.35];
            bolt.wave = 1;
          }
        }
        if (act.pt > act.lookDur) {
          bolt.wave = 0;
          setPhase('back');
        }
        break;
      case 'back': // walk back to the corner
        bolt.t.sit = 0;
        bolt.t.x = homeX;
        bolt.t.headYaw = 0;
        bolt.t.headPitch = 0.08;
        bolt.setExpression('smile');
        if (Math.abs(bolt.c.x - homeX) < 0.04) setPhase('sit');
        break;
      default: // 'sit': back on the corner
        bolt.t.x = homeX;
        bolt.t.yaw = -0.18;
        bolt.t.sit = 1;
        neutralArms();
        if (act.pt > 0.9 && free) next();
        else if (act.pt > 0.9) act = start('rest');
    }
  }

  // Listening to music: nod and sway on the beat, tap the knees, swing the legs.
  function musicFrame(now) {
    const beat = now * 2.2 * Math.PI; // ~132 bpm
    const tap = Math.max(0, Math.sin(beat));
    const tap2 = Math.max(0, Math.sin(beat + Math.PI));
    bolt.nod = 1;
    bolt.kick = 0.6;
    bolt.t.headTilt = Math.sin(beat / 2) * 0.13;
    bolt.t.headYaw = Math.sin(beat / 4) * 0.12;
    bolt.t.headPitch = 0.06;
    bolt.t.armL = [0.5 + tap * 0.28, 0.08];
    bolt.t.armR = [0.5 + tap2 * 0.28, 0.08];
    bolt.t.mouth = act.t % 6 > 4.4 ? 0.35 + tap * 0.2 : 0; // singing along now and then
    const phase = Math.floor(act.t / 2.2) % 3;
    bolt.setExpression(phase === 0 ? 'happy' : phase === 1 ? 'wink' : 'laugh');
  }

  // Jumping jacks on his corner: stand up, then arms and legs out on one
  // jump, in on the next (same move as the sign-in page's mascots).
  function jacksFrame() {
    bolt.t.sit = 0;
    bolt.t.yaw = 0;
    bolt.t.headYaw = 0;
    bolt.t.headPitch = 0;
    if (act.t < 0.7 || act.t > act.dur - 0.5) {
      // getting up / catching his breath before sitting down again
      neutralArms();
      bolt.setExpression('happy');
      return;
    }
    const t = act.t - 0.7;
    const open = 0.5 - 0.5 * Math.cos(t * 1.4 * Math.PI * 2);
    bolt.t.armL = [0.2, 2.45 * open];
    bolt.t.armR = [0.2, 2.45 * open];
    bolt.t.spread = open;
    bolt.t.hop = hopArc(t, 2.8, 0.13);
    const tired = act.t > act.dur * 0.6;
    bolt.setExpression(tired ? 'laugh' : 'happy');
    bolt.t.mouth = tired ? 0.4 : 0.1; // puffing a bit by the end
  }

  // Skating: board under his feet, out along the edge and back a couple of
  // times, arms out, leaning into each turn. `free` false = head home now.
  function skateFrame(dt, free) {
    act.pt += dt;
    if (!free && act.phase !== 'sit' && act.phase !== 'back') setPhase(act.phase === 'up' && bolt.c.sit > 0.5 ? 'sit' : 'back');
    bolt.kick = 0;
    const riding = act.phase === 'ride' || act.phase === 'back';
    if (riding || (act.phase === 'up' && bolt.c.sit < 0.3)) bolt.prop = 'skate';
    switch (act.phase) {
      case 'up':
        bolt.t.sit = 0;
        bolt.t.x = bolt.c.x;
        bolt.neutralArms();
        bolt.setExpression('happy');
        if (act.pt > 0.7 && bolt.c.sit < 0.15) {
          act.legs = 0;
          act.toX = homeX - walkMax * rand(0.75, 1);
          setPhase('ride');
        }
        break;
      case 'ride': {
        bolt.t.sit = 0;
        bolt.pace = 1.8;
        bolt.t.x = act.toX;
        bolt.t.armL = [0.4, 0.9];
        bolt.t.armR = [0.4, 0.9];
        bolt.t.lean = 0.06;
        bolt.t.headTilt = (act.toX < bolt.c.x ? 1 : -1) * 0.12;
        bolt.setExpression(act.pt > 0.4 ? 'laugh' : 'happy');
        if (Math.abs(bolt.c.x - act.toX) < 0.06) {
          act.legs += 1;
          if (act.legs >= 3) setPhase('back');
          else {
            act.toX = act.toX < homeX - walkMax / 2 ? homeX - rand(0.05, 0.25) : homeX - walkMax * rand(0.7, 1);
            act.pt = 0.4;
          }
        }
        break;
      }
      case 'back':
        bolt.t.sit = 0;
        bolt.pace = 1.8;
        bolt.t.x = homeX;
        bolt.t.armL = [0.4, 0.9];
        bolt.t.armR = [0.4, 0.9];
        bolt.setExpression('smile');
        if (Math.abs(bolt.c.x - homeX) < 0.04) setPhase('sit');
        break;
      default: // 'sit': off the board, back on the corner
        bolt.pace = 1;
        bolt.prop = 'none';
        bolt.t.x = homeX;
        bolt.t.yaw = -0.18;
        bolt.t.sit = 1;
        neutralArms();
        if (act.pt > 0.9 && free) next();
        else if (act.pt > 0.9) act = start('rest');
    }
  }

  const clock = new THREE.Clock();
  let raf = 0;
  const frame = () => {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(clock.getDelta(), 1 / 20);
    const now = clock.elapsedTime;

    // defaults; each branch below sets what it needs
    bolt.t.sit = 1;
    bolt.prop = 'none';
    bolt.kick = 0;
    bolt.t.headTilt = 0;
    bolt.t.mouth = 0;
    bolt.happy = 0;
    bolt.t.spread = 0;
    bolt.t.hop = 0;
    bolt.t.lean = 0;

    const free = state === 'idle' && !gesture && !hover && !focus && !reducedMotion && routineOn;
    act.t += dt;
    bolt.wave = gesture?.id === 'wave' ? 1 : 0;
    if (!MOVES.has(act.id)) bolt.t.x = homeX;

    if (act.id === 'stroll') {
      strollFrame(dt, now, free);
    } else if (act.id === 'skate') {
      skateFrame(dt, free);
    } else if (gesture) {
      gesture.t += dt;
      const g = gesture;
      bolt.t.headYaw = 0;
      if (g.id === 'wave') {
        bolt.t.armR = [2.7, 0.35];
        bolt.wave = 1;
        bolt.setExpression('happy');
        bolt.happy = 0.3;
      } else if (g.id === 'nod') {
        bolt.nod = 1;
        bolt.setExpression('smile');
      } else if (g.id === 'cheer') {
        const up = Math.sin(g.t * 9) > 0;
        bolt.t.armL = up ? [2.9, 0.5] : [2.4, 0.7];
        bolt.t.armR = up ? [2.4, 0.7] : [2.9, 0.5];
        bolt.setExpression('laugh');
        bolt.happy = 0.6;
      } else if (g.id === 'surprised') {
        bolt.setExpression('surprised');
        bolt.t.headPitch = -0.12;
      }
      if (g.t >= g.dur) {
        gesture = null;
        bolt.wave = 0;
        bolt.nod = 0;
        neutralArms();
        bolt.setExpression(null);
      }
    } else if (state === 'thinking') {
      // building the project: laptop on his lap, typing away
      bolt.prop = 'laptop';
      typing(now, dt);
      bolt.setExpression(Math.floor(now / 3) % 3 === 2 ? 'thinking' : 'smile');
    } else if (state === 'error') {
      // a slow head shake, sad face
      bolt.t.headYaw = reducedMotion ? 0 : Math.sin(now * 5) * 0.25 * Math.max(0, 1 - (now % 4) / 1.2);
      bolt.t.headPitch = 0.12;
      bolt.setExpression('sad');
      neutralArms();
    } else if (focus) {
      // explaining something: look at it and point
      bolt.t.headYaw = focus.yaw;
      bolt.t.headPitch = focus.pitch;
      bolt.t.eyeX = Math.max(-1, Math.min(1, focus.yaw * 1.4));
      bolt.t.eyeY = Math.max(-1, Math.min(1, -focus.pitch * 1.6));
      // right arm (the viewer's left) for things on the left, else the left arm
      const lift = 1.35 - focus.pitch * 0.9;
      if (focus.yaw < 0) {
        bolt.t.armR = [lift, -0.15];
        bolt.t.armL = [0.45, 0.12];
      } else {
        bolt.t.armL = [lift, -0.15];
        bolt.t.armR = [0.45, 0.12];
      }
      bolt.t.mouth = reducedMotion ? 0 : Math.max(0, Math.sin(now * 11)) * 0.35; // talking
      bolt.setExpression('smile');
    } else if (hover) {
      bolt.t.headYaw = 0;
      bolt.t.headPitch = 0;
      bolt.t.eyeX = 0;
      bolt.t.eyeY = 0;
      bolt.setExpression('happy');
    } else if (state === 'typing') {
      // reading what you type: head down and toward the text, eyes scanning
      bolt.kick = 0.15;
      bolt.t.headYaw = -0.55;
      bolt.t.headPitch = 0.3;
      bolt.t.eyeY = -0.5;
      bolt.t.eyeX = reducedMotion ? -0.3 : -0.3 + Math.sin(now * 2.4) * 0.25;
      bolt.t.armL = [0.5, 0.05];
      bolt.t.armR = [0.75, -0.1];
      bolt.setExpression('smile');
    } else if (act.id === 'music' && free) {
      musicFrame(now);
      if (act.t > act.dur) next();
    } else if (act.id === 'jacks' && free) {
      jacksFrame();
      if (act.t > act.dur) next();
    } else if (act.id === 'laptop' && free) {
      // his own work: laptop on his lap; looks up at you now and then
      bolt.prop = act.t < act.dur - 0.6 ? 'laptop' : 'none';
      const glance = act.t % 6 > 5.1;
      if (glance) {
        bolt.t.headPitch = 0;
        bolt.t.headYaw = 0;
        bolt.t.eyeY = 0;
        bolt.t.eyeX = 0;
        bolt.t.armL = [0.95, -0.27];
        bolt.t.armR = [0.95, -0.27];
        bolt.setExpression('happy');
      } else {
        typing(now, dt);
        bolt.setExpression(Math.floor(act.t / 4) % 4 === 3 ? 'thinking' : 'smile');
      }
      bolt.kick = 0.12;
      if (act.t > act.dur) next();
    } else {
      // rest: legs swinging, glancing around, otherwise looking out at you
      bolt.kick = reducedMotion ? 0 : 0.35;
      if (!reducedMotion && now > lookUntil) {
        lookUntil = now + rand(1.6, 3.6);
        const r = Math.random();
        look = r < 0.45 ? { yaw: 0, pitch: 0 } : r < 0.75 ? { yaw: rand(-0.6, -0.2), pitch: rand(0.1, 0.3) } : { yaw: rand(0.2, 0.5), pitch: rand(-0.1, 0.1) };
      }
      bolt.t.headYaw = look.yaw;
      bolt.t.headPitch = look.pitch;
      bolt.t.headTilt = look.yaw === 0 && !reducedMotion ? Math.sin(now * 0.7) * 0.05 : 0;
      bolt.t.eyeX = look.yaw * 0.6;
      bolt.t.eyeY = -look.pitch;
      neutralArms();
      bolt.setExpression(null);
      if (free && act.id === 'rest' && act.t > act.dur) next();
    }

    bolt.update(dt, now, 1);
    renderer.render(scene, camera);
    onFrame?.((bolt.c.x + halfW) * scale);
    const doing = free ? act.id : null;
    if (doing !== reported) {
      reported = doing;
      onActivity?.(doing);
    }
  };
  frame();

  return {
    setState(nextState) {
      state = nextState;
    },
    react(id) {
      if (reducedMotion && id !== 'nod') return;
      gesture = { id, t: 0, dur: id === 'cheer' ? 1.8 : id === 'wave' ? 1.6 : id === 'nod' ? 1.1 : 1.2 };
    },
    lookAt(p) {
      if (!p) {
        focus = null;
        neutralArms();
        return;
      }
      // screen offset → head angles (negative yaw = viewer's left; positive
      // pitch = looking down)
      focus = {
        yaw: Math.max(-1, Math.min(1, p.x / 520)) * 0.85,
        pitch: Math.max(-0.45, Math.min(0.4, p.y / 600)),
      };
    },
    setRoutine(on) {
      routineOn = !!on;
    },
    setWalkRoom(px) {
      walkMax = Math.max(0, px) / scale;
    },
    setHover(v) {
      if (v && !hover && !gesture && state !== 'thinking') gesture = { id: 'wave', t: 0, dur: 1.4 };
      hover = !!v;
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
          if (m.map?.userData?.shared) m.dispose?.();
          else {
            m.map?.dispose?.();
            m.dispose?.();
          }
        });
      });
      renderer.domElement.remove();
    },
  };
}
