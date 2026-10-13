import { Geist, Geist_Mono } from 'next/font/google';

// Same type as Build.io / Templates / Maintenance.io: Geist + Geist Mono.
const geist = Geist({ subsets: ['latin'], variable: '--font-geist', display: 'swap' });
const geistMono = Geist_Mono({ subsets: ['latin'], variable: '--font-geist-mono', display: 'swap' });

export const metadata = {
  title: 'Gallery — Aakaar.io',
  description: 'Discover what you can build with AakaarIO: featured projects, UI inspiration, AI creations and community work — preview them and build your own.',
};

export default function GalleryLayout({ children }) {
  return <div className={`${geist.variable} ${geistMono.variable}`}>{children}</div>;
}
