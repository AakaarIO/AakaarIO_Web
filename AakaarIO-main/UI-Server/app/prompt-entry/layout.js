import { Geist, Geist_Mono } from 'next/font/google';

// Geist + Geist Mono per design-kit/08-THEME-DARK-DEVTOOL.md, self-hosted by
// next/font and exposed as CSS variables for prompt-entry.module.css.
const geist = Geist({ subsets: ['latin'], variable: '--font-geist', display: 'swap' });
const geistMono = Geist_Mono({ subsets: ['latin'], variable: '--font-geist-mono', display: 'swap' });

export const metadata = {
  title: 'New project — Aakaar.io',
  description: 'Describe what you want to build and Aakaar.io creates it for you.',
};

export default function PromptEntryLayout({ children }) {
  return <div className={`${geist.variable} ${geistMono.variable}`}>{children}</div>;
}
