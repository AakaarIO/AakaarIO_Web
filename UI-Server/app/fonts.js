// The site's shared typefaces, served from our own domain. next/font fetches
// them when the site is built, so a page never waits for Google's server.
//
// The styles name them directly ('Sora', 'Inter', …), so importing this file
// once, in app/layout.js, is all it takes. The weights are the ones the styles
// were drawn with: a weight that is not listed shows as the nearest one that is.
// Geist, the app pages' own typeface, is set up in those pages' layouts.
//
// preload: only what the first screen of nearly every page uses. The others are
// fetched when a page has text in them.

import { Inter, JetBrains_Mono, Plus_Jakarta_Sans, Sora, Syne } from 'next/font/google';

export const sora = Sora({ subsets: ['latin'], weight: ['300', '400', '500', '600', '700'], display: 'swap', adjustFontFallback: false });
export const inter = Inter({ subsets: ['latin'], weight: ['300', '400', '500', '600'], display: 'swap', adjustFontFallback: false });
export const syne = Syne({ subsets: ['latin'], weight: ['400', '500', '600', '700', '800'], display: 'swap', adjustFontFallback: false, preload: false });
export const jakarta = Plus_Jakarta_Sans({ subsets: ['latin'], weight: ['400', '500', '600', '700', '800'], display: 'swap', adjustFontFallback: false, preload: false });
export const jetbrains = JetBrains_Mono({ subsets: ['latin'], weight: ['400', '500', '600'], display: 'swap', adjustFontFallback: false, preload: false });
