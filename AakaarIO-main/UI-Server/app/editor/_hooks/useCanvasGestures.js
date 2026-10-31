import { useRef, useEffect } from 'react';

export function useCanvasGestures({ zoom, canvasRef, setZoom, setPan, activeTool }) {
  // Handle Wheel and Touch manually to prevent default zoom and support gestures
  const zoomRef = useRef(zoom);

  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let initialTouchDistance = null;
    let lastTouchPos = { x: 0, y: 0 };
    let isTouchPanning = false;
    let isTouchZooming = false;
    let initialZoom = 1;

    const onWheel = (e) => {
      // Always prevent default to handle all trackpad/mouse wheel events
      e.preventDefault();
      e.stopPropagation();

      if (e.ctrlKey) {
        // --- PREMIUM ZOOMING (Zoom to Mouse Cursor) ---
        const zoomSpeed = 0.002; 
        const rect = canvas.getBoundingClientRect();
        const mouseX = e.clientX - rect.left;
        const mouseY = e.clientY - rect.top;

        setZoom(oldZoom => {
          const newZoom = Math.min(Math.max(oldZoom * Math.exp(-e.deltaY * zoomSpeed), 0.1), 5);
          
          if (Math.abs(newZoom - oldZoom) > 0.0001) {
            const zoomRatio = newZoom / oldZoom;
            setPan(prevPan => ({
              x: mouseX - (mouseX - prevPan.x) * zoomRatio,
              y: mouseY - (mouseY - prevPan.y) * zoomRatio
            }));
            return newZoom;
          }
          return oldZoom;
        });
      } else {
        // --- PREMIUM PANNING ---
        // Increase sensitivity for trackpad
        const panSpeed = 1.0; 
        setPan(prev => ({
          x: prev.x - e.deltaX * panSpeed,
          y: prev.y - e.deltaY * panSpeed
        }));
      }
    };

    const onTouchStart = (e) => {
      // Don't pan if touching a canvas element or toolbar
      if (e.target.closest('.cursor-move') || e.target.closest('.z-50')) {
        isTouchPanning = false;
        isTouchZooming = false;
        return;
      }

      if (e.touches.length === 2) {
        // Pinch start
        isTouchZooming = true;
        isTouchPanning = false;
        initialTouchDistance = Math.hypot(
          e.touches[0].pageX - e.touches[1].pageX,
          e.touches[0].pageY - e.touches[1].pageY
        );
        initialZoom = zoomRef.current;
      } else if (e.touches.length === 1) {
        // Pan start
        isTouchPanning = true;
        isTouchZooming = false;
        lastTouchPos = { x: e.touches[0].pageX, y: e.touches[0].pageY };
        
        // Prevent mouse emulation to avoid conflicts with handleMouseMove
        if (e.cancelable) e.preventDefault();
      }
    };

    const onTouchMove = (e) => {
      if (!isTouchPanning && !isTouchZooming) return;

      // Prevent browser default behaviors like pull-to-refresh
      if (e.cancelable) e.preventDefault();

      if (e.touches.length === 2 && isTouchZooming && initialTouchDistance !== null) {
        // --- PREMIUM PINCH-TO-ZOOM ---
        const currentDistance = Math.hypot(
          e.touches[0].pageX - e.touches[1].pageX,
          e.touches[0].pageY - e.touches[1].pageY
        );
        
        const centerX = (e.touches[0].pageX + e.touches[1].pageX) / 2;
        const centerY = (e.touches[0].pageY + e.touches[1].pageY) / 2;
        
        const rect = canvas.getBoundingClientRect();
        const canvasCenterX = centerX - rect.left;
        const canvasCenterY = centerY - rect.top;

        const scale = currentDistance / initialTouchDistance;
        
        setZoom(oldZoom => {
          const newZoom = Math.min(Math.max(initialZoom * scale, 0.1), 5);
          if (Math.abs(newZoom - oldZoom) > 0.0001) {
            const zoomRatio = newZoom / oldZoom;
            setPan(prevPan => ({
              x: canvasCenterX - (canvasCenterX - prevPan.x) * zoomRatio,
              y: canvasCenterY - (canvasCenterY - prevPan.y) * zoomRatio
            }));
            return newZoom;
          }
          return oldZoom;
        });
      } else if (e.touches.length === 1 && isTouchPanning) {
        // Pan move
        const deltaX = e.touches[0].pageX - lastTouchPos.x;
        const deltaY = e.touches[0].pageY - lastTouchPos.y;
        setPan(prev => ({
          x: prev.x + deltaX,
          y: prev.y + deltaY
        }));

        lastTouchPos = { x: e.touches[0].pageX, y: e.touches[0].pageY };
      }
    };

    const onTouchEnd = () => {
      isTouchPanning = false;
      isTouchZooming = false;
      initialTouchDistance = null;
    };

    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('touchstart', onTouchStart, { passive: false });
    canvas.addEventListener('touchmove', onTouchMove, { passive: false });
    canvas.addEventListener('touchend', onTouchEnd, { passive: false });

    return () => {
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('touchstart', onTouchStart);
      canvas.removeEventListener('touchmove', onTouchMove);
      canvas.removeEventListener('touchend', onTouchEnd);
    };
  }, [canvasRef.current, activeTool]); // Re-attach if canvas or tool changes

  return {  };
}
