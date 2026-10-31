import { queryRect } from '../_engine/hitTest';
import { blurTextEditor } from './useNodeGestures';

export const DRAW_TOOLS = new Set(['frame', 'rect', 'ellipse', 'text', 'connector']);

export function useCanvasPointer({
  contextMenu,
  setContextMenu,
  setMouseDownOnElement,
  setLastMousePos,
  setDragThresholdMet,
  isSpacePressed,
  activeTool,
  dragSelectEnabled,
  setIsDragging,
  setSelectedElementId,
  setSelectedElementIds,
  canvasRef,
  pan,
  zoom,
  setMarqueeStart,
  setMarqueeEnd,
  lastCursorSend,
  presence,
  lastMousePos,
  dragThresholdMet,
  isDragging,
  setPan,
  marqueeStart,
  marqueeEnd,
  elements,
  mouseDownOnElement,
  onDraw,
}) {
  const handleMouseDown = (e) => {
    blurTextEditor(e);
    // Context Menu Close
    if (contextMenu) setContextMenu(null);

    // If clicking a toolbar or properties panel, don't do anything here
    if (e.target.closest('.z-50')) return;

    const isElement = e.target.closest('.canvas-element');
    setMouseDownOnElement(!!isElement);
    
    // Prevent browser text selection when clicking on canvas
    if (!isElement && !e.target.closest('input, textarea')) {
      e.preventDefault();
    }
    
    setLastMousePos({ x: e.clientX, y: e.clientY });
    setDragThresholdMet(false);

    // In "move" tool:
    // - If dragSelectEnabled is true: Dragging on empty space = Marquee selection
    // - If dragSelectEnabled is false: Dragging on empty space = Panning
    // - Space + Drag or Middle-click = Panning
    // In "hand" tool:
    // - Dragging anywhere = Panning
    const shouldPan = isSpacePressed || e.button === 1 || activeTool === 'hand' || (activeTool === 'move' && !isElement && !dragSelectEnabled);
    
    if (shouldPan) {
      // Panning
      setIsDragging(true);
      if (!isElement) {
        setSelectedElementId(null);
        setSelectedElementIds([]);
      }
    } else if (!isElement) {
      // Marquee Selection Start (only if move tool and dragSelectEnabled, or explicitly not panning)
      const rect = canvasRef.current.getBoundingClientRect();
      const x = (e.clientX - rect.left - pan.x) / zoom;
      const y = (e.clientY - rect.top - pan.y) / zoom;
      setMarqueeStart({ x, y });
      setMarqueeEnd({ x, y });
      
      // Close side panels when clicking on empty space
      setSelectedElementId(null);
      setSelectedElementIds([]);
    }
  };

  const handleMouseMove = (e) => {
    // Broadcast cursor position in canvas world space, throttled — every
    // mousemove would be 60-120Hz, far more than presence needs.
    if (canvasRef.current && Date.now() - lastCursorSend.current > 40) {
      lastCursorSend.current = Date.now();
      const rect = canvasRef.current.getBoundingClientRect();
      presence.sendCursor((e.clientX - rect.left - pan.x) / zoom, (e.clientY - rect.top - pan.y) / zoom);
    }

    const dx = e.clientX - lastMousePos.x;
    const dy = e.clientY - lastMousePos.y;
    const distance = Math.sqrt(dx * dx + dy * dy);

    if (!dragThresholdMet && distance > 2) {
      setDragThresholdMet(true);
    }

    if (isDragging) {
      // Panning - Direct direction for natural dragging
      setPan(prev => ({ x: prev.x + dx, y: prev.y + dy }));
      setLastMousePos({ x: e.clientX, y: e.clientY });
    } else if (marqueeStart) {
      // Marquee Selection Update
      const rect = canvasRef.current.getBoundingClientRect();
      const x = (e.clientX - rect.left - pan.x) / zoom;
      const y = (e.clientY - rect.top - pan.y) / zoom;
      setMarqueeEnd({ x, y });
    }
  };

  const handleMouseUp = () => {
    // Drawing tools (Frame, Rectangle, Ellipse, Text): the box drawn — or
    // the clicked point, for a default-size element — creates an element.
    if (DRAW_TOOLS.has(activeTool) && marqueeStart) {
      const end = marqueeEnd || marqueeStart;
      const box = {
        x: Math.min(marqueeStart.x, end.x),
        y: Math.min(marqueeStart.y, end.y),
        width: Math.abs(end.x - marqueeStart.x),
        height: Math.abs(end.y - marqueeStart.y),
      };
      onDraw(activeTool, dragThresholdMet && box.width > 4 && box.height > 4 ? box : { x: marqueeStart.x, y: marqueeStart.y, width: 0, height: 0 }, { start: marqueeStart, end, dragged: dragThresholdMet });
      setIsDragging(false);
      setMouseDownOnElement(false);
      setDragThresholdMet(false);
      setMarqueeStart(null);
      setMarqueeEnd(null);
      return;
    }
    if (marqueeStart && marqueeEnd && dragThresholdMet) {
      // Finalize Marquee Selection
      const x1 = Math.min(marqueeStart.x, marqueeEnd.x);
      const y1 = Math.min(marqueeStart.y, marqueeEnd.y);
      const x2 = Math.max(marqueeStart.x, marqueeEnd.x);
      const y2 = Math.max(marqueeStart.y, marqueeEnd.y);

      // Any element touching the box (edges count), from the spatial index.
      const hits = queryRect(elements, { x: x1, y: y1, width: x2 - x1, height: y2 - y1 }).filter(el => !el.locked);
      // A marquee that touches any member of a group picks up the whole group.
      const groupIds = new Set(hits.filter(el => el.groupId).map(el => el.groupId));
      const inSelection = groupIds.size
        ? elements.filter(el => hits.includes(el) || (el.groupId && groupIds.has(el.groupId)))
        : hits;

      if (inSelection.length === 1) {
        setSelectedElementId(inSelection[0].id);
        setSelectedElementIds([inSelection[0].id]);
      } else if (inSelection.length > 1) {
        setSelectedElementIds(inSelection.map(el => el.id));
        setSelectedElementId(null);
      } else {
        setSelectedElementId(null);
        setSelectedElementIds([]);
      }
    } else if (!dragThresholdMet && !isDragging && !mouseDownOnElement) {
      // Clicked on empty space (not dragging/panning and not an element)
      setSelectedElementId(null);
      setSelectedElementIds([]);
    }

    setIsDragging(false);
    setMouseDownOnElement(false);
    setDragThresholdMet(false);
    setMarqueeStart(null);
    setMarqueeEnd(null);
  };

  return { handleMouseDown, handleMouseMove, handleMouseUp };
}
