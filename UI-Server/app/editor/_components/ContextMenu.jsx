'use client';

import { motion, AnimatePresence } from 'framer-motion';
import {
  Copy,
  Unlock,
  Lock,
  Layers,
  Group,
  Ungroup,
  Trash2,
} from 'lucide-react';

export function ContextMenu({
  contextMenu,
  elements,
  setElements,
  setSelectedElementId,
  setContextMenu,
  selectedElementIds,
  groupElements,
  ungroupElements,
  deleteElement,
}) {
  return (
    <>
      {/* Right-click Context Menu */}
      <AnimatePresence>
        {contextMenu && (
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95 }}
            className="fixed z-[2000] w-48 py-1 bg-gray-900 border border-gray-800 rounded-lg shadow-2xl"
            style={{ left: contextMenu.x, top: contextMenu.y }}
          >
            <button 
              onClick={() => {
                const el = elements.find(item => item.id === contextMenu.elementId);
                if (el) {
                  const newId = `${el.type}-${Date.now()}`;
                  setElements(prev => [...prev, { ...el, id: newId, x: el.x + 24, y: el.y + 24 }]);
                  setSelectedElementId(newId);
                }
                setContextMenu(null);
              }}
              className="flex items-center w-full gap-3 px-3 py-2 text-xs text-gray-300 transition-colors hover:bg-[var(--c-main)] hover:text-white"
            >
              <Copy size={14} />
              Duplicate
              <span className="ml-auto text-[10px] opacity-50">Ctrl+D</span>
            </button>
            <button 
              onClick={() => {
                const el = elements.find(item => item.id === contextMenu.elementId);
                if (el) {
                  setElements(prev => prev.map(item => item.id === el.id ? { ...item, locked: !item.locked } : item));
                }
                setContextMenu(null);
              }}
              className="flex items-center w-full gap-3 px-3 py-2 text-xs text-gray-300 transition-colors hover:bg-[var(--c-main)] hover:text-white"
            >
              {elements.find(i => i.id === contextMenu.elementId)?.locked ? <Unlock size={14} /> : <Lock size={14} />}
              {elements.find(i => i.id === contextMenu.elementId)?.locked ? 'Unlock' : 'Lock'}
            </button>
            <div className="my-1 border-t border-gray-800" />
            <button 
              onClick={() => {
                setElements(prev => {
                  const el = prev.find(item => item.id === contextMenu.elementId);
                  const others = prev.filter(item => item.id !== contextMenu.elementId);
                  return [...others, el];
                });
                setContextMenu(null);
              }}
              className="flex items-center w-full gap-3 px-3 py-2 text-xs text-gray-300 transition-colors hover:bg-[var(--c-main)] hover:text-white"
            >
              <Layers size={14} />
              Bring to Front
            </button>
            <button 
              onClick={() => {
                setElements(prev => {
                  const el = prev.find(item => item.id === contextMenu.elementId);
                  const others = prev.filter(item => item.id !== contextMenu.elementId);
                  return [el, ...others];
                });
                setContextMenu(null);
              }}
              className="flex items-center w-full gap-3 px-3 py-2 text-xs text-gray-300 transition-colors hover:bg-[var(--c-main)] hover:text-white"
            >
              <Layers size={14} className="rotate-180" />
              Send to Back
            </button>
            {selectedElementIds.length > 1 && selectedElementIds.includes(contextMenu.elementId) && (
              <>
                <div className="my-1 border-t border-gray-800" />
                <button
                  onClick={() => { groupElements(selectedElementIds); setContextMenu(null); }}
                  className="flex items-center w-full gap-3 px-3 py-2 text-xs text-gray-300 transition-colors hover:bg-[var(--c-main)] hover:text-white"
                >
                  <Group size={14} />
                  Group
                  <span className="ml-auto text-[10px] opacity-50">⌘⇧G</span>
                </button>
              </>
            )}
            {elements.find(i => i.id === contextMenu.elementId)?.groupId && (
              <button
                onClick={() => { ungroupElements([contextMenu.elementId]); setContextMenu(null); }}
                className="flex items-center w-full gap-3 px-3 py-2 text-xs text-gray-300 transition-colors hover:bg-[var(--c-main)] hover:text-white"
              >
                <Ungroup size={14} />
                Ungroup
                <span className="ml-auto text-[10px] opacity-50">⌘⇧G</span>
              </button>
            )}
            <div className="my-1 border-t border-gray-800" />
            <button
              onClick={() => {
                deleteElement(contextMenu.elementId);
                setContextMenu(null);
              }}
              className="flex items-center w-full gap-3 px-3 py-2 text-xs text-red-400 transition-colors hover:bg-red-500 hover:text-white"
            >
              <Trash2 size={14} />
              Delete
              <span className="ml-auto text-[10px] opacity-50">Del</span>
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
