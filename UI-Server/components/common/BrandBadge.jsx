'use client';

/**
 * BrandBadge
 * ----------------------------------------
 * The "A" logo mark, followed by "akaar.io" — the first letter of the
 * wordmark IS the logo, same idea as the landing page's closing
 * Aakaar.io wordmark (components/landing/sections/Footer.js). For places
 * that need a compact mark: auth pages, empty states, anywhere a small
 * self-contained brand lockup is useful outside the main header/footer.
 *
 * `circle` (default true) rings the mark in a themed circle — good for a
 * standalone badge. Pass `circle={false}` for a plain inline lockup (the
 * mark sits directly next to the text, no ring), for places like a form
 * card header where the surrounding chrome already frames it.
 *
 * The mark's glow — and the ring, when `circle` is on — follows the live
 * theme accent (var(--c-main), the same token the landing page's Brand
 * Identity generator writes) rather than a hardcoded colour, so it
 * re-themes with the rest of the site. Hovering tilts the mark with a
 * glow and bounces the "i" dot, mirroring the landing footer's wordmark.
 */

import { useRouter } from 'next/navigation';
import { LogoMark } from '@/components/landing/sections/Footer';
import styles from './BrandBadge.module.css';

export default function BrandBadge({ size = 44, showText = true, circle = true, href = '/', className = '' }) {
  const router = useRouter();
  const markSize = circle ? size * 0.62 : size;
  return (
    <button
      type="button"
      onClick={() => router.push(href)}
      className={`${styles.wrap} ${className}`}
      aria-label="Aakaar.io home"
    >
      {circle ? (
        <span className={styles.circle} style={{ width: size, height: size }}>
          <span className={styles.mark} style={{ fontSize: markSize }}>
            <LogoMark />
          </span>
        </span>
      ) : (
        <span className={styles.mark} style={{ fontSize: markSize }}>
          <LogoMark />
        </span>
      )}
      {showText && (
        <span className={styles.text} style={{ fontSize: size * 0.5 }}>
          akaar<span className={styles.io}>.io</span>
        </span>
      )}
    </button>
  );
}
