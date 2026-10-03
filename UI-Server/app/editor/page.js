'use client';

import { readNavState } from '@/lib/navState';
import { loadProject, saveProject, ensureProjectId } from '@/lib/project';
import { elementsFromPlan } from '@/lib/canvasFromPlan';
import PlanSheet from '@/components/blueprint/PlanSheet';
import CodeHandoff from './_components/CodeHandoff';
import { usePresence } from './_components/usePresence';


/**
 * Editor.jsx
 * ----------------------------------------
 * Excalidraw-style Editor with Chat & Infinite Canvas.
 * - Left: Chat Interface
 * - Right: Pannable/Zoomable Canvas
 */

import React, { useState, useEffect, useRef } from 'react';
import FileExplorer from '@/components/common/FileExplorer';
import { useRouter, usePathname } from 'next/navigation';
// --- Custom Styles for Scrollbars ---
const scrollbarStyles = `
  .scrollbar-none::-webkit-scrollbar {
    display: none;
  }
  .scrollbar-none {
    -ms-overflow-style: none;
    scrollbar-width: none;
  }
`;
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
  Hand,
  Monitor,
  Smartphone,
  Tablet,
  Laptop,
  Share2,
  Users,
  FileText,
  ArrowRight,
  Group,
  Ungroup,
  Droplets,
  Wand2,
  PlayCircle,
  FilePlus2,
  Pencil,
  CircleDashed
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import JSZip from 'jszip';
import { saveAs } from 'file-saver';
import ShareModal from '@/components/common/ShareModal';
import gsap from 'gsap';

// --- Effects & textures ---------------------------------------------
// Element-level visual effects (shadow, blur, opacity, blend mode) and
// flat texture overlays, rendered as an inline style merged onto the
// element's content div alongside its Tailwind classes and fill.
const TEXTURE_CSS = {
  dots: { backgroundImage: 'radial-gradient(rgba(255,255,255,0.35) 1px, transparent 1.5px)', backgroundSize: '10px 10px' },
  grid: {
    backgroundImage:
      'linear-gradient(rgba(255,255,255,0.14) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.14) 1px, transparent 1px)',
    backgroundSize: '22px 22px',
  },
  diagonal: { backgroundImage: 'repeating-linear-gradient(45deg, rgba(255,255,255,0.1) 0 2px, transparent 2px 11px)' },
  noise: {
    backgroundImage:
      "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='0.35'/%3E%3C/svg%3E\")",
    backgroundSize: '140px 140px',
  },
  grain: {
    backgroundImage:
      "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='turbulence' baseFrequency='0.65' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='0.5'/%3E%3C/svg%3E\")",
    backgroundSize: '90px 90px',
  },
};
export const TEXTURES = [
  { id: 'none', name: 'None' },
  { id: 'dots', name: 'Dots' },
  { id: 'grid', name: 'Grid' },
  { id: 'diagonal', name: 'Diagonal' },
  { id: 'noise', name: 'Noise' },
  { id: 'grain', name: 'Grain' },
];
export const BLEND_MODES = ['normal', 'multiply', 'screen', 'overlay', 'soft-light', 'difference', 'color-dodge'];

function effectsToStyle(effects) {
  if (!effects) return {};
  const style = {};
  if (effects.shadow?.enabled) {
    const s = effects.shadow;
    style.boxShadow = `${s.x ?? 0}px ${s.y ?? 4}px ${s.blur ?? 20}px ${s.spread ?? 0}px ${s.color || 'rgba(0,0,0,0.4)'}`;
  }
  if (effects.blur) style.filter = `blur(${effects.blur}px)`;
  if (effects.opacity !== undefined && effects.opacity !== null && effects.opacity !== 100) style.opacity = effects.opacity / 100;
  if (effects.blendMode && effects.blendMode !== 'normal') style.mixBlendMode = effects.blendMode;
  if (effects.texture && TEXTURE_CSS[effects.texture]) Object.assign(style, TEXTURE_CSS[effects.texture]);
  return style;
}

// --- GSAP animation presets -------------------------------------------
// Applied to an element's content div (never the draggable wrapper, so
// they never fight framer-motion's own x/y transform for dragging).
export const ANIM_PRESETS = {
  fadeIn: { name: 'Fade In', from: { opacity: 0 }, to: { opacity: 1 } },
  slideUp: { name: 'Slide Up', from: { opacity: 0, y: 36 }, to: { opacity: 1, y: 0 } },
  slideDown: { name: 'Slide Down', from: { opacity: 0, y: -36 }, to: { opacity: 1, y: 0 } },
  slideLeft: { name: 'Slide Left', from: { opacity: 0, x: 36 }, to: { opacity: 1, x: 0 } },
  slideRight: { name: 'Slide Right', from: { opacity: 0, x: -36 }, to: { opacity: 1, x: 0 } },
  scaleIn: { name: 'Scale In', from: { opacity: 0, scale: 0.82 }, to: { opacity: 1, scale: 1 } },
  bounce: { name: 'Bounce', from: { opacity: 0, y: -22 }, to: { opacity: 1, y: 0 }, ease: 'bounce.out' },
  rotateIn: { name: 'Rotate In', from: { opacity: 0, rotate: -9, scale: 0.92 }, to: { opacity: 1, rotate: 0, scale: 1 } },
  pulse: { name: 'Pulse', from: { scale: 1 }, to: { scale: 1.045 }, yoyo: true, repeat: 1 },
};

export function playPresetAnimation(node, presetKey, opts = {}) {
  if (!node || !presetKey || presetKey === 'none') return;
  const preset = ANIM_PRESETS[presetKey];
  if (!preset) return;
  gsap.killTweensOf(node);
  gsap.fromTo(node, preset.from, {
    ...preset.to,
    duration: opts.duration ?? 0.6,
    delay: opts.delay ?? 0,
    ease: preset.ease || opts.ease || 'power3.out',
    repeat: preset.repeat ?? (opts.loop ? -1 : 0),
    yoyo: preset.yoyo ?? !!opts.loop,
  });
}

// The screens on the canvas: every frame that came from the plan, plus
// any top-level container added since. Passed on to Code.
const canvasScreens = (elements) =>
  elements
    .filter((el) => el.type === 'container' && !el.parentId)
    .map((el, i) => ({
      id: el.id,
      name: el.screen || `Screen ${i + 1}`,
      width: Math.round(el.width),
      height: Math.round(el.height),
      parts: elements.filter((c) => c.parentId === el.id).length,
      texts: elements.filter((c) => c.parentId === el.id && (c.type === 'text' || c.type === 'button')).map((c) => c.content).slice(0, 24),
    }));

