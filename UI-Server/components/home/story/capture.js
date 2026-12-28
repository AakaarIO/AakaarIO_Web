// Makes the chapters' pictures (Poster.jsx) and the footer's (Footer.jsx). For
// development only: open the page with ?capture=1 and it downloads
// chapter-0.webp to chapter-7.webp, posters.json, footer.webp and dot.webp. The
// pictures go to public/home/, the sizes next to this file.

import { Vector3 } from 'three';
import { beatsAt } from './beats';
import { on, TO_VIEWER, VIEWS } from './ground';
import { createStoryStage } from './storyStage';

const SCALE = 110; // px per world unit
const BLEED = 1.24; // as in .poster
const AT = [0, 1.56, 2.67, 3.69, 4.7, 5.5, 6.72, 7.99]; // where each chapter looks its best

// The footer's: Bolt and Kit on the hill, and the dot, which rolls about there
// by itself. No island: those are moved out of the picture.
const FOOTER = { width: 640, height: 480, wide: 3.9, tall: 2.8 };
const BALL = { width: 96, height: 96, wide: 0.48, tall: 0.48 };
const GROUND = 7; // the one place in shift that stays
const footer = () => {
  const sitting = { on: GROUND, sit: 1, look: null };
  return {
    ...beatsAt(0),
    ...FOOTER,
    look: on(0, [0.02, 0], 0.84),
    shift: [...Array.from({ length: GROUND }, () => new Vector3(0, -500, 0)), new Vector3()],
    paths: Array(6).fill(0),
    ring: null,
    dot: { spot: new Vector3(0, -500, 0) },
    cast: {
      fox: { ...sitting, spot: on(0, [-0.72, 0]), yaw: TO_VIEWER + 0.16, arms: [[0, 0.15], [0, 0.15]], expression: 'laugh' },
      robot: { ...sitting, spot: on(0, [0.7, 0]), yaw: TO_VIEWER - 0.16, arms: [[0, 0.15], [0, 2.3]], wave: 1, expression: 'happy' },
    },
  };
};

const ball = () => {
  const spot = on(0, [60, 0], 5); // far from any ground, so without a shadow
  return { ...footer(), ...BALL, look: spot, dot: { spot }, cast: {} };
};

// Paths run on past the picture, so it fades out at the top and the bottom.
const FADE = 0.12;
const toUrl = (canvas) =>
  new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(URL.createObjectURL(blob)), 'image/webp', 0.86);
  });
const faded = (scene) => {
  const canvas = Object.assign(document.createElement('canvas'), { width: scene.width, height: scene.height });
  const context = canvas.getContext('2d');
  context.drawImage(scene, 0, 0);
  const fade = context.createLinearGradient(0, 0, 0, canvas.height);
  fade.addColorStop(0, 'transparent');
  fade.addColorStop(FADE, '#000');
  fade.addColorStop(1 - FADE, '#000');
  fade.addColorStop(1, 'transparent');
  context.globalCompositeOperation = 'destination-in';
  context.fillStyle = fade;
  context.fillRect(0, 0, canvas.width, canvas.height);
  return toUrl(canvas);
};

// One picture: shows the scene at that size, bleed times what the frame holds.
async function take({ width, height, bleed = 1, at }, shoot) {
  const host = Object.assign(document.createElement('div'), { style: `position:fixed;left:0;top:0;width:${width}px;height:${height}px` });
  const frame = document.createElement('div');
  frame.style.cssText = `position:absolute;left:${(width * (1 - 1 / bleed)) / 2}px;top:${(height * (1 - 1 / bleed)) / 2}px;width:${width / bleed}px;height:${height / bleed}px`;
  host.append(frame);
  document.body.append(host);
  const stage = await createStoryStage(host, frame, { at });
  while (!stage.complete) await new Promise((resolve) => setTimeout(resolve, 100));
  const href = await shoot(stage);
  stage.dispose();
  host.remove();
  return href;
}

export async function capture() {
  const sizes = [];
  const save = (href, name) => Object.assign(document.createElement('a'), { href, download: name }).click();
  save(await take({ ...FOOTER, at: 0 }, (stage) => toUrl(stage.still(0, footer()))), 'footer.webp');
  save(await take({ ...BALL, at: 0 }, (stage) => toUrl(stage.still(0, ball()))), 'dot.webp');
  for (const [chapter, at] of AT.entries()) {
    const { wide, tall } = VIEWS[chapter];
    const scale = Math.min(SCALE, 760 / wide);
    const [width, height] = [wide, tall].map((units) => Math.round(units * scale * BLEED));
    save(await take({ width, height, bleed: BLEED, at }, (stage) => faded(stage.still(at))), `chapter-${chapter}.webp`);
    sizes.push([width, height]);
  }
  save(URL.createObjectURL(new Blob([JSON.stringify(sizes)])), 'posters.json');
}
