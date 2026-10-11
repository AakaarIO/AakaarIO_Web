'use client';

/**
 * MascotScene
 * ----------------------------------------
 * The reusable 3D AakaarIO mascot layer. Fixed over the viewport but
 * click-through (pointer-events: none), so the page underneath always
 * works. The mascots live in the room shown by the page's .backdrop
 * picture (sofas, desk, floor ring): they walk its floor, sit on its
 * furniture, and react to hovers and clicks on the room (stage.js).
 *
 * Three.js and the mascot engine load lazily on the client (a separate
 * chunk). If WebGL is unavailable the layer simply stays empty.
 *
 * Props
 *   energy         'calm' (sign-in) | 'lively' (sign-up: livelier, waves hello)
 *   lineup         mascot ids to show, e.g. ['duck', 'fox', 'panda'] (default: all)
 *   onGoogleTouch  called when a mascot presents its Google card
 *   onSocialPresent(provider)  called when a mascot presents any provider card
 *
 * Ref API (calls made before the engine loads are replayed once it does)
 *   play(state, who?)   idle · happy · thinking · excited · wave · working ·
 *                       sleeping · surprised · error · success · celebrate
 *   react(event)        'success' | 'error' | 'google' | 'github' | 'welcome' | 'notice'
 *   lookAt(target)      'email' | 'password' | 'card' | 'none' | a target name
 *   setTarget(name, rect)  where page elements are, in screen px {x, y, w, h}
 *   typing()            the user typed (mascots following the caret react)
 *   setMode / google    lower-level aliases kept for existing callers
 *
 * URL helpers: ?mascot=duck shows one mascot on a turntable; &angle=90
 * freezes it at that angle.
 */

import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import styles from './mascots.module.css';
import { prefersReducedMotion } from '@/lib/userSettings';

const MascotScene = forwardRef(function MascotScene({ energy = 'calm', lineup = null, onGoogleTouch, onSocialPresent, className = '' }, ref) {
  const hostRef = useRef(null);
  const stageRef = useRef(null);
  const pending = useRef({ mode: 'normal', targets: {}, calls: [] });
  const touchRef = useRef(onGoogleTouch);
  touchRef.current = onGoogleTouch;
  const presentRef = useRef(onSocialPresent);
  presentRef.current = onSocialPresent;
  const config = useRef({ energy, lineup });

  // Run now if the engine is up, otherwise remember it for when it is.
  const call = (name, ...args) => {
    if (stageRef.current) stageRef.current[name]?.(...args);
    else if (name !== 'typing') pending.current.calls.push([name, args]);
  };

  useImperativeHandle(ref, () => ({
    play: (state, who) => call('play', state, who),
    react: (event) => call('react', event),
    lookAt(target) {
      pending.current.mode = target === 'email' || target === 'password' ? target : 'normal';
      call('lookAt', target);
    },
    setTarget(name, rect) {
      pending.current.targets[name] = rect;
      stageRef.current?.setTarget(name, rect);
    },
    typing: () => call('typing'),
    setMode(mode) {
      pending.current.mode = mode;
      stageRef.current?.setMode(mode);
    },
    google: () => call('google'),
  }));

  useEffect(() => {
    let disposed = false;
    const reduced = prefersReducedMotion(); // system setting or /settings
    import('./stage')
      .then(({ createStage }) => {
        if (disposed || !hostRef.current) return;
        try {
          const q = new URLSearchParams(window.location.search);
          const inspect = q.get('mascot');
          if (inspect) hostRef.current.dataset.inspect = 'true'; // preview renders in front of the page
          const angle = q.has('angle') ? Number(q.get('angle')) : null;
          const stage = createStage(hostRef.current, {
            reducedMotion: reduced,
            onGoogleTouch: () => touchRef.current?.(),
            onSocialPresent: (provider) => presentRef.current?.(provider),
            inspect,
            angle,
            energy: config.current.energy,
            lineup: config.current.lineup,
          });
          for (const [name, rect] of Object.entries(pending.current.targets)) stage.setTarget(name, rect);
          stage.setMode(pending.current.mode);
          stageRef.current = stage;
          for (const [name, args] of pending.current.calls.splice(0)) stage[name]?.(...args);
          hostRef.current.dataset.ready = 'true';
        } catch (err) {
          // No WebGL: the page works without the mascots.
          console.warn('[mascots] 3D mascots unavailable:', err);
        }
      })
      .catch((err) => console.warn('[mascots] could not load the 3D layer:', err));
    return () => {
      disposed = true;
      stageRef.current?.dispose();
      stageRef.current = null;
    };
  }, []);

  return <div ref={hostRef} className={`${styles.scene} ${className}`} aria-hidden="true" />;
});

export default MascotScene;
