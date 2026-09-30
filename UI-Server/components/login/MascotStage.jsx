'use client';

/**
 * MascotStage
 * ----------------------------------------
 * The living 3D layer of the sign-in page. Fixed over the whole viewport
 * but click-through (pointer-events: none), so the form always works; the
 * mascots stand along the bottom and can reach up to the card.
 *
 * Three.js loads on the client only. If WebGL is unavailable the layer
 * simply stays empty and the page is an ordinary sign-in form.
 *
 * Ref API: setMode('normal' | 'email' | 'password'), setTarget(name, rect),
 *          typing(), google()
 */

import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import styles from './login.module.css';

const MascotStage = forwardRef(function MascotStage({ onGoogleTouch }, ref) {
  const hostRef = useRef(null);
  const stageRef = useRef(null);
  const pending = useRef({ mode: 'normal', targets: {} });
  const touchRef = useRef(onGoogleTouch);
  touchRef.current = onGoogleTouch;

  useImperativeHandle(ref, () => ({
    setMode(mode) {
      pending.current.mode = mode;
      stageRef.current?.setMode(mode);
    },
    setTarget(name, rect) {
      pending.current.targets[name] = rect;
      stageRef.current?.setTarget(name, rect);
    },
    typing() {
      stageRef.current?.typing();
    },
    google() {
      stageRef.current?.google();
    },
  }));

  useEffect(() => {
    let disposed = false;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    import('./stage')
      .then(({ createStage }) => {
        if (disposed || !hostRef.current) return;
        try {
          // ?mascot=fox shows one mascot on a turntable (model sheet in 3D).
          // &angle=90 freezes the turntable at that angle.
          const q = new URLSearchParams(window.location.search);
          const inspect = q.get('mascot');
          const angle = q.has('angle') ? Number(q.get('angle')) : null;
          const stage = createStage(hostRef.current, { reducedMotion: reduced, onGoogleTouch: () => touchRef.current?.(), inspect, angle });
          for (const [name, rect] of Object.entries(pending.current.targets)) stage.setTarget(name, rect);
          stage.setMode(pending.current.mode);
          stageRef.current = stage;
          hostRef.current.dataset.ready = 'true';
        } catch (err) {
          // No WebGL: keep the plain form.
          console.warn('[login] 3D mascots unavailable:', err);
        }
      })
      .catch((err) => console.warn('[login] could not load the 3D layer:', err));
    return () => {
      disposed = true;
      stageRef.current?.dispose();
      stageRef.current = null;
    };
  }, []);

  return <div ref={hostRef} className={styles.stage} aria-hidden="true" />;
});

export default MascotStage;
