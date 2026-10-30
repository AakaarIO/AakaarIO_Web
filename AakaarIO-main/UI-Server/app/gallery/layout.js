import { Geist, Geist_Mono } from 'next/font/google';

// Same type as Build.io / Templates / Maintenance.io: Geist + Geist Mono.
const geist = Geist({ subsets: ['latin'], variable: '--font-geist', display: 'swap' });
const geistMono = Geist_Mono({ subsets: ['latin'], variable: '--font-geist-mono', display: 'swap' });

export const metadata = {
  title: 'Gallery — Aakaar.io',
  description: 'UI components, iOS-inspired screens, experimental designs and visual assets — preview them live, copy the code, add them to your project or open them in Canvas.',
};

export default function GalleryLayout({ children }) {
  return <div className={`${geist.variable} ${geistMono.variable}`}>{children}</div>;
}
