import AppCursor from '@/components/common/AppCursor';
import { Geist, Geist_Mono } from 'next/font/google';

// Same type as BuildIO / DeployerIO: Geist + Geist Mono via next/font.
const geist = Geist({ subsets: ['latin'], variable: '--font-geist', display: 'swap' });
const geistMono = Geist_Mono({ subsets: ['latin'], variable: '--font-geist-mono', display: 'swap' });

export const metadata = {
  title: 'MaintenanceIO — AakaarIO',
  description: 'Monitor your live applications: uptime, APIs, certificates, performance, frontend errors and store operations — with diagnosis, alerts and approved repairs.',
};

export default function MaintenanceLayout({ children }) {
  return <div className={`${geist.variable} ${geistMono.variable}`}><AppCursor />{children}</div>;
}
