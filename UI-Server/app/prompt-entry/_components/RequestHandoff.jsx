'use client';

/**
 * RequestHandoff
 * ----------------------------------------
 * Plays inside the description box after it is sent, before the Builder
 * opens: the box turns into a "USER REQUEST" card with the request broken
 * into chips, and a progress bar runs through the analysis phases.
 * `onDone` fires when the bar is full.
 *
 * `requestChips` turns the description into those chips — what it is, the
 * parts it asks for, and the look — falling back to the product type's
 * recommended features when the description names few.
 */

import { useRef } from 'react';
import gsap from 'gsap';
import { ArrowDown } from 'lucide-react';
import { FEATURES, PRODUCT_TYPES } from './blueprint';
import { EASE, prefersReducedMotion, useIsoLayoutEffect } from './motion';
import styles from '../prompt-entry.module.css';

const PHASES = ['Reading your prompt', 'Prompt received', 'Opening your follow-up'];

// What the product is, when the description names it outright.
const SUBJECTS = [
  [/\bcrm\b/, 'CRM dashboard'],
  [/admin (panel|dashboard)/, 'Admin panel'],
  [/landing page/, 'Landing page'],
  [/portfolio/, 'Portfolio'],
  [/\bblog\b/, 'Blog'],
  [/marketplace/, 'Marketplace'],
  [/booking|appointment/, 'Booking app'],
  [/e-?commerce|online (shop|store)/, 'Online store'],
];

// Parts the description asks for.
const PARTS = [
  [/\bauth|log ?in|sign[- ]?(in|up)|accounts?\b/, 'Auth'],
  [/analytic|charts?|metrics|reports?|kpi/, 'Analytics'],
  [/customers?|clients?|contacts|leads/, 'Customers'],
  [/payments?|checkout|stripe|billing|invoice/, 'Payments'],
  [/subscriptions?|plans?\b|pricing/, 'Pricing'],
  [/products?|catalog|inventory/, 'Products'],
  [/bookings?|schedul|calendar|classes/, 'Scheduling'],
  [/search|filters?/, 'Search'],
  [/notification|emails?|alerts?/, 'Notifications'],
  [/chat|messag/, 'Messaging'],
  [/maps?\b|locations?/, 'Maps'],
  [/uploads?|photos?|images?|gallery/, 'Media'],
  [/reviews?|testimonial|ratings?/, 'Reviews'],
  [/roles?|permissions?|admin/, 'Roles'],
];

// The look, if they said.
const LOOKS = [
  [/\bdark\b/, 'Dark UI'],
  [/\blight\b/, 'Light UI'],
  [/minimal/, 'Minimal UI'],
  [/bold|colou?rful|vibrant/, 'Bold UI'],
  [/glass/, 'Glass UI'],
];

export function requestChips({ prompt, template, type, features }) {
  const t = prompt.toLowerCase();
  const subject =
    SUBJECTS.find(([re]) => re.test(t))?.[1] || template?.name || (PRODUCT_TYPES[type] || PRODUCT_TYPES.OTHER).label;

  const parts = PARTS.filter(([re]) => re.test(t)).map(([, label]) => label);
  for (const f of features) {
    if (parts.length >= 3) break;
    const label = FEATURES[f.id]?.label;
    if (label && !parts.includes(label)) parts.push(label);
  }

  const look = LOOKS.find(([re]) => re.test(t))?.[1];
  return [subject, ...parts.slice(0, look ? 4 : 5), look].filter(Boolean);
}

export default function RequestHandoff({ chips, onDone, bare = false }) {
  const rootRef = useRef(null);
  const phaseRef = useRef(null);

  useIsoLayoutEffect(() => {
    const setPhase = (p) => {
      const i = Math.min(PHASES.length - 1, Math.floor(p * PHASES.length));
      if (phaseRef.current && phaseRef.current.dataset.i !== String(i)) {
        phaseRef.current.dataset.i = String(i);
        phaseRef.current.textContent = PHASES[i];
      }
    };

    if (prefersReducedMotion()) {
      gsap.set(rootRef.current.querySelector('[data-ho="fill"]'), { scaleX: 1 });
      const id = setTimeout(onDone, 900);
      return () => clearTimeout(id);
    }

    // A hidden tab pauses animation frames; finish anyway.
    let finished = false;
    const done = () => {
      if (finished) return;
      finished = true;
      onDone();
    };
    const fallback = setTimeout(done, 6000);
    const ctx = gsap.context(() => {
      const fill = { p: 0 };
      gsap
        .timeline({ onComplete: done })
        .from(rootRef.current, { scale: 0.97, opacity: 0, duration: 0.55, ease: EASE.outExpo })
        .from('[data-ho="label"]', { x: -10, opacity: 0, duration: 0.45, ease: EASE.outQuart }, 0.3)
        .from(
          '[data-ho="chip"]',
          { y: 12, scale: 0.7, opacity: 0, duration: 0.5, stagger: 0.09, ease: 'back.out(2.2)' },
          0.42
        )
        .from('[data-ho="status"]', { y: 8, opacity: 0, duration: 0.4, ease: EASE.outQuart }, 0.75)
        .fromTo('[data-ho="arrow"]', { y: -3 }, { y: 3, duration: 0.45, repeat: 5, yoyo: true, ease: 'sine.inOut' }, 0.9)
        .to(
          fill,
          {
            p: 1,
            duration: 2.6,
            ease: 'power1.inOut',
            onUpdate: () => {
              gsap.set('[data-ho="fill"]', { scaleX: fill.p });
              setPhase(fill.p);
            },
          },
          0.9
        )
        .to(rootRef.current, { scale: 1.015, duration: 0.25, ease: 'power2.out' })
        .to(rootRef.current, { scale: 1, duration: 0.2, ease: 'power2.in' });
    }, rootRef);
    return () => {
      clearTimeout(fallback);
      ctx.revert();
    };
    // Runs once per hand-off; the parent mounts a fresh one each time.
  }, []);

  return (
    <div ref={rootRef} className={`${styles.hoCard} ${bare ? styles.hoBare : ''}`} data-ho="card" role="status" aria-live="polite">
      <p className={styles.hoLabel} data-ho="label">User request</p>
      <ul className={styles.hoChips}>
        {chips.map((c) => (
          <li key={c} className={styles.hoChip} data-ho="chip">
            {c}
          </li>
        ))}
      </ul>
      <div className={styles.hoStatus} data-ho="status">
        <ArrowDown size={17} strokeWidth={2.4} data-ho="arrow" aria-hidden="true" />
        <span ref={phaseRef} className={styles.hoPhase} data-i="0">
          {PHASES[0]}
        </span>
        <span className={styles.hoTrack} aria-hidden="true">
          <span className={styles.hoFill} data-ho="fill" />
        </span>
      </div>
      {!bare && (
        <p className={styles.hoNext}>
          Next, answer the follow-up in Blueprint. That panel is where this continues.
        </p>
      )}
    </div>
  );
}
