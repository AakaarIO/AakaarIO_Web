'use client';

/**
 * RotatingLede
 * ----------------------------------------
 * The sentence under the hero cycles through a few plain-language pitches.
 * Words leave upward and the next line's words rise in, staggered (GSAP).
 *
 *  - All lines share one grid cell, so the block is always as tall as the
 *    longest line and nothing below it jumps.
 *  - It pauses while hovered (so a line isn't swapped mid-read) and while
 *    the tab is hidden.
 *  - Screen readers get the first line only; the rotation is decorative.
 *  - With reduced motion it simply shows the first line.
 */

import { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import styles from '../prompt-entry.module.css';
import { EASE, prefersReducedMotion, useIsoLayoutEffect } from './motion';

export default function RotatingLede({ lines, interval = 5200, ...rest }) {
  const [active, setActive] = useState(0);
  const stackRef = useRef(null);
  const paused = useRef(false);
  const busy = useRef(false);
  const first = useRef(true);

  // Words of the newly active line rise in.
  useIsoLayoutEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const words = stackRef.current?.querySelectorAll(`[data-line="${active}"] [data-word]`);
    if (!words?.length) return;
    gsap.fromTo(
      words,
      { yPercent: 60, opacity: 0, filter: 'blur(4px)' },
      {
        yPercent: 0,
        opacity: 1,
        filter: 'blur(0px)',
        duration: 0.55,
        stagger: 0.018,
        ease: EASE.outExpo,
        onComplete: () => {
          busy.current = false;
        },
      }
    );
  }, [active]);

  useEffect(() => {
    if (lines.length < 2 || prefersReducedMotion()) return undefined;
    const t = setInterval(() => {
      if (paused.current || busy.current || document.hidden) return;
      const words = stackRef.current?.querySelectorAll(`[data-line="${active}"] [data-word]`);
      busy.current = true;
      gsap.to(words, {
        yPercent: -50,
        opacity: 0,
        filter: 'blur(4px)',
        duration: 0.3,
        stagger: 0.01,
        ease: EASE.inQuart,
        onComplete: () => setActive((i) => (i + 1) % lines.length),
      });
    }, interval);
    return () => clearInterval(t);
  }, [active, interval, lines.length]);

  return (
    <p
      {...rest}
      className={styles.lede}
      onMouseEnter={() => (paused.current = true)}
      onMouseLeave={() => (paused.current = false)}
    >
      <span className={styles.srOnly}>{lines[0]}</span>
      <span ref={stackRef} className={styles.ledeStack} aria-hidden="true">
        {lines.map((line, i) => (
          <span key={line} className={styles.ledeLine} data-line={i} data-active={i === active ? 'true' : 'false'}>
            {line.split(' ').map((word, j) => (
              <span key={`${word}-${j}`}>
                {j > 0 && ' '}
                <span className={styles.ledeWord} data-word>{word}</span>
              </span>
            ))}
          </span>
        ))}
      </span>
    </p>
  );
}
