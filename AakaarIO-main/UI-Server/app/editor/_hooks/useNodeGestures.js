import { useCallback, useLayoutEffect, useRef } from 'react';
import { movingIds, startMove, startResize } from '../_engine/interaction';

// Pointer-down anywhere outside the text being edited ends the edit. The
// canvas's own mousedown calls preventDefault (no text selection while
// dragging), which would otherwise keep the editor focused.
export function blurTextEditor(e) {
  const active = typeof document !== 'undefined' ? document.activeElement : null;
  if (active?.isContentEditable && !active.contains(e.target)) active.blur();
}

// Pointer-down on an element (select, then drag) and on a resize handle.
// The callbacks are stable — they read the latest editor state from a ref —
// so the memoised NodeViews don't re-render whenever selection or tool
// state changes elsewhere.
export function useNodeGestures({
  store,
  elements,
  zoom,
  activeTool,
  isSpacePressed,
  selectedElementIds,
  selectWithGroup,
  setSelectedElementId,
  setSelectedElementIds,
  updateElement,
}) {
  const latest = useRef(null);
  useLayoutEffect(() => {
    latest.current = { elements, zoom, activeTool, isSpacePressed, selectedElementIds, selectWithGroup, setSelectedElementId, setSelectedElementIds, updateElement };
  });

  const onNodePointerDown = useCallback(
    (e, id) => {
      const s = latest.current;
      if (s.activeTool !== 'move') return;
      e.stopPropagation();
      if (store.getState().ui.editingId === id) return; // clicks inside the text being edited
      blurTextEditor(e);
      const el = s.elements.find((item) => item.id === id);
      if (!el) return;

      // Shift-click adds/removes the element (and its group) from the selection.
      if (e.shiftKey) {
        const mates = el.groupId ? s.elements.filter((item) => item.groupId === el.groupId).map((item) => item.id) : [id];
        const current = s.selectedElementIds;
        const next = current.includes(id) ? current.filter((i) => !mates.includes(i)) : [...current, ...mates.filter((i) => !current.includes(i))];
        s.setSelectedElementIds(next);
        s.setSelectedElementId(next.length === 1 ? next[0] : null);
        return;
      }

      // Pressing on part of a multi-selection keeps it, so the whole
      // selection drags; otherwise select this element (and its group).
      const keepSelection = s.selectedElementIds.length > 1 && s.selectedElementIds.includes(id);
      if (!keepSelection) s.selectWithGroup(id);

      if (e.button !== 0 || s.isSpacePressed || el.locked) return;
      const ids = movingIds(s.elements, id, keepSelection ? s.selectedElementIds : []);
      startMove(e, { store, zoom: s.zoom, ids });
    },
    [store],
  );

  // End of an in-place text edit (blur, Esc, or Enter on one-line elements).
  const onEditDone = useCallback(
    (id, text) => {
      const el = latest.current.elements.find((item) => item.id === id);
      if (el && text !== el.content) latest.current.updateElement(id, { content: text });
      store.getState().setUI({ editingId: null });
    },
    [store],
  );

  const onResizeStart = useCallback(
    (e, id, dir) => startResize(e, { store, zoom: latest.current.zoom, id, dir }),
    [store],
  );

  return { onNodePointerDown, onResizeStart, onEditDone };
}
