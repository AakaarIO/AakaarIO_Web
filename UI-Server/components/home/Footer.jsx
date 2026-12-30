// The links, and under them the landscape (land/Land.jsx). Pages of plain
// text leave the landscape out (land={false}). The columns are in company.js,
// the social icons in social.js.

import Link from 'next/link';
import Land from './land/Land';
import Logo from './Logo';
import Social from './Social';
import { FOOTER_COLUMNS, OPERATOR } from './company';
import s from './home.module.css';

export default function Footer({ land = true }) {
  return (
    <footer className={s.footer} data-plain={land ? undefined : 'true'}>
      <div className={s.footerTop}>
        <div className={`${s.container} ${s.footerLinks}`}>
          <div>
            <Logo className={s.footerLogo} alt="AakaarIO" lazy />
            <p className={s.body}>Built in India, for builders everywhere.</p>
            <Social className={s.footerSocial} />
          </div>
          {FOOTER_COLUMNS.map(({ title, links }) => (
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
          <p className={s.copyright}>
            © {new Date().getFullYear()} {OPERATOR}. All rights reserved.
          </p>
        </div>
      </div>

      {land && <Land />}
    </footer>
  );
}
