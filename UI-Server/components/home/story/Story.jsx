// The story, as plain stacked chapters. Phase 2 pins it and adds the scene;
// this stacked form stays as the reduced-motion and no-WebGL version.

import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { CHAPTERS } from './chapters';
import s from '../home.module.css';

export default function Story() {
  return (
    <section id="story" className={s.anchor} aria-label="How it works">
      {CHAPTERS.map(({ id, title, text }) => (
        <div key={id} className={`${s.container} ${s.section} ${s.stack}`}>
          <h2 className={s.h2}>{title}</h2>
          <p className={s.lead}>{text}</p>
        </div>
      ))}
      <div className={`${s.container} ${s.section} ${s.stack}`}>
        <h2 className={s.h2}>Your turn.</h2>
        <Link href="/prompt-entry" className={s.button}>
          Start building
          <ArrowRight className={s.arrow} size={16} aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}
