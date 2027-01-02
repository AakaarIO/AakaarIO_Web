'use client';

/**
 * PixelMascot — Kit, the AakaarIO fox, as a small pixel sprite in its own
 * colours (orange fur, cream face, black hoodie with the orange A), sitting
 * on the top edge of the sign-in tablet with its legs over the side.
 *
 * mood  'idle'   blinks and breathes
 *       'watch'  looks down at what you are typing (email)
 *       'hide'   paws over its eyes (password)
 *       'oops'   worried, shakes its head (a sign-in error)
 *       'cheer'  eyes shut in a smile, hopping (signed in)
 *
 * Drawn on a 20 × 24 canvas and shown enlarged with hard pixel edges.
 */

import { useEffect, useRef } from 'react';
import { prefersReducedMotion } from '@/lib/userSettings';

const COLORS = {
  O: '#f07a26', // fur
  D: '#c9561a', // fur, shaded
  W: '#fff3e6', // face, paws, shoes
  P: '#ffb4a8', // inside the ears
  H: '#2a2a31', // hoodie (lifted from #17171a so it shows on the dark page)
  A: '#ff7a1a', // the A, cuffs, soles
  E: '#17171a', // eyes, nose
  S: '#ffffff', // the shine in the eye
};
const W = 20;
const H = 24; // two spare rows on top for the hop

// Head (12 rows), then body and legs (10 rows).
const HEAD = [
  '..OO............OO..',
  '.OPPO..........OPPO.',
  '.OPPOO........OOPPO.',
  '.OOOOOOOOOOOOOOOOOO.',
  'OOOOOOOOOOOOOOOOOOOO',
  'OOOOOOOOOOOOOOOOOOOO',
  'OOOOEEOOOOOOOOEEOOOO',
  'OOOOEEOOOOOOOOEEOOOO',
  'WWOOOOOWWWWWWOOOOOWW',
  'WWWOOWWWWEEWWWWOOWWW',
  '.WWWWWWWWWWWWWWWWWW.',
  '..WWWWWWWWWWWWWWWW..',
];
const BODY = [
  '....HHHHHHHHHHHH....',
  '...HHHHHHAAHHHHHH...',
  '..HHHHHHAHHAHHHHHH..',
  '..AHHHHHAAAAHHHHHA..',
  '..WHHHHHAHHAHHHHHW..',
  '...HHHHHHHHHHHHHH...',
  '...HHHH......HHHH...',
  '...OOOO......OOOO...',
  '...WWWW......WWWW...',
  '...AAAA......AAAA...',
];

export default function PixelMascot({ mood = 'idle', className = '' }) {
  const ref = useRef(null);
  const moodRef = useRef(mood);
  useEffect(() => {
    moodRef.current = mood;
  }, [mood]);

  useEffect(() => {
    const g = ref.current.getContext('2d');
    const reduced = prefersReducedMotion();
    const px = (x, y, c) => {
      g.fillStyle = COLORS[c];
      g.fillRect(x, y, 1, 1);
    };
    const rows = (list, x0, y0) => {
      list.forEach((row, y) => {
        for (let x = 0; x < row.length; x++) if (row[x] !== '.') px(x0 + x, y0 + y, row[x]);
      });
    };

    function paint() {
      const m = moodRef.current;
      const t = reduced ? 0 : performance.now() / 1000;
      const hop = m === 'cheer' ? Math.round(Math.abs(Math.sin(t * 7)) * 2) : 0;
      const breathe = m === 'idle' || m === 'watch' ? Math.round(0.5 + 0.5 * Math.sin(t * 1.8)) : 0; // head dips a pixel
      const shake = m === 'oops' ? Math.round(Math.sin(t * 16)) : 0;
      const top = 2 - hop;
      g.clearRect(0, 0, W, H);
      rows(BODY, 0, top + 12);
      const hx = shake;
      const hy = top + breathe;
      rows(HEAD, hx, hy);

      // eyes: the fur is already there; redraw them for the mood
      const fur = (x, y) => px(hx + x, hy + y, 'O');
      const eye = (x, y) => px(hx + x, hy + y, 'E');
      const blink = m === 'idle' && t % 3.4 > 3.25;
      if (m === 'cheer' || blink) {
        // shut: a curve for a smile, a flat line for a blink
        for (const x0 of [4, 14]) {
          fur(x0, 6);
          fur(x0 + 1, 6);
          fur(x0, 7);
          fur(x0 + 1, 7);
          if (m === 'cheer') {
            eye(x0 - 1, 7);
            eye(x0, 6);
            eye(x0 + 1, 6);
            eye(x0 + 2, 7);
          } else {
            eye(x0, 7);
            eye(x0 + 1, 7);
          }
        }
      } else if (m === 'hide') {
        // both paws up over the eyes, sleeves showing
        for (const x0 of [3, 13]) {
          for (let x = 0; x < 4; x++) {
            px(hx + x0 + x, hy + 6, 'W');
            px(hx + x0 + x, hy + 7, 'W');
            px(hx + x0 + x, hy + 8, 'A');
          }
        }
      } else {
        // open, with a shine that shows where it is looking
        const sx = m === 'watch' ? 0 : 1; // down-left toward the field, or up-right
        const sy = m === 'watch' ? 7 : 6;
        px(hx + 4 + sx, hy + sy, 'S');
        px(hx + 14 + sx, hy + sy, 'S');
        if (m === 'oops') {
          // worried brows
          px(hx + 3, hy + 4, 'D');
          px(hx + 4, hy + 5, 'D');
          px(hx + 16, hy + 4, 'D');
          px(hx + 15, hy + 5, 'D');
        }
      }
      // mouth: a smile, an open cheer, or a worried dash
      if (m === 'cheer') {
        px(hx + 9, hy + 10, 'E');
        px(hx + 10, hy + 10, 'E');
        px(hx + 9, hy + 11, 'P');
        px(hx + 10, hy + 11, 'P');
      } else if (m === 'oops') {
        px(hx + 9, hy + 11, 'D');
        px(hx + 10, hy + 11, 'D');
      } else {
        px(hx + 8, hy + 10, 'D');
        px(hx + 11, hy + 10, 'D');
        px(hx + 9, hy + 11, 'D');
        px(hx + 10, hy + 11, 'D');
      }
      if (m === 'cheer') {
        // arms up
        for (const x of [1, 18]) {
          px(x, top + 11, 'W');
          px(x, top + 12, 'A');
          px(x, top + 13, 'H');
        }
      }
    }

    paint();
    if (reduced) {
      // still: repaint only when the mood changes
      const id = setInterval(paint, 300);
      return () => clearInterval(id);
    }
    const id = setInterval(paint, 60);
    return () => clearInterval(id);
  }, []);

  return <canvas ref={ref} width={W} height={H} className={className} aria-hidden="true" />;
}
