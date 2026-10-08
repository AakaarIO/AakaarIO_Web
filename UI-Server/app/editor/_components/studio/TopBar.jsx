'use client';

// Canva-style header: Home · File · Resize · Editing ▾ · undo/redo · saved ·
// title … people · Preview · Continue to Code · Share. The gradient uses the
// brand palette (--c-dark / --c-main / --c-light), not Canva's.

import React, { useState } from 'react';
import {
  Home,
  Undo2,
  Redo2,
  Cloud,
  Check,
  Pencil,
  Sparkles,
  SlidersHorizontal,
  FileText,
  Eye,
  Monitor,
  Download,
  Frame,
  Sun,
  Moon,
  Keyboard,
  Play,
  ArrowRight,
  Smartphone,
  Tablet,
  Laptop,
} from 'lucide-react';
import { Menu, DropdownLabel, cx } from './ui';
import { useEditorActions } from './actions';
import { FRAMES } from '../../_lib/insert';

const barButton = 'inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-[14px] font-medium text-white/95 hover:bg-white/15 transition-colors disabled:opacity-40 disabled:hover:bg-transparent';

const RESIZE_ICONS = { desktop: Laptop, tablet: Tablet, mobile: Smartphone, section: Frame };

export function TopBar() {
  const a = useEditorActions();
  const [editingTitle, setEditingTitle] = useState(false);

  const fileItems = [
    { heading: 'Design' },
    a.project?.plan && { label: 'Blueprint plan', description: 'The plan this canvas was built from', icon: <FileText size={16} />, onClick: () => a.setPlanOpen(true) },
    { label: 'Live preview', icon: <Eye size={16} />, onClick: () => a.setShowLivePreview(true) },
    { label: 'Responsive view', description: 'Desktop, tablet and mobile side by side', icon: <Monitor size={16} />, onClick: () => a.setShowResponsive(true) },
    { label: a.showOnlyDisplay ? 'Show all elements' : 'Show frames only', icon: <Frame size={16} />, onClick: () => a.setShowOnlyDisplay(!a.showOnlyDisplay) },
    { divider: true },
    { label: 'Download code (.zip)', description: 'React + Tailwind, one file per frame', icon: <Download size={16} />, onClick: a.handleExportCode },
    { label: 'Continue to Code', icon: <ArrowRight size={16} />, onClick: a.continueToCode },
    { divider: true },
    { heading: 'View' },
    { label: a.theme === 'dark' ? 'Light theme' : 'Dark theme', icon: a.theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />, onClick: a.toggleTheme },
    { label: 'Keyboard shortcuts', icon: <Keyboard size={16} />, hint: '?', onClick: () => a.setShortcutsOpen(true) },
  ];

  const resizeItems = [
    { heading: a.selectedFrame ? `Resize “${a.selectedFrame.screen || 'frame'}”` : 'Add a frame' },
    ...FRAMES.map((f) => {
      const Icon = RESIZE_ICONS[f.key] || Frame;
      return {
        label: f.name,
        hint: f.note,
        icon: <Icon size={16} />,
        onClick: () => (a.selectedFrame ? a.updateElement(a.selectedFrame.id, { width: f.width, height: f.height }, false) : a.insertAtCenter(f)),
      };
    }),
  ];

  const modeItems = [
    {
      label: 'Simple',
      description: 'Everything at a click — panels and the toolbar above the canvas',
      icon: <Sparkles size={16} />,
      checked: a.mode === 'simple',
      onClick: () => a.setMode('simple'),
    },
    {
      label: 'Pro',
      description: 'Adds the Design panel with exact numbers, layers and tools',
      icon: <SlidersHorizontal size={16} />,
      checked: a.mode === 'pro',
      onClick: () => a.setMode('pro'),
    },
  ];

  return (
    <header
      className="relative z-[60] flex items-center h-14 gap-1 px-3 shrink-0 text-white"
      style={{ background: 'linear-gradient(90deg, var(--c-dark, #9a3412) 0%, var(--c-main, #ff6b00) 55%, var(--c-light, #ffb26b) 100%)' }}
    >
      <button className={cx(barButton, 'w-9 justify-center !px-0')} title="Home" onClick={() => a.router.push('/')}>
        <Home size={20} />
      </button>
      <Menu trigger={({ toggle }) => <button className={barButton} onClick={toggle}>File</button>} items={fileItems} width={280} />
      <Menu trigger={({ toggle }) => <button className={barButton} onClick={toggle}>Resize</button>} items={resizeItems} width={260} />
      <Menu
        trigger={({ toggle }) => (
          <button className={barButton} onClick={toggle} title="Editing mode">
            <Pencil size={16} />
            <DropdownLabel>{a.mode === 'pro' ? 'Pro' : 'Editing'}</DropdownLabel>
          </button>
        )}
        items={modeItems}
        width={300}
      />
      <span className="w-px h-6 mx-1 bg-white/30" />
      <button className={cx(barButton, 'w-9 justify-center !px-0')} title="Undo (Ctrl+Z)" disabled={!a.canUndo} onClick={a.undo}>
        <Undo2 size={20} />
      </button>
      <button className={cx(barButton, 'w-9 justify-center !px-0')} title="Redo (Ctrl+Shift+Z)" disabled={!a.canRedo} onClick={a.redo}>
        <Redo2 size={20} />
      </button>
      <span className="w-px h-6 mx-1 bg-white/30" />
      <span className="inline-flex items-center h-9 px-2 text-white/90" title="All changes saved in this tab">
        <span className="relative">
          <Cloud size={20} />
          <Check size={10} strokeWidth={3} className="absolute left-[5px] top-[6px]" />
        </span>
      </span>
      {editingTitle ? (
        <input
          autoFocus
          defaultValue={a.title}
          onBlur={(e) => {
            a.setTitle(e.target.value.trim() || a.title);
            setEditingTitle(false);
          }}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === 'Escape') && e.currentTarget.blur()}
          className="h-9 px-3 ml-1 text-[14px] font-medium rounded-lg bg-white/20 text-white placeholder:text-white/60 outline-none w-64"
        />
      ) : (
        <button className={cx(barButton, 'ml-1 max-w-[260px] text-white/80')} title="Rename" onClick={() => setEditingTitle(true)}>
          <span className="truncate">{a.title}</span>
        </button>
      )}

      <div className="flex-1" />

      {a.presence.peers.length > 0 && (
        <div className="flex items-center mr-2 -space-x-2" title={a.presence.peers.map((p) => p.name).join(', ')}>
          {a.presence.peers.slice(0, 4).map((p) => (
            <span key={p.id} className="flex items-center justify-center w-8 h-8 text-xs font-bold text-white border-2 border-white rounded-full" style={{ background: p.color }}>
              {p.name?.[0]?.toUpperCase() || '?'}
            </span>
          ))}
        </div>
      )}
      <button className={cx(barButton, 'border border-white/40')} onClick={() => a.setUI({ presenting: { frameId: (a.frames.find((f) => f.flowStart) || a.selectedFrame || a.frames[0])?.id } })} title="Present the prototype">
        <Play size={16} /> Present
      </button>
      <button className={cx(barButton, 'border border-white/40 font-semibold')} onClick={a.continueToCode} title="Hand this design, the plan and your changes to Code">
        Continue to Code
      </button>
      <button
        className="inline-flex items-center h-9 px-4 ml-1 rounded-lg text-[14px] font-semibold bg-white text-[#111113] hover:bg-white/90 transition-colors"
        onClick={() => a.setShowShareModal(true)}
      >
        Share
      </button>
    </header>
  );
}
