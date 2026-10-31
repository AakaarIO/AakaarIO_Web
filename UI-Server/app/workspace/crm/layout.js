import { Geist } from 'next/font/google';

const geist = Geist({ subsets: ['latin'], variable: '--font-geist', display: 'swap' });

// ORION's own tab title; the tab icon is icon.png / apple-icon.png beside this file.
export const metadata = {
  title: 'ORION — Ask more from CRM',
  description: 'ORION, the CRM for the apps you build with AakaarIO. Sign in with your AakaarIO account.',
};

export default function OrionLayout({ children }) {
  return <div className={geist.variable}>{children}</div>;
}
