'use client';

// ORION, the CRM: a warm panel with its sign, a star in a ring, as ribbed glass
// that turns slowly (scene.js, Three.js, loaded when the section is near), and a
// few cards of what is in it. The cards are drawings; the words say only what
// ORION does (docs/brain/features.md) and which plan has it
// (API-Server/app/billing/pricebook.py). Without scripts, WebGL or motion a
// picture of the scene stays (public/home/orion*.webp).
// The panel comes in when it is scrolled to: it rises, the sign settles, the
// words follow one by one and the cards pop in last.

import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Check } from 'lucide-react';
import { useUserSettings } from '@/lib/userSettings';
import s from './orion.module.css';
import home from '../home.module.css';

const ORION = 'https://orion.aakaario.com';

export default function Orion() {
  const panelRef = useRef(null);
  const viewRef = useRef(null);
  const [live, setLive] = useState(false);
  const { reduceMotion } = useUserSettings();

  useEffect(() => {
    if (reduceMotion || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    let gone = false;
    let scene = null;
    const near = new IntersectionObserver(
      async ([entry]) => {
        if (!entry.isIntersecting) return;
        near.disconnect();
        try {
          const { createScene } = await import('./scene');
          if (gone) return;
          const made = await createScene(viewRef.current, panelRef.current, { onLost: () => setLive(false), onBack: () => setLive(true) });
          if (gone) {
            made.dispose();
            return;
          }
          scene = made;
          setLive(true);
        } catch {
          // no WebGL: the picture stays
        }
      },
      { rootMargin: '500px' },
    );
    near.observe(panelRef.current);
    return () => {
      gone = true;
      near.disconnect();
      scene?.dispose();
      setLive(false);
    };
  }, [reduceMotion]);

  // The entrance (orion.module.css, data-enter). Only when the panel is still
  // below the screen as the page opens: it waits there unseen, and comes in when
  // a fifth of it is on screen. A panel already on screen is left as it is, and
  // without scripts nothing is ever hidden.
  useEffect(() => {
    const panel = panelRef.current;
    if (reduceMotion || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    if (panel.getBoundingClientRect().top < window.innerHeight) return undefined;
    panel.dataset.enter = 'wait';
    const seen = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        seen.disconnect();
        panel.dataset.enter = 'go';
      },
      { threshold: 0.2 },
    );
    seen.observe(panel);
    return () => {
      seen.disconnect();
      delete panel.dataset.enter;
    };
  }, [reduceMotion]);

  return (
    <section className={home.section} aria-labelledby="orion-title">
      <div className={home.container}>
        <div ref={panelRef} className={s.panel} data-live={live || undefined}>
          <div ref={viewRef} className={s.view} aria-hidden="true">
            <picture>
              <source media="(max-width: 47.99em)" srcSet="/home/orion-phone.webp" width={700} height={1660} />
              <img src="/home/orion.webp" alt="" width={1200} height={640} loading="lazy" decoding="async" />
            </picture>
          </div>

          <div className={s.copy}>
            <p className={s.name}>ORION</p>
            <h2 id="orion-title" className={`${home.h2} ${s.title}`}>Ask more from your CRM.</h2>
            <p className={s.text}>
              ORION keeps your leads, deals, customers and tasks in one place. Meet your team on video,
              and sign in with the AakaarIO account you already have.
            </p>
            <a className={`${home.button} ${s.open}`} href={ORION}>
              Open ORION
              <ArrowUpRight size={18} aria-hidden="true" />
            </a>
            <p className={s.plan}>ORION Basic is part of the Max plan.</p>
          </div>

          <div className={s.cards} aria-hidden="true">
            <div className={s.card}>
              <span className={s.face}>A</span>
              <span>Asha Rao<small>New lead</small></span>
            </div>
            <div className={s.card}>
              <span className={s.face} data-tint="pink">K</span>
              <span>Kiran Mehta<small>Deal</small></span>
              <i className={s.steps}><b /><b /><b data-next="" /></i>
            </div>
            <div className={s.card}>
              <span className={s.tick}><Check size={12} strokeWidth={3} /></span>
              <span>Call Asha on Friday</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
