// The hero's island. Bolt stands on it with the dot; his part is in describe.js.

import { on, ISLANDS, HALF } from '../ground';
import { arch, cylinder, halfDisc, thick } from '../solids';

export function build(b, group) {
  b.island(group, ISLANDS[0], HALF[0], 0, 'mint');
  b.add(group, thick(arch(1.02, 0.56, 1.05), 0.5), 'pink', on(0, [0.62, -1.02]));
  b.shadow(group, on(0, [0.62, -1.02]), 1.35, 0.6, 0.24);
  b.add(group, cylinder(0.36, 0.7), 'sky', on(0, [-1.32, -0.55], 0.7));
  b.shadow(group, on(0, [-1.32, -0.55]), 0.58);
  b.add(group, thick(halfDisc(0.5), 0.3), 'butter', on(0, [1.42, 0.35]), Math.PI / 2);
  b.shadow(group, on(0, [1.42, 0.35]), 0.38, 0.75, 0.24);
  b.squiggle(group, on(0, [-0.95, 0.95]), 'ink', { waves: 2, long: 0.85, high: 0.13, r: 0.045 });
}
