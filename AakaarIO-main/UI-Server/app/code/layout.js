import { Geist, Geist_Mono } from 'next/font/google';

// Same fonts as /prompt-entry so Build.io → Canvas.io → Code reads as one
// product.
const geist = Geist({ subsets: ['latin'], variable: '--font-geist', display: 'swap' });
const geistMono = Geist_Mono({ subsets: ['latin'], variable: '--font-geist-mono', display: 'swap' });

export const metadata = {
  title: 'Code — Aakaar.io',
  description: 'The agents turn your Blueprint.io plan and Canvas.io design into a working app.',
};

export default function CodeLayout({ children }) {
  return <div className={`${geist.variable} ${geistMono.variable}`}>{children}</div>;
}
