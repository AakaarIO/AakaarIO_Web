'use client';

/**
 * HeroWordmark
 * ----------------------------------------
 * "Build.io" set like the landing page's closing Aakaar.io wordmark (Sora
 * 700, tight tracking, ".io" in the brand colour) with the same hover
 * behaviour, adapted from components/landing/sections/Footer.js: the first
 * letter tilts with a brand-coloured glow (as the logo mark does) and the
 * dot of the "i" bounces (and the dot of ".io"'s i hops on its own every
 * few seconds). The glyph spotlight behind it is the page-wide
 * field in ShellGlyphs.
 *
 * Each letter is its own span so the page intro can reveal them in turn
 * ([data-anim="letter"]).
 */

import styles from '../prompt-entry.module.css';

export default function HeroWordmark() {
  return (
    <div className={styles.heroMark}>
      <h1 className={styles.wordmark} aria-label="Build.io">
        <span className={styles.wordLine} aria-hidden="true">
          <span className={styles.letter} data-anim="letter">
            <span className={styles.letterLead}>B</span>
          </span>
          <span className={styles.letter} data-anim="letter">u</span>
          <span className={styles.letter} data-anim="letter">
            {'ı'}
            <span className={styles.iDot} />
          </span>
          <span className={styles.letter} data-anim="letter">l</span>
          <span className={styles.letter} data-anim="letter">d</span>
          <span className={`${styles.letter} ${styles.letterAccent}`} data-anim="letter">.</span>
          {/* dotless ı + its own dot, which hops every few seconds */}
          <span className={`${styles.letter} ${styles.letterAccent}`} data-anim="letter">
            {'ı'}
            <span className={`${styles.iDot} ${styles.ioDot}`} />
          </span>
          <span className={`${styles.letter} ${styles.letterAccent}`} data-anim="letter">o</span>
        </span>
      </h1>
    </div>
  );
}
