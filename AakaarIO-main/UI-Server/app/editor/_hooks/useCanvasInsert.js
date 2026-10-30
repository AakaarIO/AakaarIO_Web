'use client';

// "Open in canvas" from the Gallery: the gallery stashes { key, name } under
// the 'canvasInsert' nav state and opens /editor. Once the project's canvas
// has loaded, the section template with that key is inserted at the centre of
// the view — added to the current page, nothing on it is replaced.

import { useEffect } from 'react';
import { takeNavState } from '@/lib/navState';
import { TEMPLATE_CATEGORIES } from '../_lib/templates';

const BY_KEY = new Map(TEMPLATE_CATEGORIES.flatMap((c) => c.items.map((t) => [t.key, t])));

export function useCanvasInsert({ projectChecked, actionsRef, setMessages }) {
  useEffect(() => {
    if (!projectChecked) return undefined;
    // after the saved pages / plan have been put on the canvas
    const id = setTimeout(() => {
      const ask = takeNavState('canvasInsert');
      if (!ask?.key) return;
      const tpl = BY_KEY.get(ask.key);
      const note = tpl ? `Added “${tpl.name}” from the Gallery to this page.` : `The Gallery section “${ask.name || ask.key}” isn’t available in this editor version.`;
      if (tpl) actionsRef.current?.insertAtCenter?.(tpl);
      setMessages?.((m) => [...m, { role: 'ai', content: note }]);
    }, 400);
    return () => clearTimeout(id);
  }, [projectChecked, actionsRef, setMessages]);
}
