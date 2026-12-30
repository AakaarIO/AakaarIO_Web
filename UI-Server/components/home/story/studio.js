// What the story's scene and the footer's Bolt and Kit have in common: a
// transparent renderer, the light, and the mascots as this page shows them.
//
//   const studio = await createStudio(ratio, layer)  // throws without WebGL
//   studio.mascot(id)        one from the shared rig, dressed for a light page
//   studio.finishShaders()   after compileAsync: the last step, one at a time
//   studio.relight()         after a lost WebGL context has come back
//   studio.dispose()         also everything still in studio.scene
//
// layer: one more layer that the lamps shine on.

import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { createKit, Mascot, SPECIES } from '@/components/mascots/mascots';

// Lets the page breathe between the slow steps of building a scene.
export const pause = () => new Promise((resolve) => setTimeout(resolve));

export async function createStudio(ratio, layer = 0) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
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
  const relight = (room = new RoomEnvironment()) => {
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
    relight(room);
    target.dispose();
  }
  scene.environmentIntensity = 0.34;
  const sky = new THREE.HemisphereLight('#ffffff', '#fff1ea', 0.87);
  const sun = new THREE.DirectionalLight('#fff8f0', 0.68);
  sun.position.set(-1, 6, 5);
  scene.add(sky, sun);
  for (const lamp of [sky, sun]) lamp.layers.enable(layer);
  await pause();

  // ── mascots ────────────────────────────────────────────────────────────

  const logo = new THREE.TextureLoader().load('/assets/aakaar-mark.png');
  logo.colorSpace = THREE.SRGBColorSpace;
  const kit = createKit(logo);

  return {
    renderer,
    scene,
    kit,
    sky,
    sun,
    finishShaders,
    relight,
    mascot(id) {
      const mascot = new Mascot(SPECIES.find((s) => s.id === id), kit, 0);
      mascot.nameIn = Infinity; // Bolt's screen keeps its face: no text in the scene
      // The rig's glowing parts are set for a dark room; here they keep their colour.
      mascot.root.traverse(({ material }) => {
        if (material?.emissiveIntensity > 1) {
          material.color.set('#000000');
          material.emissiveIntensity = 1;
        }
      });
      return mascot;
    },
    dispose() {
      gone = true;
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
    },
  };
}
