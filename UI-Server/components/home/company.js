// Facts about the company that several pages state. Change them here.

// The address the public may write to. It is the one on the GitHub
// organisation's profile and in SECURITY.md.
export const CONTACT_EMAIL = 'aakaario_official@aakaario.com';

// The name the legal pages use for whoever runs the service. Replace it with
// the registered name of the company once that is confirmed.
export const OPERATOR = 'AakaarIO';

// The day the legal pages were last changed, as they show it.
export const LEGAL_UPDATED = '29 December 2026';

// The footer's columns: only pages that exist.
export const FOOTER_COLUMNS = [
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
    title: 'Company',
    links: [
      { label: 'About', href: '/about' },
      { label: 'Contact', href: '/contact' },
    ],
  },
  {
    title: 'Legal',
    links: [
      { label: 'Terms of Service', href: '/terms' },
      { label: 'Privacy Policy', href: '/privacy' },
      { label: 'Refunds and cancellation', href: '/refunds' },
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
