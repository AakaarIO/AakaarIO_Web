'use client';

import { motion } from 'framer-motion';

import { CanvasNodes } from './canvas/CanvasNodes';
import FileExplorer from '@/components/common/FileExplorer';

export function FullstackWorkspace({
  canvasRef,
  activeTool,
  isDragging,
  handleMouseDown,
  handleMouseMove,
  handleMouseUp,
  handleContextMenu,
  pan,
  zoom,
  elements,
  showOnlyDisplay,
  selectedElementIds,
  peerSelections,
  onNodePointerDown,
  onResizeStart,
  onEditDone,
  backendFiles,
}) {
  return (
    <div className="flex-1 flex flex-col overflow-hidden">
    <div className="overflow-hidden" style={{height: '50%'}}>
      <div
        ref={canvasRef}
        className={`relative w-full h-full bg-[radial-gradient(#333333_1px,transparent_1px)] [background-size:24px_24px] overflow-hidden ${
          activeTool === 'move' ? 'cursor-default' :
          activeTool === 'hand' ? (isDragging ? 'cursor-grabbing' : 'cursor-grab') :
          'cursor-default'
        }`}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onContextMenu={handleContextMenu}
      >
        <motion.div animate={{ x: pan.x, y: pan.y, scale: zoom }} transition={{ type: 'just' }} className="relative w-0 h-0">
          <CanvasNodes
            elements={elements}
            showOnlyDisplay={showOnlyDisplay}
            selectedElementIds={selectedElementIds}
            zoom={zoom}
            activeTool={activeTool}
            peerSelections={peerSelections}
            onNodePointerDown={onNodePointerDown}
            onResizeStart={onResizeStart}
            onEditDone={onEditDone}
          />
        </motion.div>
      </div>
    </div>
    <div className="border-t border-gray-700 overflow-hidden" style={{height: '50%'}} ref={(el) => {
      if (el) {
        const handleMessage = (e) => {
          if (e.data?.type === 'DOWNLOAD_ZIP') {
            const link = document.createElement('a');
            link.href = 'data:application/zip;base64,' + e.data.data;
            link.download = e.data.filename;
            link.click();
          }
        };
        window.addEventListener('message', handleMessage);
        return () => window.removeEventListener('message', handleMessage);
      }
    }}>
      <FileExplorer files={backendFiles} />
    </div>
  </div>
  );
}
