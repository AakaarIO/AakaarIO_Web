import { useEffect } from 'react';

// Figma's drawing-tool keys.
const DRAW_KEYS = { f: 'frame', r: 'rect', o: 'ellipse', t: 'text', x: 'connector' };

export function useEditorShortcuts({
  setIsSpacePressed,
  selectedElementId,
  deleteElement,
  selectedElementIds,
  deleteElements,
  elements,
  setElements,
  setSelectedElementId,
  setSelectedElementIds,
  updateElement,
  undo,
  redo,
  setActiveTool,
  setDragSelectEnabled,
  groupElements,
  ungroupElements,
  snapToGrid,
  duplicateSelection,
  openShortcuts,
  addAutoLayout,
  toggleHidden,
  createComponent,
}) {
  // --- 5. Keyboard Shortcuts & Browser Lock ---
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.code === 'Space') setIsSpacePressed(true);
      // Don't trigger shortcuts if typing in an input or textarea
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT' || e.target.isContentEditable) return;

      const step = e.shiftKey ? 10 : 1;

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedElementId) {
          deleteElement(selectedElementId);
        } else if (selectedElementIds.length > 0) {
          deleteElements(selectedElementIds);
        }
      } else if (e.key === 'd' && (e.ctrlKey || e.metaKey)) {
        // Duplicate the selection, including everything inside it.
        e.preventDefault();
        duplicateSelection();
      } else if (e.key === 'Escape') {
        setSelectedElementId(null);
        setSelectedElementIds([]);
        setActiveTool('move');
      } else if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
        e.preventDefault();
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;

        if (selectedElementId) {
          updateElement(selectedElementId, { 
            x: elements.find(el => el.id === selectedElementId).x + dx,
            y: elements.find(el => el.id === selectedElementId).y + dy
          });
        } else if (selectedElementIds.length > 0) {
          setElements(prev => prev.map(el => 
            selectedElementIds.includes(el.id) 
              ? { ...el, x: el.x + dx, y: el.y + dy } 
              : el
          ));
        }
      } else if ((e.key === 'z' || e.key === 'Z') && (e.ctrlKey || e.metaKey) && e.shiftKey) {
        e.preventDefault();
        redo();
      } else if (e.key === 'y' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        redo();
      } else if (e.key === 'z' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        undo();
      } else if ((e.ctrlKey || e.metaKey) && e.altKey && (e.key === 'k' || e.key === 'K' || e.code === 'KeyK')) {
        // Figma: Ctrl+Alt+K creates a component
        e.preventDefault();
        createComponent();
      } else if (e.shiftKey && !e.ctrlKey && !e.metaKey && (e.key === 'A' || e.key === 'a')) {
        // Figma: Shift+A adds auto layout
        e.preventDefault();
        addAutoLayout();
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'H' || e.key === 'h')) {
        e.preventDefault();
        toggleHidden();
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey && DRAW_KEYS[e.key]) {
        setActiveTool(DRAW_KEYS[e.key]);
      } else if (e.key === '?') {
        openShortcuts();
      } else if (e.key === 'v') {
        setActiveTool('move');
      } else if (e.key === 'h') {
        setActiveTool('hand');
      } else if (e.key === 's') {
        setDragSelectEnabled(prev => !prev);
      } else if (e.key.toLowerCase() === 'g' && (e.ctrlKey || e.metaKey) && e.shiftKey) {
        e.preventDefault();
        if (selectedElementIds.length >= 2) {
          groupElements(selectedElementIds);
        } else {
          const ids = selectedElementId ? [selectedElementId] : selectedElementIds;
          ungroupElements(ids);
        }
      } else if (e.key === 'g' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        if (selectedElementId) {
          snapToGrid(selectedElementId);
        } else if (selectedElementIds.length > 0) {
          selectedElementIds.forEach(id => snapToGrid(id));
        }
      }
    };

    const handleKeyUp = (e) => {
      if (e.code === 'Space') setIsSpacePressed(false);
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [selectedElementId, selectedElementIds, elements]);

  return {  };
}
