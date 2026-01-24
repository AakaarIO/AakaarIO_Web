/**
 * Editor.jsx
 * ----------------------------------------
 * Excalidraw-style Editor with Chat & Infinite Canvas.
 * - Left: Chat Interface
 * - Right: Pannable/Zoomable Canvas
 */

import React, { useState, useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { 
  Send, 
  Bot, 
  User, 
  Image as ImageIcon, 
  Code, 
  ZoomIn, 
  ZoomOut, 
  Check,
  ArrowLeft,
  Move,
  MousePointer2,
  Type,
  Palette,
  Layers,
  Trash2,
  ChevronRight,
  ChevronLeft,
  Plus,
  Square,
  Minus,
  Maximize2,
  AlignCenter,
  AlignLeft,
  AlignRight,
  AlignStartVertical,
  AlignCenterVertical,
  AlignEndVertical,
  Sun,
  Moon,
  Sparkles,
  ArrowUp,
  ArrowDown,
  Grid,
  Lock,
  Unlock,
  Eye,
  EyeOff,
  Copy,
  Layout,
  Box,
  ExternalLink,
  Search,
  RotateCcw,
  X,
  Hand
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

// --- Chat Message Component ---
const ChatMessage = ({ role, content }) => (
  <motion.div 
    initial={{ opacity: 0, y: 10 }}
    animate={{ opacity: 1, y: 0 }}
    className={`flex gap-3 mb-6 ${role === 'user' ? 'flex-row-reverse' : ''}`}
  >
    <div className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
      role === 'ai' ? 'bg-indigo-600' : 'bg-gray-600'
    }`}>
      {role === 'ai' ? <Bot size={16} className="text-white" /> : <User size={16} className="text-white" />}
    </div>
    <div className={`p-3 rounded-2xl max-w-[85%] text-sm leading-relaxed shadow-md ${
      role === 'ai' 
        ? 'bg-gray-800 text-gray-200 rounded-tl-none border border-gray-700' 
        : 'bg-indigo-600 text-white rounded-tr-none'
    }`}>
      {content}
    </div>
  </motion.div>
);

// --- Canvas Element Component ---
const CanvasElement = ({ element, isSelected, onSelect, onUpdate, zoom, index, activeTool, allElements = [] }) => {
  const { id, type, x, y, width, height, content, style, locked, customGradient } = element;
  const [resizeType, setResizeType] = useState(null); // 'nw', 'ne', 'sw', 'se', 'n', 's', 'e', 'w'

  const handleDrag = (e, info) => {
    if (locked || resizeType) return;
    const dx = info.delta.x / zoom;
    const dy = info.delta.y / zoom;
    
    // Move this element
    onUpdate(id, (prevEl) => ({ 
      x: prevEl.x + dx, 
      y: prevEl.y + dy 
    }));
    
    // Move all children of this element with parent
    const children = allElements.filter(el => el.parentId === id);
    children.forEach(child => {
      onUpdate(child.id, (prevEl) => ({ 
        x: prevEl.x + dx, 
        y: prevEl.y + dy 
      }));
    });
  };

  const handleResizeStart = (e, direction) => {
    if (locked) return;
    e.stopPropagation();
    setResizeType(direction);
  };

  useEffect(() => {
    if (!resizeType || locked) return;

    const handleMouseMove = (e) => {
      const deltaX = e.movementX / zoom;
      const deltaY = e.movementY / zoom;
      
      onUpdate(id, (prevEl) => {
        let newX = prevEl.x;
        let newY = prevEl.y;
        let newWidth = prevEl.width;
        let newHeight = prevEl.height;

        if (resizeType.includes('e')) newWidth = Math.max(20, prevEl.width + deltaX);
        if (resizeType.includes('s')) newHeight = Math.max(20, prevEl.height + deltaY);
        
        if (resizeType.includes('w')) {
          const potentialWidth = prevEl.width - deltaX;
          if (potentialWidth > 20) {
            newWidth = potentialWidth;
            newX = prevEl.x + deltaX;
          }
        }
        
        if (resizeType.includes('n')) {
          const potentialHeight = prevEl.height - deltaY;
          if (potentialHeight > 20) {
            newHeight = potentialHeight;
            newY = prevEl.y + deltaY;
          }
        }

        return { 
          x: newX,
          y: newY,
          width: newWidth, 
          height: newHeight 
        };
      });
    };

    const handleMouseUp = () => {
      setResizeType(null);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [resizeType, id, x, y, width, height, onUpdate, zoom, locked]);

  const handleSize = 8 / zoom;
  const handleOffset = handleSize / 2;

  return (
    <motion.div
      drag={activeTool === 'move' && !resizeType && !locked}
      dragMomentum={false}
      dragElastic={0}
      onDrag={handleDrag}
      onPointerDown={(e) => {
        if (activeTool !== 'move') return;
        e.stopPropagation();
        onSelect(id);
      }}
      className={`canvas-element absolute select-none ${locked || activeTool !== 'move' ? 'cursor-default' : 'cursor-move'}`}
      style={{ 
        left: x, 
        top: y, 
        width: width, 
        height: height,
        zIndex: type === 'container' 
          ? (index + 100 + (isSelected ? 50 : 0)) 
          : (index + 500 + (isSelected ? 500 : 0)), 
        pointerEvents: (activeTool === 'hand') ? 'none' : 'auto', 
        x: 0,
        y: 0
      }}
      transition={{ type: 'just' }}
    >
      <div 
        className={`w-full h-full relative group ${isSelected ? 'ring-2 ring-indigo-500 ring-offset-2 ring-offset-transparent' : ''}`}
        style={{ pointerEvents: 'auto' }}
      >
        <div 
          className={`overflow-hidden w-full h-full ${style}`}
          style={customGradient || {}}
        >
          {/* Content Rendering */}
          {type === 'text' && (
            <div className={`flex p-4 w-full h-full leading-relaxed pointer-events-none ${
              style.includes('text-center') ? 'justify-center text-center' : 
              style.includes('text-right') ? 'justify-end text-right' : 
              'justify-start text-left'
            } ${style.includes('items-') ? '' : 'items-center'}`}>
              {content}
            </div>
          )}
          {type === 'button' && (
            <div className="flex justify-center items-center w-full h-full font-semibold pointer-events-none">
              {content}
            </div>
          )}
          {type === 'logo' && <span className="flex justify-center items-center w-full h-full text-xl font-bold tracking-tight pointer-events-none">{content}</span>}
          {type === 'input' && (
            <div className="flex flex-col justify-center px-4 w-full h-full pointer-events-none">
              <span className="text-[9px] uppercase font-bold text-gray-500 mb-1 tracking-widest opacity-70">Input Label</span>
              <div className="text-sm font-medium text-gray-300 truncate">{content || 'Enter text here...'}</div>
            </div>
          )}
          {type === 'container' && <div className="w-full h-full pointer-events-none" />}
        </div>

        {/* Figma-like Label */}
        {isSelected && (
          <div 
            className="absolute -top-6 left-0 px-2 py-0.5 bg-indigo-500 text-[10px] text-white font-bold rounded-t shadow-lg pointer-events-none whitespace-nowrap z-10"
            style={{ transform: `scale(${1/zoom})`, transformOrigin: 'left bottom' }}
          >
            {type.charAt(0).toUpperCase() + type.slice(1)}
          </div>
        )}
        
        {/* Visual Lock Indicator */}
        {locked && (
          <div className="absolute top-2 right-2 transition-colors text-white/30 group-hover:text-white/60">
            <Lock size={12} />
          </div>
        )}

        {/* Resize Handles (8-point) */}
        {isSelected && !locked && (
          <>
            {/* Corners */}
            <div onMouseDown={(e) => handleResizeStart(e, 'nw')} className="absolute z-20 bg-white rounded-full border-2 border-indigo-500 shadow-md transition-transform hover:scale-125" style={{ width: handleSize * 1.5, height: handleSize * 1.5, left: -(handleOffset * 1.5), top: -(handleOffset * 1.5), cursor: 'nw-resize' }} />
            <div onMouseDown={(e) => handleResizeStart(e, 'ne')} className="absolute z-20 bg-white rounded-full border-2 border-indigo-500 shadow-md transition-transform hover:scale-125" style={{ width: handleSize * 1.5, height: handleSize * 1.5, right: -(handleOffset * 1.5), top: -(handleOffset * 1.5), cursor: 'ne-resize' }} />
            <div onMouseDown={(e) => handleResizeStart(e, 'sw')} className="absolute z-20 bg-white rounded-full border-2 border-indigo-500 shadow-md transition-transform hover:scale-125" style={{ width: handleSize * 1.5, height: handleSize * 1.5, left: -(handleOffset * 1.5), bottom: -(handleOffset * 1.5), cursor: 'sw-resize' }} />
            <div onMouseDown={(e) => handleResizeStart(e, 'se')} className="absolute z-20 bg-white rounded-full border-2 border-indigo-500 shadow-md transition-transform hover:scale-125" style={{ width: handleSize * 1.5, height: handleSize * 1.5, right: -(handleOffset * 1.5), bottom: -(handleOffset * 1.5), cursor: 'se-resize' }} />
            
            {/* Edges */}
            <div onMouseDown={(e) => handleResizeStart(e, 'n')} className="absolute left-1/2 z-20 bg-white rounded-full border-2 border-indigo-500 shadow-md transition-transform -translate-x-1/2 hover:scale-125" style={{ width: handleSize * 1.2, height: handleSize * 1.2, top: -(handleOffset * 1.2), cursor: 'n-resize' }} />
            <div onMouseDown={(e) => handleResizeStart(e, 's')} className="absolute left-1/2 z-20 bg-white rounded-full border-2 border-indigo-500 shadow-md transition-transform -translate-x-1/2 hover:scale-125" style={{ width: handleSize * 1.2, height: handleSize * 1.2, bottom: -(handleOffset * 1.2), cursor: 's-resize' }} />
            <div onMouseDown={(e) => handleResizeStart(e, 'w')} className="absolute top-1/2 z-20 bg-white rounded-full border-2 border-indigo-500 shadow-md transition-transform -translate-y-1/2 hover:scale-125" style={{ width: handleSize * 1.2, height: handleSize * 1.2, left: -(handleOffset * 1.2), cursor: 'w-resize' }} />
            <div onMouseDown={(e) => handleResizeStart(e, 'e')} className="absolute top-1/2 z-20 bg-white rounded-full border-2 border-indigo-500 shadow-md transition-transform -translate-y-1/2 hover:scale-125" style={{ width: handleSize * 1.2, height: handleSize * 1.2, right: -(handleOffset * 1.2), cursor: 'e-resize' }} />

            {/* Dimensions Label */}
            <div 
              className="absolute -bottom-10 left-1/2 -translate-x-1/2 px-2 py-1 bg-gray-900 border border-indigo-500/50 text-[10px] text-indigo-300 font-mono font-bold rounded shadow-2xl pointer-events-none whitespace-nowrap z-20"
              style={{ transform: `translateX(-50%) scale(${1/zoom})`, transformOrigin: 'center top' }}
            >
              <span className="opacity-60 text-[8px] mr-1">W</span>{Math.round(width)} 
              <span className="mx-1.5 opacity-30">|</span>
              <span className="opacity-60 text-[8px] mr-1">H</span>{Math.round(height)}
            </div>
          </>
        )}
      </div>
    </motion.div>
  );
};

// --- Properties Panel Component ---
const PropertiesPanel = ({ 
  selectedElement: propSelectedElement, 
  selectedElements = [], 
  onUpdate, 
  onUpdateMultiple,
  onDelete, 
  onDeleteMultiple,
  onClose, 
  onBringToFront, 
  onBringToFrontMultiple,
  onSendToBack, 
  onSendToBackMultiple,
  onSnapToGrid,
  onAlign
}) => {
  const [customFrom, setCustomFrom] = useState('#6366f1');
  const [customTo, setCustomTo] = useState('#a855f7');
  const [customRadius, setCustomRadius] = useState(8);
  const [hoverGlowCustom, setHoverGlowCustom] = useState('#6366f1');
  const [hoverBgCustom, setHoverBgCustom] = useState('#6366f1');
  const [hoverTextCustom, setHoverTextCustom] = useState('#6366f1');
  const [hoverBorderCustom, setHoverBorderCustom] = useState('#6366f1');
  const [hoverOpacity, setHoverOpacity] = useState(100);
  const [hoverBlur, setHoverBlur] = useState(0);
  const [hoverDuration, setHoverDuration] = useState(300);
  const [hoverTiming, setHoverTiming] = useState('ease-in-out');
  const [hoverGradientFrom, setHoverGradientFrom] = useState('#6366f1');
  const [hoverGradientTo, setHoverGradientTo] = useState('#a855f7');

  const isMulti = selectedElements.length > 1;
  const selectedElement = propSelectedElement || (selectedElements.length === 1 ? selectedElements[0] : null);

  useEffect(() => {
    if (!isMulti && selectedElement) {
      const radius = selectedElement.customGradient?.borderRadius;
      if (radius) {
        setCustomRadius(parseInt(radius));
      } else {
        const match = selectedElement.style?.match(/rounded-([a-z0-9-]+)/);
        if (match) {
          const val = match[1];
          const radiusMap = { 'none': 0, 'sm': 2, 'md': 4, 'lg': 8, 'xl': 12, '2xl': 16, '3xl': 24, 'full': 99 };
          setCustomRadius(radiusMap[val] || 0);
        } else if (selectedElement.style?.includes('rounded')) {
          setCustomRadius(4); // default rounded
        } else {
          setCustomRadius(0);
        }
      }
    }
  }, [selectedElement?.id, isMulti]);

  if (!selectedElement && !isMulti) return null;
  
  const presets = [
    { name: 'Glass', icon: <Sun size={12} />, style: 'backdrop-blur-md bg-white/10 border border-white/20 shadow-xl' },
    { name: 'Glass Morph', icon: <Sparkles size={12} />, style: 'backdrop-blur-xl bg-white/10 border border-white/20 shadow-[0_8px_32px_0_rgba(31,38,135,0.37)] text-white' },
    { name: 'Glass Button', icon: <MousePointer2 size={12} />, style: 'backdrop-blur-lg bg-white/20 border border-white/30 shadow-lg hover:bg-white/30 transition-all rounded-full px-6 py-2 text-white font-medium' },
    { name: 'Neon', icon: <Sparkles size={12} />, style: 'shadow-[0_0_20px_rgba(99,102,241,0.5)] border-indigo-500 bg-indigo-500/10 text-indigo-400' },
  ];

  return (
    <motion.div 
      initial={{ x: 320, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      exit={{ x: 320, opacity: 0 }}
      transition={{ type: 'spring', damping: 25, stiffness: 200 }}
      className="fixed right-6 top-6 bottom-6 z-50 flex flex-col w-80 bg-gray-900/90 backdrop-blur-xl border border-white/10 rounded-3xl shadow-[0_0_50px_rgba(0,0,0,0.5)] overflow-hidden"
    >
      <div className="flex justify-between items-center px-4 h-16 bg-gray-900 border-b border-gray-800">
        <h2 className="flex gap-2 items-center text-sm font-semibold text-white">
          <Maximize2 size={16} className="text-indigo-400" />
          {isMulti ? `Selection (${selectedElements.length})` : 'Properties'}
        </h2>
        <div className="flex gap-1 items-center">
           {!isMulti && (
             <>
               <button 
                 onClick={() => onUpdate(selectedElement.id, { locked: !selectedElement.locked })}
                 className={`p-1.5 rounded-lg transition-all ${selectedElement.locked ? 'text-indigo-400 bg-indigo-500/10' : 'text-gray-500 hover:text-white hover:bg-gray-800'}`}
                 title={selectedElement.locked ? "Unlock Component" : "Lock Component"}
               >
                 {selectedElement.locked ? <Lock size={16} /> : <Unlock size={16} />}
               </button>
               <button 
                 onClick={() => onSnapToGrid(selectedElement.id)}
                 className="p-1.5 text-gray-500 hover:text-white rounded-lg hover:bg-gray-800"
                 title="Snap to Grid"
               >
                 <Grid size={16} />
               </button>
             </>
           )}
           <button onClick={onClose} className="p-1.5 text-gray-500 hover:text-white rounded-lg hover:bg-gray-800">
             <ChevronRight size={18} />
           </button>
        </div>
      </div>

      <div className="overflow-y-auto flex-1 p-4 space-y-6 scrollbar-thin scrollbar-thumb-gray-800">
        
        {/* Alignment Tools */}
        {(isMulti || (selectedElement && selectedElement.type !== 'container')) && (
          <div className="space-y-3">
            <label className="text-[10px] uppercase font-bold text-gray-500 tracking-wider flex items-center gap-2">
              <Layout size={12} className="text-indigo-400" /> Alignment
            </label>
            <div className="grid grid-cols-6 gap-1 p-1 rounded-xl border border-gray-800 bg-gray-950">
              <button onClick={() => onAlign('left')} className="p-2 text-gray-400 rounded-lg transition-all hover:text-white hover:bg-gray-800" title="Align Left"><AlignLeft size={14} /></button>
              <button onClick={() => onAlign('center-h')} className="p-2 text-gray-400 rounded-lg transition-all hover:text-white hover:bg-gray-800" title="Align Center Horizontal"><AlignCenter size={14} /></button>
              <button onClick={() => onAlign('right')} className="p-2 text-gray-400 rounded-lg transition-all hover:text-white hover:bg-gray-800" title="Align Right"><AlignRight size={14} /></button>
              <button onClick={() => onAlign('top')} className="p-2 text-gray-400 rounded-lg transition-all hover:text-white hover:bg-gray-800" title="Align Top"><AlignStartVertical size={14} /></button>
              <button onClick={() => onAlign('center-v')} className="p-2 text-gray-400 rounded-lg transition-all hover:text-white hover:bg-gray-800" title="Align Middle Vertical"><AlignCenterVertical size={14} /></button>
              <button onClick={() => onAlign('bottom')} className="p-2 text-gray-400 rounded-lg transition-all hover:text-white hover:bg-gray-800" title="Align Bottom"><AlignEndVertical size={14} /></button>
            </div>
            
            {isMulti && (
              <div className="grid grid-cols-2 gap-2">
                <button 
                  onClick={() => onAlign('distribute-h')} 
                  className="flex items-center justify-center gap-2 py-2 bg-gray-950 border border-gray-800 rounded-lg text-[11px] text-gray-400 hover:text-white hover:border-indigo-500/50 transition-all"
                >
                  <AlignCenter className="rotate-90" size={12} />
                  Distribute H
                </button>
                <button 
                  onClick={() => onAlign('distribute-v')} 
                  className="flex items-center justify-center gap-2 py-2 bg-gray-950 border border-gray-800 rounded-lg text-[11px] text-gray-400 hover:text-white hover:border-indigo-500/50 transition-all"
                >
                  <AlignCenter size={12} />
                  Distribute V
                </button>
              </div>
            )}
          </div>
        )}

        {/* Magic Presets */}
        <div className="space-y-3">
          <label className="text-[10px] uppercase font-bold text-gray-500 tracking-wider flex items-center gap-2">
            <Sparkles size={12} className="text-yellow-500" /> Magic Presets
          </label>
          <div className="grid grid-cols-2 gap-2">
            {presets.map(p => (
              <button
                key={p.name}
                onClick={() => {
                  if (isMulti) {
                    const ids = selectedElements.map(el => el.id);
                    onUpdateMultiple(ids, (el) => ({ 
                      style: p.style, 
                      customGradient: el.customGradient?.borderRadius ? { borderRadius: el.customGradient.borderRadius } : null 
                    }));
                  } else {
                    onUpdate(selectedElement.id, (el) => ({ 
                      style: p.style, 
                      customGradient: el.customGradient?.borderRadius ? { borderRadius: el.customGradient.borderRadius } : null 
                    }));
                  }
                }}
                className="flex items-center gap-2 px-3 py-2 bg-gray-950 border border-gray-800 rounded-lg text-[11px] text-gray-400 hover:text-white hover:border-indigo-500/50 transition-all"
              >
                {p.icon}
                {p.name}
              </button>
            ))}
          </div>
        </div>

        {/* Basic Info */}
        {!isMulti && (
          <div className="space-y-3">
            <label className="text-[10px] uppercase font-bold text-gray-500 tracking-wider">Component Type</label>
            <select 
              value={selectedElement.type}
              onChange={(e) => onUpdate(selectedElement.id, { type: e.target.value })}
              className="px-3 py-2 w-full text-xs text-gray-300 capitalize rounded-lg border border-gray-800 appearance-none bg-gray-950 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            >
              <option value="container">Container</option>
              <option value="text">Text</option>
              <option value="button">Button</option>
              <option value="input">Entry Form (Input)</option>
              <option value="logo">Logo</option>
            </select>
          </div>
        )}

        {/* Content Editor */}
        {!isMulti && selectedElement.type !== 'container' && (
          <div className="space-y-3">
            <label className="text-[10px] uppercase font-bold text-gray-500 tracking-wider flex items-center gap-2">
              <Type size={12} /> Content
            </label>
            <textarea 
              value={selectedElement.content}
              onChange={(e) => onUpdate(selectedElement.id, { content: e.target.value })}
              className="w-full px-3 py-2 bg-gray-950 border border-gray-800 rounded-lg text-xs text-gray-300 focus:outline-none focus:ring-1 focus:ring-indigo-500 min-h-[60px] resize-none"
            />
          </div>
        )}

        {/* Layout & Position */}
        {!isMulti && (
          <div className="space-y-4">
            <label className="text-[10px] uppercase font-bold text-gray-500 tracking-wider">Transform</label>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1">
                <span className="text-[10px] text-gray-600">X Position</span>
                <input 
                  type="number" 
                  value={Math.round(selectedElement.x)}
                  onChange={(e) => onUpdate(selectedElement.id, { x: parseInt(e.target.value) || 0 })}
                  className="w-full px-2 py-1.5 bg-gray-950 border border-gray-800 rounded text-xs text-gray-300"
                />
              </div>
              <div className="space-y-1">
                <span className="text-[10px] text-gray-600">Y Position</span>
                <input 
                  type="number" 
                  value={Math.round(selectedElement.y)}
                  onChange={(e) => onUpdate(selectedElement.id, { y: parseInt(e.target.value) || 0 })}
                  className="w-full px-2 py-1.5 bg-gray-950 border border-gray-800 rounded text-xs text-gray-300"
                />
              </div>
              <div className="space-y-1">
                <span className="text-[10px] text-gray-600">Width</span>
                <input 
                  type="number" 
                  value={Math.round(selectedElement.width)}
                  onChange={(e) => onUpdate(selectedElement.id, { width: parseInt(e.target.value) || 0 })}
                  className="w-full px-2 py-1.5 bg-gray-950 border border-gray-800 rounded text-xs text-gray-300"
                />
              </div>
              <div className="space-y-1">
                <span className="text-[10px] text-gray-600">Height</span>
                <input 
                  type="number" 
                  value={Math.round(selectedElement.height)}
                  onChange={(e) => onUpdate(selectedElement.id, { height: parseInt(e.target.value) || 0 })}
                  className="w-full px-2 py-1.5 bg-gray-950 border border-gray-800 rounded text-xs text-gray-300"
                />
              </div>
            </div>
          </div>
        )}

        {/* Advanced Styling */}
        <div className="space-y-4">
          <label className="text-[10px] uppercase font-bold text-gray-500 tracking-wider flex items-center gap-2">
            <Palette size={12} /> Styling
          </label>
          
          <div className="space-y-3">
            <div className="flex justify-between items-center">
              <span className="text-[10px] text-gray-500">Corner Radius</span>
              <span className="text-[10px] text-indigo-400 font-mono">
                {!isMulti ? (
                  selectedElement.customGradient?.borderRadius || 
                  selectedElement.style?.match(/rounded-([a-z0-9-]+)/)?.[1] || 
                  (selectedElement.style?.includes('rounded') ? 'md' : 'none')
                ) : 'multiple'}
              </span>
            </div>

            {/* Range Slider and Number Input */}
            <div className="flex gap-3 items-center p-2 rounded-lg border bg-gray-950/50 border-gray-800/50">
              <input 
                type="range" 
                min="0" 
                max="100" 
                value={customRadius}
                onChange={(e) => {
                  const val = parseInt(e.target.value);
                  setCustomRadius(val);
                  const updateFn = (el) => {
                    const newStyle = el.style.replace(/rounded-[a-z0-9-]+/g, '').replace(/\brounded\b/g, '').trim();
                    return { 
                      style: newStyle,
                      customGradient: { ...(el.customGradient || {}), borderRadius: `${val}px` }
                    };
                  };
                  if (isMulti) {
                    onUpdateMultiple(selectedElements.map(el => el.id), updateFn);
                  } else {
                    onUpdate(selectedElement.id, updateFn(selectedElement));
                  }
                }}
                className="flex-1 h-1.5 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-indigo-500"
              />
              <div className="flex items-center gap-1 px-2 py-1 bg-gray-950 border border-gray-800 rounded text-[10px] text-gray-300 w-14">
                <input 
                  type="number" 
                  value={customRadius}
                  onChange={(e) => {
                    const val = Math.min(200, Math.max(0, parseInt(e.target.value) || 0));
                    setCustomRadius(val);
                    const updateFn = (el) => {
                      const newStyle = el.style.replace(/rounded-[a-z0-9-]+/g, '').replace(/\brounded\b/g, '').trim();
                      return { 
                        style: newStyle,
                        customGradient: { ...(el.customGradient || {}), borderRadius: `${val}px` }
                      };
                    };
                    if (isMulti) {
                      onUpdateMultiple(selectedElements.map(el => el.id), updateFn);
                    } else {
                      onUpdate(selectedElement.id, updateFn(selectedElement));
                    }
                  }}
                  className="w-full font-mono text-center bg-transparent border-none focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-4 gap-1">
              {['none', 'sm', 'md', 'lg', 'xl', '2xl', '3xl', 'full'].map(r => (
                <button
                  key={r}
                  onClick={() => {
                    const updateFn = (el) => {
                      const newStyle = el.style.replace(/rounded-[a-z0-9-]+/g, '').replace(/\brounded\b/g, '').trim() + (r === 'none' ? '' : ` rounded-${r}`);
                      // Clear custom radius when preset is clicked
                      const newCustom = { ...(el.customGradient || {}) };
                      delete newCustom.borderRadius;
                      return { 
                        style: newStyle.trim().replace(/\s+/g, ' '),
                        customGradient: Object.keys(newCustom).length > 0 ? newCustom : null
                      };
                    };
                    if (isMulti) {
                      onUpdateMultiple(selectedElements.map(el => el.id), updateFn);
                    } else {
                      onUpdate(selectedElement.id, updateFn(selectedElement));
                    }
                  }}
                  className={`h-8 rounded border ${(!isMulti && (selectedElement.style?.includes(`rounded-${r}`) || (r === 'none' && !selectedElement.style?.includes('rounded') && !selectedElement.customGradient?.borderRadius))) ? 'bg-indigo-500 border-indigo-400' : 'bg-gray-950 border-gray-800'} text-[10px] text-white transition-all`}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex justify-between items-center">
              <span className="text-[10px] text-gray-500">Shadow</span>
              <span className="text-[10px] text-indigo-400 font-mono">
                {!isMulti ? (selectedElement.style?.match(/shadow-([a-z0-9-]+)/)?.[1] || 'none') : 'multiple'}
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1">
              {['none', 'sm', 'lg', '2xl'].map(s => (
                <button
                  key={s}
                  onClick={() => {
                    if (isMulti) {
                      const ids = selectedElements.map(el => el.id);
                      onUpdateMultiple(ids, (el) => {
                        const newStyle = el.style.replace(/shadow-[a-z0-9-]+/g, '').replace(/\bshadow\b/g, '').trim() + (s === 'none' ? '' : ` shadow-${s}`);
                        return { style: newStyle.trim().replace(/\s+/g, ' ') };
                      });
                    } else {
                      const newStyle = selectedElement.style.replace(/shadow-[a-z0-9-]+/g, '').replace(/\bshadow\b/g, '').trim() + (s === 'none' ? '' : ` shadow-${s}`);
                      onUpdate(selectedElement.id, { style: newStyle.trim().replace(/\s+/g, ' ') });
                    }
                  }}
                  className={`h-8 rounded border ${!isMulti && selectedElement.style?.includes(`shadow-${s}`) ? 'bg-indigo-500 border-indigo-400' : 'bg-gray-950 border-gray-800'} text-[10px] text-white transition-all`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            <label className="text-[10px] uppercase font-bold text-gray-500 tracking-wider">Gradients</label>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { name: 'Indigo', style: 'bg-gradient-to-br from-indigo-600 to-violet-700 text-white' },
                  { name: 'Sunset', style: 'bg-gradient-to-br from-orange-500 to-rose-600 text-white' },
                  { name: 'Ocean', style: 'bg-gradient-to-br from-cyan-500 to-blue-600 text-white' },
                  { name: 'Emerald', style: 'bg-gradient-to-br from-emerald-500 to-teal-600 text-white' },
                  { name: 'Royal', style: 'bg-gradient-to-br from-purple-600 to-pink-600 text-white' },
                  { name: 'Midnight', style: 'bg-gradient-to-br from-gray-900 to-slate-800 text-white' },
                  { name: 'Forest', style: 'bg-gradient-to-br from-green-600 to-emerald-700 text-white' },
                  { name: 'Lava', style: 'bg-gradient-to-br from-red-600 to-orange-600 text-white' },
                ].map(g => (
                  <button
                    key={g.name}
                    onClick={() => {
                      if (isMulti) {
                        const ids = selectedElements.map(el => el.id);
                        onUpdateMultiple(ids, (el) => {
                          const baseStyle = el.style
                            .replace(/bg-gradient-to-[a-z]+/g, '')
                            .replace(/from-[a-z0-9#[\]-]+/g, '')
                            .replace(/to-[a-z0-9#[\]-]+/g, '')
                            .replace(/via-[a-z0-9#[\]-]+/g, '')
                            .replace(/bg-\[[^\]]+\]/g, '')
                            .replace(/bg-[a-z0-9-/]+/g, '')
                            .replace(/bg-opacity-[0-9]+/g, '')
                            .replace(/text-[a-z0-9-]+/g, '')
                            .trim();
                          return { 
                            style: `${baseStyle} ${g.style}`.replace(/\s+/g, ' ').trim(),
                            customGradient: el.customGradient?.borderRadius ? { borderRadius: el.customGradient.borderRadius } : null
                          };
                        });
                      } else {
                        const baseStyle = selectedElement.style
                          .replace(/bg-gradient-to-[a-z]+/g, '')
                          .replace(/from-[a-z0-9#[\]-]+/g, '')
                          .replace(/to-[a-z0-9#[\]-]+/g, '')
                          .replace(/via-[a-z0-9#[\]-]+/g, '')
                          .replace(/bg-\[[^\]]+\]/g, '')
                          .replace(/bg-[a-z0-9-/]+/g, '')
                          .replace(/bg-opacity-[0-9]+/g, '')
                          .replace(/text-[a-z0-9-]+/g, '')
                          .trim();
                        onUpdate(selectedElement.id, (el) => ({ 
                          style: `${baseStyle} ${g.style}`.replace(/\s+/g, ' ').trim(),
                          customGradient: el.customGradient?.borderRadius ? { borderRadius: el.customGradient.borderRadius } : null
                        }));
                      }
                    }}
                    className="flex items-center gap-2 px-3 py-2 bg-gray-950 border border-gray-800 rounded-lg text-[10px] text-gray-400 hover:text-white transition-all overflow-hidden"
                  >
                    <div className={`w-3 h-3 rounded-full ${g.style.split(' ').slice(0, 3).join(' ')}`} />
                    {g.name}
                  </button>
                ))}
              </div>

              {/* Custom Gradient Section - FULLLY FIXED */} 
              <div className="p-3 mt-4 space-y-3 rounded-xl border border-gray-800 bg-gray-950/50"> 
                <div className="flex justify-between items-center"> 
                  <span className="text-[10px] font-bold text-gray-500 uppercase tracking-wider">Custom Gradient</span> 
                  <div className="flex gap-2 items-center"> 
                    {/* Live Preview */} 
                    <div 
                      className="w-12 h-5 rounded border border-gray-700 shadow-inner" 
                      style={{ background: `linear-gradient(to bottom right, ${customFrom}, ${customTo})` }} 
                    /> 
                    <button 
                      onClick={() => { 
                        // Validate hex colors 
                        const isValidHex = (hex) => /^#([A-Fa-f0-9]{3}|[A-Fa-f0-9]{6})$/.test(hex); 
                        
                        if (!isValidHex(customFrom) || !isValidHex(customTo)) { 
                          alert('Please enter valid hex colors\nExample: #FF0000 or #F00'); 
                          return; 
                        } 
              
                        // Convert to uppercase for consistency 
                        const fromUpper = customFrom.toUpperCase(); 
                        const toUpper = customTo.toUpperCase(); 
              
                        // Use inline style object for the element
                        const customStyleObj = {
                          background: `linear-gradient(to bottom right, ${fromUpper}, ${toUpper})`,
                          color: 'white'
                        };
                        
                        if (isMulti) { 
                          const ids = selectedElements.map(el => el.id); 
                          onUpdateMultiple(ids, (el) => { 
                            // Remove ALL background, gradient, and text color classes 
                            let baseStyle = el.style 
                              .split(' ') 
                              .filter(cls => { 
                                const patterns = [ 
                                  /^bg-/,           // bg-*, bg-[*] 
                                  /^from-/,         // from-*, from-[*] 
                                  /^to-/,           // to-*, to-[*] 
                                  /^via-/,          // via-*, via-[*] 
                                  /^text-[a-z]/,    // text-white, text-red-500, etc 
                                  /^bg-gradient/    // bg-gradient-* 
                                ]; 
                                return !patterns.some(pattern => pattern.test(cls)); 
                              } ) 
                              .join(' ') 
                              .trim(); 
                            
                            return { 
                              style: baseStyle.replace(/\s+/g, ' ').trim(),
                              customGradient: { ...(el.customGradient || {}), ...customStyleObj }
                            }; 
                          }); 
                        } else { 
                          // Remove ALL background, gradient, and text color classes 
                          let baseStyle = selectedElement.style 
                            .split(' ') 
                            .filter(cls => { 
                              const patterns = [ 
                                /^bg-/, 
                                /^from-/, 
                                /^to-/, 
                                /^via-/, 
                                /^text-[a-z]/, 
                                /^bg-gradient/ 
                              ]; 
                              return !patterns.some(pattern => pattern.test(cls)); 
                            }) 
                            .join(' ') 
                            .trim(); 
                          
                          onUpdate(selectedElement.id, (el) => ({ 
                            style: baseStyle.replace(/\s+/g, ' ').trim(),
                            customGradient: { ...(el.customGradient || {}), ...customStyleObj }
                          })); 
                        } 
                      }} 
                      className="text-[10px] text-indigo-400 hover:text-indigo-300 font-bold px-2 py-1 rounded hover:bg-indigo-500/10 transition-colors" 
                    > 
                      Apply 
                    </button> 
                  </div> 
                </div> 
              
                {/* Color Inputs */} 
                <div className="flex gap-2"> 
                  {/* From Color */} 
                  <div className="flex-1 space-y-1"> 
                    <label className="text-[9px] text-gray-600 block">From</label> 
                    <div className="flex gap-2 items-center px-2 py-2 rounded-lg border border-gray-800 transition-colors bg-gray-950 focus-within:border-indigo-500/50"> 
                      <input 
                        type="color" 
                        value={customFrom} 
                        onChange={(e) => setCustomFrom(e.target.value.toUpperCase())} 
                        className="p-0 w-5 h-5 rounded border-0 cursor-pointer" 
                      /> 
                      <input 
                        type="text" 
                        value={customFrom.toUpperCase()} 
                        onChange={(e) => { 
                          const val = e.target.value.toUpperCase(); 
                          // Only set if valid hex or being typed 
                          if (val.length <= 7) setCustomFrom(val); 
                        }} 
                        placeholder="#FF0000" 
                        maxLength="7" 
                        className="text-[9px] text-gray-300 font-mono bg-transparent border-none w-full focus:outline-none" 
                        spellCheck="false" 
                      /> 
                    </div> 
                  </div> 
              
                  {/* To Color */} 
                  <div className="flex-1 space-y-1"> 
                    <label className="text-[9px] text-gray-600 block">To</label> 
                    <div className="flex gap-2 items-center px-2 py-2 rounded-lg border border-gray-800 transition-colors bg-gray-950 focus-within:border-indigo-500/50"> 
                      <input 
                        type="color" 
                        value={customTo} 
                        onChange={(e) => setCustomTo(e.target.value.toUpperCase())} 
                        className="p-0 w-5 h-5 rounded border-0 cursor-pointer" 
                      /> 
                      <input 
                        type="text" 
                        value={customTo.toUpperCase()} 
                        onChange={(e) => { 
                          const val = e.target.value.toUpperCase(); 
                          // Only set if valid hex or being typed 
                          if (val.length <= 7) setCustomTo(val); 
                        }} 
                        placeholder="#A855F7" 
                        maxLength="7" 
                        className="text-[9px] text-gray-300 font-mono bg-transparent border-none w-full focus:outline-none" 
                        spellCheck="false" 
                      /> 
                    </div> 
                  </div> 
                </div> 
              
                {/* Info Box */} 
                <div className="p-2 rounded bg-gray-950 border border-gray-800/50 text-[9px] text-gray-500 space-y-1"> 
                  <div><strong>Method:</strong> Native CSS Gradient (Inline Style)</div> 
                  <div className="font-mono text-indigo-400 break-all"> 
                    background: linear-gradient(to bottom right, {customFrom.toUpperCase()}, {customTo.toUpperCase()})
                  </div> 
                </div> 
              </div>
          </div>
        </div>

        {/* Hover Effects */}
        <div className="space-y-4">
          <label className="text-[10px] uppercase font-bold text-gray-500 tracking-wider flex items-center gap-2">
            <MousePointer2 size={12} className="text-indigo-400" /> Hover Effects
          </label>
          
          <div className="space-y-3">
            <div className="flex justify-between items-center">
              <span className="text-[10px] text-gray-500">Transform</span>
              <span className="text-[10px] text-indigo-400 font-mono">
                {!isMulti ? (
                  selectedElement.style?.includes('hover:scale-105') ? 'Scale' :
                  selectedElement.style?.includes('hover:-translate-y-1') ? 'Lift' :
                  selectedElement.style?.includes('hover:rotate-2') ? 'Rotate' : 'None'
                ) : 'multiple'}
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1">
              {[
                { name: 'None', class: '' },
                { name: 'Scale', class: 'hover:scale-105 transition-transform duration-300' },
                { name: 'Lift', class: 'hover:-translate-y-1 transition-transform duration-300' },
                { name: 'Rotate', class: 'hover:rotate-2 transition-transform duration-300' },
              ].map(h => (
                <button
                  key={h.name}
                  onClick={() => {
                    const updateFn = (el) => {
                      let s = el.style.replace(/hover:(scale|rotate|translate|skew)[-a-z0-9[\]/.]+/g, '')
                                      .replace(/transition-(transform|all)/g, '')
                                      .replace(/duration-[0-9]+/g, '')
                                      .trim();
                      if (h.class) s += ` ${h.class}`;
                      return { style: s.replace(/\s+/g, ' ').trim() };
                    };
                    if (isMulti) onUpdateMultiple(selectedElements.map(el => el.id), updateFn);
                    else onUpdate(selectedElement.id, updateFn(selectedElement));
                  }}
                  className={`h-8 rounded border ${(!isMulti && ((h.name === 'None' && !selectedElement.style?.includes('hover:')) || (h.name !== 'None' && selectedElement.style?.includes(h.class.split(' ')[0])))) ? 'bg-indigo-500 border-indigo-400' : 'bg-gray-950 border-gray-800'} text-[10px] text-white transition-all`}
                >
                  {h.name}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex justify-between items-center">
              <span className="text-[10px] text-gray-500">Glow Color</span>
            </div>
            <div className="grid grid-cols-6 gap-1">
              {[
                { name: 'None', color: '', class: '' },
                { name: 'Indigo', color: '#6366f1', class: 'hover:shadow-[0_0_15px_rgba(99,102,241,0.6)] transition-shadow duration-300' },
                { name: 'Rose', color: '#f43f5e', class: 'hover:shadow-[0_0_15px_rgba(244,63,94,0.6)] transition-shadow duration-300' },
                { name: 'Emerald', color: '#10b981', class: 'hover:shadow-[0_0_15px_rgba(16,185,129,0.6)] transition-shadow duration-300' },
                { name: 'Amber', color: '#f59e0b', class: 'hover:shadow-[0_0_15px_rgba(245,158,11,0.6)] transition-shadow duration-300' },
                { name: 'Blue', color: '#3b82f6', class: 'hover:shadow-[0_0_15px_rgba(59,130,246,0.6)] transition-shadow duration-300' },
              ].map(c => (
                <button
                  key={c.name}
                  onClick={() => {
                    const updateFn = (el) => {
                      let s = el.style.replace(/hover:shadow-\[[^\]]+\]/g, '')
                                      .replace(/transition-[a-z]+/g, '')
                                      .replace(/duration-[0-9]+/g, '')
                                      .replace(/ease-[a-z-]+/g, '')
                                      .trim();
                      if (c.class) {
                        // Extract only the hover:shadow part from preset class
                        const shadowPart = c.class.match(/hover:shadow-\[[^\]]+\]/)[0];
                        s += ` ${shadowPart} transition-all duration-${hoverDuration} ease-${hoverTiming}`;
                      }
                      return { style: s.replace(/\s+/g, ' ').trim() };
                    };
                    if (isMulti) onUpdateMultiple(selectedElements.map(el => el.id), updateFn);
                    else onUpdate(selectedElement.id, updateFn(selectedElement));
                  }}
                  className={`h-8 rounded border flex items-center justify-center ${(!isMulti && ((c.name === 'None' && !selectedElement.style?.includes('hover:shadow')) || (c.name !== 'None' && selectedElement.style?.includes(c.class.split(' ')[0])))) ? 'border-indigo-500 ring-1 ring-indigo-500' : 'border-gray-800'} bg-gray-950 transition-all`}
                  title={c.name}
                >
                  {c.name === 'None' ? (
                    <span className="text-[8px] text-gray-500">None</span>
                  ) : (
                    <div className="w-4 h-4 rounded-full border shadow-sm border-white/10" style={{ backgroundColor: c.color }} />
                  )}
                </button>
              ))}
            </div>
            {/* Custom Glow Picker */}
            <div className="flex gap-2 items-center px-2 py-1.5 rounded-lg border border-gray-800 bg-gray-950 focus-within:border-indigo-500/50">
              <input 
                type="color" 
                value={hoverGlowCustom}
                onChange={(e) => setHoverGlowCustom(e.target.value.toUpperCase())}
                className="p-0 w-4 h-4 bg-transparent rounded border-0 cursor-pointer"
              />
              <input 
                type="text" 
                value={hoverGlowCustom}
                onChange={(e) => setHoverGlowCustom(e.target.value.toUpperCase())}
                className="flex-1 text-[9px] text-gray-400 font-mono bg-transparent border-none focus:outline-none"
                placeholder="#HEX"
              />
              <button 
                onClick={() => {
                  const r = parseInt(hoverGlowCustom.slice(1, 3), 16);
                  const g = parseInt(hoverGlowCustom.slice(3, 5), 16);
                  const b = parseInt(hoverGlowCustom.slice(5, 7), 16);
                  const shadowClass = `hover:shadow-[0_0_15px_rgba(${r},${g},${b},0.6)] transition-all duration-${hoverDuration} ease-${hoverTiming}`;
                  const updateFn = (el) => {
                    let s = el.style.replace(/hover:shadow-\[[^\]]+\]/g, '')
                                    .replace(/transition-[a-z]+/g, '')
                                    .replace(/duration-[0-9]+/g, '')
                                    .replace(/ease-[a-z-]+/g, '')
                                    .trim();
                    s += ` ${shadowClass}`;
                    return { style: s.replace(/\s+/g, ' ').trim() };
                  };
                  if (isMulti) onUpdateMultiple(selectedElements.map(el => el.id), updateFn);
                  else onUpdate(selectedElement.id, updateFn(selectedElement));
                }}
                className="text-[9px] text-indigo-400 font-bold hover:text-indigo-300"
              >
                Apply
              </button>
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex justify-between items-center">
              <span className="text-[10px] text-gray-500">Hover Background</span>
            </div>
            <div className="grid grid-cols-6 gap-1">
              {[
                { name: 'None', color: '', class: '' },
                { name: 'White', color: '#ffffff', class: 'hover:bg-white transition-colors duration-300' },
                { name: 'Indigo', color: '#6366f1', class: 'hover:bg-indigo-500 transition-colors duration-300' },
                { name: 'Rose', color: '#f43f5e', class: 'hover:bg-rose-500 transition-colors duration-300' },
                { name: 'Emerald', color: '#10b981', class: 'hover:bg-emerald-500 transition-colors duration-300' },
                { name: 'Amber', color: '#f59e0b', class: 'hover:bg-amber-500 transition-colors duration-300' },
              ].map(c => (
                <button
                  key={c.name}
                  onClick={() => {
                    const updateFn = (el) => {
                      let s = el.style.replace(/hover:bg-[a-z0-9-]+/g, '')
                                      .replace(/hover:bg-\[[^\]]+\]/g, '')
                                      .replace(/transition-[a-z]+/g, '')
                                      .replace(/duration-[0-9]+/g, '')
                                      .replace(/ease-[a-z-]+/g, '')
                                      .trim();
                      if (c.class) {
                        const bgPart = c.class.match(/hover:bg-[a-z0-9-]+/)[0];
                        s += ` ${bgPart} transition-all duration-${hoverDuration} ease-${hoverTiming}`;
                      }
                      return { style: s.replace(/\s+/g, ' ').trim() };
                    };
                    if (isMulti) onUpdateMultiple(selectedElements.map(el => el.id), updateFn);
                    else onUpdate(selectedElement.id, updateFn(selectedElement));
                  }}
                  className={`h-8 rounded border flex items-center justify-center ${(!isMulti && ((c.name === 'None' && !selectedElement.style?.includes('hover:bg-')) || (c.name !== 'None' && selectedElement.style?.includes(c.class.split(' ')[0])))) ? 'border-indigo-500 ring-1 ring-indigo-500' : 'border-gray-800'} bg-gray-950 transition-all`}
                  title={c.name}
                >
                  {c.name === 'None' ? (
                    <span className="text-[8px] text-gray-500">None</span>
                  ) : (
                    <div className="w-4 h-4 rounded-full border shadow-sm border-white/10" style={{ backgroundColor: c.color }} />
                  )}
                </button>
              ))}
            </div>
            {/* Custom Bg Picker */}
            <div className="flex gap-2 items-center px-2 py-1.5 rounded-lg border border-gray-800 bg-gray-950 focus-within:border-indigo-500/50">
              <input 
                type="color" 
                value={hoverBgCustom}
                onChange={(e) => setHoverBgCustom(e.target.value.toUpperCase())}
                className="p-0 w-4 h-4 bg-transparent rounded border-0 cursor-pointer"
              />
              <input 
                type="text" 
                value={hoverBgCustom}
                onChange={(e) => setHoverBgCustom(e.target.value.toUpperCase())}
                className="flex-1 text-[9px] text-gray-400 font-mono bg-transparent border-none focus:outline-none"
                placeholder="#HEX"
              />
              <button 
                onClick={() => {
                  const bgClass = `hover:bg-[${hoverBgCustom}] transition-all duration-${hoverDuration} ease-${hoverTiming}`;
                  const updateFn = (el) => {
                    let s = el.style.replace(/hover:bg-[a-z0-9-]+/g, '')
                                    .replace(/hover:bg-\[[^\]]+\]/g, '')
                                    .replace(/transition-[a-z]+/g, '')
                                    .replace(/duration-[0-9]+/g, '')
                                    .replace(/ease-[a-z-]+/g, '')
                                    .trim();
                    s += ` ${bgClass}`;
                    return { style: s.replace(/\s+/g, ' ').trim() };
                  };
                  if (isMulti) onUpdateMultiple(selectedElements.map(el => el.id), updateFn);
                  else onUpdate(selectedElement.id, updateFn(selectedElement));
                }}
                className="text-[9px] text-indigo-400 font-bold hover:text-indigo-300"
              >
                Apply
              </button>
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex justify-between items-center">
              <span className="text-[10px] text-gray-500">Hover Text</span>
            </div>
            <div className="grid grid-cols-6 gap-1">
              {[
                { name: 'None', color: '', class: '' },
                { name: 'White', color: '#ffffff', class: 'hover:text-white transition-colors duration-300' },
                { name: 'Indigo', color: '#6366f1', class: 'hover:text-indigo-400 transition-colors duration-300' },
                { name: 'Rose', color: '#f43f5e', class: 'hover:text-rose-400 transition-colors duration-300' },
                { name: 'Emerald', color: '#10b981', class: 'hover:text-emerald-400 transition-colors duration-300' },
                { name: 'Amber', color: '#f59e0b', class: 'hover:text-amber-400 transition-colors duration-300' },
              ].map(c => (
                <button
                  key={c.name}
                  onClick={() => {
                    const updateFn = (el) => {
                      let s = el.style.replace(/hover:text-[a-z0-9-]+/g, '')
                                      .replace(/hover:text-\[[^\]]+\]/g, '')
                                      .replace(/transition-[a-z]+/g, '')
                                      .replace(/duration-[0-9]+/g, '')
                                      .replace(/ease-[a-z-]+/g, '')
                                      .trim();
                      if (c.class) {
                        const textPart = c.class.match(/hover:text-[a-z0-9-]+/)[0];
                        s += ` ${textPart} transition-all duration-${hoverDuration} ease-${hoverTiming}`;
                      }
                      return { style: s.replace(/\s+/g, ' ').trim() };
                    };
                    if (isMulti) onUpdateMultiple(selectedElements.map(el => el.id), updateFn);
                    else onUpdate(selectedElement.id, updateFn(selectedElement));
                  }}
                  className={`h-8 rounded border flex items-center justify-center ${(!isMulti && ((c.name === 'None' && !selectedElement.style?.includes('hover:text-')) || (c.name !== 'None' && selectedElement.style?.includes(c.class.split(' ')[0])))) ? 'border-indigo-500 ring-1 ring-indigo-500' : 'border-gray-800'} bg-gray-950 transition-all`}
                  title={c.name}
                >
                  {c.name === 'None' ? (
                    <span className="text-[8px] text-gray-500">None</span>
                  ) : (
                    <div className="w-4 h-4 rounded-full border shadow-sm border-white/10" style={{ backgroundColor: c.color }} />
                  )}
                </button>
              ))}
            </div>
            {/* Custom Text Picker */}
            <div className="flex gap-2 items-center px-2 py-1.5 rounded-lg border border-gray-800 bg-gray-950 focus-within:border-indigo-500/50">
              <input 
                type="color" 
                value={hoverTextCustom}
                onChange={(e) => setHoverTextCustom(e.target.value.toUpperCase())}
                className="p-0 w-4 h-4 bg-transparent rounded border-0 cursor-pointer"
              />
              <input 
                type="text" 
                value={hoverTextCustom}
                onChange={(e) => setHoverTextCustom(e.target.value.toUpperCase())}
                className="flex-1 text-[9px] text-gray-400 font-mono bg-transparent border-none focus:outline-none"
                placeholder="#HEX"
              />
              <button 
                onClick={() => {
                  const textClass = `hover:text-[${hoverTextCustom}] transition-all duration-${hoverDuration} ease-${hoverTiming}`;
                  const updateFn = (el) => {
                    let s = el.style.replace(/hover:text-[a-z0-9-]+/g, '')
                                    .replace(/hover:text-\[[^\]]+\]/g, '')
                                    .replace(/transition-[a-z]+/g, '')
                                    .replace(/duration-[0-9]+/g, '')
                                    .replace(/ease-[a-z-]+/g, '')
                                    .trim();
                    s += ` ${textClass}`;
                    return { style: s.replace(/\s+/g, ' ').trim() };
                  };
                  if (isMulti) onUpdateMultiple(selectedElements.map(el => el.id), updateFn);
                  else onUpdate(selectedElement.id, updateFn(selectedElement));
                }}
                className="text-[9px] text-indigo-400 font-bold hover:text-indigo-300"
              >
                Apply
              </button>
            </div>
          </div>

          {/* Hover Border */}
          <div className="space-y-3">
            <div className="flex justify-between items-center">
              <span className="text-[10px] text-gray-500">Hover Border</span>
            </div>
            <div className="grid grid-cols-6 gap-1">
              {[
                { name: 'None', color: '', class: '' },
                { name: 'White', color: '#ffffff', class: 'hover:border-white transition-colors duration-300' },
                { name: 'Indigo', color: '#6366f1', class: 'hover:border-indigo-500 transition-colors duration-300' },
                { name: 'Rose', color: '#f43f5e', class: 'hover:border-rose-500 transition-colors duration-300' },
                { name: 'Emerald', color: '#10b981', class: 'hover:border-emerald-500 transition-colors duration-300' },
                { name: 'Amber', color: '#f59e0b', class: 'hover:border-amber-500 transition-colors duration-300' },
              ].map(c => (
                <button
                  key={c.name}
                  onClick={() => {
                    const updateFn = (el) => {
                      let s = el.style.replace(/hover:border-[a-z0-9-]+/g, '')
                                      .replace(/hover:border-\[[^\]]+\]/g, '')
                                      .replace(/transition-[a-z]+/g, '')
                                      .replace(/duration-[0-9]+/g, '')
                                      .replace(/ease-[a-z-]+/g, '')
                                      .trim();
                      if (c.class) {
                        const borderPart = c.class.match(/hover:border-[a-z0-9-]+/)[0];
                        s += ` ${borderPart} transition-all duration-${hoverDuration} ease-${hoverTiming}`;
                      }
                      return { style: s.replace(/\s+/g, ' ').trim() };
                    };
                    if (isMulti) onUpdateMultiple(selectedElements.map(el => el.id), updateFn);
                    else onUpdate(selectedElement.id, updateFn(selectedElement));
                  }}
                  className={`h-8 rounded border flex items-center justify-center ${(!isMulti && ((c.name === 'None' && !selectedElement.style?.includes('hover:border-')) || (c.name !== 'None' && selectedElement.style?.includes(c.class.split(' ')[0])))) ? 'border-indigo-500 ring-1 ring-indigo-500' : 'border-gray-800'} bg-gray-950 transition-all`}
                  title={c.name}
                >
                  {c.name === 'None' ? (
                    <span className="text-[8px] text-gray-500">None</span>
                  ) : (
                    <div className="w-4 h-4 rounded-full border shadow-sm border-white/10" style={{ backgroundColor: c.color }} />
                  )}
                </button>
              ))}
            </div>
            <div className="flex gap-2 items-center px-2 py-1.5 rounded-lg border border-gray-800 bg-gray-950 focus-within:border-indigo-500/50">
              <input 
                type="color" 
                value={hoverBorderCustom}
                onChange={(e) => setHoverBorderCustom(e.target.value.toUpperCase())}
                className="p-0 w-4 h-4 bg-transparent rounded border-0 cursor-pointer"
              />
              <input 
                type="text" 
                value={hoverBorderCustom}
                onChange={(e) => setHoverBorderCustom(e.target.value.toUpperCase())}
                className="flex-1 text-[9px] text-gray-400 font-mono bg-transparent border-none focus:outline-none"
                placeholder="#HEX"
              />
              <button 
                onClick={() => {
                  const borderClass = `hover:border-[${hoverBorderCustom}] transition-all duration-${hoverDuration} ease-${hoverTiming}`;
                  const updateFn = (el) => {
                    let s = el.style.replace(/hover:border-[a-z0-9-]+/g, '')
                                    .replace(/hover:border-\[[^\]]+\]/g, '')
                                    .replace(/transition-[a-z]+/g, '')
                                    .replace(/duration-[0-9]+/g, '')
                                    .replace(/ease-[a-z-]+/g, '')
                                    .trim();
                    s += ` ${borderClass}`;
                    return { style: s.replace(/\s+/g, ' ').trim() };
                  };
                  if (isMulti) onUpdateMultiple(selectedElements.map(el => el.id), updateFn);
                  else onUpdate(selectedElement.id, updateFn(selectedElement));
                }}
                className="text-[9px] text-indigo-400 font-bold hover:text-indigo-300"
              >
                Apply
              </button>
            </div>
          </div>

          {/* Hover Opacity & Blur */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <span className="text-[10px] text-gray-500">Hover Opacity</span>
              <input 
                type="range" min="0" max="100" step="10"
                value={hoverOpacity}
                onChange={(e) => {
                  const val = parseInt(e.target.value);
                  setHoverOpacity(val);
                  const opacityClass = `hover:opacity-${val}`;
                  const updateFn = (el) => {
                    let s = el.style.replace(/hover:opacity-[0-9]+/g, '')
                                    .replace(/transition-[a-z]+/g, '')
                                    .replace(/duration-[0-9]+/g, '')
                                    .replace(/ease-[a-z-]+/g, '')
                                    .trim();
                    if (val < 100) s += ` ${opacityClass} transition-all duration-${hoverDuration} ease-${hoverTiming}`;
                    return { style: s.replace(/\s+/g, ' ').trim() };
                  };
                  if (isMulti) onUpdateMultiple(selectedElements.map(el => el.id), updateFn);
                  else onUpdate(selectedElement.id, updateFn(selectedElement));
                }}
                className="w-full h-1 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-indigo-500"
              />
            </div>
            <div className="space-y-2">
              <span className="text-[10px] text-gray-500">Hover Blur</span>
              <input 
                type="range" min="0" max="20" step="4"
                value={hoverBlur}
                onChange={(e) => {
                  const val = parseInt(e.target.value);
                  setHoverBlur(val);
                  const blurClass = val === 0 ? '' : `hover:blur-${val === 4 ? 'sm' : val === 8 ? 'md' : val === 12 ? 'lg' : val === 16 ? 'xl' : '2xl'}`;
                  const updateFn = (el) => {
                    let s = el.style.replace(/hover:blur-[a-z0-9]+/g, '')
                                    .replace(/transition-[a-z]+/g, '')
                                    .replace(/duration-[0-9]+/g, '')
                                    .replace(/ease-[a-z-]+/g, '')
                                    .trim();
                    if (blurClass) s += ` ${blurClass} transition-all duration-${hoverDuration} ease-${hoverTiming}`;
                    return { style: s.replace(/\s+/g, ' ').trim() };
                  };
                  if (isMulti) onUpdateMultiple(selectedElements.map(el => el.id), updateFn);
                  else onUpdate(selectedElement.id, updateFn(selectedElement));
                }}
                className="w-full h-1 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-indigo-500"
              />
            </div>
          </div>

          {/* Hover Gradient */}
          <div className="p-3 space-y-3 rounded-xl border border-gray-800 bg-gray-950/50">
            <div className="flex justify-between items-center">
              <span className="text-[10px] font-bold text-gray-500 uppercase tracking-wider">Hover Gradient</span>
              <div 
                className="w-10 h-4 rounded border border-gray-700 shadow-inner" 
                style={{ background: `linear-gradient(to bottom right, ${hoverGradientFrom}, ${hoverGradientTo})` }} 
              />
            </div>
            
            {/* Gradient Presets */}
            <div className="grid grid-cols-4 gap-1">
              {[
                { from: '#6366f1', to: '#a855f7', name: 'Indigo-Purple' },
                { from: '#f43f5e', to: '#fb923c', name: 'Rose-Orange' },
                { from: '#10b981', to: '#3b82f6', name: 'Emerald-Blue' },
                { from: '#f59e0b', to: '#ef4444', name: 'Amber-Red' },
              ].map(g => (
                <button
                  key={g.name}
                  onClick={() => {
                    setHoverGradientFrom(g.from);
                    setHoverGradientTo(g.to);
                    const gradientClass = `hover:bg-gradient-to-br hover:from-[${g.from}] hover:to-[${g.to}] transition-all duration-${hoverDuration} ease-${hoverTiming}`;
                    const updateFn = (el) => {
                      let s = el.style.replace(/hover:bg-gradient[a-z0-9-]+/g, '')
                                      .replace(/hover:(from|to|via)-\[[^\]]+\]/g, '')
                                      .replace(/hover:bg-[a-z0-9-]+/g, '')
                                      .replace(/hover:bg-\[[^\]]+\]/g, '')
                                      .replace(/transition-[a-z]+/g, '')
                                      .replace(/duration-[0-9]+/g, '')
                                      .replace(/ease-[a-z-]+/g, '')
                                      .trim();
                      s += ` ${gradientClass}`;
                      return { style: s.replace(/\s+/g, ' ').trim() };
                    };
                    if (isMulti) onUpdateMultiple(selectedElements.map(el => el.id), updateFn);
                    else onUpdate(selectedElement.id, updateFn(selectedElement));
                  }}
                  className="h-6 rounded border border-gray-800 transition-all hover:border-indigo-500"
                  style={{ background: `linear-gradient(to bottom right, ${g.from}, ${g.to})` }}
                  title={g.name}
                />
              ))}
            </div>

            <div className="flex gap-2">
              <div className="flex-1 space-y-1">
                <input 
                  type="color" value={hoverGradientFrom}
                  onChange={(e) => setHoverGradientFrom(e.target.value.toUpperCase())}
                  className="p-0 w-full h-5 bg-transparent rounded border-0 cursor-pointer"
                />
              </div>
              <div className="flex-1 space-y-1">
                <input 
                  type="color" value={hoverGradientTo}
                  onChange={(e) => setHoverGradientTo(e.target.value.toUpperCase())}
                  className="p-0 w-full h-5 bg-transparent rounded border-0 cursor-pointer"
                />
              </div>
              <button 
                onClick={() => {
                  const gradientClass = `hover:bg-gradient-to-br hover:from-[${hoverGradientFrom}] hover:to-[${hoverGradientTo}] transition-all duration-${hoverDuration} ease-${hoverTiming}`;
                  const updateFn = (el) => {
                    let s = el.style.replace(/hover:bg-gradient[a-z0-9-]+/g, '')
                                    .replace(/hover:(from|to|via)-\[[^\]]+\]/g, '')
                                    .replace(/hover:bg-[a-z0-9-]+/g, '')
                                    .replace(/hover:bg-\[[^\]]+\]/g, '')
                                    .replace(/transition-[a-z]+/g, '')
                                    .replace(/duration-[0-9]+/g, '')
                                    .replace(/ease-[a-z-]+/g, '')
                                    .trim();
                    s += ` ${gradientClass}`;
                    return { style: s.replace(/\s+/g, ' ').trim() };
                  };
                  if (isMulti) onUpdateMultiple(selectedElements.map(el => el.id), updateFn);
                  else onUpdate(selectedElement.id, updateFn(selectedElement));
                }}
                className="text-[10px] text-indigo-400 font-bold hover:text-indigo-300 px-2 bg-gray-950 rounded border border-gray-800"
              >
                Apply
              </button>
            </div>
          </div>

          {/* Transition Controls */}
          <div className="p-3 space-y-3 rounded-xl border border-gray-800 bg-gray-950/50">
            <span className="text-[10px] font-bold text-gray-500 uppercase tracking-wider">Transition Details</span>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <span className="text-[9px] text-gray-500">Duration ({hoverDuration}ms)</span>
                <input 
                  type="range" min="0" max="1000" step="100"
                  value={hoverDuration}
                  onChange={(e) => setHoverDuration(parseInt(e.target.value))}
                  className="w-full h-1 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-indigo-500"
                />
              </div>
              <div className="space-y-1.5">
                <span className="text-[9px] text-gray-500">Timing</span>
                <select 
                  value={hoverTiming}
                  onChange={(e) => setHoverTiming(e.target.value)}
                  className="w-full bg-gray-950 border border-gray-800 rounded px-1 py-0.5 text-[9px] text-gray-400 focus:outline-none focus:border-indigo-500"
                >
                  <option value="linear">Linear</option>
                  <option value="in">Ease In</option>
                  <option value="out">Ease Out</option>
                  <option value="in-out">Ease In Out</option>
                </select>
              </div>
            </div>
          </div>
        </div>

        {/* Style Editor */}
        {!isMulti && (
          <div className="space-y-3">
            <label className="text-[10px] uppercase font-bold text-gray-500 tracking-wider flex items-center gap-2">
              <Code size={12} /> Tailwind Classes
            </label>
            <input 
              type="text" 
              value={selectedElement.style}
              onChange={(e) => onUpdate(selectedElement.id, { style: e.target.value })}
              className="px-3 py-2 w-full text-xs text-gray-300 rounded-lg border border-gray-800 bg-gray-950 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              placeholder="e.g. bg-blue-500 rounded-xl"
            />
          </div>
        )}

        {/* Layer Management */}
        <div className="space-y-3">
          <label className="text-[10px] uppercase font-bold text-gray-500 tracking-wider">Layering</label>
          <div className="flex gap-2">
            <button 
              onClick={() => {
                if (isMulti) {
                  onBringToFrontMultiple(selectedElements.map(el => el.id));
                } else {
                  onBringToFront(selectedElement.id);
                }
              }}
              className="flex-1 flex items-center justify-center gap-2 px-3 py-2 bg-gray-950 border border-gray-800 rounded-lg text-[10px] text-gray-400 hover:text-white transition-all"
            >
              <ArrowUp size={12} /> Bring Front
            </button>
            <button 
              onClick={() => {
                if (isMulti) {
                  onSendToBackMultiple(selectedElements.map(el => el.id));
                } else {
                  onSendToBack(selectedElement.id);
                }
              }}
              className="flex-1 flex items-center justify-center gap-2 px-3 py-2 bg-gray-950 border border-gray-800 rounded-lg text-[10px] text-gray-400 hover:text-white transition-all"
            >
              <ArrowDown size={12} /> Send Back
            </button>
          </div>
        </div>
      </div>

      <div className="p-4 bg-gray-900 border-t border-gray-800">
        <button 
          onClick={() => {
            if (isMulti) {
              onDeleteMultiple(selectedElements.map(el => el.id));
              onClose();
            } else {
              onDelete(selectedElement.id);
              onClose();
            }
          }}
          className="flex gap-2 justify-center items-center px-4 py-2 w-full text-xs font-semibold text-red-400 rounded-lg transition-all bg-red-500/10 hover:bg-red-500 hover:text-white"
        >
          <Trash2 size={14} />
          {isMulti ? `Delete ${selectedElements.length} Items` : 'Delete Component'}
        </button>
      </div>
    </motion.div>
  );
};

// --- Library Component Templates ---
const LIBRARY_COMPONENTS = [
  {
    name: 'Glass Navbar',
    type: 'container',
    width: 900,
    height: 70,
    style: 'backdrop-blur-xl bg-white/5 border-b border-white/10 flex items-center px-10 justify-between',
    elements: [
      { id: 'lib-logo', type: 'logo', content: 'AI.Studio', x: 40, y: 20, width: 120, height: 30, style: 'text-white' },
      { id: 'lib-btn', type: 'button', content: 'Join Waitlist', x: 740, y: 15, width: 120, height: 40, style: 'bg-indigo-600 text-white rounded-full text-xs font-bold' }
    ]
  },
  {
    name: 'Feature Card',
    type: 'container',
    width: 350,
    height: 300,
    style: 'bg-gray-900 border border-white/5 rounded-3xl p-8 shadow-2xl overflow-hidden group',
    elements: [
      { id: 'lib-icon', type: 'container', x: 30, y: 30, width: 50, height: 50, style: 'bg-indigo-500/20 rounded-2xl flex items-center justify-center border border-indigo-500/30' },
      { id: 'lib-title', type: 'text', content: 'AI-Powered Workflow', x: 30, y: 100, width: 290, height: 40, style: 'text-xl font-bold text-white' },
      { id: 'lib-desc', type: 'text', content: 'Automate your design process with our intelligent canvas tools.', x: 30, y: 150, width: 290, height: 60, style: 'text-sm text-gray-400' },
      { id: 'lib-cta', type: 'button', content: 'Learn More', x: 30, y: 230, width: 100, height: 36, style: 'text-indigo-400 font-semibold' }
    ]
  },
  {
    name: 'Login Form',
    type: 'container',
    width: 400,
    height: 480,
    style: 'bg-black/40 backdrop-blur-2xl border border-white/10 rounded-[32px] p-10 flex flex-col items-center',
    elements: [
      { id: 'lib-lgn-tit', type: 'text', content: 'Welcome Back', x: 50, y: 50, width: 300, height: 40, style: 'text-3xl font-bold text-center text-white' },
      { id: 'lib-lgn-sub', type: 'text', content: 'Enter your details to sign in', x: 50, y: 100, width: 300, height: 20, style: 'text-sm text-gray-500 text-center' },
      { id: 'lib-lgn-inp1', type: 'input', content: 'Email address', x: 50, y: 160, width: 300, height: 55, style: 'bg-white/5 border border-white/10 rounded-xl px-4 text-white' },
      { id: 'lib-lgn-inp2', type: 'input', content: '••••••••', x: 50, y: 230, width: 300, height: 55, style: 'bg-white/5 border border-white/10 rounded-xl px-4 text-white' },
      { id: 'lib-lgn-btn', type: 'button', content: 'Sign In', x: 50, y: 320, width: 300, height: 55, style: 'bg-white text-black rounded-xl font-bold text-base shadow-[0_0_40px_rgba(255,255,255,0.2)]' }
    ]
  },
  {
    name: 'Dark Footer',
    type: 'container',
    width: 900,
    height: 120,
    style: 'bg-gray-950 border-t border-white/5 flex items-center justify-between px-10',
    elements: [
      { id: 'lib-ftr-cp', type: 'text', content: '© 2026 AI Studio Inc.', x: 40, y: 50, width: 200, height: 20, style: 'text-xs text-gray-600' },
      { id: 'lib-ftr-lk', type: 'text', content: 'Privacy Policy · Terms of Service', x: 600, y: 50, width: 260, height: 20, style: 'text-xs text-gray-600 text-right' }
    ]
  },
  {
    name: 'Hero Section',
    type: 'container',
    width: 900,
    height: 500,
    style: 'bg-slate-950 flex flex-col items-center justify-center text-center px-20',
    elements: [
      { id: 'lib-hero-tag', type: 'text', content: 'REIMAGINE CREATIVITY', x: 300, y: 80, width: 300, height: 24, style: 'text-indigo-500 font-bold tracking-[0.2em] text-[10px]' },
      { id: 'lib-hero-tit', type: 'text', content: 'Design at the speed of thought.', x: 100, y: 120, width: 700, height: 120, style: 'text-6xl font-black text-white leading-tight' },
      { id: 'lib-hero-sub', type: 'text', content: 'The first AI-native canvas for modern product teams. Build, iterate, and deploy in seconds.', x: 200, y: 260, width: 500, height: 60, style: 'text-lg text-gray-400' },
      { id: 'lib-hero-btn1', type: 'button', content: 'Start Creating Free', x: 280, y: 360, width: 180, height: 50, style: 'bg-indigo-600 text-white rounded-xl font-bold' },
      { id: 'lib-hero-btn2', type: 'button', content: 'Watch Demo', x: 480, y: 360, width: 140, height: 50, style: 'bg-white/10 text-white border border-white/10 rounded-xl font-bold' }
    ]
  },
  {
    name: 'Pricing Card',
    type: 'container',
    width: 350,
    height: 550,
    style: 'bg-gray-900 border border-indigo-500/30 rounded-[40px] p-10 relative overflow-hidden',
    elements: [
      { id: 'lib-prc-bad', type: 'container', x: 230, y: 30, width: 90, height: 24, style: 'bg-indigo-500 rounded-full flex items-center justify-center text-[10px] font-bold text-white' },
      { id: 'lib-prc-tit', type: 'text', content: 'Pro Plan', x: 40, y: 80, width: 200, height: 30, style: 'text-2xl font-bold text-white' },
      { id: 'lib-prc-val', type: 'text', content: '$49', x: 40, y: 130, width: 100, height: 60, style: 'text-5xl font-black text-white' },
      { id: 'lib-prc-per', type: 'text', content: '/month', x: 140, y: 160, width: 80, height: 20, style: 'text-gray-500 text-sm' },
      { id: 'lib-prc-dsc', type: 'text', content: 'Perfect for power users and small teams.', x: 40, y: 210, width: 270, height: 40, style: 'text-sm text-gray-400' },
      { id: 'lib-prc-f1', type: 'text', content: '✓ Unlimited Projects', x: 40, y: 280, width: 270, height: 24, style: 'text-sm text-gray-300' },
      { id: 'lib-prc-f2', type: 'text', content: '✓ Advanced AI Models', x: 40, y: 310, width: 270, height: 24, style: 'text-sm text-gray-300' },
      { id: 'lib-prc-f3', type: 'text', content: '✓ Custom Exports', x: 40, y: 340, width: 270, height: 24, style: 'text-sm text-gray-300' },
      { id: 'lib-prc-f4', type: 'text', content: '✓ Priority Support', x: 40, y: 370, width: 270, height: 24, style: 'text-sm text-gray-300' },
      { id: 'lib-prc-btn', type: 'button', content: 'Get Started Now', x: 40, y: 440, width: 270, height: 55, style: 'bg-indigo-600 text-white rounded-2xl font-bold shadow-lg shadow-indigo-500/20' }
    ]
  }
];

// --- Live Preview Overlay ---
const LivePreview = ({ isOpen, onClose, elements }) => {
  if (!isOpen) return null;

  const container = elements.find(el => el.type === 'container') || { x: 0, y: 0, width: 800, height: 600 };
  const children = elements.filter(el => el.id !== container.id);

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-[5000] bg-black/90 backdrop-blur-md overflow-auto flex flex-col"
      >
        <div className="flex sticky top-0 z-10 justify-between items-center p-4 border-b border-white/10 bg-black/50">
          <div className="flex gap-3 items-center">
            <div className="flex gap-1.5">
              <div className="w-3 h-3 rounded-full bg-red-500/50" />
              <div className="w-3 h-3 rounded-full bg-yellow-500/50" />
              <div className="w-3 h-3 rounded-full bg-green-500/50" />
            </div>
            <span className="ml-4 font-mono text-xs font-medium text-gray-500">live-preview-mode.html</span>
          </div>
          <button 
            onClick={onClose}
            className="flex gap-2 items-center px-4 py-2 text-sm font-bold text-white rounded-xl transition-all bg-white/10 hover:bg-white/20"
          >
            <X size={16} /> Exit Preview
          </button>
        </div>

        <div className="flex flex-1 justify-center items-start p-12 min-h-screen">
          <div 
            className={`relative shadow-[0_0_100px_rgba(0,0,0,0.5)] border border-white/5 ${container.style}`}
            style={{ 
              width: `${container.width}px`, 
              height: `${container.height}px`,
              minWidth: `${container.width}px`,
              minHeight: `${container.height}px`,
              marginTop: '40px'
            }}
          >
            {/* Browser Address Bar Simulation */}
            <div className="flex absolute right-0 left-0 -top-10 gap-4 items-center px-4 h-10 rounded-t-2xl border-t backdrop-blur-md bg-gray-900/80 border-x border-white/10">
               <div className="flex gap-1.5">
                  <div className="w-2.5 h-2.5 rounded-full bg-white/10" />
                  <div className="w-2.5 h-2.5 rounded-full bg-white/10" />
                  <div className="w-2.5 h-2.5 rounded-full bg-white/10" />
               </div>
               <div className="flex-1 bg-black/40 rounded-lg h-6 flex items-center px-3 text-[10px] text-gray-500 font-mono">
                  https://preview.aicanvas.io/design-01
               </div>
               <ExternalLink size={12} className="text-gray-600" />
            </div>

            {children.map(el => {
              const relX = el.x - container.x;
              const relY = el.y - container.y;
              
              const baseClasses = "absolute flex items-center transition-all";
              const specificClasses = 
                el.type === 'button' ? 'justify-center font-medium cursor-pointer hover:brightness-110 active:scale-95' :
                el.type === 'input' ? 'px-4' : 
                el.type === 'logo' ? 'gap-2 font-bold' : '';

              return (
                <div 
                  key={el.id}
                  className={`${baseClasses} ${specificClasses} ${el.style}`}
                  style={{ 
                    left: `${relX}px`, 
                    top: `${relY}px`, 
                    width: `${el.width}px`, 
                    height: `${el.height}px` 
                  }}
                >
                  {el.type === 'logo' && (
                    <div className="flex justify-center items-center w-8 h-8 text-white bg-indigo-500 rounded-lg">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-5 h-5"><path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"/></svg>
                    </div>
                  )}
                  {el.content}
                </div>
              );
            })}
          </div>
        </div>
      </motion.div>
    </AnimatePresence>
  );
};

export default function Editor() {
  const location = useLocation();
  const navigate = useNavigate();
  const scrollRef = useRef(null);
  const canvasRef = useRef(null);

  // --- 1. Data & Chat State ---
  const { prompt: initialPrompt } = location.state || { prompt: '' };
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  const [elements, setElements] = useState([]);
  const [libraryItems, setLibraryItems] = useState(LIBRARY_COMPONENTS);
  const [history, setHistory] = useState([]);
  const [showUndoToast, setShowUndoToast] = useState(false);

  // --- 2. Canvas State (Pan & Zoom) ---
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [isDragging, setIsDragging] = useState(false);
  const [dragThresholdMet, setDragThresholdMet] = useState(false);
  const [lastMousePos, setLastMousePos] = useState({ x: 0, y: 0 });
  
  // --- 3. Selection State ---
  const [selectedElementId, setSelectedElementId] = useState(null);
  const [selectedElementIds, setSelectedElementIds] = useState([]);
  const [isSpacePressed, setIsSpacePressed] = useState(false);
  const [marqueeStart, setMarqueeStart] = useState(null);
  const [marqueeEnd, setMarqueeEnd] = useState(null);
  const [mouseDownOnElement, setMouseDownOnElement] = useState(false);
  const [contextMenu, setContextMenu] = useState(null);
  const [activeTab, setActiveTab] = useState('chat');
  const [activeTool, setActiveTool] = useState('move'); // 'move', 'hand', 'scale'
  const [dragSelectEnabled, setDragSelectEnabled] = useState(false);
  const [copied, setCopied] = useState(false);

  // --- 5. Derived State ---
  const [showOnlyDisplay, setShowOnlyDisplay] = useState(false);

  const selectedElement = elements.find(el => el.id === selectedElementId);
  const selectedElements = elements.filter(el => selectedElementIds.includes(el.id));

  // --- 5. Keyboard Shortcuts & Browser Lock ---
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.code === 'Space') setIsSpacePressed(true);
      // Don't trigger shortcuts if typing in an input or textarea
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;

      const step = e.shiftKey ? 10 : 1;

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedElementId) {
          deleteElement(selectedElementId);
        } else if (selectedElementIds.length > 0) {
          deleteElements(selectedElementIds);
        }
      } else if (e.key === 'd' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        if (selectedElementId) {
          const el = elements.find(item => item.id === selectedElementId);
          if (el) {
            const newId = `${el.type}-${Date.now()}`;
            setElements(prev => [...prev, { ...el, id: newId, x: el.x + 24, y: el.y + 24 }]);
            setSelectedElementId(newId);
          }
        } else if (selectedElementIds.length > 0) {
          const newElements = elements
            .filter(el => selectedElementIds.includes(el.id))
            .map(el => ({ ...el, id: `${el.type}-${Date.now()}-${Math.random()}`, x: el.x + 24, y: el.y + 24 }));
          setElements(prev => [...prev, ...newElements]);
          setSelectedElementIds(newElements.map(el => el.id));
        }
      } else if (e.key === 'Escape') {
        setSelectedElementId(null);
        setSelectedElementIds([]);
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
      } else if (e.key === 'z' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        undo();
      } else if (e.key === 'v') {
        setActiveTool('move');
      } else if (e.key === 'h') {
        setActiveTool('hand');
      } else if (e.key === 's') {
        setDragSelectEnabled(prev => !prev);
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

  // --- 6. Initialization ---
  useEffect(() => {
    if (initialPrompt) {
      setMessages([{ role: 'user', content: initialPrompt }]);
      setIsTyping(true);

      setTimeout(() => {
        setIsTyping(false);
        setMessages(prev => [...prev, { 
          role: 'ai', 
          content: "I've generated a fully interactive design based on your prompt. You can now click on any component to move or resize it, just like in Figma!" 
        }]);

        // Generate individual elements instead of one big HTML string
        const initialElements = [
          {
            id: 'container-1',
            type: 'container',
            x: 0,
            y: 0,
            width: 900,
            height: 600,
            content: '',
            style: 'bg-slate-900 overflow-hidden',
            locked: true
          },
          {
            id: 'logo-1',
            type: 'logo',
            parentId: 'container-1',
            x: 40,
            y: 30,
            width: 120,
            height: 40,
            content: 'AI.Design',
            style: 'text-white',
            locked: false
          },
          {
            id: 'headline-1',
            type: 'text',
            parentId: 'container-1',
            x: 200,
            y: 200,
            width: 500,
            height: 120,
            content: initialPrompt.substring(0, 50) + '...',
            style: 'text-4xl md:text-5xl font-extrabold text-white bg-clip-text text-transparent bg-gradient-to-r from-blue-400 to-purple-400',
            locked: false
          },
          {
            id: 'subtext-1',
            type: 'text',
            parentId: 'container-1',
            x: 250,
            y: 330,
            width: 400,
            height: 60,
            content: 'A modern, responsive design generated instantly using the power of AI. Fully customizable and ready to ship.',
            style: 'text-slate-400 text-sm',
            locked: false
          },
          {
            id: 'btn-1',
            type: 'button',
            parentId: 'container-1',
            x: 375,
            y: 420,
            width: 150,
            height: 50,
            content: 'Get Started',
            style: 'hover:scale-105 transition-transform',
            locked: false
          },
          {
            id: 'input-1',
            type: 'input',
            parentId: 'container-1',
            x: 250,
            y: 500,
            width: 400,
            height: 60,
            content: 'yourname@example.com',
            style: '',
            locked: false
          }
        ];
        setElements(centerDesign(initialElements));
      }, 2000);
    }
  }, [initialPrompt]);

  // Auto-scroll chat
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isTyping]);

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

  // --- Handlers ---
  const saveToHistory = () => {
    setHistory(prev => [...prev, [...elements]].slice(-30));
    setShowUndoToast(true);
    setTimeout(() => setShowUndoToast(false), 5000);
  };

  const undo = () => {
    if (history.length === 0) return;
    const lastState = history[history.length - 1];
    setElements(lastState);
    setHistory(prev => prev.slice(0, -1));
    setShowUndoToast(false);
  };

  // Perfectly center the initial design
  const centerDesign = (elementsArray) => {
    // Find the main container (usually the first one or the one with type 'container')
    const container = elementsArray.find(el => el.type === 'container') || elementsArray[0];
    if (!container) return elementsArray;

    const offsetX = container.width / 2;
    const offsetY = container.height / 2;

    return elementsArray.map(el => ({
      ...el,
      x: el.x - offsetX,
      y: el.y - offsetY
    }));
  };

  const handleSendMessage = () => {
    if (!input.trim()) return;
    setMessages(prev => [...prev, { role: 'user', content: input }]);
    setInput("");
    setIsTyping(true);
    setTimeout(() => {
      setIsTyping(false);
      setMessages(prev => [...prev, { role: 'ai', content: "I'm updating the design structure based on your feedback..." }]);
    }, 1500);
  };

  const updateElement = (id, updatesOrUpdater) => {
    setElements(prev => {
      const element = prev.find(el => el.id === id);
      if (!element) return prev;

      const updates = typeof updatesOrUpdater === 'function' ? updatesOrUpdater(element) : updatesOrUpdater;

      // Only move children if position is changing
      const dx = updates.x !== undefined ? updates.x - element.x : 0;
      const dy = updates.y !== undefined ? updates.y - element.y : 0;

      const updatesMap = { [id]: updates };

      // Recursively find all children and move them by the same delta
      const moveChildren = (parentId) => {
        prev.forEach(el => {
          if (el.parentId === parentId) {
            // Move child by same amount as parent
            updatesMap[el.id] = {
              ...(updatesMap[el.id] || {}),
              x: el.x + dx,  // Apply delta to current position
              y: el.y + dy   // Apply delta to current position
            };
            // Recursively move grandchildren
            moveChildren(el.id);
          }
        });
      };
      
      moveChildren(id);

      return prev.map(el => updatesMap[el.id] ? { ...el, ...updatesMap[el.id] } : el);
    });
  };

  const updateElements = (ids, updatesOrUpdater) => {
    setElements(prev => {
      const updatesMap = {};
      
      ids.forEach(id => {
        const element = prev.find(el => el.id === id);
        if (!element) return;
        
        const updates = typeof updatesOrUpdater === 'function' ? updatesOrUpdater(element) : updatesOrUpdater;
        updatesMap[id] = { ...(updatesMap[id] || {}), ...updates };

        // Only calculate delta for position changes
        const dx = updates.x !== undefined ? updates.x - element.x : 0;
        const dy = updates.y !== undefined ? updates.y - element.y : 0;

        if (dx !== 0 || dy !== 0) {
          // Move direct children only (not grandchildren, to avoid double movement)
          const moveChildren = (parentId) => {
            prev.forEach(el => {
              if (el.parentId === parentId && !ids.includes(el.id)) {
                updatesMap[el.id] = {
                  ...(updatesMap[el.id] || {}),
                  x: el.x + dx,
                  y: el.y + dy
                };
              }
            });
          };
          moveChildren(id);
        }
      });
      
      return prev.map(el => updatesMap[el.id] ? { ...el, ...updatesMap[el.id] } : el);
    });
  };

  const deleteElement = (id) => {
    saveToHistory();
    const idsToDelete = [id];
    
    // Find all children recursively
    const findChildren = (parentId) => {
      elements.forEach(el => {
        if (el.parentId === parentId) {
          idsToDelete.push(el.id);
          findChildren(el.id);
        }
      });
    };
    findChildren(id);

    const elToDelete = elements.find(el => el.id === id);
    if (elToDelete && elToDelete.fromLibrary) {
      setLibraryItems(prev => prev.filter(item => item.name !== elToDelete.fromLibrary));
    }
    
    setElements(prev => prev.filter(el => !idsToDelete.includes(el.id)));
    setSelectedElementId(null);
  };

  const deleteElements = (ids) => {
    saveToHistory();
    const idsToDelete = [...ids];
    
    // Find all children for each ID recursively
    const findChildren = (parentId) => {
      elements.forEach(el => {
        if (el.parentId === parentId && !idsToDelete.includes(el.id)) {
          idsToDelete.push(el.id);
          findChildren(el.id);
        }
      });
    };
    
    ids.forEach(id => findChildren(id));

    const libraryNamesToRemove = elements
      .filter(el => idsToDelete.includes(el.id) && el.fromLibrary)
      .map(el => el.fromLibrary);
    
    if (libraryNamesToRemove.length > 0) {
      setLibraryItems(prev => prev.filter(item => !libraryNamesToRemove.includes(item.name)));
    }
    
    setElements(prev => prev.filter(el => !idsToDelete.includes(el.id)));
    setSelectedElementIds([]);
    if (idsToDelete.includes(selectedElementId)) setSelectedElementId(null);
  };

  const bringToFront = (id) => {
    setElements(prev => {
      const element = prev.find(el => el.id === id);
      const rest = prev.filter(el => el.id !== id);
      return [...rest, element];
    });
  };

  const bringToFrontMultiple = (ids) => {
    setElements(prev => {
      const elementsToMove = prev.filter(el => ids.includes(el.id));
      const rest = prev.filter(el => !ids.includes(el.id));
      return [...rest, ...elementsToMove];
    });
  };

  const sendToBack = (id) => {
    setElements(prev => {
      const element = prev.find(el => el.id === id);
      const rest = prev.filter(el => el.id !== id);
      return [element, ...rest];
    });
  };

  const sendToBackMultiple = (ids) => {
    setElements(prev => {
      const elementsToMove = prev.filter(el => ids.includes(el.id));
      const rest = prev.filter(el => !ids.includes(el.id));
      return [...elementsToMove, ...rest];
    });
  };

  const snapToGrid = (id) => {
    setElements(prev => prev.map(el => {
      if (el.id !== id) return el;
      return {
        ...el,
        x: Math.round(el.x / 24) * 24,
        y: Math.round(el.y / 24) * 24
      };
    }));
  };

  const handleContextMenu = (e) => {
    e.preventDefault();
    const isElement = e.target.closest('.cursor-move');
    if (!isElement) return;

    // Get element ID from the closest .cursor-move
    // We can't easily get ID from DOM here without extra data-id, but we can find which element's bounding box contains the click
    const rect = canvasRef.current.getBoundingClientRect();
    const x = (e.clientX - rect.left - pan.x) / zoom;
    const y = (e.clientY - rect.top - pan.y) / zoom;

    const el = elements.find(item => 
      x >= item.x && x <= item.x + item.width && 
      y >= item.y && y <= item.y + item.height && 
      item.type !== 'container'
    );

    if (el) {
      setSelectedElementId(el.id);
      setContextMenu({ x: e.clientX, y: e.clientY, elementId: el.id });
    }
  };

  const addElement = (type) => {
    const newId = `${type}-${Date.now()}`;
    
    // Calculate spawn dimensions
    const width = type === 'container' ? 400 : 200;
    const height = type === 'container' ? 300 : 50;

    // Center of current viewport in world space
    const centerX = -pan.x / zoom;
    const centerY = -pan.y / zoom;

    // Snap to grid on creation
    const snapX = Math.round((centerX - (width / 2)) / 24) * 24;
    const snapY = Math.round((centerY - (height / 2)) / 24) * 24;

    // Auto-detect if element is inside a container
    let parentId = undefined;
    if (type !== 'container') {
      const containerElement = elements.find(el => 
        el.type === 'container' &&
        snapX >= el.x && snapX + width <= el.x + el.width &&
        snapY >= el.y && snapY + height <= el.y + el.height
      );
      if (containerElement) {
        parentId = containerElement.id;
      }
    }

    const newElement = {
      id: newId,
      type,
      x: snapX,
      y: snapY,
      width,
      height,
      content: type === 'text' ? 'New Text' : type === 'button' ? 'Click Me' : type === 'input' ? 'Placeholder' : '',
      style: type === 'button' ? 'bg-white text-slate-900 rounded-lg shadow-md' : type === 'text' ? 'text-white font-medium' : type === 'container' ? 'bg-slate-900/50 backdrop-blur-sm border border-white/10 rounded-2xl' : 'text-white',
      locked: false,
      ...(parentId && { parentId })
    };

    setElements(prev => [...prev, newElement]);
    setSelectedElementId(newId);
  };

  const addLibraryComponent = (libItem) => {
    const timestamp = Date.now();
    const mainId = `${libItem.type}-${timestamp}`;
    
    const centerX = -pan.x / zoom;
    const centerY = -pan.y / zoom;
    
    const offsetX = Math.round((centerX - (libItem.width / 2)) / 24) * 24;
    const offsetY = Math.round((centerY - (libItem.height / 2)) / 24) * 24;

    const newMainElement = {
      id: mainId,
      type: libItem.type,
      x: offsetX,
      y: offsetY,
      width: libItem.width,
      height: libItem.height,
      content: libItem.content || '',
      style: libItem.style,
      locked: false,
      fromLibrary: libItem.name
    };

    const childElements = (libItem.elements || []).map((el, idx) => ({
      ...el,
      id: `${el.type}-${timestamp}-${idx}`,
      parentId: mainId,
      x: offsetX + el.x,
      y: offsetY + el.y,
      locked: false
    }));

    setElements(prev => [...prev, newMainElement, ...childElements]);
    setSelectedElementId(mainId);
    setSelectedElementIds([mainId]);
  };

  const alignElements = (direction) => {
    if (selectedElementIds.length === 0 && !selectedElementId) return;
    
    const targetIds = selectedElementId ? [selectedElementId] : selectedElementIds;
    const selectedElements = elements.filter(el => targetIds.includes(el.id));
    
    if (selectedElements.length === 0) return;

    // Get the container for single-element alignment
    const container = elements.find(el => el.type === 'container');

    let minX, maxX, minY, maxY, centerX, centerY;

    if (targetIds.length === 1 && container) {
      // Align relative to container
      minX = container.x;
      maxX = container.x + container.width;
      minY = container.y;
      maxY = container.y + container.height;
      centerX = container.x + (container.width / 2);
      centerY = container.y + (container.height / 2);
    } else {
      // Align relative to selection bounding box
      minX = Math.min(...selectedElements.map(el => el.x));
      maxX = Math.max(...selectedElements.map(el => el.x + el.width));
      minY = Math.min(...selectedElements.map(el => el.y));
      maxY = Math.max(...selectedElements.map(el => el.y + el.height));
      centerX = (minX + maxX) / 2;
      centerY = (minY + maxY) / 2;
    }
    
    const updatesMap = {};

    const sortedElements = [...selectedElements].sort((a, b) => {
      if (direction === 'distribute-h') return a.x - b.x;
      if (direction === 'distribute-v') return a.y - b.y;
      return 0;
    });

    if (direction === 'distribute-h' && sortedElements.length > 2) {
      const totalWidth = sortedElements.reduce((sum, el) => sum + el.width, 0);
      const totalSpace = maxX - minX - totalWidth;
      const spacing = totalSpace / (sortedElements.length - 1);
      
      let currentX = minX;
      sortedElements.forEach((el, index) => {
        if (index === 0) {
          currentX += el.width + spacing;
          return;
        }
        updatesMap[el.id] = { x: currentX };
        currentX += el.width + spacing;
      });
    } else if (direction === 'distribute-v' && sortedElements.length > 2) {
      const totalHeight = sortedElements.reduce((sum, el) => sum + el.height, 0);
      const totalSpace = maxY - minY - totalHeight;
      const spacing = totalSpace / (sortedElements.length - 1);
      
      let currentY = minY;
      sortedElements.forEach((el, index) => {
        if (index === 0) {
          currentY += el.height + spacing;
          return;
        }
        updatesMap[el.id] = { y: currentY };
        currentY += el.height + spacing;
      });
    } else {
      targetIds.forEach(id => {
        const el = elements.find(item => item.id === id);
        if (!el) return;

        switch (direction) {
          case 'left': updatesMap[id] = { x: minX }; break;
          case 'right': updatesMap[id] = { x: maxX - el.width }; break;
          case 'top': updatesMap[id] = { y: minY }; break;
          case 'bottom': updatesMap[id] = { y: maxY - el.height }; break;
          case 'center-h': updatesMap[id] = { x: centerX - (el.width / 2) }; break;
          case 'center-v': updatesMap[id] = { y: centerY - (el.height / 2) }; break;
        }
      });
    }

    if (Object.keys(updatesMap).length > 0) {
      updateElements(Object.keys(updatesMap), (el) => updatesMap[el.id]);
    }
  };

  const handleMouseDown = (e) => {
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
    const dx = e.clientX - lastMousePos.x;
    const dy = e.clientY - lastMousePos.y;
    const distance = Math.sqrt(dx * dx + dy * dy);

    if (!dragThresholdMet && distance > 2) {
      setDragThresholdMet(true);
    }

    if (isDragging) {
      // Panning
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
    if (marqueeStart && marqueeEnd && dragThresholdMet) {
      // Finalize Marquee Selection
      const x1 = Math.min(marqueeStart.x, marqueeEnd.x);
      const y1 = Math.min(marqueeStart.y, marqueeEnd.y);
      const x2 = Math.max(marqueeStart.x, marqueeEnd.x);
      const y2 = Math.max(marqueeStart.y, marqueeEnd.y);

      const inSelection = elements.filter(el => {
        const elX2 = el.x + el.width;
        const elY2 = el.y + el.height;
        
        // Intersects selection logic:
        // Returns true if any part of the element is within the selection box
        return (
          el.x <= x2 && 
          elX2 >= x1 && 
          el.y <= y2 && 
          elY2 >= y1
        );
      });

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

  // Export Logic
  const generateReactCode = (elements) => {
    const container = elements.find(el => el.type === 'container') || { x: 0, y: 0, width: 800, height: 600 };
    const children = elements.filter(el => el.id !== container.id);

    const getElementJSX = (el) => {
      const relX = el.x - container.x;
      const relY = el.y - container.y;
      const classes = [
        'absolute',
        el.type === 'button' ? 'bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl font-medium transition-all' : '',
        el.type === 'input' ? 'px-4 py-3 bg-white/5 border border-white/10 rounded-xl text-gray-400 flex items-center' : '',
        el.style
      ].filter(Boolean).join(' ');

      const inlineStyle = `style={{ left: '${relX}px', top: '${relY}px', width: '${el.width}px', height: '${el.height}px' }}`;

      switch (el.type) {
        case 'logo':
          return `      <div ${inlineStyle} className="${classes} flex items-center gap-2 font-bold">
        <div className="flex justify-center items-center w-8 h-8 text-white bg-indigo-500 rounded-lg">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-5 h-5"><path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"/></svg>
        </div>
        <span>${el.content}</span>
      </div>`;
        case 'text':
          return `      <div ${inlineStyle} className="${classes}">${el.content}</div>`;
        case 'button':
          return `      <button ${inlineStyle} className="${classes}">${el.content}</button>`;
        case 'input':
          return `      <div ${inlineStyle} className="${classes}">${el.content}</div>`;
        default:
          return `      <div ${inlineStyle} className="${classes}">${el.content}</div>`;
      }
    };

    const componentCode = `
import React from 'react';

/**
 * Generated by AI Canvas
 * A modern, responsive component built with React and Tailwind CSS.
 */
const GeneratedComponent = () => {
  return (
    <div className="relative overflow-hidden ${container.style}" style={{ width: '${container.width}px', height: '${container.height}px' }}>
${children.map(el => getElementJSX(el)).join('\n')}
    </div>
  );
};

export default GeneratedComponent;
`.trim();

    return componentCode;
  };

  const handleExportCode = () => {
    const code = generateReactCode(elements);
    navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="flex overflow-hidden h-screen font-sans text-gray-100 select-none bg-gray-950 selection:bg-indigo-500/30">
      
      {/* =================================================================
           LEFT SIDE: CHAT INTERFACE (Fixed width)
      ================================================================= */}
      <div className="flex z-20 flex-col w-96 bg-gray-900 border-r border-gray-800 shadow-2xl">
        
        {/* Header with Tabs */}
        <div className="bg-gray-900 border-b border-gray-800 shadow-sm">
          <div className="flex gap-3 items-center px-4 h-14">
            <button 
              onClick={() => navigate('/')} 
              className="p-2 text-gray-400 rounded-lg transition-colors hover:text-white hover:bg-gray-800"
            >
              <ArrowLeft size={18} />
            </button>
            <h1 className="text-sm font-semibold text-white">Editor & Chat</h1>
          </div>
          
          <div className="flex px-4 pb-0">
            <button 
              onClick={() => setActiveTab('chat')}
              className={`flex-1 py-2 text-xs font-medium border-b-2 transition-all ${activeTab === 'chat' ? 'border-indigo-500 text-white' : 'border-transparent text-gray-500 hover:text-gray-300'}`}
            >
              Chat
            </button>
            <button 
              onClick={() => setActiveTab('library')}
              className={`flex-1 py-2 text-xs font-medium border-b-2 transition-all ${activeTab === 'library' ? 'border-indigo-500 text-white' : 'border-transparent text-gray-500 hover:text-gray-300'}`}
            >
              Library
            </button>
            <button 
              onClick={() => setActiveTab('layers')}
              className={`flex-1 py-2 text-xs font-medium border-b-2 transition-all ${activeTab === 'layers' ? 'border-indigo-500 text-white' : 'border-transparent text-gray-500 hover:text-gray-300'}`}
            >
              Layers
            </button>
          </div>
        </div>

        {/* Tab Content */}
        <div className="flex overflow-hidden flex-col flex-1">
          {activeTab === 'chat' ? (
            <>
              {/* Messages List */}
              <div ref={scrollRef} className="overflow-y-auto flex-1 p-4 scrollbar-thin scrollbar-thumb-gray-700 scrollbar-track-transparent">
                {messages.map((msg, idx) => (
                  <ChatMessage key={idx} role={msg.role} content={msg.content} />
                ))}
                {isTyping && (
                  <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex gap-3 mb-6">
                    <div className="flex justify-center items-center w-8 h-8 bg-indigo-600 rounded-full">
                      <Bot size={16} className="text-white" />
                    </div>
                    <div className="flex gap-1 items-center p-3 bg-gray-800 rounded-2xl rounded-tl-none border border-gray-700">
                      <div className="w-1.5 h-1.5 bg-gray-400 rounded-full animate-bounce"></div>
                      <div className="w-1.5 h-1.5 bg-gray-400 rounded-full animate-bounce delay-75"></div>
                      <div className="w-1.5 h-1.5 bg-gray-400 rounded-full animate-bounce delay-150"></div>
                    </div>
                  </motion.div>
                )}
              </div>

              {/* Chat Input */}
              <div className="p-4 bg-gray-900 border-t border-gray-800">
                <div className="relative">
                  <textarea
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && (e.preventDefault(), handleSendMessage())}
                    placeholder="Type instructions..."
                    className="py-3 pr-12 pl-4 w-full h-12 text-sm text-gray-200 rounded-xl border border-gray-800 resize-none select-text bg-gray-950 focus:outline-none focus:ring-1 focus:ring-indigo-500 scrollbar-none placeholder:text-gray-600"
                  />
                  <button 
                    onClick={handleSendMessage}
                    disabled={!input.trim()}
                    className="absolute right-2 top-2 p-1.5 bg-indigo-600 rounded-lg text-white hover:bg-indigo-500 disabled:opacity-50 disabled:hover:bg-indigo-600 transition-colors"
                  >
                    <Send size={14} />
                  </button>
                </div>
              </div>
            </>
          ) : activeTab === 'library' ? (
            <div className="overflow-y-auto flex-1 p-4 space-y-4 scrollbar-thin scrollbar-thumb-gray-800">
              <div className="flex gap-2 items-center px-1 pb-2">
                <Search size={14} className="text-gray-600" />
                <input 
                  type="text" 
                  placeholder="Search assets..." 
                  className="bg-transparent border-none text-[11px] text-gray-400 focus:outline-none w-full select-text"
                />
              </div>
              
              <div className="grid grid-cols-1 gap-3">
                {libraryItems.map((item) => (
                  <button
                    key={item.name}
                    onClick={() => addLibraryComponent(item)}
                    className="flex overflow-hidden relative flex-col w-full text-left rounded-2xl border transition-all group bg-gray-800/40 border-white/5 hover:border-indigo-500/50"
                  >
                    <div className="flex justify-center items-center p-4 w-full h-24 bg-gray-950/50">
                      {/* Mini preview of the component */}
                      <div className={`w-full h-full rounded border border-white/10 ${item.style} transform scale-[0.25] origin-center flex items-center justify-center text-white text-[40px] font-bold`}>
                        {item.name.charAt(0)}
                      </div>
                    </div>
                    <div className="flex justify-between items-center p-3">
                      <div>
                        <div className="text-[11px] font-bold text-white group-hover:text-indigo-400 transition-colors">{item.name}</div>
                        <div className="text-[9px] text-gray-500 uppercase tracking-tighter">{item.type}</div>
                      </div>
                      <Plus size={14} className="text-gray-600 group-hover:text-white" />
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="overflow-y-auto flex-1 p-4 space-y-1 scrollbar-thin scrollbar-thumb-gray-800">
              {elements.slice().reverse().map((el) => (
                <button
                  key={el.id}
                  onClick={() => setSelectedElementId(el.id)}
                  className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg transition-all ${selectedElementId === el.id ? 'bg-indigo-500/10 text-indigo-400 border border-indigo-500/20' : 'text-gray-400 hover:bg-white/5 hover:text-white'}`}
                >
                  <div className="p-1.5 bg-gray-800 rounded">
                    {el.type === 'container' ? <Square size={12} /> : el.type === 'text' ? <Type size={12} /> : el.type === 'button' ? <MousePointer2 size={12} /> : <Grid size={12} />}
                  </div>
                  <span className="text-xs font-medium truncate">
                    {el.content || el.type.charAt(0).toUpperCase() + el.type.slice(1)}
                  </span>
                  {el.locked && <Lock size={10} className="ml-auto text-gray-600" />}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* =================================================================
           RIGHT SIDE: INFINITE CANVAS
      ================================================================= */}
      <div 
        ref={canvasRef}
        className={`relative flex-1 bg-[radial-gradient(#2d3748_1px,transparent_1px)] [background-size:24px_24px] overflow-hidden ${
          activeTool === 'move' ? 'cursor-default' : 
          activeTool === 'hand' ? (isDragging ? 'cursor-grabbing' : 'cursor-grab') : 
          'cursor-default'
        }`}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onContextMenu={handleContextMenu}
      >
        {/* Canvas Content */}
        <motion.div
          animate={{ 
            x: pan.x, 
            y: pan.y, 
            scale: zoom
          }}
          transition={{ type: 'just' }}
          className="relative w-0 h-0" // Origin point
        >
          {elements
            .filter(el => !showOnlyDisplay || el.type === 'container')
            .map((el, index) => (
              <CanvasElement 
                key={el.id}
                element={el}
                isSelected={selectedElementIds.includes(el.id)}
                onSelect={(id) => {
                  setSelectedElementId(id);
                  setSelectedElementIds([id]);
                }}
                onUpdate={updateElement}
                zoom={zoom}
                activeTool={activeTool}
                index={index}
                allElements={elements}
              />
            ))}

          {/* Selection Marquee Box */}
           {marqueeStart && marqueeEnd && (
             <div 
               className="absolute border border-indigo-500 bg-indigo-500/10 pointer-events-none z-[1000]"
               style={{
                 left: Math.min(marqueeStart.x, marqueeEnd.x),
                 top: Math.min(marqueeStart.y, marqueeEnd.y),
                 width: Math.abs(marqueeEnd.x - marqueeStart.x),
                 height: Math.abs(marqueeEnd.y - marqueeStart.y)
               }}
             />
           )}

           {/* Selection Toolbar (Floating above selected element) */}
          <AnimatePresence>
            {selectedElementId && selectedElement && (
              <motion.div 
                initial={{ opacity: 0, y: 10, scale: 0.95 }}
                animate={{ 
                  opacity: 1, 
                  y: 0, 
                  scale: 1,
                  // Inverse scale the toolbar so it stays 1:1 visually regardless of zoom
                  transform: `translate(-50%, 0) scale(${1/zoom})`,
                  left: selectedElement.x + (selectedElement.width / 2),
                  top: selectedElement.y - (70 / zoom) // Position consistently above the element
                }}
                transition={{ type: 'just' }}
                exit={{ opacity: 0, y: 10, scale: 0.95 }}
                style={{ transformOrigin: 'center bottom' }}
                className="flex absolute z-[5000] items-center p-1 whitespace-nowrap bg-gray-900 rounded-xl border border-gray-700 shadow-2xl"
              >
                <button 
                  className="flex items-center gap-2 px-3 py-1.5 hover:bg-gray-700 rounded text-xs text-gray-300 hover:text-white transition-colors"
                  onClick={(e) => { e.stopPropagation(); updateElement(selectedElement.id, { locked: !selectedElement.locked }); }}
                >
                  {selectedElement.locked ? <Unlock size={14} className="text-indigo-400" /> : <Lock size={14} />}
                  <span>{selectedElement.locked ? 'Unlock' : 'Lock'}</span>
                </button>
                <div className="mx-1 w-px h-4 bg-gray-600"></div>
                <button 
                  className="flex items-center gap-2 px-3 py-1.5 hover:bg-gray-700 rounded text-xs text-gray-300 hover:text-white transition-colors"
                  onClick={(e) => { e.stopPropagation(); }}
                >
                  <ImageIcon size={14} />
                  <span>Edit Styles</span>
                </button>
                <div className="mx-1 w-px h-4 bg-gray-600"></div>
                <button 
                  className="flex items-center gap-2 px-3 py-1.5 hover:bg-gray-700 rounded text-xs text-gray-300 hover:text-white transition-colors"
                  onClick={(e) => { e.stopPropagation(); handleExportCode(); }}
                >
                  {copied ? <Check size={14} className="text-green-400"/> : <Code size={14} />}
                  <span>{copied ? 'Copied' : 'Export Code'}</span>
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>

        {/* Floating Bottom Toolbar */}
        <div className="flex absolute bottom-8 left-1/2 z-[3000] gap-2 items-center p-2 rounded-2xl border shadow-2xl backdrop-blur-xl -translate-x-1/2 bg-gray-900/80 border-white/10">
          <div className="flex gap-1 items-center pr-2 border-r border-white/10">
            <button 
              onClick={() => setActiveTool('move')}
              className={`p-2.5 rounded-xl transition-all group relative ${activeTool === 'move' ? 'bg-indigo-600 text-white' : 'text-gray-400 hover:text-white hover:bg-white/10'}`}
              title="Move Tool (V)"
            >
              <MousePointer2 size={20} />
            </button>
            <button 
              onClick={() => setActiveTool('hand')}
              className={`p-2.5 rounded-xl transition-all group relative ${activeTool === 'hand' ? 'bg-indigo-600 text-white' : 'text-gray-400 hover:text-white hover:bg-white/10'}`}
              title="Hand Tool (H)"
            >
              <Hand size={20} />
            </button>
            <div className="mx-1 w-px h-4 bg-white/10" />
            <button 
              onClick={() => setDragSelectEnabled(!dragSelectEnabled)}
              className={`p-2.5 rounded-xl transition-all group relative ${dragSelectEnabled ? 'bg-indigo-600 text-white' : 'text-gray-400 hover:text-white hover:bg-white/10'}`}
              title="Drag Select (S)"
            >
              <Box size={20} className={dragSelectEnabled ? 'text-white' : 'text-gray-400'} />
            </button>
          </div>

          <div className="flex gap-1 items-center pr-2 border-r border-white/10">
            <button 
              onClick={() => addElement('container')}
              className="p-2.5 text-gray-400 hover:text-white hover:bg-white/10 rounded-xl transition-all group relative"
              title="Add Container"
            >
              <Square size={20} />
            </button>
            <button 
              onClick={() => addElement('text')}
              className="p-2.5 text-gray-400 hover:text-white hover:bg-white/10 rounded-xl transition-all group relative"
              title="Add Text"
            >
              <Type size={20} />
            </button>
            <button 
              onClick={() => addElement('button')}
              className="p-2.5 text-gray-400 hover:text-white hover:bg-white/10 rounded-xl transition-all group relative"
              title="Add Button"
            >
              <MousePointer2 size={20} />
            </button>
            <button 
              onClick={() => addElement('input')}
              className="p-2.5 text-gray-400 hover:text-white hover:bg-white/10 rounded-xl transition-all group relative"
              title="Add Input Field"
            >
              <Minus size={20} className="rounded-sm border-2 border-current scale-75" />
            </button>
          </div>
          
          <div className="flex gap-1 items-center px-1">
            <button 
              onClick={undo}
              disabled={history.length === 0}
              className={`p-2.5 rounded-xl transition-all ${history.length === 0 ? 'text-gray-700 cursor-not-allowed' : 'text-gray-400 hover:text-white hover:bg-white/10'}`}
              title="Undo (Ctrl+Z)"
            >
              <RotateCcw size={20} />
            </button>
            <div className="mx-1 w-px h-4 bg-white/10" />
            <button 
              onClick={() => setZoom(prev => Math.min(prev + 0.1, 5))}
              className="p-2.5 text-gray-400 hover:text-white hover:bg-white/10 rounded-xl transition-all"
            >
              <ZoomIn size={20} />
            </button>
            <button 
              onClick={() => {
                setZoom(1);
                // Center the (0,0) origin in the canvas viewport
                const canvasWidth = window.innerWidth - 384; // Sidebar is 384px (w-96)
                const canvasHeight = window.innerHeight;
                setPan({ 
                  x: canvasWidth / 2, 
                  y: canvasHeight / 2 
                });
              }}
              className="text-[10px] font-mono text-gray-400 w-12 text-center hover:text-white hover:bg-white/5 py-1 rounded transition-all cursor-pointer"
              title="Reset Zoom & Center"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button 
              onClick={() => setZoom(prev => Math.max(prev - 0.1, 0.1))}
              className="p-2.5 text-gray-400 hover:text-white hover:bg-white/10 rounded-xl transition-all"
            >
              <ZoomOut size={20} />
            </button>
          </div>

          <div className="pl-2 border-l border-white/10">
            <button 
              onClick={() => {
                if (!document.fullscreenElement) {
                  document.documentElement.requestFullscreen();
                } else {
                  document.exitFullscreen();
                }
              }}
              className="p-2.5 text-gray-400 hover:text-white hover:bg-white/10 rounded-xl transition-all"
              title="Toggle Fullscreen"
            >
              <Maximize2 size={20} />
            </button>
          </div>
        </div>

        {/* Canvas Controls (Top Right) */}
        <motion.div 
          animate={{ right: (selectedElementId || selectedElementIds.length > 0) ? 350 : 24 }}
          transition={{ type: 'spring', damping: 25, stiffness: 200 }}
          className="flex absolute top-6 z-[3000] gap-3"
        >
          <div className="flex gap-2 items-center">
            <button 
              className="flex items-center gap-2 px-3 py-1.5 rounded-lg border bg-indigo-600 border-indigo-500 text-white hover:bg-indigo-500 transition-all shadow-lg shadow-indigo-500/20"
              title="Open Live Preview"
            >
              <Eye size={16} />
              <span className="text-xs font-medium">Live Preview</span>
            </button>

            <button 
              onClick={() => setShowOnlyDisplay(!showOnlyDisplay)}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border transition-all ${showOnlyDisplay ? 'bg-indigo-500/20 border-indigo-500/50 text-indigo-400' : 'bg-gray-800 border-white/10 text-gray-400 hover:text-white'}`}
              title={showOnlyDisplay ? "Show All Components" : "Show Display Only"}
            >
              {showOnlyDisplay ? <EyeOff size={16} /> : <Eye size="16" />}
              <span className="text-xs font-medium">{showOnlyDisplay ? "Display Mode" : "Full Edit"}</span>
            </button>
            <button 
              onClick={handleExportCode}
              className="flex gap-2 items-center px-4 py-2 font-medium text-white bg-indigo-600 rounded-xl shadow-lg transition-all hover:bg-indigo-500 shadow-indigo-500/20"
            >
              {copied ? <Check size={18} /> : <Code size={18} />}
              <span>{copied ? 'Copied!' : 'Export Code'}</span>
            </button>
          </div>
        </motion.div>

        {/* Undo Toast */}
        <AnimatePresence>
          {showUndoToast && history.length > 0 && (
            <motion.div
              initial={{ opacity: 0, y: 50, scale: 0.9 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 20, scale: 0.9 }}
              className="fixed bottom-24 left-1/2 -translate-x-1/2 z-[100] flex items-center gap-4 px-6 py-3 bg-gray-900 border border-white/10 rounded-2xl shadow-2xl"
            >
              <div className="flex gap-2 items-center text-sm text-gray-300">
                <Trash2 size={16} className="text-red-400" />
                <span>Item deleted</span>
              </div>
              <div className="w-px h-4 bg-gray-700" />
              <button
                onClick={undo}
                className="flex gap-2 items-center text-sm font-bold text-indigo-400 transition-colors hover:text-indigo-300"
              >
                <ArrowLeft size={16} />
                Undo
                <span className="text-[10px] bg-gray-800 px-1.5 py-0.5 rounded text-gray-500">Ctrl+Z</span>
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Footer Hint */}
        <motion.div 
          animate={{ right: (selectedElementId || selectedElementIds.length > 0) ? 350 : 24 }}
          transition={{ type: 'spring', damping: 25, stiffness: 200 }}
          className="absolute bottom-4 font-mono text-[10px] text-gray-600 pointer-events-none flex gap-4"
        >
           <span><span className="text-gray-400">Ctrl + Z</span> to Undo</span>
           <span><span className="text-gray-400">Space + Drag</span> to Pan</span>
           <span><span className="text-gray-400">Scroll</span> to Zoom</span>
           <span><span className="text-gray-400">Right-click</span> for Menu</span>
        </motion.div>

      </div>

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
              className="flex gap-3 items-center px-3 py-2 w-full text-xs text-gray-300 transition-colors hover:bg-indigo-600 hover:text-white"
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
              className="flex gap-3 items-center px-3 py-2 w-full text-xs text-gray-300 transition-colors hover:bg-indigo-600 hover:text-white"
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
              className="flex gap-3 items-center px-3 py-2 w-full text-xs text-gray-300 transition-colors hover:bg-indigo-600 hover:text-white"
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
              className="flex gap-3 items-center px-3 py-2 w-full text-xs text-gray-300 transition-colors hover:bg-indigo-600 hover:text-white"
            >
              <Layers size={14} className="rotate-180" />
              Send to Back
            </button>
            <div className="my-1 border-t border-gray-800" />
            <button 
              onClick={() => {
                deleteElement(contextMenu.elementId);
                setContextMenu(null);
              }}
              className="flex gap-3 items-center px-3 py-2 w-full text-xs text-red-400 transition-colors hover:bg-red-500 hover:text-white"
            >
              <Trash2 size={14} />
              Delete
              <span className="ml-auto text-[10px] opacity-50">Del</span>
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* =================================================================
           RIGHT SIDE: PROPERTIES PANEL
      ================================================================= */}
      <AnimatePresence>
        {(selectedElementId || selectedElementIds.length > 0) && (
          <PropertiesPanel 
            selectedElement={selectedElement}
            selectedElements={selectedElements}
            onUpdate={updateElement}
            onUpdateMultiple={updateElements}
            onDelete={deleteElement}
            onDeleteMultiple={deleteElements}
            onClose={() => {
              setSelectedElementId(null);
              setSelectedElementIds([]);
            }}
            onBringToFront={bringToFront}
            onBringToFrontMultiple={bringToFrontMultiple}
            onSendToBack={sendToBack}
            onSendToBackMultiple={sendToBackMultiple}
            onSnapToGrid={snapToGrid}
            onAlign={alignElements}
          />
        )}
      </AnimatePresence>
    </div>
  );
}