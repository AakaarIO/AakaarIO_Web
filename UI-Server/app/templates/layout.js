import AppCursor from '@/components/common/AppCursor';
import { Geist, Geist_Mono } from 'next/font/google';

// Same type as BuildIO / DeployerIO / MaintenanceIO: Geist + Geist Mono.
const geist = Geist({ subsets: ['latin'], variable: '--font-geist', display: 'swap' });
const geistMono = Geist_Mono({ subsets: ['latin'], variable: '--font-geist-mono', display: 'swap' });

export const metadata = {
  title: 'Templates — AakaarIO',
  description: 'Production-ready app templates — SaaS, e-commerce, CRM, AI, portfolios and more. Customise in plain words, generate and deploy with AakaarIO.',
};

export default function TemplatesLayout({ children }) {
  return <div className={`${geist.variable} ${geistMono.variable}`}><AppCursor />{children}</div>;
}
