// The whole story as one pure function: beatsAt(at) gives the camera, every
// mascot's place and pose, the dot and the props for a position on the story
// (chapters.js says how positions are counted). Each chapter works out its own
// part from its own progress, in scenes/. Nothing here remembers anything, so
// scrolling back undoes it all.
//
// A mascot's pose:
//   on          the island it belongs to, which it moves with in the finale
//   spot, yaw   where it stands and which way it faces
//   arms        [[raise, spread], [raise, spread]], its right arm first
//   look        'dot', a spot, or nothing; pointer: how much it follows the mouse
//   expression, lean, nod, wave, hop, elev (standing on something)

import { ISLANDS, mix, shifts, spot, travel, VIEWS } from './ground';
import * as describe from './scenes/describe';
import * as plan from './scenes/plan';
import * as design from './scenes/design';
import * as build from './scenes/build';
import * as launch from './scenes/launch';
import * as grow from './scenes/grow';
import * as finale from './scenes/finale';

const SCENES = [describe, plan, design, build, launch, grow];

export function beatsAt(at) {
  // camera: from one view to the next
  const look = ISLANDS[0].clone();
  let { wide, tall, eyes } = VIEWS[0];
  for (const view of VIEWS.slice(1)) {
    const k = travel(at, ...view.travel);
    look.lerp(spot(view.at), k);
    wide = mix(wide, view.wide, k);
    tall = mix(tall, view.tall, k);
    eyes = mix(eyes, view.eyes, k);
  }
  look.y = eyes;

  const cast = {};
  let dot = null; // the last chapter to have reached for it has it
  let ring = null;
  const scenes = SCENES.map((scene, i) => {
    const part = scene.beats(at - i - 1);
    Object.assign(cast, part.cast);
    if (part.dot) dot = part.dot;
    if (part.ring) ring = part.ring;
    return part;
  });

  const end = finale.beats(at - SCENES.length - 1);
  if (at > SCENES.length + 0.7) Object.assign(cast, end.newcomers);
  if (at > SCENES.length + 0.94) {
    for (const [id, pose] of Object.entries(cast)) cast[id] = { ...pose, ...end.everyone[id] };
  }
  const { built } = scenes[4];
  return {
    look,
    wide,
    tall,
    cast,
    dot,
    ring,
    scenes,
    shift: shifts(end.together),
    // how much of the way to each island is there: stones, and last the bridge
    paths: scenes.map((_, i) => end.paths * (i === 5 ? built : 1)),
  };
}
