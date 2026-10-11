import { Geist, Geist_Mono } from 'next/font/google';

// Same type as the builder (design-kit/08-THEME-DARK-DEVTOOL.md): Geist +
// Geist Mono, self-hosted by next/font, exposed as CSS variables.
const geist = Geist({ subsets: ['latin'], variable: '--font-geist', display: 'swap' });
const geistMono = Geist_Mono({ subsets: ['latin'], variable: '--font-geist-mono', display: 'swap' });

export const metadata = {
  title: 'Settings — Aakaar.io',
  description: 'Your assistants, appearance, motion and data on Aakaar.io.',
};

export default function SettingsLayout({ children }) {
  return <div className={`${geist.variable} ${geistMono.variable}`}>{children}</div>;
}