// --- Chat Message Component ---
const ChatMessage = ({ role, content }) => (
  <motion.div 
    initial={{ opacity: 0, y: 10 }}
    animate={{ opacity: 1, y: 0 }}
    className={`flex gap-3 mb-6 ${role === 'user' ? 'flex-row-reverse' : ''}`}
  >
    <div className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
      role === 'ai' ? 'bg-[var(--c-main)]' : 'bg-gray-600'
    }`}>
      {role === 'ai' ? <Bot size={16} className="text-white" /> : <User size={16} className="text-white" />}
    </div>
    <div className={`p-3 rounded-2xl max-w-[85%] text-sm leading-relaxed shadow-md ${
      role === 'ai' 
        ? 'bg-gray-800 text-gray-200 rounded-tl-none border border-gray-700' 
        : 'bg-blue-600 text-white rounded-tr-none'
    }`}>
      {content}
    </div>
  </motion.div>
);

// --- Canvas Element Component ---
const CanvasElement = ({ element, isSelected, onSelect, onUpdate, zoom, index, activeTool, allElements = [], peerColor }) => {
  const { id, type, x, y, width, height, content, style, locked, customGradient, groupId, effects, animation } = element;
  const [resizeType, setResizeType] = useState(null); // 'nw', 'ne', 'sw', 'se', 'n', 's', 'e', 'w'
  const resizeStartRef = useRef({ mouseX: 0, mouseY: 0, width: 0, height: 0, x: 0, y: 0 });
  const contentRef = useRef(null);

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

    // Move every other member of this element's group by the same delta
    if (groupId) {
      allElements.forEach((mate) => {
        if (mate.id !== id && mate.groupId === groupId && !mate.locked) {
          onUpdate(mate.id, (prevEl) => ({ x: prevEl.x + dx, y: prevEl.y + dy }));
        }
      });
    }
  };

  // "On load" trigger: play once when this element enters the canvas
  // (first mount — including switching back to the page it lives on).
  useEffect(() => {
    if (animation?.trigger === 'load' && animation.preset && animation.preset !== 'none') {
      playPresetAnimation(contentRef.current, animation.preset, animation);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleResizeStart = (e, direction) => {
    if (locked) return;
    e.stopPropagation();
    setResizeType(direction);
    resizeStartRef.current = {
      mouseX: e.clientX,
      mouseY: e.clientY,
      width: width,
      height: height,
      x: x,
      y: y
    };
  };

  useEffect(() => {
    if (!resizeType || locked) return;

    const handleMouseMove = (e) => {
      const deltaX = (e.clientX - resizeStartRef.current.mouseX) / zoom;
      const deltaY = (e.clientY - resizeStartRef.current.mouseY) / zoom;
      
      onUpdate(id, () => {
        let newX = resizeStartRef.current.x;
        let newY = resizeStartRef.current.y;
        let newWidth = resizeStartRef.current.width;
        let newHeight = resizeStartRef.current.height;

        if (resizeType.includes('e')) newWidth = Math.max(20, resizeStartRef.current.width + deltaX);
        if (resizeType.includes('s')) newHeight = Math.max(20, resizeStartRef.current.height + deltaY);
        
        if (resizeType.includes('w')) {
          const potentialWidth = resizeStartRef.current.width - deltaX;
          if (potentialWidth > 20) {
            newWidth = potentialWidth;
            newX = resizeStartRef.current.x + deltaX;
          }
        }
        
        if (resizeType.includes('n')) {
          const potentialHeight = resizeStartRef.current.height - deltaY;
          if (potentialHeight > 20) {
            newHeight = potentialHeight;
            newY = resizeStartRef.current.y + deltaY;
          }
        }

        return { 
          x: newX,
          y: newY,
          width: newWidth, 
          height: newHeight 
        };
      }, false);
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
      // 'group' class is essential for group-hover sensitivity in nested elements
      className={`canvas-element absolute select-none group ${locked || activeTool !== 'move' ? 'cursor-default' : 'cursor-move'}`}
      style={{ 
        x, 
        y, 
        width: width, 
        height: height,
        zIndex: type === 'container' 
          ? (index + 100 + (isSelected ? 50 : 0)) 
          : (index + 500 + (isSelected ? 500 : 0)), 
        pointerEvents: (activeTool === 'hand') ? 'none' : 'auto'
      }}
      transition={{ type: 'just' }}
    >
      <div
        className={`w-full h-full relative ${isSelected ? (groupId ? 'ring-2 ring-purple-500 ring-dashed ring-offset-2 ring-offset-transparent' : 'ring-2 ring-blue-500 ring-offset-2 ring-offset-transparent') : ''}`}
        style={{ pointerEvents: 'auto', boxShadow: !isSelected && peerColor ? `0 0 0 2px ${peerColor}` : undefined }}
        onMouseEnter={() => {
          if (animation?.trigger === 'hover' && animation.preset && animation.preset !== 'none' && activeTool === 'move') {
            playPresetAnimation(contentRef.current, animation.preset, animation);
          }
        }}
      >
        <div
          ref={contentRef}
          data-anim-id={id}
          className={`w-full h-full ${style}`}
          style={{ ...(customGradient || {}), ...effectsToStyle(effects) }}
        >
          {/* Content Rendering */}
          {type === 'text' && (
            <div className={`flex flex-col w-full h-full pointer-events-none ${
              style.includes('text-center') ? 'justify-center items-center text-center' : 
              style.includes('text-right') ? 'justify-end items-end text-right' : 
              'justify-center items-start text-left'
            }`}>
              <div className="max-w-full leading-tight">
                {content}
              </div>
            </div>
          )}
          {type === 'button' && (
            <div className="flex items-center justify-center w-full h-full font-semibold pointer-events-none">
              {content}
            </div>
          )}
          {type === 'logo' && <span className="flex items-center justify-center w-full h-full text-xl font-bold tracking-tight pointer-events-none">{content}</span>}
          {type === 'input' && (
            <div className="flex flex-col justify-center w-full h-full px-4 pointer-events-none">
              <span className="text-[9px] uppercase font-bold mb-1 tracking-widest opacity-50">Input Label</span>
              <div className="text-sm font-medium truncate opacity-90">{content || 'Enter text here...'}</div>
            </div>
          )}
          {type === 'container' && <div className="w-full h-full pointer-events-none" />}
        </div>

        {/* Figma-like Label */}
        {isSelected && (
          <div
            className={`absolute -top-6 left-0 flex items-center gap-1 px-2 py-0.5 text-[10px] text-white font-bold rounded-t shadow-lg pointer-events-none whitespace-nowrap z-10 ${groupId ? 'bg-purple-500' : 'bg-blue-500'}`}
            style={{ transform: `scale(${1/zoom})`, transformOrigin: 'left bottom' }}
          >
            {groupId && <Group size={10} />}
            {type.charAt(0).toUpperCase() + type.slice(1)}
          </div>
        )}
        
        {/* Visual Lock Indicator */}
        {locked && (
          <div className="absolute transition-colors top-2 right-2 text-white/30 group-hover:text-white/60">
            <Lock size={12} />
          </div>
        )}

        {/* Resize Handles (8-point) */}
        {isSelected && !locked && (
          <>
            {/* Corners */}
            <div onMouseDown={(e) => handleResizeStart(e, 'nw')} className="absolute z-20 transition-transform bg-white border-2 border-blue-500 rounded-full shadow-md hover:scale-125" style={{ width: handleSize * 1.5, height: handleSize * 1.5, left: -(handleOffset * 1.5), top: -(handleOffset * 1.5), cursor: 'nw-resize' }} />
            <div onMouseDown={(e) => handleResizeStart(e, 'ne')} className="absolute z-20 transition-transform bg-white border-2 border-blue-500 rounded-full shadow-md hover:scale-125" style={{ width: handleSize * 1.5, height: handleSize * 1.5, right: -(handleOffset * 1.5), top: -(handleOffset * 1.5), cursor: 'ne-resize' }} />
            <div onMouseDown={(e) => handleResizeStart(e, 'sw')} className="absolute z-20 transition-transform bg-white border-2 border-blue-500 rounded-full shadow-md hover:scale-125" style={{ width: handleSize * 1.5, height: handleSize * 1.5, left: -(handleOffset * 1.5), bottom: -(handleOffset * 1.5), cursor: 'sw-resize' }} />
            <div onMouseDown={(e) => handleResizeStart(e, 'se')} className="absolute z-20 transition-transform bg-white border-2 border-blue-500 rounded-full shadow-md hover:scale-125" style={{ width: handleSize * 1.5, height: handleSize * 1.5, right: -(handleOffset * 1.5), bottom: -(handleOffset * 1.5), cursor: 'se-resize' }} />
            
            {/* Edges */}
            <div onMouseDown={(e) => handleResizeStart(e, 'n')} className="absolute z-20 transition-transform -translate-x-1/2 bg-white border-2 border-blue-500 rounded-full shadow-md left-1/2 hover:scale-125" style={{ width: handleSize * 1.2, height: handleSize * 1.2, top: -(handleOffset * 1.2), cursor: 'n-resize' }} />
            <div onMouseDown={(e) => handleResizeStart(e, 's')} className="absolute z-20 transition-transform -translate-x-1/2 bg-white border-2 border-blue-500 rounded-full shadow-md left-1/2 hover:scale-125" style={{ width: handleSize * 1.2, height: handleSize * 1.2, bottom: -(handleOffset * 1.2), cursor: 's-resize' }} />
            <div onMouseDown={(e) => handleResizeStart(e, 'w')} className="absolute z-20 transition-transform -translate-y-1/2 bg-white border-2 border-blue-500 rounded-full shadow-md top-1/2 hover:scale-125" style={{ width: handleSize * 1.2, height: handleSize * 1.2, left: -(handleOffset * 1.2), cursor: 'w-resize' }} />
            <div onMouseDown={(e) => handleResizeStart(e, 'e')} className="absolute z-20 transition-transform -translate-y-1/2 bg-white border-2 border-blue-500 rounded-full shadow-md top-1/2 hover:scale-125" style={{ width: handleSize * 1.2, height: handleSize * 1.2, right: -(handleOffset * 1.2), cursor: 'e-resize' }} />

            {/* Dimensions Label */}
            <div 
              className="absolute -bottom-10 left-1/2 -translate-x-1/2 px-2 py-1 bg-gray-900 border border-blue-500/50 text-[10px] text-blue-300 font-mono font-bold rounded shadow-2xl pointer-events-none whitespace-nowrap z-20"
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
  onAlign,
  onGroup,
  onUngroup
}) => {
  const [customFrom, setCustomFrom] = useState('#2563eb');
  const [customTo, setCustomTo] = useState('#0891b2');
  const [customRadius, setCustomRadius] = useState(8);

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
    { name: 'Glass Button', icon: <MousePointer2 size={12} />, style: 'backdrop-blur-lg bg-white/20 border border-white/30 shadow-lg rounded-full px-6 py-2 text-white font-medium' },
    { name: 'Neon', icon: <Sparkles size={12} />, style: 'shadow-[0_0_20px_rgba(37,99,235,0.5)] border-blue-500 bg-blue-500/10 text-blue-400' },
  ];

  return (
    <motion.div 
      initial={{ x: 320, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      exit={{ x: 320, opacity: 0 }}
      transition={{ type: 'spring', damping: 25, stiffness: 200 }}
      className="fixed right-6 top-6 bottom-6 z-50 flex flex-col w-80 bg-gray-900/90 backdrop-blur-xl border border-white/10 rounded-3xl shadow-[0_0_50px_rgba(0,0,0,0.5)] overflow-hidden"
    >
      <div className="flex items-center justify-between h-16 px-4 bg-gray-900 border-b border-gray-800">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
          <Maximize2 size={16} className="text-blue-400" />
          {isMulti ? `Selection (${selectedElements.length})` : 'Properties'}
        </h2>
        <div className="flex items-center gap-1">
           {!isMulti && (
             <>
               <button 
                 onClick={() => onUpdate(selectedElement.id, { locked: !selectedElement.locked })}
                 className={`p-1.5 rounded-lg transition-all ${selectedElement.locked ? 'text-blue-400 bg-blue-500/10' : 'text-gray-500 hover:text-white hover:bg-gray-800'}`}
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

      <div className="flex-1 p-4 space-y-6 overflow-x-hidden overflow-y-auto scrollbar-none" style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}>
        <style>{`
          .scrollbar-none::-webkit-scrollbar {
            display: none;
          }
        `}</style>
        
        {/* Alignment Tools */}
        {(isMulti || (selectedElement && selectedElement.type !== 'container')) && (
          <div className="space-y-3">
            <label className="text-[10px] uppercase font-bold text-gray-500 tracking-wider flex items-center gap-2">
              <Layout size={12} className="text-blue-400" /> Alignment
            </label>
            <div className="grid grid-cols-6 gap-1 p-1 border border-gray-800 rounded-xl bg-gray-950">
              <button onClick={() => onAlign('left')} className="p-2 text-gray-400 transition-all rounded-lg hover:text-white hover:bg-gray-800" title="Align Left"><AlignLeft size={14} /></button>
              <button onClick={() => onAlign('center-h')} className="p-2 text-gray-400 transition-all rounded-lg hover:text-white hover:bg-gray-800" title="Align Center Horizontal"><AlignCenter size={14} /></button>
              <button onClick={() => onAlign('right')} className="p-2 text-gray-400 transition-all rounded-lg hover:text-white hover:bg-gray-800" title="Align Right"><AlignRight size={14} /></button>
              <button onClick={() => onAlign('top')} className="p-2 text-gray-400 transition-all rounded-lg hover:text-white hover:bg-gray-800" title="Align Top"><AlignStartVertical size={14} /></button>
              <button onClick={() => onAlign('center-v')} className="p-2 text-gray-400 transition-all rounded-lg hover:text-white hover:bg-gray-800" title="Align Middle Vertical"><AlignCenterVertical size={14} /></button>
              <button onClick={() => onAlign('bottom')} className="p-2 text-gray-400 transition-all rounded-lg hover:text-white hover:bg-gray-800" title="Align Bottom"><AlignEndVertical size={14} /></button>
            </div>
            
            {isMulti && (
              <div className="grid grid-cols-2 gap-2">
                <button 
                  onClick={() => onAlign('distribute-h')} 
                  className="flex items-center justify-center gap-2 py-2 bg-gray-950 border border-gray-800 rounded-lg text-[11px] text-gray-400 hover:text-white hover:border-blue-500/50 transition-all"
                >
                  <AlignCenter className="rotate-90" size={12} />
                  Distribute H
                </button>
                <button 
                  onClick={() => onAlign('distribute-v')} 
                  className="flex items-center justify-center gap-2 py-2 bg-gray-950 border border-gray-800 rounded-lg text-[11px] text-gray-400 hover:text-white hover:border-blue-500/50 transition-all"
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
                className="flex items-center gap-2 px-3 py-2 bg-gray-950 border border-gray-800 rounded-lg text-[11px] text-gray-400 hover:text-white hover:border-blue-500/50 transition-all"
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
              className="w-full px-3 py-2 text-xs text-gray-300 capitalize border border-gray-800 rounded-lg appearance-none bg-gray-950 focus:outline-none focus:ring-1 focus:ring-[var(--c-main)]"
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
              <Type size={12} className="text-blue-400" /> Content
            </label>
            <textarea 
              value={selectedElement.content}
              onChange={(e) => onUpdate(selectedElement.id, { content: e.target.value })}
              className="w-full px-3 py-2 bg-gray-950 border border-gray-800 rounded-lg text-xs text-gray-300 focus:outline-none focus:ring-1 focus:ring-[var(--c-main)] min-h-[60px] resize-none"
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
            <div className="flex items-center justify-between">
              <span className="text-[10px] text-gray-500">Corner Radius</span>
              <span className="text-[10px] text-blue-400 font-mono">
                {!isMulti ? (
                  selectedElement.customGradient?.borderRadius || 
                  selectedElement.style?.match(/rounded-([a-z0-9-]+)/)?.[1] || 
                  (selectedElement.style?.includes('rounded') ? 'md' : 'none')
                ) : 'multiple'}
              </span>
            </div>

            {/* Range Slider and Number Input */}
            <div className="flex items-center gap-3 p-2 border rounded-lg bg-gray-950/50 border-gray-800/50">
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
                className="flex-1 h-1.5 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-blue-500"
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
                  className={`h-8 rounded border ${(!isMulti && (selectedElement.style?.includes(`rounded-${r}`) || (r === 'none' && !selectedElement.style?.includes('rounded') && !selectedElement.customGradient?.borderRadius))) ? 'bg-blue-500 border-blue-400' : 'bg-gray-950 border-gray-800'} text-[10px] text-white transition-all`}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[10px] text-gray-500">Shadow</span>
              <span className="text-[10px] text-blue-400 font-mono">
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
                  className={`h-8 rounded border ${!isMulti && selectedElement.style?.includes(`shadow-${s}`) ? 'bg-blue-500 border-blue-400' : 'bg-gray-950 border-gray-800'} text-[10px] text-white transition-all`}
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
                  { name: 'Blue', style: 'bg-gradient-to-br from-blue-600 to-cyan-700 text-white' },
                  { name: 'Sunset', style: 'bg-gradient-to-br from-orange-500 to-rose-600 text-white' },
                  { name: 'Ocean', style: 'bg-gradient-to-br from-cyan-500 to-blue-600 text-white' },
                  { name: 'Emerald', style: 'bg-gradient-to-br from-emerald-500 to-teal-600 text-white' },
                  { name: 'Royal', style: 'bg-gradient-to-br from-blue-600 to-cyan-600 text-white' },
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
              <div className="p-3 mt-4 space-y-3 border border-gray-800 rounded-xl bg-gray-950/50"> 
                <div className="flex items-center justify-between"> 
                  <span className="text-[10px] font-bold text-gray-500 uppercase tracking-wider">Custom Gradient</span> 
                  <div className="flex items-center gap-2"> 
                    {/* Live Preview */} 
                    <div 
                      className="w-12 h-5 border border-gray-700 rounded shadow-inner" 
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
                      className="text-[10px] text-blue-400 hover:text-blue-300 font-bold px-2 py-1 rounded hover:bg-blue-500/10 transition-colors" 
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
                    <div className="flex items-center gap-2 px-2 py-2 transition-colors border border-gray-800 rounded-lg bg-gray-950 focus-within:border-blue-500/50"> 
                      <input 
                        type="color" 
                        value={customFrom} 
                        onChange={(e) => setCustomFrom(e.target.value.toUpperCase())} 
                        className="w-5 h-5 p-0 border-0 rounded cursor-pointer" 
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
                    <div className="flex items-center gap-2 px-2 py-2 transition-colors border border-gray-800 rounded-lg bg-gray-950 focus-within:border-blue-500/50"> 
                      <input 
                        type="color" 
                        value={customTo} 
                        onChange={(e) => setCustomTo(e.target.value.toUpperCase())} 
                        className="w-5 h-5 p-0 border-0 rounded cursor-pointer" 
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
                  <div className="font-mono text-blue-400 break-all"> 
                    background: linear-gradient(to bottom right, {customFrom.toUpperCase()}, {customTo.toUpperCase()})
                  </div> 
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
              className="w-full px-3 py-2 text-xs text-gray-300 border border-gray-800 rounded-lg bg-gray-950 focus:outline-none focus:ring-1 focus:ring-[var(--c-main)]"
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
          {(isMulti || selectedElement?.groupId) && (
            <div className="flex gap-2">
              {isMulti && (
                <button
                  onClick={() => onGroup(selectedElements.map(el => el.id))}
                  className="flex items-center justify-center flex-1 gap-2 px-3 py-2 text-[10px] text-gray-400 transition-all border border-gray-800 rounded-lg bg-gray-950 hover:text-white hover:border-purple-500/50"
                >
                  <Group size={12} /> Group
                </button>
              )}
              {!isMulti && selectedElement?.groupId && (
                <button
                  onClick={() => onUngroup([selectedElement.id])}
                  className="flex items-center justify-center flex-1 gap-2 px-3 py-2 text-[10px] text-gray-400 transition-all border border-gray-800 rounded-lg bg-gray-950 hover:text-white"
                >
                  <Ungroup size={12} /> Ungroup
                </button>
              )}
            </div>
          )}
        </div>

        <EffectsSection selectedElement={selectedElement} selectedElements={selectedElements} isMulti={isMulti} onUpdate={onUpdate} onUpdateMultiple={onUpdateMultiple} />

        <AnimateSection selectedElement={selectedElement} selectedElements={selectedElements} isMulti={isMulti} onUpdate={onUpdate} onUpdateMultiple={onUpdateMultiple} />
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
          className="flex items-center justify-center w-full gap-2 px-4 py-2 text-xs font-semibold text-red-400 transition-all rounded-lg bg-red-500/10 hover:bg-red-500 hover:text-white"
        >
          <Trash2 size={14} />
          {isMulti ? `Delete ${selectedElements.length} Items` : 'Delete Component'}
        </button>
      </div>
    </motion.div>
  );
};

// --- Effects & Textures section (Properties Panel) --------------------
function EffectsSection({ selectedElement, selectedElements, isMulti, onUpdate, onUpdateMultiple }) {
  const effects = (isMulti ? selectedElements[0] : selectedElement)?.effects || {};
  const shadow = effects.shadow || { enabled: false, x: 0, y: 4, blur: 20, spread: 0, color: 'rgba(0,0,0,0.4)' };

  const apply = (patch) => {
    if (isMulti) {
      onUpdateMultiple(selectedElements.map((el) => el.id), (el) => ({ effects: { ...(el.effects || {}), ...patch } }));
    } else if (selectedElement) {
      onUpdate(selectedElement.id, (el) => ({ effects: { ...(el.effects || {}), ...patch } }));
    }
  };
  const applyShadow = (patch) => apply({ shadow: { ...shadow, ...patch } });

  return (
    <div className="space-y-3">
      <label className="text-[10px] uppercase font-bold text-gray-500 tracking-wider flex items-center gap-2">
        <Droplets size={12} /> Effects & Textures
      </label>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[10px] text-gray-500">
          <span>Opacity</span>
          <span className="text-gray-300">{effects.opacity ?? 100}%</span>
        </div>
        <input
          type="range"
          min={0}
          max={100}
          value={effects.opacity ?? 100}
          onChange={(e) => apply({ opacity: Number(e.target.value) })}
          className="w-full accent-[var(--c-main)]"
        />
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[10px] text-gray-500">
          <span>Blur</span>
          <span className="text-gray-300">{effects.blur ?? 0}px</span>
        </div>
        <input
          type="range"
          min={0}
          max={24}
          value={effects.blur ?? 0}
          onChange={(e) => apply({ blur: Number(e.target.value) })}
          className="w-full accent-[var(--c-main)]"
        />
      </div>

      <select
        value={effects.blendMode || 'normal'}
        onChange={(e) => apply({ blendMode: e.target.value })}
        className="w-full px-3 py-2 text-xs text-gray-300 capitalize border border-gray-800 rounded-lg bg-gray-950 focus:outline-none focus:ring-1 focus:ring-[var(--c-main)]"
      >
        {BLEND_MODES.map((m) => (
          <option key={m} value={m}>
            {m}
          </option>
        ))}
      </select>

      <div className="p-2.5 space-y-2 border border-gray-800 rounded-lg bg-gray-950/50">
        <button onClick={() => applyShadow({ enabled: !shadow.enabled })} className="flex items-center justify-between w-full text-[10px] text-gray-400">
          <span>Drop Shadow</span>
          <span className={`w-7 h-4 rounded-full relative transition-colors ${shadow.enabled ? 'bg-[var(--c-main)]' : 'bg-gray-700'}`}>
            <span className={`absolute top-0.5 w-3 h-3 bg-white rounded-full transition-all ${shadow.enabled ? 'left-3.5' : 'left-0.5'}`} />
          </span>
        </button>
        {shadow.enabled && (
          <div className="grid grid-cols-4 gap-1.5 pt-1">
            {['x', 'y', 'blur', 'spread'].map((k) => (
              <input
                key={k}
                type="number"
                value={shadow[k] ?? 0}
                onChange={(e) => applyShadow({ [k]: Number(e.target.value) })}
                placeholder={k}
                title={k}
                className="w-full px-1.5 py-1 text-[10px] text-center text-gray-300 border border-gray-800 rounded bg-gray-950 focus:outline-none"
              />
            ))}
            <input
              type="color"
              value={/^#/.test(shadow.color || '') ? shadow.color : '#000000'}
              onChange={(e) => applyShadow({ color: e.target.value })}
              className="w-full h-6 col-span-4 bg-transparent border border-gray-800 rounded cursor-pointer"
            />
          </div>
        )}
      </div>

      <div className="grid grid-cols-3 gap-1.5">
        {TEXTURES.map((t) => (
          <button
            key={t.id}
            onClick={() => apply({ texture: t.id === 'none' ? undefined : t.id })}
            className={`py-1.5 text-[10px] rounded-lg border transition-all ${
              (effects.texture || 'none') === t.id ? 'border-[var(--c-main)] text-white bg-[var(--c-main)]/10' : 'border-gray-800 text-gray-500 hover:text-gray-300 bg-gray-950'
            }`}
          >
            {t.name}
          </button>
        ))}
      </div>
    </div>
  );
}

// --- Animate section (Properties Panel) -------------------------------
// GSAP-backed entrance/hover presets. Previewed live via playPresetAnimation
// against the element's content div (data-anim-id), never the draggable
// wrapper, so a preview can never fight canvas dragging.
function AnimateSection({ selectedElement, selectedElements, isMulti, onUpdate, onUpdateMultiple }) {
  const animation = (isMulti ? selectedElements[0] : selectedElement)?.animation || {};

  const apply = (patch) => {
    if (isMulti) {
      onUpdateMultiple(selectedElements.map((el) => el.id), (el) => ({ animation: { ...(el.animation || {}), ...patch } }));
    } else if (selectedElement) {
      onUpdate(selectedElement.id, (el) => ({ animation: { ...(el.animation || {}), ...patch } }));
    }
  };

  const preview = () => {
    const ids = isMulti ? selectedElements.map((el) => el.id) : [selectedElement?.id];
    ids.filter(Boolean).forEach((id) => {
      const node = document.querySelector(`[data-anim-id="${id}"]`);
      playPresetAnimation(node, animation.preset, animation);
    });
  };

  return (
    <div className="space-y-3">
      <label className="text-[10px] uppercase font-bold text-gray-500 tracking-wider flex items-center gap-2">
        <Wand2 size={12} /> Animate
      </label>

      <div className="grid grid-cols-3 gap-1.5">
        <button
          onClick={() => apply({ preset: 'none' })}
          className={`py-2 text-[10px] rounded-lg border transition-all ${
            !animation.preset || animation.preset === 'none' ? 'border-[var(--c-main)] text-white bg-[var(--c-main)]/10' : 'border-gray-800 text-gray-500 hover:text-gray-300 bg-gray-950'
          }`}
        >
          None
        </button>
        {Object.entries(ANIM_PRESETS).map(([key, p]) => (
          <button
            key={key}
            onClick={() => apply({ preset: key })}
            className={`py-2 text-[10px] rounded-lg border transition-all ${
              animation.preset === key ? 'border-[var(--c-main)] text-white bg-[var(--c-main)]/10' : 'border-gray-800 text-gray-500 hover:text-gray-300 bg-gray-950'
            }`}
          >
            {p.name}
          </button>
        ))}
      </div>

      {animation.preset && animation.preset !== 'none' && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1 block">
              <span className="text-[10px] text-gray-500">Trigger</span>
              <select
                value={animation.trigger || 'load'}
                onChange={(e) => apply({ trigger: e.target.value })}
                className="w-full px-2 py-1.5 text-[10px] text-gray-300 border border-gray-800 rounded-lg bg-gray-950 focus:outline-none"
              >
                <option value="load">On load</option>
                <option value="hover">On hover</option>
              </select>
            </label>
            <label className="space-y-1 block">
              <span className="text-[10px] text-gray-500">Ease</span>
              <select
                value={animation.ease || 'power3.out'}
                onChange={(e) => apply({ ease: e.target.value })}
                className="w-full px-2 py-1.5 text-[10px] text-gray-300 border border-gray-800 rounded-lg bg-gray-950 focus:outline-none"
              >
                {['power3.out', 'power1.out', 'back.out(1.7)', 'elastic.out(1,0.5)', 'bounce.out', 'linear'].map((e) => (
                  <option key={e} value={e}>
                    {e}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1 block">
              <span className="text-[10px] text-gray-500">Duration {animation.duration ?? 0.6}s</span>
              <input
                type="range"
                min={0.1}
                max={2}
                step={0.1}
                value={animation.duration ?? 0.6}
                onChange={(e) => apply({ duration: Number(e.target.value) })}
                className="w-full accent-[var(--c-main)]"
              />
            </label>
            <label className="space-y-1 block">
              <span className="text-[10px] text-gray-500">Delay {animation.delay ?? 0}s</span>
              <input
                type="range"
                min={0}
                max={1.5}
                step={0.1}
                value={animation.delay ?? 0}
                onChange={(e) => apply({ delay: Number(e.target.value) })}
                className="w-full accent-[var(--c-main)]"
              />
            </label>
          </div>

          <div className="flex items-center justify-between">
            <button onClick={() => apply({ loop: !animation.loop })} className="flex items-center gap-2 text-[10px] text-gray-400">
              <span className={`w-7 h-4 rounded-full relative transition-colors ${animation.loop ? 'bg-[var(--c-main)]' : 'bg-gray-700'}`}>
                <span className={`absolute top-0.5 w-3 h-3 bg-white rounded-full transition-all ${animation.loop ? 'left-3.5' : 'left-0.5'}`} />
              </span>
              Loop
            </button>
            <button onClick={preview} className="flex items-center gap-1.5 px-3 py-1.5 text-[10px] font-medium text-white rounded-lg bg-[var(--c-main)] hover:brightness-110">
              <PlayCircle size={12} /> Preview
            </button>
          </div>
        </>
      )}
    </div>
  );
}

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
      { id: 'lib-btn', type: 'button', content: 'Join Waitlist', x: 740, y: 15, width: 120, height: 40, style: 'bg-blue-600 text-white rounded-full text-xs font-bold' }
    ]
  },
  {
    name: 'Feature Card',
    type: 'container',
    width: 350,
    height: 300,
    style: 'bg-gray-900 border border-white/5 rounded-3xl p-8 shadow-2xl overflow-hidden group',
    elements: [
      { id: 'lib-icon', type: 'container', x: 30, y: 30, width: 50, height: 50, style: 'bg-blue-500/20 rounded-2xl flex items-center justify-center border border-blue-500/30' },
      { id: 'lib-title', type: 'text', content: 'AI-Powered Workflow', x: 30, y: 100, width: 290, height: 40, style: 'text-xl font-bold text-white' },
      { id: 'lib-desc', type: 'text', content: 'Automate your design process with our intelligent canvas tools.', x: 30, y: 150, width: 290, height: 60, style: 'text-sm text-gray-400' },
      { id: 'lib-cta', type: 'button', content: 'Learn More', x: 30, y: 230, width: 100, height: 36, style: 'text-blue-400 font-semibold' }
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
      { id: 'lib-hero-tag', type: 'text', content: 'REIMAGINE CREATIVITY', x: 300, y: 80, width: 300, height: 24, style: 'text-blue-500 font-bold tracking-[0.2em] text-[10px]' },
      { id: 'lib-hero-tit', type: 'text', content: 'Design at the speed of thought.', x: 100, y: 120, width: 700, height: 120, style: 'text-6xl font-black text-white leading-tight' },
      { id: 'lib-hero-sub', type: 'text', content: 'The first AI-native canvas for modern product teams. Build, iterate, and deploy in seconds.', x: 200, y: 260, width: 500, height: 60, style: 'text-lg text-gray-400' },
      { id: 'lib-hero-btn1', type: 'button', content: 'Start Creating Free', x: 280, y: 360, width: 180, height: 50, style: 'bg-blue-600 text-white rounded-xl font-bold' },
      { id: 'lib-hero-btn2', type: 'button', content: 'Watch Demo', x: 480, y: 360, width: 140, height: 50, style: 'bg-white/10 text-white border border-white/10 rounded-xl font-bold' }
    ]
  },
  {
    name: 'Pricing Card',
    type: 'container',
    width: 350,
    height: 550,
    style: 'bg-gray-900 border border-blue-500/30 rounded-[40px] p-10 relative overflow-hidden',
    elements: [
      { id: 'lib-prc-bad', type: 'container', x: 230, y: 30, width: 90, height: 24, style: 'bg-blue-500 rounded-full flex items-center justify-center text-[10px] font-bold text-white' },
      { id: 'lib-prc-tit', type: 'text', content: 'Pro Plan', x: 40, y: 80, width: 200, height: 30, style: 'text-2xl font-bold text-white' },
      { id: 'lib-prc-val', type: 'text', content: '$49', x: 40, y: 130, width: 100, height: 60, style: 'text-5xl font-black text-white' },
      { id: 'lib-prc-per', type: 'text', content: '/month', x: 140, y: 160, width: 80, height: 20, style: 'text-gray-500 text-sm' },
      { id: 'lib-prc-dsc', type: 'text', content: 'Perfect for power users and small teams.', x: 40, y: 210, width: 270, height: 40, style: 'text-sm text-gray-400' },
      { id: 'lib-prc-f1', type: 'text', content: '✓ Unlimited Projects', x: 40, y: 280, width: 270, height: 24, style: 'text-sm text-gray-300' },
      { id: 'lib-prc-f2', type: 'text', content: '✓ Advanced AI Models', x: 40, y: 310, width: 270, height: 24, style: 'text-sm text-gray-300' },
      { id: 'lib-prc-f3', type: 'text', content: '✓ Custom Exports', x: 40, y: 340, width: 270, height: 24, style: 'text-sm text-gray-300' },
      { id: 'lib-prc-f4', type: 'text', content: '✓ Priority Support', x: 40, y: 370, width: 270, height: 24, style: 'text-sm text-gray-300' },
      { id: 'lib-prc-btn', type: 'button', content: 'Get Started Now', x: 40, y: 440, width: 270, height: 55, style: 'bg-blue-600 text-white rounded-2xl font-bold shadow-lg shadow-blue-500/20' }
    ]
  }
];

// --- Live Preview Overlay ---
const LivePreview = ({ onClose, elements }) => {
  const container = elements.find(el => el.type === 'container') || { id: 'fallback', x: 0, y: 0, width: 800, height: 600 };
  const children = elements.filter(el => el.id !== container.id);

  const deviceGroups = {
    mobile: {
      label: 'Mobile',
      icon: <Smartphone size={16} />,
      devices: {
        'iphone-15-pro': { width: 393, height: 852, label: 'iPhone 15 Pro' },
        'iphone-14': { width: 390, height: 844, label: 'iPhone 14' },
        'samsung-s24-ultra': { width: 312, height: 680, label: 'Samsung S24 Ultra' },
        'samsung-s23': { width: 360, height: 780, label: 'Samsung S23' },
        'pixel-8-pro': { width: 448, height: 998, label: 'Pixel 8 Pro' },
        'pixel-8': { width: 412, height: 915, label: 'Pixel 8' },
        'iphone-se': { width: 375, height: 667, label: 'iPhone SE' },
      }
    },
    tablet: {
      label: 'Tablet',
      icon: <Tablet size={16} />,
      devices: {
        'ipad-pro-12': { width: 1024, height: 1366, label: 'iPad Pro 12.9"' },
        'ipad-pro-11': { width: 834, height: 1194, label: 'iPad Pro 11"' },
        'ipad-air': { width: 820, height: 1180, label: 'iPad Air' },
        'ipad-mini': { width: 768, height: 1024, label: 'iPad Mini' },
        'samsung-tab-s9': { width: 800, height: 1280, label: 'Galaxy Tab S9' },
      }
    },
    laptop: {
      label: 'Laptop',
      icon: <Laptop size={16} />,
      devices: {
        'macbook-pro-16': { width: 1728, height: 1117, label: 'MacBook Pro 16"' },
        'macbook-pro-14': { width: 1512, height: 982, label: 'MacBook Pro 14"' },
        'macbook-air-15': { width: 1440, height: 932, label: 'MacBook Air 15"' },
        'macbook-air-13': { width: 1280, height: 832, label: 'MacBook Air 13"' },
        'windows-laptop-16': { width: 1600, height: 1000, label: 'Windows Laptop 16"' },
        'windows-laptop-15': { width: 1366, height: 768, label: 'Windows Laptop 15"' },
        'windows-laptop-14': { width: 1440, height: 900, label: 'Windows Laptop 14"' },
        'windows-laptop-13': { width: 1280, height: 720, label: 'Windows Laptop 13"' },
      }
    },
    desktop: {
      label: 'Desktop',
      icon: <Monitor size={16} />,
      devices: {
        'desktop-default': { width: container.width, height: container.height, label: 'Current Canvas' },
        'monitor-4k': { width: 3840, height: 2160, label: '4K Ultra HD' },
        'monitor-qhd': { width: 2560, height: 1440, label: 'QHD (2K)' },
        'monitor-1080p': { width: 1920, height: 1080, label: 'Full HD (1080p)' },
      }
    }
  };

  const [activeGroup, setActiveGroup] = useState('laptop');
  const [selectedDevice, setSelectedDevice] = useState('macbook-pro-16');
  const [fitToView, setFitToView] = useState(true);
  
  const currentDevice = deviceGroups[activeGroup].devices[selectedDevice] || deviceGroups.desktop.devices['desktop-default'];
  const contentScale = currentDevice.width / container.width;

  // Calculate fit scale
  const padding = 120; // total padding
  const availableWidth = typeof window !== 'undefined' ? window.innerWidth - padding : 1000;
  const availableHeight = typeof window !== 'undefined' ? window.innerHeight - padding - 100 : 800;
  
  const widthScale = availableWidth / currentDevice.width;
  const heightScale = availableHeight / currentDevice.height;
  const fitScale = Math.min(widthScale, heightScale, 1);
  
  const finalDeviceScale = fitToView ? fitScale : 1;

  return (
    <>
      <style>{scrollbarStyles}</style>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-[5000] bg-black/95 backdrop-blur-xl overflow-hidden flex flex-col"
      >
        {/* Header */}
        <div className="z-10 flex flex-col items-center justify-between gap-4 p-4 border-b backdrop-blur-md sm:flex-row border-white/10 bg-black/50">
          <div className="flex flex-col items-center w-full gap-4 lg:flex-row sm:w-auto">
            {/* Group Switcher */}
            <div className="flex max-w-full gap-1 p-1 overflow-x-auto border rounded-xl bg-white/5 border-white/10">
              {Object.entries(deviceGroups).map(([key, group]) => (
                <button
                  key={key}
                  onClick={() => {
                    setActiveGroup(key);
                    setSelectedDevice(Object.keys(group.devices)[0]);
                  }}
                  className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium transition-all whitespace-nowrap ${
                    activeGroup === key 
                      ? 'bg-[var(--c-main)] text-white shadow-lg shadow-[var(--c-main)]/20' 
                      : 'text-gray-400 hover:text-white hover:bg-white/5'
                  }`}
                >
                  {group.icon}
                  <span>{group.label}</span>
                </button>
              ))}
            </div>

            {/* Specific Device Selector */}
            <div className="flex items-center gap-2 px-2 py-1 border rounded-xl bg-white/5 border-white/10">
              <select 
                value={selectedDevice}
                onChange={(e) => setSelectedDevice(e.target.value)}
                className="bg-transparent text-xs text-white outline-none border-none cursor-pointer min-w-[120px]"
              >
                {Object.entries(deviceGroups[activeGroup].devices).map(([key, info]) => (
                  <option key={key} value={key} className="text-white bg-gray-900">
                    {info.label} ({info.width}x{info.height})
                  </option>
                ))}
              </select>
            </div>

            {/* Fit to View Toggle */}
            <button
              onClick={() => setFitToView(!fitToView)}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                fitToView 
                  ? 'bg-white/10 text-white border border-white/20' 
                  : 'text-gray-400 hover:text-white hover:bg-white/5'
              }`}
            >
              <Maximize2 size={14} />
              <span>{fitToView ? 'Scale: Fit' : 'Scale: 100%'}</span>
            </button>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden px-3 py-1.5 mr-4 font-mono text-xs rounded-lg border bg-black/40 border-white/5 text-gray-400 lg:block">
              {currentDevice.width}px × {currentDevice.height}px (Content: {(contentScale * 100).toFixed(0)}%)
            </div>
            <button 
              onClick={onClose}
              className="flex items-center gap-2 px-4 py-2 text-sm font-bold text-white text-red-400 transition-all border rounded-xl bg-red-500/20 hover:bg-red-500/30 border-red-500/20"
            >
              <X size={16} /> Exit
            </button>
          </div>
        </div>

        {/* Preview Area */}
        <div className="overflow-hidden flex-1 p-8 sm:p-12 bg-[#0a0a0a] flex justify-center items-center">
          <motion.div 
            layout
            transition={{ type: 'spring', damping: 25, stiffness: 200 }}
            style={{ 
              scale: finalDeviceScale,
              transformOrigin: 'center center'
            }}
          >
            <div
              className={`relative shadow-[0_0_100px_rgba(0,0,0,0.8)] border border-white/10 overflow-hidden ${container.style}`}
              style={{ 
                width: `${currentDevice.width}px`, 
                height: `${currentDevice.height}px`,
                backgroundColor: '#030712',
                borderRadius: activeGroup === 'mobile' ? '40px' : activeGroup === 'tablet' ? '24px' : activeGroup === 'laptop' ? '12px' : '0px'
              }}
            >
              {/* Device Frame Decorations */}
              {(activeGroup === 'mobile' || activeGroup === 'tablet') && (
                <>
                  <div className="absolute inset-0 pointer-events-none border-[10px] border-gray-800 rounded-[inherit] z-[6000]" />
                  {/* Side Buttons */}
                  <div className="absolute top-24 -left-1 w-1 h-12 bg-gray-700 rounded-r-sm z-[6001]" />
                  <div className="absolute top-40 -left-1 w-1 h-12 bg-gray-700 rounded-r-sm z-[6001]" />
                  <div className="absolute top-32 -right-1 w-1 h-16 bg-gray-700 rounded-l-sm z-[6001]" />
                  
                  {activeGroup === 'mobile' && (
                    <div className="absolute top-2 left-1/2 -translate-x-1/2 w-24 h-6 bg-black rounded-3xl flex items-center justify-center gap-2 z-[6001] border border-white/10">
                      <div className="w-8 h-1 bg-gray-800 rounded-full" />
                      <div className="w-1.5 h-1.5 bg-blue-900/50 rounded-full" />
                    </div>
                  )}
                </> 
              )}

              {/* Laptop Frame Specifics */}
              {activeGroup === 'laptop' && (
                <>
                  <div className="absolute inset-0 pointer-events-none border-[12px] border-gray-800 rounded-[inherit] z-[6000]" />
                  <div className="absolute bottom-0 left-0 right-0 h-8 bg-gray-800 pointer-events-none z-[6000]" />
                  <div className="absolute top-0 left-1/2 -translate-x-1/2 w-2 h-2 bg-gray-700 rounded-full mt-1.5 z-[6001]" />
                  {/* Laptop Bottom Bar (Base/Hinge) */}
                  <div className="absolute -bottom-2 -left-4 -right-4 h-3 bg-gradient-to-b from-gray-700 to-gray-900 rounded-b-xl z-[5999] shadow-2xl" />
                </>
              )}

              {/* Browser Address Bar */}
              {(activeGroup === 'desktop' || activeGroup === 'laptop') && (
                <div className={`flex absolute right-0 left-0 gap-4 items-center px-4 h-10 border-b backdrop-blur-md bg-gray-900/80 border-white/10 z-[6000] ${
                  activeGroup === 'laptop' ? 'top-[12px] left-[12px] right-[12px]' : 'top-0'
                }`}>
                   <div className="flex-1 bg-black/40 rounded-lg h-6 flex items-center px-3 text-[10px] text-gray-500 font-mono">
                      https://preview.aicanvas.io/design-01
                   </div>
                   <ExternalLink size={12} className="text-gray-600" />
                </div>
              )}

              {/* Scrollable Content Area */}
              <div className={`w-full h-full overflow-y-auto overflow-x-hidden scrollbar-none rounded-[inherit] ${
                 activeGroup === 'laptop' ? 'pt-[52px] px-[12px] pb-[40px]' : 
                 activeGroup === 'desktop' ? 'pt-10' : 
                 activeGroup === 'mobile' ? 'pt-12 px-[10px]' :
                 activeGroup === 'tablet' ? 'pt-[10px] px-[10px]' : ''
               }`}>
                <div 
                  className="relative"
                  style={{
                    width: `${currentDevice.width}px`,
                    height: `${container.height * contentScale}px`,
                  }}
                >
                  <div 
                    className="absolute top-0 left-0"
                    style={{
                      width: `${container.width}px`,
                      height: `${container.height}px`,
                      transform: `scale(${contentScale})`,
                      transformOrigin: 'top left'
                    }}
                  >
                  {children.map(el => {
                const relX = el.x - container.x;
                const relY = el.y - container.y;
                
                const baseClasses = "absolute flex items-center transition-all";
                const specificClasses = 
                  el.type === 'button' ? 'justify-center font-medium cursor-pointer active:scale-95' :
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
                      <div className="flex items-center justify-center w-8 h-8 text-white bg-blue-500 rounded-lg">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-5 h-5"><path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"/></svg>
                      </div>
                    )}
                    {el.content}
                  </div>
                );
              })}
                </div>
              </div>
            </div>
          </div>
        </motion.div>
      </div>
    </motion.div>
    </>
  );
};

// --- Responsive Compare (Figma Sites-style breakpoint view) --------------
// Desktop / Tablet / Mobile, side by side, read-only preview of the active
// page — proportional scaling of the same absolute design, not true reflow
// (this tool has no constraints/auto-layout yet), but enough for a layman
// to see "does this still look OK narrow" without switching devices one at
// a time the way the single-device Live Preview requires.
const BREAKPOINTS = [
  { id: 'desktop', label: 'Desktop', range: '1440 and up', width: 1440, Icon: Monitor },
  { id: 'tablet', label: 'Tablet', range: '768 – 1439', width: 834, Icon: Tablet },
  { id: 'mobile', label: 'Mobile', range: 'up to 767', width: 390, Icon: Smartphone },
];

function ResponsiveFrame({ bp, container, kids }) {
  const contentScale = Math.min(1, bp.width / (container.width || bp.width));
  const frameHeight = Math.min(760, (container.height || 600) * contentScale + 24);
  return (
    <div className="flex flex-col flex-shrink-0 gap-2" style={{ width: bp.width * contentScale + 2 }}>
      <div className="flex items-center gap-2 px-1 text-xs text-gray-400">
        <bp.Icon size={13} />
        <span className="font-semibold text-white">{bp.label}</span>
        <span className="text-gray-600">· {bp.range}</span>
      </div>
      <div
        className="relative overflow-hidden bg-[#0a0a0a] border border-white/10 rounded-xl shadow-2xl"
        style={{ width: bp.width * contentScale, height: frameHeight }}
      >
        <div className="w-full h-full overflow-y-auto scrollbar-none">
          <div className="relative" style={{ width: bp.width, height: (container.height || 600) * contentScale }}>
            <div
              className="absolute top-0 left-0"
              style={{ width: container.width, height: container.height, transform: `scale(${contentScale})`, transformOrigin: 'top left' }}
            >
              {kids.map((el) => {
                const relX = el.x - container.x;
                const relY = el.y - container.y;
                const specificClasses =
                  el.type === 'button' ? 'justify-center font-medium' : el.type === 'input' ? 'px-4' : el.type === 'logo' ? 'gap-2 font-bold' : '';
                return (
                  <div
                    key={el.id}
                    className={`absolute flex items-center ${specificClasses} ${el.style}`}
                    style={{ left: relX, top: relY, width: el.width, height: el.height }}
                  >
                    {el.content}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function ResponsiveCompare({ elements, onClose }) {
  const container = elements.find((el) => el.type === 'container') || { id: 'fallback', x: 0, y: 0, width: 800, height: 600 };
  const kids = elements.filter((el) => el.id !== container.id);

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[5000] flex flex-col bg-black/95 backdrop-blur-xl">
      <div className="flex items-center justify-between p-4 border-b border-white/10 bg-black/50">
        <div className="flex items-center gap-2 text-sm font-semibold text-white">
          <Monitor size={16} /> Responsive Preview
        </div>
        <button
          onClick={onClose}
          className="flex items-center gap-2 px-4 py-2 text-sm font-bold text-red-400 transition-all border rounded-xl bg-red-500/20 hover:bg-red-500/30 border-red-500/20"
        >
          <X size={16} /> Exit
        </button>
      </div>
      <div className="flex items-start flex-1 gap-8 p-8 overflow-auto">
        {BREAKPOINTS.map((bp) => (
          <ResponsiveFrame key={bp.id} bp={bp} container={container} kids={kids} />
        ))}
      </div>
    </motion.div>
  );
}

// A collaborator's cursor, rendered in canvas world space (a child of the
// same pan/zoom-transformed container the elements live in) so it lands in
// the right spot for every viewer regardless of their own pan/zoom, and is
// counter-scaled so the glyph itself stays a constant screen size.
function PeerCursor({ peer, zoom }) {
  if (!peer.cursor) return null;
  return (
    <div
      className="absolute z-[2500] pointer-events-none"
      style={{ left: peer.cursor.x, top: peer.cursor.y, transform: `scale(${1 / zoom})`, transformOrigin: 'top left', transition: 'left 60ms linear, top 60ms linear' }}
    >
      <svg width="18" height="18" viewBox="0 0 24 24" style={{ filter: 'drop-shadow(0 1px 3px rgba(0,0,0,0.5))' }}>
        <path d="M4 2L4 18L8.5 14.5L11 21L13.5 20L11 13.5L17 13.5Z" fill={peer.color} stroke="white" strokeWidth="1.2" />
      </svg>
      <span
        className="inline-block px-2 py-0.5 -mt-1 ml-3 text-[10px] font-semibold text-white rounded-full shadow whitespace-nowrap"
        style={{ background: peer.color }}
      >
        {peer.name}
      </span>
    </div>
  );
}

export default function Editor() {
  const pathname = usePathname();
  const router = useRouter();
  const scrollRef = useRef(null);
  const canvasRef = useRef(null);

  // --- 1. Data & Chat State ---
// Router state replacement: react-router's location.state has no Next.js

// equivalent, so PromptEntry stashes the payload and we read it here.

const [editorNavState] = React.useState(() => readNavState('editor'));

// Canvas.io in the workflow: a Blueprint.io plan (lib/project.js) is the
// starting point unless a generation for this same prompt was handed over.
// Read after mount, so the server and first client render agree.
const [project, setProject] = useState(null);
const [projectChecked, setProjectChecked] = useState(false);
// A share link opens as /editor?pid=<id>. If that id isn't this tab's own
// project, we're a collaborator joining someone else's canvas — skip
// synthesizing any local/demo content and let the presence WebSocket's
// "init" message populate it instead.
const [projectId, setProjectId] = useState(null);
const [joiningShared, setJoiningShared] = useState(false);
useEffect(() => {
  const loaded = loadProject();
  setProject(loaded);
  setProjectChecked(true);
  const urlPid = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('pid') : null;
  if (urlPid && urlPid !== loaded?.id) {
    setProjectId(urlPid);
    setJoiningShared(true);
  } else {
    setProjectId(ensureProjectId());
  }
}, []);
const fromPlan = !joiningShared && !!project?.plan && (!editorNavState || editorNavState.prompt !== project.prompt);
const [planOpen, setPlanOpen] = useState(false);

const { 
  prompt: initialPrompt, 
  generatedElements, 
  mode: editorMode, 
  files: backendFiles = [],
  elements: fullstackElements,
  metadata: fullstackMetadata
} = editorNavState || { prompt: '', generatedElements: null, mode: 'frontend', files: [], elements: null, metadata: null };
  const [selectedFile, setSelectedFile] = useState(backendFiles[0] || null);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  const [elements, setElements] = useState([]);
  const [libraryItems, setLibraryItems] = useState(LIBRARY_COMPONENTS);
  const [history, setHistory] = useState([]);
  const [showUndoToast, setShowUndoToast] = useState(false);
  const [showLoginToast, setShowLoginToast] = useState(false);

  // --- 2. Canvas State (Pan & Zoom) ---
  // Initialize pan to center the canvas on load
  const [pan, setPan] = useState(() => {
    const canvasWidth = typeof window !== 'undefined' ? window.innerWidth - 384 : 0; // Sidebar is 384px
    const canvasHeight = typeof window !== 'undefined' ? window.innerHeight : 0;
    return { 
      x: canvasWidth / 2, 
      y: canvasHeight / 2 
    };
  });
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
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showLivePreview, setShowLivePreview] = useState(false);
  const [showResponsive, setShowResponsive] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [handingOff, setHandingOff] = useState(false);
  const [collaboratorCount, setCollaboratorCount] = useState(0);

  // --- Pages (Figma-style switchable canvases) ---------------------
  // `elements` above always holds the ACTIVE page's content; every other
  // page's elements live in pageCache until you switch back to it.
  const [pages, setPages] = useState([{ id: 'page-1', name: 'Page 1' }]);
  const [activePageId, setActivePageId] = useState('page-1');
  const [renamingPageId, setRenamingPageId] = useState(null);
  const pageCache = useRef({});

  // Restore saved pages once the project has loaded (client-only, like the
  // rest of the project state, to avoid an SSR/first-paint mismatch).
  useEffect(() => {
    if (!projectChecked) return;
    const savedPages = project?.canvas?.pages;
    if (Array.isArray(savedPages) && savedPages.length) {
      setPages(savedPages);
      setActivePageId(project.canvas.activePageId || savedPages[0].id);
      pageCache.current = { ...(project.canvas.pageElements || {}) };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectChecked]);

  // --- Real-time collaboration --------------------------------------
  // One WebSocket per project id: live cursors, selections, and a
  // last-write-wins sync of the canvas itself, so a share link actually
  // opens the same design (see app/editor/_components/usePresence.js and
  // API-Server's app/api/canvas_sync.py).
  // Content hash of the last canvas state we sent or received — compared
  // (not a timing-based flag) so the broadcast effect below can tell "this
  // is what we just got from the network" from "this is a new local edit"
  // regardless of how React/rAF happen to schedule around it.
  const lastSyncedCanvasJson = useRef('');
  const canvasSyncJson = (c) => JSON.stringify({ elements: c.elements, pages: c.pages, activePageId: c.activePageId, zoom: c.zoom });
  const applyRemoteCanvas = (canvas) => {
    if (!canvas) return;
    lastSyncedCanvasJson.current = canvasSyncJson(canvas);
    if (Array.isArray(canvas.elements)) setElements(canvas.elements);
    if (Array.isArray(canvas.pages) && canvas.pages.length) setPages(canvas.pages);
    if (canvas.activePageId) setActivePageId(canvas.activePageId);
    if (canvas.pageElements) pageCache.current = { ...canvas.pageElements };
    if (canvas.zoom) setZoom(canvas.zoom);
  };
  const presence = usePresence(projectId, { onRemoteCanvas: applyRemoteCanvas });
  const lastCursorSend = useRef(0);
  const peerSelections = React.useMemo(() => {
    const map = {};
    presence.peers.forEach((p) => (p.selection || []).forEach((id) => { map[id] = p.color; }));
    return map;
  }, [presence.peers]);

  useEffect(() => {
    const ids = selectedElementId ? [selectedElementId] : selectedElementIds;
    presence.sendSelection(ids);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedElementId, selectedElementIds]);

  // Keeps the "N people" presence pill in sync with who's been invited,
  // without the Share modal needing to be open.
  useEffect(() => {
    const readCount = () => {
      try {
        const list = JSON.parse(localStorage.getItem('aakaario:share:invites') || '[]');
        setCollaboratorCount(Array.isArray(list) ? list.length : 0);
      } catch {
        setCollaboratorCount(0);
      }
    };
    readCount();
    window.addEventListener('storage', readCount);
    return () => window.removeEventListener('storage', readCount);
  }, [showShareModal]);

  // --- 5. Derived State ---
  const [showOnlyDisplay, setShowOnlyDisplay] = useState(false);

  const selectedElement = elements.find(el => el.id === selectedElementId);
  const selectedElements = elements.filter(el => selectedElementIds.includes(el.id));

  // --- Show Welcome Toast on Login ---
  useEffect(() => {
    const token = localStorage.getItem('authToken');
    const hasSeenWelcome = sessionStorage.getItem('welcomeShown');
    
    if (token && !hasSeenWelcome) {
      setShowLoginToast(true);
      sessionStorage.setItem('welcomeShown', 'true');
      // Hide after 4 seconds
      const timer = setTimeout(() => setShowLoginToast(false), 4000);
      return () => clearTimeout(timer);
    }
  }, []);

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

  // --- 6. Initialization ---
  // From the Blueprint.io plan: the saved canvas if coming back from Code,
  // otherwise one frame per planned screen.
  useEffect(() => {
    if (!fromPlan) return;
    const plan = project.plan;
    const saved = project.canvas?.elements;
    if (saved?.length) {
      setElements(saved);
      if (project.canvas.zoom) setZoom(project.canvas.zoom);
    } else {
      const layout = elementsFromPlan(plan);
      setElements(layout.elements);
      setZoom(layout.zoom);
    }
    setMessages([
      { role: 'user', content: project.prompt },
      {
        role: 'ai',
        content: `Here is a first layout of ${plan.name} from the Blueprint.io plan — ${Math.min(plan.pages.length, 9)} screens. Move, resize or restyle anything, add sections from the library, then press "Continue to Code" when the design is ready.`,
      },
    ]);
  }, [fromPlan]);

  useEffect(() => {
    if (!projectChecked || fromPlan || joiningShared) return;
    if (initialPrompt) {
      // Show only the user's initial prompt in chat
      setMessages([{ role: 'user', content: initialPrompt }]);

if (editorMode === 'fullstack' && fullstackElements && Array.isArray(fullstackElements)) {
  setElements(centerDesign(fullstackElements));
} else if (generatedElements && Array.isArray(generatedElements)) {
  setElements(centerDesign(generatedElements));
      } else {
        // Fallback to individual elements if no generatedElements provided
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
            x: 50,
            y: 150,
            width: 800,
            height: 300,
            content: initialPrompt.substring(0, 100),
            style: 'text-4xl md:text-6xl font-extrabold text-white bg-clip-text text-transparent bg-gradient-to-r from-blue-400 to-cyan-400 text-center leading-tight',
            locked: false
          },
          {
            id: 'subtext-1',
            type: 'text',
            parentId: 'container-1',
            x: 150,
            y: 430,
            width: 600,
            height: 80,
            content: 'A modern, responsive design generated instantly using the power of AI. Fully customizable and ready to ship.',
            style: 'text-slate-400 text-lg text-center leading-relaxed',
            locked: false
          },
          {
            id: 'btn-1',
            type: 'button',
            parentId: 'container-1',
            x: 350,
            y: 530,
            width: 200,
            height: 60,
            content: 'Get Started',
            style: 'bg-gradient-to-r from-blue-600 to-cyan-500 text-white rounded-xl shadow-xl shadow-blue-500/20',
            locked: false
          }
        ];
        setElements(centerDesign(initialElements));
      }
    }
  }, [initialPrompt, generatedElements, projectChecked, fromPlan]);

  // Switch to another page: stash the current page's elements, load the
  // target page's. Pages (unlike elements) persist across the switch.
  const switchPage = (pageId) => {
    if (pageId === activePageId) return;
    pageCache.current[activePageId] = elements;
    setActivePageId(pageId);
    setElements(pageCache.current[pageId] || []);
    setSelectedElementId(null);
    setSelectedElementIds([]);
    setHistory([]);
  };

  const addPage = () => {
    pageCache.current[activePageId] = elements;
    const id = `page-${Date.now()}`;
    pageCache.current[id] = [];
    setPages(prev => [...prev, { id, name: `Page ${prev.length + 1}` }]);
    setActivePageId(id);
    setElements([]);
    setSelectedElementId(null);
    setSelectedElementIds([]);
    setHistory([]);
  };

  const renamePage = (id, name) => {
    setPages(prev => prev.map(p => (p.id === id ? { ...p, name: name.trim() || p.name } : p)));
  };

  const deletePage = (id) => {
    if (pages.length <= 1) return;
    const next = pages.filter(p => p.id !== id);
    delete pageCache.current[id];
    setPages(next);
    if (activePageId === id) {
      const fallback = next[0];
      setActivePageId(fallback.id);
      setElements(pageCache.current[fallback.id] || []);
      setSelectedElementId(null);
      setSelectedElementIds([]);
      setHistory([]);
    }
  };

  // Keep the project's canvas in step with the design, so Code (and a
  // return trip from Code) sees exactly this state.
  const savedCanvas = useRef('');
  useEffect(() => {
    if (!fromPlan || !elements.length) return undefined;
    const t = setTimeout(() => {
      // Only a real change to the design counts as a new version.
      const json = JSON.stringify(elements);
      if (json === savedCanvas.current) return;
      const first = !savedCanvas.current && project?.canvas?.elements?.length && JSON.stringify(project.canvas.elements) === json;
      savedCanvas.current = json;
      if (first) return;
      saveProject({
        canvas: {
          elements,
          zoom,
          screens: canvasScreens(elements),
          pages,
          activePageId,
          pageElements: { ...pageCache.current, [activePageId]: elements },
          updatedAt: Date.now(),
        },
        stage: 'canvas',
      });
    }, 600);
    return () => clearTimeout(t);
  }, [elements, zoom, pages, activePageId]);

  // Broadcast canvas edits to collaborators. Separate from the sessionStorage
  // save above (which only runs on the Blueprint → Canvas handoff path) —
  // a joining collaborator has no local plan but still needs to broadcast.
  useEffect(() => {
    if (!projectId) return undefined;
    const t = setTimeout(() => {
      const payload = { elements, zoom, pages, activePageId, pageElements: { ...pageCache.current, [activePageId]: elements } };
      const json = canvasSyncJson(payload);
      if (json === lastSyncedCanvasJson.current) return; // this is exactly what we just received — not a new local edit
      lastSyncedCanvasJson.current = json;
      presence.sendCanvas(payload, project?.plan?.name);
    }, 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [elements, zoom, pages, activePageId, projectId]);

  const continueToCode = () => {
    const unchanged = project?.canvas?.elements && JSON.stringify(project.canvas.elements) === JSON.stringify(elements);
    saveProject({
      canvas: unchanged
        ? { ...loadProject()?.canvas, zoom }
        : {
            elements,
            zoom,
            screens: canvasScreens(elements),
            pages,
            activePageId,
            pageElements: { ...pageCache.current, [activePageId]: elements },
            updatedAt: Date.now(),
          },
      stage: 'code',
    });
    setHandingOff(true);
  };

  // Auto-scroll chat
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isTyping]);

  // Log when Editor is successfully displayed
  useEffect(() => {
    console.log('✅ Editor element is displayed successfully');
  }, []);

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

  const handleSendMessage = async () => {
    if (!input.trim()) return;
    
    const userMessage = { role: 'user', content: input };
    setMessages(prev => [...prev, userMessage]);
    const currentInput = input;
    setInput("");
    setIsTyping(true);

    try {
      const token = localStorage.getItem('authToken');
      // Use the API base URL from environment variables or fallback to localhost:5000
      const baseUrl = process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:5000';
      
      const response = await fetch(`${baseUrl}${process.env.NEXT_PUBLIC_API_USER_DESIGN_GENERATE}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ 
          prompt: currentInput,
          context: elements // Sending current canvas state for context-aware refinement
        }),
      });

      if (!response.ok) {
        if (response.status === 401) {
          router.push('/login');
          return;
        }
        throw new Error('Failed to generate design');
      }

      const data = await response.json();
      
      // --- DEBUGGING LOG ---
      console.log("Backend Response:", data);
      
      setIsTyping(false);
      
      // Update chat with AI response
      setMessages(prev => [...prev, { 
        role: 'ai', 
        content: data.message || "I've updated the design based on your instructions." 
      }]);

      // --- ROBUST DATA HANDLING ---
