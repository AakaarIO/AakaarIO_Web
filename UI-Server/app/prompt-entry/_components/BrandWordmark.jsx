'use client';

/**
 * BrandWordmark
 * ----------------------------------------
 * The Aakaar.io wordmark exactly as the landing page's closing footer sets
 * it (components/landing/sections/Footer.js): the "A" logo mark stands in
 * for the first letter, followed by "akaar" and ".io" in the brand colour —
 * Sora 700, tight tracking, same mark-to-text proportions. Only the size
 * differs; set it with font-size on a parent or via `className`.
 */

import { LogoMark } from '@/components/landing/sections/Footer';
import styles from '../prompt-entry.module.css';

export default function BrandWordmark({ className = '' }) {
  return (
    <span className={`${styles.wordmarkSmall} ${className}`} aria-hidden="true">
      <LogoMark />
      <span className={styles.brandText}>
        akaar<span className={styles.wordmarkIo}>.io</span>
      </span>
    </span>
  );
}
