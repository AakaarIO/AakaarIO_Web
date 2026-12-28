// A row of icons linking to AakaarIO's pages elsewhere (social.js). It carries
// its own styles and takes its colour from the text around it, so it works in
// the home page's footer and on the pricing page alike.

import { FaDiscord, FaGithub, FaInstagram, FaLinkedinIn, FaXTwitter, FaYoutube } from 'react-icons/fa6';
import { SOCIAL } from './social';
import s from './social.module.css';

const ICONS = {
  discord: FaDiscord,
  x: FaXTwitter,
  linkedin: FaLinkedinIn,
  instagram: FaInstagram,
  youtube: FaYoutube,
  github: FaGithub,
};

export default function Social({ className = '' }) {
  const shown = SOCIAL.filter(({ href }) => href);
  if (!shown.length) return null;
  return (
    <ul className={`${s.social} ${className}`} aria-label="AakaarIO elsewhere">
      {shown.map(({ id, name, href }) => {
        const Icon = ICONS[id];
        return (
          <li key={id}>
            <a href={href} target="_blank" rel="noopener noreferrer" aria-label={`AakaarIO on ${name}`} title={name}>
              <Icon size={18} aria-hidden="true" />
            </a>
          </li>
        );
      })}
    </ul>
  );
}
