// Chapter 4, Rex and Mochi: they carry the three pieces in and stack them into
// one small building; the dot moves in.

import * as THREE from 'three';
import { arc, bell, curve, DOT, ease, HALF, inside, ISLANDS, on, span, TO_VIEWER, walk } from '../ground';
import { block, piece, PIECES, thick } from '../solids';
import { LAST } from './design';

const HERE = 4;
const here = (place, y) => inside(HERE, place, y);
const BASE = 0.2; // the step the building stands on
const DOOR = here([0.48, -0.9], BASE);
const TOWER = here([-0.74, -0.9], BASE);
const ROOF = here([0.48, -0.9], BASE + PIECES.door.high);
const TOWER_START = here([-0.3, 1.2]);

const REX = here([-1.75, 0.35]);
const MOCHI = here([-1.6, 1.35]);
const FRONT = here([0.48, 0.25]);
const SIDE = here([-0.74, 0.25]);
export const REX_END = here([0.62, 1.5]); // both step aside, clear of the building
const MOCHI_END = here([-1.62, 0.9]);
const DOT_WAIT = here([1.6, -0.45]);

const PATH = curve([LAST, on(3, [0.1, 3.4]), on(3, [1.5, 5.4]), on(3, [1.7, 7.8]), on(HERE, [2, -1.5]), DOT_WAIT]);

const SNAPS = { door: 0.22, tower: 0.46, roof: 0.58 }; // when each is in place

export function beats(p) {
  const done = p > 0.68;
  const cheer = [[2.4, 0.5], [2.4, 0.5]];
  const carry = [[1.35, -0.1], [1.35, -0.1]];
  const rex = {
    on: HERE,
    spot: walk(p, REX, [[0.02, 0.16, FRONT], [0.23, 0.29, here([0.3, 0.75])], [0.33, 0.4, SIDE], [0.47, 0.56, REX_END]]),
    yaw: done ? TO_VIEWER + 0.1 : p < 0.02 ? Math.PI / 2 : p < 0.24 ? Math.PI : p < 0.34 ? -Math.PI / 3 : p < 0.47 ? Math.PI : TO_VIEWER,
    arms: done ? cheer : p < 0.18 || (p > 0.29 && p < 0.42) ? carry : [[0, 0], [0, 0]],
    expression: done ? 'laugh' : 'happy',
    look: p > 0.56 && !done ? ROOF : null,
  };
  const mochi = {
    on: HERE,
    spot: walk(p, MOCHI, [[0.38, 0.5, here([0.48, 0.35])], [0.59, 0.68, MOCHI_END]]),
    yaw: done ? TO_VIEWER + 0.15 : p < 0.38 ? TO_VIEWER + 0.4 : p < 0.6 ? Math.PI : TO_VIEWER,
    arms: done ? cheer : p < 0.55 ? [[1.35 + ease(p, 0.49, 0.54), -0.1], [1.35 + ease(p, 0.49, 0.54), -0.1]] : [[0, 0], [0, 0]],
    hop: arc(span(p, 0.5, 0.58)) * 0.45,
    expression: done ? 'laugh' : 'happy',
  };

  const pieces = {
    door: { spot: DOOR, by: 'dino', held: 1 - ease(p, 0.16, SNAPS.door) },
    tower: { spot: p < 0.36 ? TOWER_START : TOWER, by: 'dino', held: ease(p, 0.28, 0.33) * (1 - ease(p, 0.4, SNAPS.tower)) },
    roof: { spot: ROOF, by: 'bunny', held: 1 - ease(p, 0.51, SNAPS.roof), lift: arc(span(p, 0.51, SNAPS.roof)) * 0.5 },
  };

  let dot = null;
  if (p >= -0.28) {
    dot = { spot: PATH.getPointAt(ease(p, -0.28, 0.05)) };
    if (p > 0.6) dot.spot.copy(walk(p, DOT_WAIT, [[0.6, 0.65, here([0.95, 0.12])], [0.63, 0.7, DOOR]]));
    const step = span(p, 0.655, 0.69);
    dot.spot.y = DOT + BASE * step + arc(step) * 0.2;
  }
  return { cast: { dino: rex, bunny: mochi }, dot, pieces, give: Object.fromEntries(Object.entries(SNAPS).map(([name, at]) => [name, bell(p, at, 0.018)])) };
}

export function build(b, group, paths) {
  const path = b.stones(paths, PATH, 'butter');
  b.island(group, ISLANDS[HERE], HALF[HERE], 0.5, 'butter');
  b.add(group, thick(block(2.5, BASE), 1.15), 'white', here([-0.03, -0.9], BASE / 2));
  b.shadow(group, here([-0.03, -0.85]), 1.6, 0.95);
  const under = b.shadow(group, TOWER_START, 0.5);

  const meshes = Object.fromEntries(
    Object.keys(PIECES).map((name) => [name, b.add(group, piece(name), PIECES[name].colour)])
  );
  const hand = new THREE.Vector3();
  return {
    path,
    show({ pieces, give }, { cast, shift }) {
      for (const [name, { spot, by, held, lift = 0 }] of Object.entries(pieces)) {
        const mesh = meshes[name];
        mesh.position.copy(spot);
        mesh.rotation.y = 0;
        const carrier = cast[by];
        if (held && carrier?.root.visible) {
          const yaw = carrier.c.yaw;
          const reach = 0.42 + PIECES[name].deep / 2;
          hand.copy(carrier.root.position).sub(shift[HERE]);
          hand.x += Math.sin(yaw) * reach;
          hand.z += Math.cos(yaw) * reach;
          hand.y += 0.48 + carrier.c.hop;
          mesh.position.lerp(hand, held);
          mesh.rotation.y = Math.atan2(Math.sin(yaw * 2), Math.cos(yaw * 2)) * 0.5 * held; // either way round will do
        }
        mesh.position.y += lift;
      }
      // each piece gives a little as it, or one on top of it, lands
      meshes.door.scale.y = 1 - give.door * 0.1 - give.roof * 0.06;
      meshes.roof.scale.y = 1 - give.roof * 0.14;
      meshes.tower.scale.y = 1 - give.tower * 0.1;
      under.material.opacity = 0.28 * (pieces.tower.spot === TOWER_START ? 1 - pieces.tower.held : 0);
    },
  };
}
