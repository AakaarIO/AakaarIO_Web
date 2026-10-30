import { Geist } from 'next/font/google';

const geist = Geist({ subsets: ['latin'], variable: '--font-geist', display: 'swap' });

export const metadata = {
  title: 'Sign in — Aakaar.io',
  description: 'Sign in to continue building with AakaarIO.',
};

export default function LoginLayout({ children }) {
  return <div className={geist.variable}>{children}</div>;
}
