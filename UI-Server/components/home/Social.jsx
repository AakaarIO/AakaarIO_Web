// A row of icons linking to AakaarIO's pages elsewhere (social.js). It carries
// its own styles, so it works in the home page's footer and on the pricing page
// alike. Under the pointer an icon takes its brand's own colour.

import { FaDiscord, FaEnvelope, FaGithub, FaInstagram, FaLinkedinIn, FaXTwitter, FaYoutube } from 'react-icons/fa6';
import { CONTACT_EMAIL } from './company';
import { SOCIAL } from './social';
import s from './social.module.css';

const ICONS = {
  discord: FaDiscord,
  x: FaXTwitter,
  linkedin: FaLinkedinIn,
  instagram: FaInstagram,
  youtube: FaYoutube,
  github: FaGithub,
  mail: FaEnvelope,
};

export default function Social({ className = '' }) {
  return (
    <ul className={`${s.social} ${className}`} aria-label="AakaarIO elsewhere">
      {SOCIAL.filter(({ href, soon }) => href || soon).map(({ id, name, href }) => {
        const Icon = ICONS[id];
        const icon = <Icon size={18} aria-hidden="true" />;
        if (!href) {
          return (
            <li key={id}>
              <span className={s.icon} data-brand={id} role="img" aria-label={`${name}, opening soon`} title={`${name}, opening soon`}>{icon}</span>
            </li>
          );
        }
        const mail = id === 'mail';
        return (
          <li key={id}>
            <a
              className={s.icon}
              data-brand={id}
              href={href}
              {...(mail ? {} : { target: '_blank', rel: 'noopener noreferrer' })}
              aria-label={mail ? `Write to ${CONTACT_EMAIL}` : `AakaarIO on ${name}`}
              title={mail ? CONTACT_EMAIL : name}
            >
              {icon}
            </a>
          </li>
        );
      })}
    </ul>
  );
}
