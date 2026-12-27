// Makes the chapters' pictures (Poster.jsx). For development only: open the page
// with ?capture=1 and it downloads chapter-0.webp to chapter-7.webp and
// posters.json. The pictures go to public/home/, the sizes next to this file.

import { VIEWS } from './ground';
import { createStoryStage } from './storyStage';

const SCALE = 110; // px per world unit
const BLEED = 1.24; // as in .poster
const AT = [0, 1.56, 2.67, 3.69, 4.7, 5.5, 6.72, 7.99]; // where each chapter looks its best

// Paths run on past the picture, so it fades out at the top and the bottom.
const FADE = 0.12;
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
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(URL.createObjectURL(blob)), 'image/webp', 0.86);
  });
};

export async function capture() {
  const sizes = [];
  const save = (href, name) => Object.assign(document.createElement('a'), { href, download: name }).click();
  for (const [chapter, at] of AT.entries()) {
    const { wide, tall } = VIEWS[chapter];
    const scale = Math.min(SCALE, 760 / wide);
    const [width, height] = [wide, tall].map((units) => Math.round(units * scale * BLEED));
    const host = Object.assign(document.createElement('div'), { style: `position:fixed;left:0;top:0;width:${width}px;height:${height}px` });
    const frame = document.createElement('div');
    frame.style.cssText = `position:absolute;left:${(width * (1 - 1 / BLEED)) / 2}px;top:${(height * (1 - 1 / BLEED)) / 2}px;width:${width / BLEED}px;height:${height / BLEED}px`;
    host.append(frame);
    document.body.append(host);
    const stage = await createStoryStage(host, frame, { at });
    while (!stage.complete) await new Promise((resolve) => setTimeout(resolve, 100));
    save(await faded(stage.still(at)), `chapter-${chapter}.webp`);
    sizes.push([width, height]);
    stage.dispose();
    host.remove();
  }
  save(URL.createObjectURL(new Blob([JSON.stringify(sizes)])), 'posters.json');
}
