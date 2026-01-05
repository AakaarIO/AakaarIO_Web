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
  MousePointer2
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

export default function Editor() {
  const location = useLocation();
  const navigate = useNavigate();
  const scrollRef = useRef(null);

  // --- 1. Data & Chat State ---
  const { prompt: initialPrompt } = location.state || { prompt: '' };
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  const [generatedCode, setGeneratedCode] = useState(null);

  // --- 2. Canvas State (Pan & Zoom) ---
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [isDragging, setIsDragging] = useState(false);
  const [lastMousePos, setLastMousePos] = useState({ x: 0, y: 0 });
  
  // --- 3. Selection State ---
  const [isSelected, setIsSelected] = useState(false);
  const [copied, setCopied] = useState(false);

  // --- Initialization ---
  useEffect(() => {
    if (initialPrompt) {
      // Add initial user prompt to chat
      setMessages([{ role: 'user', content: initialPrompt }]);
      setIsTyping(true);

      // Simulate AI generation delay
      setTimeout(() => {
        setIsTyping(false);
        setMessages(prev => [...prev, { 
          role: 'ai', 
          content: "I've generated a landing page based on your prompt. You can see it on the canvas. Feel free to drag the canvas to move around, or click the design to export it." 
        }]);

        // The Simulated HTML Code (Tailwind/MERN style)
        const code = `
          <div class="w-full h-full bg-slate-900 text-white font-sans overflow-hidden rounded-lg shadow-2xl relative">
              <nav class="absolute top-0 w-full p-6 flex justify-between items-center z-10">
                  <span class="font-bold text-xl tracking-tight">AI.Design</span>
                  <div class="space-x-4 text-sm font-medium text-slate-300">
                      <a href="#" class="hover:text-white">Work</a>
                      <a href="#" class="hover:text-white">About</a>
                  </div>
              </nav>
              <div class="relative z-0 h-full flex flex-col items-center justify-center text-center px-4">
                  <div class="absolute inset-0 bg-gradient-to-tr from-blue-600/20 to-purple-600/20"></div>
                  <h1 class="text-4xl md:text-5xl font-extrabold mb-4 bg-clip-text text-transparent bg-gradient-to-r from-blue-400 to-purple-400">
                      ${initialPrompt.substring(0, 30)}...
                  </h1>
                  <p class="text-slate-400 max-w-md mb-8">
                      A modern, responsive design generated instantly using the power of AI. Fully customizable and ready to ship.
                  </p>
                  <button class="bg-white text-slate-900 px-6 py-3 rounded-full font-semibold hover:scale-105 transition-transform">
                      Get Started
                  </button>
              </div>
          </div>
        `;
        setGeneratedCode(code);
      }, 2000);
    }
  }, [initialPrompt]);

  // Auto-scroll chat
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isTyping]);

  // --- Handlers ---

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

  // Canvas Panning Logic
  const handleMouseDown = (e) => {
    // Only drag if clicking background (not the content)
    if (e.target.closest('.selectable-content')) return;
    
    setIsDragging(true);
    setLastMousePos({ x: e.clientX, y: e.clientY });
    setIsSelected(false); // Deselect when clicking background
  };

  const handleMouseMove = (e) => {
    if (!isDragging) return;
    const deltaX = e.clientX - lastMousePos.x;
    const deltaY = e.clientY - lastMousePos.y;
    setPan(prev => ({ x: prev.x + deltaX, y: prev.y + deltaY }));
    setLastMousePos({ x: e.clientX, y: e.clientY });
  };

  const handleMouseUp = () => {
    setIsDragging(false);
  };

  // Export Logic
  const handleExportCode = () => {
    navigator.clipboard.writeText(generatedCode || "");
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="flex h-screen bg-gray-950 overflow-hidden font-sans text-gray-100 selection:bg-indigo-500/30">
      
      {/* =================================================================
           LEFT SIDE: CHAT INTERFACE (Fixed width)
      ================================================================= */}
      <div className="w-96 flex flex-col border-r border-gray-800 bg-gray-900 z-20 shadow-2xl">
        
        {/* Header */}
        <div className="h-16 border-b border-gray-800 flex items-center px-4 gap-3 bg-gray-900 shadow-sm">
          <button 
            onClick={() => navigate('/')} 
            className="p-2 text-gray-400 hover:text-white rounded-lg hover:bg-gray-800 transition-colors"
          >
            <ArrowLeft size={18} />
          </button>
          <div>
            <h1 className="font-semibold text-sm text-white">Editor & Chat</h1>
            <div className="flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse"></span>
              <span className="text-xs text-gray-400">AI Active</span>
            </div>
          </div>
        </div>

        {/* Messages List */}
        <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 scrollbar-thin scrollbar-thumb-gray-700 scrollbar-track-transparent">
          {messages.map((msg, idx) => (
            <ChatMessage key={idx} role={msg.role} content={msg.content} />
          ))}
          {isTyping && (
             <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex gap-3 mb-6">
               <div className="w-8 h-8 rounded-full bg-indigo-600 flex items-center justify-center">
                 <Bot size={16} className="text-white" />
               </div>
               <div className="bg-gray-800 p-3 rounded-2xl rounded-tl-none border border-gray-700 flex gap-1 items-center">
                 <div className="w-1.5 h-1.5 bg-gray-400 rounded-full animate-bounce"></div>
                 <div className="w-1.5 h-1.5 bg-gray-400 rounded-full animate-bounce delay-75"></div>
                 <div className="w-1.5 h-1.5 bg-gray-400 rounded-full animate-bounce delay-150"></div>
               </div>
             </motion.div>
          )}
        </div>

        {/* Chat Input */}
        <div className="p-4 border-t border-gray-800 bg-gray-900">
          <div className="relative">
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && (e.preventDefault(), handleSendMessage())}
              placeholder="Type instructions..."
              className="w-full bg-gray-950 text-gray-200 rounded-xl pl-4 pr-12 py-3 text-sm focus:outline-none focus:ring-1 focus:ring-indigo-500 border border-gray-800 resize-none h-12 scrollbar-none placeholder:text-gray-600"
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
      </div>

      {/* =================================================================
           RIGHT SIDE: INFINITE CANVAS
      ================================================================= */}
      <div 
        className={`flex-1 relative overflow-hidden bg-[#0f1115] ${isDragging ? 'cursor-grabbing' : 'cursor-grab'}`}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
      >
        {/* Canvas Background Pattern (Dots) */}
        <div 
          className="absolute inset-0 pointer-events-none opacity-[0.15]"
          style={{ 
            backgroundImage: 'radial-gradient(#6366f1 1px, transparent 1px)', 
            backgroundSize: '20px 20px',
            transform: `translate(${pan.x % 20}px, ${pan.y % 20}px)` // Parallax effect on dots
          }}
        />

        {/* Toolbar (Zoom & Info) */}
        <div className="absolute top-4 right-4 z-30 flex gap-2">
           <div className="bg-gray-800/90 backdrop-blur border border-gray-700 rounded-lg p-1 flex items-center shadow-lg">
             <button onClick={() => setZoom(z => Math.max(z - 0.1, 0.5))} className="p-1.5 text-gray-400 hover:text-white hover:bg-gray-700 rounded"><ZoomOut size={16} /></button>
             <span className="text-xs font-mono w-10 text-center text-gray-300">{Math.round(zoom * 100)}%</span>
             <button onClick={() => setZoom(z => Math.min(z + 0.1, 2.0))} className="p-1.5 text-gray-400 hover:text-white hover:bg-gray-700 rounded"><ZoomIn size={16} /></button>
           </div>
        </div>

        {/* Movable Canvas Area */}
        <div 
          className="w-full h-full flex items-center justify-center transition-transform duration-75 ease-out"
          style={{ 
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`
          }}
        >
          {generatedCode ? (
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className="relative group selectable-content"
              onClick={(e) => {
                e.stopPropagation(); // Prevent panning start
                setIsSelected(true);
              }}
            >
              
              {/* === SELECTION TOOLBAR (Floating) === */}
              <AnimatePresence>
                {isSelected && (
                  <>
                    {/* Blue Border Highlight */}
                    <motion.div 
                      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                      className="absolute -inset-[2px] border-2 border-indigo-500 rounded-xl pointer-events-none z-10"
                    />

                    {/* Context Menu */}
                    <motion.div 
                      initial={{ opacity: 0, y: 10, scale: 0.95 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 10, scale: 0.95 }}
                      className="absolute -top-14 left-1/2 -translate-x-1/2 bg-gray-800 border border-gray-600 shadow-2xl rounded-lg flex items-center p-1 z-50 whitespace-nowrap"
                    >
                      <button 
                        className="flex items-center gap-2 px-3 py-1.5 hover:bg-gray-700 rounded text-xs text-gray-300 hover:text-white transition-colors"
                        onClick={(e) => { e.stopPropagation(); alert("Image copied (Simulated)"); }}
                      >
                        <ImageIcon size={14} />
                        <span>Copy Image</span>
                      </button>
                      <div className="w-px h-4 bg-gray-600 mx-1"></div>
                      <button 
                        className="flex items-center gap-2 px-3 py-1.5 hover:bg-gray-700 rounded text-xs text-gray-300 hover:text-white transition-colors"
                        onClick={(e) => { e.stopPropagation(); handleExportCode(); }}
                      >
                        {copied ? <Check size={14} className="text-green-400"/> : <Code size={14} />}
                        <span>{copied ? 'Copied' : 'Export Code'}</span>
                      </button>
                    </motion.div>
                  </>
                )}
              </AnimatePresence>

              {/* The Design Content */}
              {/* Simulating a "Browser Window" container inside the canvas */}
              <div className="bg-white w-[900px] h-[600px] rounded-lg shadow-2xl overflow-hidden relative select-none">
                 <div className="h-full w-full" dangerouslySetInnerHTML={{ __html: generatedCode }} />
                 {/* Invisible overlay to capture clicks safely over iframes/html content */}
                 <div className="absolute inset-0 bg-transparent" />
              </div>

            </motion.div>
          ) : (
            // Placeholder State
            <div className="flex flex-col items-center justify-center text-gray-600 opacity-50 select-none">
              <Move size={48} className="mb-4 animate-pulse" />
              <p>Generating Canvas...</p>
            </div>
          )}
        </div>

        {/* Footer Hint */}
        <div className="absolute bottom-4 right-6 text-xs text-gray-600 font-mono pointer-events-none">
           Hold & Drag to Pan • Scroll to Zoom
        </div>

      </div>
    </div>
  );
}