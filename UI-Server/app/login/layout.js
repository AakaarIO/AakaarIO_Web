import { Cinzel, Geist } from 'next/font/google';

const geist = Geist({ subsets: ['latin'], variable: '--font-geist', display: 'swap' });
// the sign-in page's carved capitals (labels, the Login button)
const carved = Cinzel({ subsets: ['latin'], weight: ['500', '600', '700'], variable: '--font-carved', display: 'swap' });

export const metadata = {
  title: 'Sign in — AakaarIO',
  description: 'Sign in to continue building with AakaarIO.',
};

export default function LoginLayout({ children }) {
  return <div className={`${geist.variable} ${carved.variable}`}>{children}</div>;
}
