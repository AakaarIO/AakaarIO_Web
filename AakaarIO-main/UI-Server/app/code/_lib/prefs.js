// Editor and layout preferences, kept in localStorage so the IDE opens the
// way it was left: sizes of the panels, font size, minimap and so on.

import { useCallback, useState } from 'react';

const KEY = 'aakaar.ide.prefs.v1';

export const DEFAULT_PREFS = {
  uiScale: 0.8, // the whole IDE is drawn at this zoom (0.8 = 80%)
  fontSize: 13,
  tabSize: 2,
  minimap: true,
  breadcrumbs: true,
  lineHighlight: true,
  autoSave: true,
  formatOnSave: false,
  editorTheme: 'dark', // 'dark' | 'light'
  sidebarW: 264,
  bottomH: 236,
  rightW: 344,
  previewW: 440,
  previewOpen: true,
};

function read() {
  if (typeof window === 'undefined') return DEFAULT_PREFS;
  try {
    const raw = window.localStorage.getItem(KEY);
    return raw ? { ...DEFAULT_PREFS, ...JSON.parse(raw) } : DEFAULT_PREFS;
  } catch {
    return DEFAULT_PREFS;
  }
}

export function usePrefs() {
  const [prefs, setPrefs] = useState(read);
  const update = useCallback((patch) => {
    setPrefs((p) => {
      const next = { ...p, ...(typeof patch === 'function' ? patch(p) : patch) };
      try {
        window.localStorage.setItem(KEY, JSON.stringify(next));
      } catch {
        /* storage unavailable: the preference lasts for this visit */
      }
      return next;
    });
  }, []);
  return [prefs, update];
}
