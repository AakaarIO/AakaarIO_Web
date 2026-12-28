// The links, and under them the landscape (land/Land.jsx).

import Link from 'next/link';
import Land from './land/Land';
import s from './home.module.css';

// Only routes that exist. Social icons, legal and company links are added once
// their addresses and pages are confirmed (plan, open item 1).
const COLUMNS = [
  {
    title: 'Product',
    links: [
      { label: 'Start building', href: '/prompt-entry' },
      { label: 'Pricing', href: '/pricing' },
      { label: 'Templates', href: '/templates' },
      { label: 'Gallery', href: '/gallery' },
    ],
  },
  {
    title: 'Account',
    links: [
      { label: 'Sign in', href: '/login' },
      { label: 'Sign up', href: '/signup' },
    ],
  },
];

export default function Footer() {
  return (
    <footer className={s.footer}>
      <div className={s.footerTop}>
        <div className={`${s.container} ${s.footerLinks}`}>
          <div>
            <img
              className={s.footerLogo}
              src="/logo/aakaario-logo-on-light.png"
              alt="AakaarIO"
              width={1188}
              height={276}
              loading="lazy"
            />
            <p className={s.body}>Built in India, for builders everywhere.</p>
          </div>
          {COLUMNS.map(({ title, links }) => (
            <nav key={title} aria-label={title}>
              <p className={s.footerTitle}>{title}</p>
              <ul>
                {links.map(({ label, href }) => (
                  <li key={href}>
                    <Link href={href} className={s.footerLink}>
                      <span className={s.underline}>{label}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
          <p className={s.copyright}>© {new Date().getFullYear()} AakaarIO</p>
        </div>
      </div>

      <Land />
    </footer>
  );
}
