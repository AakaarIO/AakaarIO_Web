// The links, and under them a landscape: the name sinking behind two hills. No
// WebGL here: the sky is CSS, the clouds and hills are flat SVG, and the two on
// the hill are a still (story/capture.js).

import Link from 'next/link';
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

// Half-discs, like the ones in the scene.
const CLOUDS = [
  'M0 60a34 34 0 0 1 68 0a22 22 0 0 1 44 0Z',
  'M0 60a24 24 0 0 1 48 0a40 40 0 0 1 80 0a18 18 0 0 1 36 0Z',
  'M0 60a20 20 0 0 1 40 0a30 30 0 0 1 60 0Z',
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

      <div className={s.land} aria-hidden="true">
        {CLOUDS.map((d) => (
          <svg key={d} className={s.cloud} viewBox="0 0 164 60" preserveAspectRatio="xMinYMax meet">
            <path d={d} />
          </svg>
        ))}
        <p className={s.wordmark}>AakaarIO</p>
        <svg className={s.hillFar} viewBox="0 0 1440 207" preserveAspectRatio="none">
          <path d="M0 80C170 10 330 0 520 40s330 62 520 24 290-64 400-44v2000H0Z" />
        </svg>
        <svg className={s.hillNear} viewBox="0 0 1440 184" preserveAspectRatio="none">
          <path d="M0 176c200 40 420 30 640-20S1010 52 1180 60s200 36 260 56v2000H0Z" />
        </svg>
        <img className={s.friends} src="/home/footer.webp" alt="" width={640} height={480} loading="lazy" decoding="async" />
      </div>
    </footer>
  );
}
