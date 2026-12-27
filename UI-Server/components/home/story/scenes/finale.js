// The finale: the islands come together into one shape, and everyone on them
// waves. A hop runs through them all, from the back to the front.

import { arc, ease, inside, on, span, TO_VIEWER, walk } from '../ground';
import { REX_END } from './build';

const ORDER = ['husky', 'duck', 'robot', 'panda', 'fox', 'dino', 'bunny', 'penguin', 'cat', 'bear'];

export function beats(p) {
  const waving = ease(p, 0.12, 0.3);
  const everyone = {};
  ORDER.forEach((id, i) => {
    const first = 0.36 + i * 0.028;
    const second = 0.68 + i * 0.022;
    everyone[id] = {
      yaw: TO_VIEWER + (i % 2 ? 0.12 : -0.12),
      hop: (arc(span(p, first, first + 0.09)) + arc(span(p, second, second + 0.09))) * 0.42,
      arms: [[0, 0.1 + waving * (i % 3 ? 0.1 : 1.5)], [0, 0.1 + 1.75 * waving]],
      wave: waving,
      lean: 0,
      nod: 0,
      look: null,
      expression: i % 2 ? 'laugh' : 'happy',
    };
  });
  // out from behind Remy, whose island comes to lie in front
  everyone.dino.spot = walk(p, REX_END, [[-0.06, 0.36, inside(4, [0.95, 0.65])]]);
  return {
    together: ease(p, -0.26, 0.36),
    paths: 1 - ease(p, -0.26, -0.02), // the stones and the bridge go first
    everyone,
    // two who were not in the story yet, on the hero's island
    newcomers: {
      duck: { on: 0, spot: on(0, [-0.5, 0.05]) },
      husky: { on: 0, spot: on(0, [0.62, 0.45]) },
    },
  };
}
