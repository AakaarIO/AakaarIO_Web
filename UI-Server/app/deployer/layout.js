import { Geist, Geist_Mono } from 'next/font/google';

// Same type as Build.io (design-kit/08-THEME-DARK-DEVTOOL.md): Geist + Geist
// Mono, self-hosted by next/font, exposed as CSS variables.
const geist = Geist({ subsets: ['latin'], variable: '--font-geist', display: 'swap' });
const geistMono = Geist_Mono({ subsets: ['latin'], variable: '--font-geist-mono', display: 'swap' });

export const metadata = {
  title: 'Deployer.io — Aakaar.io',
  description: 'Publish your Aakaar.io project as a live website: preview, staging and production, with logs and one-click rollback.',
};

export default function DeployerLayout({ children }) {
  return <div className={`${geist.variable} ${geistMono.variable}`}>{children}</div>;
}
