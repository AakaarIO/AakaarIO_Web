'use client';

import React, { useState } from 'react';
import { motion } from 'framer-motion';
import {
  Maximize2,
  ExternalLink,
  X,
  Monitor,
  Smartphone,
  Tablet,
  Laptop,
} from 'lucide-react';
import { scrollbarStyles } from '../_lib/styles';
import { elementInlineStyle, isImage } from '../_lib/elementStyle';

// --- Live Preview Overlay ---
export const LivePreview = ({ onClose, elements }) => {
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
                      ...elementInlineStyle(el),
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
                    {isImage(el) ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={el.content} alt="" className="w-full h-full" style={{ objectFit: el.css?.objectFit || 'cover', borderRadius: 'inherit' }} />
                    ) : (
                      el.content
                    )}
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
