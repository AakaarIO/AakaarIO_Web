'use client';

import { createContext, useContext } from 'react';

// Everything the editor chrome (top bar, rail panels, context toolbar,
// footer) can read or do, provided once by page.js. Canvas nodes don't use
// it, so re-providing it each render never re-renders the canvas.
export const EditorActionsContext = createContext(null);

export function useEditorActions() {
  const ctx = useContext(EditorActionsContext);
  if (!ctx) throw new Error('useEditorActions must be used inside the editor');
  return ctx;
}
