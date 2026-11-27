import AppCursor from '@/components/common/AppCursor';
import { Geist, Geist_Mono } from 'next/font/google';

// Same fonts as /prompt-entry so BuildIO → CanvasIO → Code reads as one
// product.
const geist = Geist({ subsets: ['latin'], variable: '--font-geist', display: 'swap' });
const geistMono = Geist_Mono({ subsets: ['latin'], variable: '--font-geist-mono', display: 'swap' });

export const metadata = {
  title: 'Code — AakaarIO',
  description: 'The agents turn your BlueprintIO plan and CanvasIO design into a working app.',
};

export default function CodeLayout({ children }) {
  return <div className={`${geist.variable} ${geistMono.variable}`}><AppCursor />{children}</div>;
}
