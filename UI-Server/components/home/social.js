// AakaarIO's pages elsewhere and its mail address, shown as icons in the home
// page's footer and at the foot of the pricing page (Social.jsx).
//
// An entry without an address (href: null) is left out. Discord is the
// exception (soon: true): its icon shows, but is not a link until the invite is
// put in `href`. Never use '#'.
// LinkedIn, X and Instagram are the addresses the earlier home page linked to.

// The address on the GitHub organisation's profile and in SECURITY.md.
export const CONTACT_EMAIL = 'aakaario_official@aakaario.com';

export const SOCIAL = [
  { id: 'discord', name: 'Discord', href: null, soon: true },
  { id: 'x', name: 'X', href: 'https://x.com/aakaario' },
  { id: 'linkedin', name: 'LinkedIn', href: 'https://www.linkedin.com/company/aakaario' },
  { id: 'instagram', name: 'Instagram', href: 'https://www.instagram.com/aakaar.io/' },
  { id: 'youtube', name: 'YouTube', href: null },
  { id: 'github', name: 'GitHub', href: 'https://github.com/AakaarIO' },
  { id: 'mail', name: 'Email', href: `mailto:${CONTACT_EMAIL}` },
];