let newElements = [];

// Case 1: Backend response is:
// { elements: { code: "[{\"id\":\"btn-1\",\"content\":\"Show Now\"}]" } }
if (
    data.elements &&
    typeof data.elements === "object" &&
    typeof data.elements.code === "string"
) {
    try {
        newElements = JSON.parse(data.elements.code);
    } catch (parseError) {
        console.error("Failed to parse elements.code:", parseError);
    }
}

// Case 2: Backend response is:
// { elements: [...] }
else if (data.elements && Array.isArray(data.elements)) {
    newElements = data.elements;
}

// Case 3: Response itself is an array
else if (Array.isArray(data)) {
    newElements = data;
}

// Case 4: Response is:
// { data: [...] }
else if (data.data && Array.isArray(data.data)) {
    newElements = data.data;
}

// --- UPDATE EXISTING CANVAS ELEMENTS ---
if (newElements.length > 0) {
    saveToHistory();

    setElements(prevElements =>
        prevElements.map(element => {
            const update = newElements.find(
                item => item.id === element.id
            );

            if (update) {
                return {
                    ...element,
                    ...update
                };
            }

            return element;
        })
    );

    // Reset Pan/Zoom so the user can see the updated design
    const canvasWidth = window.innerWidth - 384;

    setPan({
        x: canvasWidth / 2,
        y: window.innerHeight / 2
    });

    setZoom(1);

    console.log(
        "State updated with elements:",
        newElements
    );
} else {
    console.error(
        "No valid elements array found in response:",
        data
    );
}
    } catch (error) {
      console.error('Error sending message:', error);
      setIsTyping(false);
      setMessages(prev => [...prev, { 
        role: 'ai', 
        content: "Sorry, I encountered an error while processing your request. Please check if the backend server is running." 
      }]);
    }
  };

  const updateElement = (id, updatesOrUpdater, shouldMoveChildren = true) => {
    setElements(prev => {
      const element = prev.find(el => el.id === id);
      if (!element) return prev;

      const updates = typeof updatesOrUpdater === 'function' ? updatesOrUpdater(element) : updatesOrUpdater;

      // Only move children if position is changing AND shouldMoveChildren is true
      const dx = (shouldMoveChildren && updates.x !== undefined) ? updates.x - element.x : 0;
      const dy = (shouldMoveChildren && updates.y !== undefined) ? updates.y - element.y : 0;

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
      
      if (shouldMoveChildren && (dx !== 0 || dy !== 0)) {
        moveChildren(id);
      }

      return prev.map(el => updatesMap[el.id] ? { ...el, ...updatesMap[el.id] } : el);
    });
  };

  const updateElements = (ids, updatesOrUpdater, shouldMoveChildren = true) => {
    setElements(prev => {
      const updatesMap = {};
      
      ids.forEach(id => {
        const element = prev.find(el => el.id === id);
        if (!element) return;
        
        const updates = typeof updatesOrUpdater === 'function' ? updatesOrUpdater(element) : updatesOrUpdater;
        updatesMap[id] = { ...(updatesMap[id] || {}), ...updates };

        // Only calculate delta for position changes
        const dx = (shouldMoveChildren && updates.x !== undefined) ? updates.x - element.x : 0;
        const dy = (shouldMoveChildren && updates.y !== undefined) ? updates.y - element.y : 0;

        if (shouldMoveChildren && (dx !== 0 || dy !== 0)) {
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

  // --- Grouping ---------------------------------------------------
  // Groups share a groupId: clicking or dragging any member affects the
  // whole group, like a Figma group (not a new container in the tree).
  const groupElements = (ids) => {
    if (ids.length < 2) return;
    saveToHistory();
    const gid = `group-${Date.now()}`;
    setElements(prev => prev.map(el => (ids.includes(el.id) ? { ...el, groupId: gid } : el)));
  };

  const ungroupElements = (ids) => {
    const gids = new Set(
      elements.filter(el => ids.includes(el.id) && el.groupId).map(el => el.groupId)
    );
    if (gids.size === 0) return;
    saveToHistory();
    setElements(prev => prev.map(el => (gids.has(el.groupId) ? { ...el, groupId: undefined } : el)));
  };

  // Clicking any member of a group selects every member, like Figma.
  const selectWithGroup = (id) => {
    const el = elements.find(e => e.id === id);
    if (el?.groupId) {
      const mates = elements.filter(e => e.groupId === el.groupId).map(e => e.id);
      setSelectedElementIds(mates);
      setSelectedElementId(mates.length === 1 ? mates[0] : null);
    } else {
      setSelectedElementId(id);
      setSelectedElementIds([id]);
    }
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
    if (marqueeStart && marqueeEnd && dragThresholdMet) {
      // Finalize Marquee Selection
      const x1 = Math.min(marqueeStart.x, marqueeEnd.x);
      const y1 = Math.min(marqueeStart.y, marqueeEnd.y);
      const x2 = Math.max(marqueeStart.x, marqueeEnd.x);
      const y2 = Math.max(marqueeStart.y, marqueeEnd.y);

      const hits = elements.filter(el => {
        if (el.locked) return false;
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

  // Export Logic
  const generateExportFiles = (elements) => {
    const container = elements.find(el => el.type === 'container') || { x: 0, y: 0, width: 800, height: 600 };
    const children = elements.filter(el => el.id !== container.id);

    const getElementJSX = (el) => {
      const relX = el.x - container.x;
      const relY = el.y - container.y;
      const classes = [
        'absolute',
        el.type === 'button' ? 'bg-blue-600 text-white rounded-xl font-medium transition-all hover:bg-blue-700 active:scale-95' : '',
        el.type === 'input' ? 'px-4 py-3 bg-white/5 border border-white/10 rounded-xl text-gray-400 flex items-center' : '',
        el.style
      ].filter(Boolean).join(' ');

      const inlineStyle = `style={{ left: '${relX}px', top: '${relY}px', width: '${el.width}px', height: '${el.height}px' }}`;

      switch (el.type) {
        case 'logo':
          return `      <div ${inlineStyle} className="${classes} flex items-center gap-2 font-bold">
        <div className="flex items-center justify-center w-8 h-8 text-white bg-blue-500 rounded-lg">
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

    const htmlTemplate = `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>AI Canvas Export</title>
    <script src="https://unpkg.com/@tailwindcss/browser@4"></script>
    <style>
        body { margin: 0; background: #030712; display: flex; justify-content: center; align-items: center; min-height: 100vh; font-family: sans-serif; }
    </style>
</head>
<body>
    <div class="relative overflow-hidden ${container.style}" style="width: ${container.width}px; height: ${container.height}px; background: #030712; color: white;">
${children.map(el => {
  const relX = el.x - container.x;
  const relY = el.y - container.y;
  const classes = [
    'absolute',
    el.type === 'button' ? 'bg-blue-600 text-white rounded-xl font-medium transition-all hover:bg-blue-700 active:scale-95' : '',
    el.type === 'input' ? 'px-4 py-3 bg-white/5 border border-white/10 rounded-xl text-gray-400 flex items-center' : '',
    el.style
  ].filter(Boolean).join(' ');
  const style = `left: ${relX}px; top: ${relY}px; width: ${el.width}px; height: ${el.height}px;`;
  
  if (el.type === 'button') return `        <button class="${classes}" style="${style}">${el.content}</button>`;
  return `        <div class="${classes}" style="${style}">${el.content}</div>`;
}).join('\n')}
    </div>
</body>
</html>`;

    return {
      'GeneratedComponent.jsx': componentCode,
      'index.html': htmlTemplate,
      'README.md': `# Exported Design\n\nThis design was generated using Aakaar.io AI Canvas.\n\n## Contents\n- \`GeneratedComponent.jsx\`: React component using Tailwind CSS.\n- \`index.html\`: Standalone HTML preview with Tailwind via CDN (ready to open in browser).`
    };
  };

  const handleExportCode = async () => {
    setIsSubmitting(true);
    try {
      const zip = new JSZip();
      const files = generateExportFiles(elements);
      
      Object.entries(files).forEach(([name, content]) => {
        zip.file(name, content);
      });

      const content = await zip.generateAsync({ type: 'blob' });
      saveAs(content, 'aakaar-design-export.zip');
      
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (error) {
      console.error('Export failed:', error);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="flex h-screen overflow-hidden font-sans text-gray-100 select-none bg-gray-950 selection:bg-[var(--c-main)]/30">
      
      {/* Welcome Toast Notification */}
      <AnimatePresence>
        {showLoginToast && (
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className="fixed top-6 left-1/2 -translate-x-1/2 z-[9999] flex items-center gap-3 px-6 py-4 bg-gradient-to-r from-green-600 to-emerald-600 text-white rounded-xl shadow-2xl"
          >
            <div className="flex items-center justify-center w-6 h-6 rounded-full bg-white/20">
              <Check size={16} className="text-white" />
            </div>
            <span className="font-semibold">You're logged in! Welcome to Aakaar.io World 🎉</span>
          </motion.div>
        )}
      </AnimatePresence>
      
      {/* =================================================================
           LEFT SIDE: CHAT INTERFACE (Fixed width)
      ================================================================= */}
      <div className="z-20 flex flex-col bg-gray-900 border-r border-gray-800 shadow-2xl w-96">
        
        {/* Header with Tabs */}
        <div className="bg-gray-900 border-b border-gray-800 shadow-sm">
          <div className="flex items-center gap-3 px-4 h-14">
            <button
              onClick={() => router.push('/')}
              className="p-2 text-gray-400 transition-colors rounded-lg hover:text-[var(--c-main)] hover:bg-gray-800"
            >
              <ArrowLeft size={18} />
            </button>
            <h1 className="text-sm font-semibold text-white flex-1">Editor & Chat</h1>
            {presence.peers.length > 0 && (
              <div className="flex items-center -space-x-1.5" title={presence.peers.map((p) => p.name).join(', ')}>
                {presence.peers.slice(0, 4).map((p) => (
                  <span
                    key={p.id}
                    className="flex items-center justify-center w-5 h-5 text-[9px] font-bold text-white border rounded-full border-gray-900"
                    style={{ background: p.color }}
                  >
                    {p.name.charAt(0)}
                  </span>
                ))}
                {presence.peers.length > 4 && (
                  <span className="flex items-center justify-center w-5 h-5 text-[9px] font-bold text-gray-300 bg-gray-700 border border-gray-900 rounded-full">
                    +{presence.peers.length - 4}
                  </span>
                )}
              </div>
            )}
            <button
              onClick={() => setShowShareModal(true)}
              className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-gray-300 transition-colors rounded-lg hover:text-white hover:bg-gray-800"
              title="Invite people"
            >
              <Users size={14} />
              {collaboratorCount > 0 && <span style={{ color: 'var(--c-main)' }}>{collaboratorCount}</span>}
            </button>
          </div>

          {/* Pages — Figma-style switchable canvases */}
          <div className="flex items-center gap-1 px-3 pb-2 overflow-x-auto scrollbar-none">
            {pages.map((p) => (
              <div key={p.id} className="relative flex-shrink-0 group/page">
                {renamingPageId === p.id ? (
                  <input
                    autoFocus
                    defaultValue={p.name}
                    onBlur={(e) => { renamePage(p.id, e.target.value); setRenamingPageId(null); }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') e.currentTarget.blur();
                      if (e.key === 'Escape') setRenamingPageId(null);
                    }}
                    className="w-24 px-2 py-1 text-[11px] font-medium text-white border rounded-lg bg-gray-950 border-[var(--c-main)] focus:outline-none"
                  />
                ) : (
                  <button
                    onClick={() => switchPage(p.id)}
                    onDoubleClick={() => setRenamingPageId(p.id)}
                    title="Double-click to rename"
                    className={`flex items-center gap-1.5 pl-3 pr-2 py-1 text-[11px] font-medium rounded-lg border transition-all whitespace-nowrap ${
                      p.id === activePageId
                        ? 'bg-[var(--c-main)]/15 border-[var(--c-main)]/40 text-white'
                        : 'bg-gray-950 border-gray-800 text-gray-400 hover:text-white hover:border-gray-700'
                    }`}
                  >
                    {p.name}
                    {pages.length > 1 && (
                      <span
                        role="button"
                        onClick={(e) => { e.stopPropagation(); deletePage(p.id); }}
                        className="opacity-0 group-hover/page:opacity-60 hover:!opacity-100 transition-opacity"
                        title="Delete page"
                      >
                        <X size={11} />
                      </span>
                    )}
                  </button>
                )}
              </div>
            ))}
            <button
              onClick={addPage}
              title="Add page"
              className="flex items-center justify-center flex-shrink-0 w-6 h-6 text-gray-500 transition-colors rounded-lg hover:text-white hover:bg-gray-800"
            >
              <FilePlus2 size={13} />
            </button>
          </div>

          <div className="flex px-4 pb-0">
            <button 
              onClick={() => setActiveTab('chat')}
              className={`flex-1 py-2 text-xs font-medium border-b-2 transition-all ${activeTab === 'chat' ? 'border-[var(--c-main)] text-white' : 'border-transparent text-gray-500 hover:text-gray-300'}`}
            >
              Chat
            </button>
            <button 
              onClick={() => setActiveTab('library')}
              className={`flex-1 py-2 text-xs font-medium border-b-2 transition-all ${activeTab === 'library' ? 'border-[var(--c-main)] text-white' : 'border-transparent text-gray-500 hover:text-gray-300'}`}
            >
              Library
            </button>
            <button 
              onClick={() => setActiveTab('layers')}
              className={`flex-1 py-2 text-xs font-medium border-b-2 transition-all ${activeTab === 'layers' ? 'border-[var(--c-main)] text-white' : 'border-transparent text-gray-500 hover:text-gray-300'}`}
            >
              Layers
            </button>
          </div>
        </div>

        {/* Tab Content */}
        <div className="flex flex-col flex-1 overflow-hidden">
          {activeTab === 'chat' ? (
            <>
              {/* Messages List */}
              <div ref={scrollRef} className="flex-1 p-4 overflow-y-auto scrollbar-thin scrollbar-thumb-gray-700 scrollbar-track-transparent">
                {messages.map((msg, idx) => (
                  <ChatMessage key={idx} role={msg.role} content={msg.content} />
                ))}
                {isTyping && (
                  <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex gap-3 mb-6">
                    <div className="flex items-center justify-center w-8 h-8 bg-[var(--c-main)] rounded-full">
                      <Bot size={16} className="text-white" />
                    </div>
                    <div className="flex items-center gap-1 p-3 bg-gray-800 border border-gray-700 rounded-tl-none rounded-2xl">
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
                    className="w-full h-12 py-3 pl-4 pr-12 text-sm text-gray-200 border border-gray-800 resize-none select-text rounded-xl bg-gray-950 focus:outline-none focus:ring-1 focus:ring-[var(--c-main)] scrollbar-none placeholder:text-gray-600"
                  />
                  <button 
                    onClick={handleSendMessage}
                    disabled={!input.trim()}
                    className="absolute right-2 top-2 p-1.5 bg-[var(--c-main)] rounded-lg text-white hover:brightness-110 disabled:opacity-50 transition-colors"
                  >
                    <Send size={14} />
                  </button>
                </div>
              </div>
            </>
          ) : activeTab === 'library' ? (
            <div className="flex-1 p-4 space-y-4 overflow-y-auto scrollbar-thin scrollbar-thumb-gray-800">
              <div className="flex items-center gap-2 px-1 pb-2">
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
                    className="relative flex flex-col w-full overflow-hidden text-left transition-all border rounded-2xl group bg-gray-800/40 border-white/5 hover:border-[var(--c-main)]/50"
                  >
                    <div className="flex items-center justify-center w-full h-24 p-4 bg-gray-950/50">
                      {/* Mini preview of the component */}
                      <div className={`w-full h-full rounded border border-white/10 ${item.style} transform scale-[0.25] origin-center flex items-center justify-center text-white text-[40px] font-bold`}>
                        {item.name.charAt(0)}
                      </div>
                    </div>
                    <div className="flex items-center justify-between p-3">
                      <div>
                        <div className="text-[11px] font-bold text-white group-hover:text-[var(--c-main)] transition-colors">{item.name}</div>
                        <div className="text-[9px] text-gray-500 uppercase tracking-tighter">{item.type}</div>
                      </div>
                      <Plus size={14} className="text-gray-600 group-hover:text-white" />
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="flex flex-col flex-1 overflow-hidden">
              {selectedElementIds.length > 1 && (
                <div className="flex gap-2 px-4 pt-3 pb-1">
                  <button
                    onClick={() => groupElements(selectedElementIds)}
                    className="flex items-center gap-1.5 px-2.5 py-1 text-[10px] font-medium text-gray-300 transition-all border border-gray-800 rounded-lg bg-gray-950 hover:text-white hover:border-purple-500/50"
                  >
                    <Group size={11} /> Group
                  </button>
                  <button
                    onClick={() => ungroupElements(selectedElementIds)}
                    className="flex items-center gap-1.5 px-2.5 py-1 text-[10px] font-medium text-gray-300 transition-all border border-gray-800 rounded-lg bg-gray-950 hover:text-white hover:border-gray-700"
                  >
                    <Ungroup size={11} /> Ungroup
                  </button>
                </div>
              )}
              <div className="flex-1 p-4 space-y-1 overflow-y-auto scrollbar-thin scrollbar-thumb-gray-800">
                {elements.slice().reverse().map((el) => (
                  <button
                    key={el.id}
                    onClick={() => selectWithGroup(el.id)}
                    className={`w-full group flex items-center gap-3 px-3 py-2 rounded-lg transition-all ${el.parentId ? 'pl-7' : ''} ${(selectedElementId === el.id || selectedElementIds.includes(el.id)) ? 'bg-[var(--c-main)]/10 text-[var(--c-main)] border border-[var(--c-main)]/20' : 'text-gray-400 hover:bg-white/5 hover:text-white'}`}
                  >
                    <div className={`p-1.5 rounded ${el.groupId ? 'bg-purple-500/20' : 'bg-gray-800'}`}>
                      {el.type === 'container' ? <Square size={12} /> : el.type === 'text' ? <Type size={12} /> : el.type === 'button' ? <MousePointer2 size={12} /> : <Grid size={12} />}
                    </div>
                    <span className="text-xs font-medium truncate">
                      {el.content || el.type.charAt(0).toUpperCase() + el.type.slice(1)}
                    </span>
                    {el.groupId && <CircleDashed size={10} className="ml-auto text-purple-400" />}
                    <span
                      role="button"
                      onClick={(e) => { e.stopPropagation(); updateElement(el.id, { locked: !el.locked }); }}
                      className={el.groupId ? '' : 'ml-auto'}
                      title={el.locked ? 'Unlock' : 'Lock'}
                    >
                      {el.locked ? <Lock size={10} className="text-gray-500" /> : <Unlock size={10} className="text-gray-700 opacity-0 group-hover:opacity-100" />}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

     {/* =================================================================
     RIGHT SIDE: INFINITE CANVAS or FILE EXPLORER
================================================================= */}
{editorMode === 'backend' && backendFiles.length > 0 ? (
  /* ── BACKEND ONLY — Full FileExplorer ── */
  <div className="flex-1 overflow-hidden" ref={(el) => {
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
) : editorMode === 'fullstack' && backendFiles.length > 0 ? (
  /* ── FULL STACK — Canvas top + FileExplorer bottom ── */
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
          {elements.filter(el => !showOnlyDisplay || el.type === 'container').map((el, index) => (
            <CanvasElement
              key={el.id}
              element={el}
              isSelected={selectedElementIds.includes(el.id)}
              onSelect={selectWithGroup}
              onUpdate={updateElement}
              zoom={zoom}
              activeTool={activeTool}
              index={index}
              allElements={elements}
              peerColor={peerSelections[el.id]}
            />
          ))}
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
) : (
  <div
    ref={canvasRef}
        className={`relative flex-1 bg-[radial-gradient(#333333_1px,transparent_1px)] [background-size:24px_24px] overflow-hidden ${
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
                onSelect={selectWithGroup}
                onUpdate={updateElement}
                zoom={zoom}
                activeTool={activeTool}
                index={index}
                allElements={elements}
                peerColor={peerSelections[el.id]}
              />
            ))}

          {/* Selection Marquee Box */}
           {marqueeStart && marqueeEnd && (
             <div
               className="absolute border border-blue-500 bg-blue-500/10 pointer-events-none z-[1000]"
               style={{
                 left: Math.min(marqueeStart.x, marqueeEnd.x),
                 top: Math.min(marqueeStart.y, marqueeEnd.y),
                 width: Math.abs(marqueeEnd.x - marqueeStart.x),
                 height: Math.abs(marqueeEnd.y - marqueeStart.y)
               }}
             />
           )}

           {/* Collaborators' live cursors */}
           {presence.peers.map((p) => (
             <PeerCursor key={p.id} peer={p} zoom={zoom} />
           ))}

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
                  {selectedElement.locked ? <Unlock size={14} style={{ color: "var(--c-main)" }} /> : <Lock size={14} />}
                  <span>{selectedElement.locked ? 'Unlock' : 'Lock'}</span>
                </button>
                <div className="w-px h-4 mx-1 bg-gray-600"></div>
                <button 
                  className="flex items-center gap-2 px-3 py-1.5 hover:bg-gray-700 rounded text-xs text-gray-300 hover:text-white transition-colors"
                  onClick={(e) => { e.stopPropagation(); }}
                >
                  <ImageIcon size={14} />
                  <span>Edit Styles</span>
                </button>
                <div className="w-px h-4 mx-1 bg-gray-600"></div>
                <button 
                  className="flex items-center gap-2 px-3 py-1.5 hover:bg-gray-700 rounded text-xs text-gray-300 hover:text-white transition-colors"
                  onClick={(e) => { e.stopPropagation(); handleExportCode(); }}
                >
                  {isSubmitting ? (
                    <div className="w-3.5 h-3.5 border-2 border-white/20 border-t-white rounded-full animate-spin" />
                  ) : copied ? (
                    <Check size={14} className="text-green-400"/>
                  ) : (
                    <Code size={14} />
                  )}
                  <span>{isSubmitting ? 'Zipping...' : copied ? 'Downloaded!' : 'Export Code'}</span>
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>

        {/* Floating Bottom Toolbar */}
        <div className="flex absolute bottom-8 left-1/2 z-[3000] gap-2 items-center p-2 rounded-2xl border shadow-2xl backdrop-blur-xl -translate-x-1/2 bg-gray-900/80 border-white/10">
          <div className="flex items-center gap-1 pr-2 border-r border-white/10">
            <button 
              onClick={() => setActiveTool('move')}
              className={`p-2.5 rounded-xl transition-all group relative ${activeTool === 'move' ? 'bg-[var(--c-main)] text-white' : 'text-gray-400 hover:text-white hover:bg-white/10'}`}
              title="Move Tool (V)"
            >
              <MousePointer2 size={20} />
            </button>
            <button 
              onClick={() => setActiveTool('hand')}
              className={`p-2.5 rounded-xl transition-all group relative ${activeTool === 'hand' ? 'bg-[var(--c-main)] text-white' : 'text-gray-400 hover:text-white hover:bg-white/10'}`}
              title="Hand Tool (H)"
            >
              <Hand size={20} />
            </button>
            <div className="w-px h-4 mx-1 bg-white/10" />
            <button 
              onClick={() => setDragSelectEnabled(!dragSelectEnabled)}
              className={`p-2.5 rounded-xl transition-all group relative ${dragSelectEnabled ? 'bg-[var(--c-main)] text-white' : 'text-gray-400 hover:text-white hover:bg-white/10'}`}
              title="Drag Select (S)"
            >
              <Box size={20} className={dragSelectEnabled ? 'text-white' : 'text-gray-400'} />
            </button>
          </div>

          <div className="flex items-center gap-1 pr-2 border-r border-white/10">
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
              <Minus size={20} className="scale-75 border-2 border-current rounded-sm" />
            </button>
          </div>
          
          <div className="flex items-center gap-1 px-1">
            <button 
              onClick={undo}
              disabled={history.length === 0}
              className={`p-2.5 rounded-xl transition-all ${history.length === 0 ? 'text-gray-700 cursor-not-allowed' : 'text-gray-400 hover:text-white hover:bg-white/10'}`}
              title="Undo (Ctrl+Z)"
            >
              <RotateCcw size={20} />
            </button>
            <div className="w-px h-4 mx-1 bg-white/10" />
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
          <div className="flex items-center gap-2">
            {project?.plan && (
              <button
                onClick={() => setPlanOpen(true)}
                className="flex items-center gap-2 px-3 py-1.5 rounded-lg border bg-gray-900/80 border-white/10 text-gray-300 hover:text-white hover:border-white/20 transition-all backdrop-blur-md"
                title="The Blueprint.io plan this canvas was built from"
              >
                <FileText size={16} />
                <span className="text-xs font-medium">Blueprint</span>
              </button>
            )}
            <button
              onClick={() => setShowLivePreview(true)}
              className="flex items-center gap-2 px-3 py-1.5 rounded-lg border bg-gray-900/80 border-white/10 text-gray-300 hover:text-white hover:border-white/20 transition-all backdrop-blur-md"
              title="Open Live Preview"
            >
              <Eye size={16} />
              <span className="text-xs font-medium">Live Preview</span>
            </button>

            <button
              onClick={() => setShowResponsive(true)}
              className="flex items-center gap-2 px-3 py-1.5 rounded-lg border bg-gray-900/80 border-white/10 text-gray-300 hover:text-white hover:border-white/20 transition-all backdrop-blur-md"
              title="Compare Desktop, Tablet and Mobile side by side"
            >
              <Monitor size={16} />
              <span className="text-xs font-medium">Responsive</span>
            </button>

            <button
              onClick={() => setShowOnlyDisplay(!showOnlyDisplay)}
              className="flex items-center gap-2 px-3 py-1.5 rounded-lg border transition-all backdrop-blur-md"
              style={showOnlyDisplay
                ? { background: 'rgba(var(--c-main-rgb), 0.16)', borderColor: 'rgba(var(--c-main-rgb), 0.4)', color: 'var(--c-main)' }
                : { background: 'rgba(31,41,55,0.8)', borderColor: 'rgba(255,255,255,0.1)', color: '#9CA3AF' }}
              title={showOnlyDisplay ? "Show All Components" : "Show Display Only"}
            >
              {showOnlyDisplay ? <EyeOff size={16} /> : <Eye size="16" />}
              <span className="text-xs font-medium">{showOnlyDisplay ? "Display Mode" : "Full Edit"}</span>
            </button>
            <button
              onClick={handleExportCode}
              disabled={isSubmitting}
              className="flex items-center gap-2 px-4 py-2 font-medium rounded-xl border bg-gray-900/80 border-white/10 text-gray-200 hover:text-white hover:border-white/20 transition-all backdrop-blur-md disabled:opacity-70 disabled:cursor-not-allowed"
            >
              {isSubmitting ? (
                <div className="w-4 h-4 border-2 rounded-full animate-spin border-white/20 border-t-white" />
              ) : copied ? (
                <Check size={18} />
              ) : (
                <Code size={18} />
              )}
              <span>{isSubmitting ? 'Zipping...' : copied ? 'Downloaded!' : 'Export Code'}</span>
            </button>

            <div className="w-px h-6 mx-0.5 bg-white/10" />

            {collaboratorCount > 0 && (
              <button
                onClick={() => setShowShareModal(true)}
                className="flex items-center gap-1.5 pl-1 pr-3 py-1 rounded-full border bg-gray-900/80 border-white/10 text-gray-300 hover:text-white hover:border-white/20 transition-all backdrop-blur-md"
                title={`${collaboratorCount} ${collaboratorCount === 1 ? 'person' : 'people'} invited`}
              >
                <span
                  className="flex items-center justify-center w-6 h-6 text-[10px] font-bold text-white rounded-full"
                  style={{ background: 'linear-gradient(135deg, var(--c-main), var(--c-dark, var(--c-main)))', boxShadow: '0 0 0 2px rgba(17,17,20,0.9)' }}
                >
                  {collaboratorCount}
                </span>
                <span className="text-xs font-medium">Shared</span>
              </button>
            )}

            <button
              onClick={() => setShowShareModal(true)}
              className="flex items-center gap-2 px-4 py-2 font-medium rounded-xl border bg-gray-900/80 border-white/10 text-gray-200 hover:text-white hover:border-white/20 transition-all backdrop-blur-md"
              title="Invite people to this project"
            >
              <Share2 size={17} />
              <span>Share</span>
            </button>

            <button
              onClick={continueToCode}
              className="flex items-center gap-2 px-4 py-2 font-semibold text-black transition-all rounded-xl shadow-lg hover:brightness-110"
              style={{ background: 'var(--c-main)', boxShadow: '0 8px 24px -6px rgba(var(--c-main-rgb), 0.55)' }}
              title="Hand this design, the plan and your changes to the Code section"
            >
              <span>Continue to Code</span>
              <ArrowRight size={17} />
            </button>
          </div>
        </motion.div>

        <ShareModal
          isOpen={showShareModal}
          onClose={() => setShowShareModal(false)}
          shareUrl={typeof window !== 'undefined' && projectId ? `${window.location.origin}${pathname}?pid=${projectId}` : undefined}
        />
        <PlanSheet
          plan={project?.plan}
          open={planOpen}
          onClose={() => setPlanOpen(false)}
          action={{ label: 'Continue to Code', onClick: continueToCode }}
        />

        <AnimatePresence>{handingOff && <CodeHandoff onDone={() => router.push('/code')} />}</AnimatePresence>

        {/* Undo Toast */}
        <AnimatePresence>
          {showUndoToast && history.length > 0 && (
            <motion.div
              initial={{ opacity: 0, y: 50, scale: 0.9 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 20, scale: 0.9 }}
              className="fixed bottom-24 left-1/2 -translate-x-1/2 z-[100] flex items-center gap-4 px-6 py-3 bg-gray-900 border border-white/10 rounded-2xl shadow-2xl"
            >
              <div className="flex items-center gap-2 text-sm text-gray-300">
                <Trash2 size={16} className="text-red-400" />
                <span>Item deleted</span>
              </div>
              <div className="w-px h-4 bg-gray-700" />
              <button
                onClick={undo}
                className="flex items-center gap-2 text-sm font-bold text-[var(--c-main)] transition-colors hover:opacity-80"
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
)}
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
            onGroup={groupElements}
            onUngroup={ungroupElements}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showLivePreview && (
          <LivePreview
            onClose={() => setShowLivePreview(false)}
            elements={elements}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showResponsive && <ResponsiveCompare elements={elements} onClose={() => setShowResponsive(false)} />}
      </AnimatePresence>
    </div>
  );
}