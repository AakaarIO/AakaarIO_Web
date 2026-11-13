'use client';

/**
 * ConsoleFooter
 * ----------------------------------------
 * Slim footer: brand, copyright and social links.
 */

import Link from 'next/link';
import { useHomeHref } from '@/lib/homeHref';
import { Github, Linkedin, Twitter } from 'lucide-react';
import BrandWordmark from './BrandWordmark';
import styles from '../prompt-entry.module.css';

const SOCIALS = [
  { label: 'Aakaar.io on X (Twitter)', Icon: Twitter },
  { label: 'Aakaar.io on GitHub', Icon: Github },
  { label: 'Aakaar.io on LinkedIn', Icon: Linkedin },
];

export default function ConsoleFooter() {
  const home = useHomeHref();
  const year = new Date().getFullYear();
  return (
    <footer className={styles.footer}>
      <div className={styles.footerBottom}>
        <Link href={home} className={styles.brand} aria-label="Aakaar.io home">
          <BrandWordmark />
        </Link>
        <p style={{ margin: 0 }}>© {year} Aakaar.io. All rights reserved.</p>
        <div className={styles.socials}>
          {SOCIALS.map(({ label, Icon }) => (
            // Social URLs aren't set yet (the shared footer uses "#" too).
            <a key={label} href="#" className={styles.social} aria-label={label}>
              <Icon size={18} aria-hidden="true" />
            </a>
          ))}
        </div>
      </div>
    </footer>
  );
}
