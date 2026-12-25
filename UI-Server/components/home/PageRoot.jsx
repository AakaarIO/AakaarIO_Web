'use client';

// The element that carries the page's tokens (home.module.css). data-motion
// switches motion off for the app's own "Reduce motion" setting; the system
// setting is handled in the stylesheet.

import { useUserSettings } from '@/lib/userSettings';
import s from './home.module.css';

export default function PageRoot({ children }) {
  const { reduceMotion } = useUserSettings();
  return (
    <div id="top" className={s.page} data-motion={reduceMotion ? 'off' : undefined}>
      {children}
    </div>
  );
}
