'use client';

// Types and erases example ideas in an input's placeholder, once through the
// list, then settles back on the resting text. Stops for good as soon as the
// input is focused or filled, and waits while it is off the screen: every letter
// makes the browser lay out the page. Writes to the element directly: a render per
// letter would be wasteful.

import { useEffect } from 'react';
import { prefersReducedMotion } from '@/lib/userSettings';

const TYPE = 45; // ms per letter
const ERASE = 20;
const HOLD = 1800; // a finished idea stays this long

function* frames(ideas, rest) {
  let shown = rest;
  yield [shown, HOLD];
  for (const next of [...ideas, rest]) {
    for (let i = shown.length - 1; i >= 0; i--) yield [shown.slice(0, i), ERASE];
    for (let i = 1; i <= next.length; i++) yield [next.slice(0, i), i < next.length ? TYPE : HOLD];
    shown = next;
  }
}

export function useTypedPlaceholder(inputRef, { ideas, rest, on }) {
  useEffect(() => {
    const input = inputRef.current;
    if (!on || !input || prefersReducedMotion() || document.activeElement === input) return undefined;
    const script = frames(ideas, rest);
    let timer = 0;
    let seen = false;
    let waiting = false; // for the input to come back
    const step = () => {
      waiting = !seen;
      if (waiting) return;
      const { value, done } = script.next();
      if (done || input.value) return;
      input.placeholder = value[0];
      timer = setTimeout(step, value[1]);
    };
    const watch = new IntersectionObserver(([entry]) => {
      seen = entry.isIntersecting;
      if (seen && waiting) step();
    });
    const stop = () => {
      watch.disconnect();
      clearTimeout(timer);
      input.placeholder = rest;
    };
    step();
    watch.observe(input);
    input.addEventListener('focus', stop, { once: true });
    return () => {
      input.removeEventListener('focus', stop);
      stop();
    };
  }, [inputRef, ideas, rest, on]);
}
