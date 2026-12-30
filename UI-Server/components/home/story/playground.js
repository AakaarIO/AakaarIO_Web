// Everything in the scene that is not a mascot: the islands with what stands on
// them, and the ways between. Each is made on its own, by its chapter's file in
// scenes/, so the stage can build them one at a time.
//
//   const world = createPlayground(scene)
//   world.build(i)          makes island i and the way to it: { things, enter,
//                           leave }. They join the scene, and the show, with
//                           enter(), and leave() takes them out again
//   world.show(beats, more) puts everything where the beats say

import * as THREE from 'three';
import { createBuilder } from './solids';
import * as hero from './scenes/hero';
import * as describe from './scenes/describe';
import * as plan from './scenes/plan';
import * as design from './scenes/design';
import * as build from './scenes/build';
import * as launch from './scenes/launch';
import * as grow from './scenes/grow';

const SCENES = [hero, describe, plan, design, build, launch, grow];

export function createPlayground(scene) {
  const builder = createBuilder();
  const made = SCENES.map(() => null);
  return {
    made,
    shadow: builder.shadow,
    build(i) {
      const island = new THREE.Group();
      const way = new THREE.Group();
      const part = { island, way, ...SCENES[i].build(builder, island, way) };
      const enter = () => {
        made[i] = part;
        scene.add(island, way);
      };
      const leave = () => {
        made[i] = null;
        scene.remove(island, way);
      };
      return { things: [island, way], enter, leave };
    },
    // firstHidden: the hero's island and the stones from it, which phones leave out
    show(beats, { firstHidden, ...more }) {
      made.forEach((part, i) => {
        if (!part) return;
        part.island.position.copy(beats.shift[i]);
        part.island.visible = i > 0 || !firstHidden;
        part.path?.(i === 1 && firstHidden ? 0 : beats.paths[i - 1]);
        part.show?.(beats.scenes[i - 1], { ...more, shift: beats.shift });
      });
    },
  };
}
