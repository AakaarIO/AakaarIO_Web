<<<<<<< HEAD
'use client';

// Floating pill navigation: AakaarIO logo (home) · File · Resize · Editing ▾ · undo/redo ·
// saved · title … people · Present · Continue to Code · Share. It floats
// over the canvas (see .stage in studio.module.css) and takes its colours
// from the editor theme tokens, so light and dark both work; the brand
// colour shows up in the logo and the Share button.

import React, { useState } from 'react';
import {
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
  Users,
} from 'lucide-react';
import { LogoMark } from '@/components/landing/sections/Footer';
import { Menu, DropdownLabel, cx } from './ui';
import styles from './studio.module.css';
import { useEditorActions } from './actions';
import { FRAMES } from '../../_lib/insert';

const barButton =
  'inline-flex items-center gap-1.5 h-9 px-3 rounded-full text-[13.5px] font-medium text-[var(--s-text)] hover:bg-[var(--s-hover)] transition-colors shrink-0 whitespace-nowrap disabled:opacity-40 disabled:hover:bg-transparent';
const iconButton = cx(barButton, 'w-9 justify-center !px-0');
const divider = <span className="w-px h-5 mx-1 shrink-0 bg-[var(--s-border)]" />;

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
    { label: 'Deploy HTML preview', description: 'Prepare this canvas export for a verified release', icon: <Cloud size={16} />, onClick: a.prepareDeployment },
    { label: 'Deployment dashboard', icon: <Monitor size={16} />, onClick: () => a.router.push('/deployments') },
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
      data-chrome-edge="top"
      className={cx('absolute z-[60] flex items-center gap-0.5 px-2 rounded-full overflow-x-auto', styles.pill, styles.hscroll)}
      style={{ top: 'var(--chrome-gap)', left: 'var(--chrome-gap)', right: 'var(--chrome-gap)', height: 'var(--chrome-top-h)' }}
    >
      {/* The AakaarIO "A" mark — its "i" dot hops now and then, and bounces on hover. Goes home. */}
      <button
        type="button"
        className={cx('flex items-center justify-center w-9 h-9 mr-1 rounded-full shrink-0 hover:bg-[var(--s-hover)]', styles.brandMark)}
        title="AakaarIO home"
        aria-label="AakaarIO home"
        onClick={() => a.router.push('/')}
      >
        <span className="text-[26px] leading-none flex">
          <LogoMark />
        </span>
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
      {divider}
      <button className={iconButton} title="Undo (Ctrl+Z)" disabled={!a.canUndo} onClick={a.undo}>
        <Undo2 size={18} />
      </button>
      <button className={iconButton} title="Redo (Ctrl+Shift+Z)" disabled={!a.canRedo} onClick={a.redo}>
        <Redo2 size={18} />
      </button>
      {divider}
      <span className="hidden sm:inline-flex items-center h-9 px-2 shrink-0 text-[var(--s-muted)]" title="All changes saved in this tab">
        <span className="relative">
          <Cloud size={19} />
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
          className="h-9 px-3 ml-1 text-[13.5px] font-medium rounded-full bg-[var(--s-raised)] text-[var(--s-text)] outline-none border border-[var(--s-accent)] w-56 shrink-0"
        />
      ) : (
        <button className={cx(barButton, 'hidden md:inline-flex ml-1 max-w-[240px] text-[var(--s-muted)]')} title="Rename" onClick={() => setEditingTitle(true)}>
          <span className="truncate">{a.title}</span>
        </button>
      )}

      <div className="flex-1 min-w-2" />

      {a.presence.peers.length > 0 && (
        <div className="flex items-center mr-2 -space-x-2" title={a.presence.peers.map((p) => p.name).join(', ')}>
          {a.presence.peers.slice(0, 4).map((p) => (
            <span key={p.id} className="flex items-center justify-center w-8 h-8 text-xs font-bold text-white border-2 border-[var(--s-bar)] rounded-full" style={{ background: p.color }}>
              {p.name?.[0]?.toUpperCase() || '?'}
            </span>
          ))}
        </div>
      )}
      <button className={cx(barButton, 'border border-[var(--s-border)]')} onClick={() => a.setUI({ presenting: { frameId: (a.frames.find((f) => f.flowStart) || a.selectedFrame || a.frames[0])?.id } })} title="Present the prototype">
        <Play size={15} /> <span className="hidden lg:inline">Present</span>
      </button>
      <button className={cx(barButton, 'ml-1 border border-[var(--s-border)] font-semibold')} onClick={a.continueToCode} title="Hand this design, the plan and your changes to Code">
        <span className="hidden lg:inline">Continue to Code</span>
        <ArrowRight size={15} className="lg:hidden" />
      </button>
      <button
        className="inline-flex items-center h-9 px-4 ml-1 rounded-full text-[13.5px] font-semibold shrink-0 bg-[var(--s-accent)] text-white hover:brightness-105 transition"
        onClick={() => a.setShowShareModal(true)}
        title="Team — members, projects, activity and sharing"
      >
        <Users size={15} className="mr-1.5" /> Team
      </button>
    </header>
  );
}
=======
'use client';

// Floating pill navigation: AakaarIO logo (home) · File · Resize · Editing ▾ · undo/redo ·
// saved · title … people · Present · Continue to Code · Share. It floats
// over the canvas (see .stage in studio.module.css) and takes its colours
// from the editor theme tokens, so light and dark both work; the brand
// colour shows up in the logo and the Share button.

import React, { useState } from 'react';
import {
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
  Users,
} from 'lucide-react';
import { LogoMark } from '@/components/landing/sections/Footer';
import { Menu, DropdownLabel, cx } from './ui';
import styles from './studio.module.css';
import { useEditorActions } from './actions';
import { FRAMES } from '../../_lib/insert';

const barButton =
  'inline-flex items-center gap-1.5 h-9 px-3 rounded-full text-[13.5px] font-medium text-[var(--s-text)] hover:bg-[var(--s-hover)] transition-colors shrink-0 whitespace-nowrap disabled:opacity-40 disabled:hover:bg-transparent';
const iconButton = cx(barButton, 'w-9 justify-center !px-0');
const divider = <span className="w-px h-5 mx-1 shrink-0 bg-[var(--s-border)]" />;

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
      data-chrome-edge="top"
      className={cx('absolute z-[60] flex items-center gap-0.5 px-2 rounded-full overflow-x-auto', styles.pill, styles.hscroll)}
      style={{ top: 'var(--chrome-gap)', left: 'var(--chrome-gap)', right: 'var(--chrome-gap)', height: 'var(--chrome-top-h)' }}
    >
      {/* The AakaarIO "A" mark — its "i" dot hops now and then, and bounces on hover. Goes home. */}
      <button
        type="button"
        className={cx('flex items-center justify-center w-9 h-9 mr-1 rounded-full shrink-0 hover:bg-[var(--s-hover)]', styles.brandMark)}
        title="AakaarIO home"
        aria-label="AakaarIO home"
        onClick={() => a.router.push('/')}
      >
        <span className="text-[26px] leading-none flex">
          <LogoMark />
        </span>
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
      {divider}
      <button className={iconButton} title="Undo (Ctrl+Z)" disabled={!a.canUndo} onClick={a.undo}>
        <Undo2 size={18} />
      </button>
      <button className={iconButton} title="Redo (Ctrl+Shift+Z)" disabled={!a.canRedo} onClick={a.redo}>
        <Redo2 size={18} />
      </button>
      {divider}
      <span className="hidden sm:inline-flex items-center h-9 px-2 shrink-0 text-[var(--s-muted)]" title="All changes saved in this tab">
        <span className="relative">
          <Cloud size={19} />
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
          className="h-9 px-3 ml-1 text-[13.5px] font-medium rounded-full bg-[var(--s-raised)] text-[var(--s-text)] outline-none border border-[var(--s-accent)] w-56 shrink-0"
        />
      ) : (
        <button className={cx(barButton, 'hidden md:inline-flex ml-1 max-w-[240px] text-[var(--s-muted)]')} title="Rename" onClick={() => setEditingTitle(true)}>
          <span className="truncate">{a.title}</span>
        </button>
      )}

      <div className="flex-1 min-w-2" />

      {a.presence.peers.length > 0 && (
        <div className="flex items-center mr-2 -space-x-2" title={a.presence.peers.map((p) => p.name).join(', ')}>
          {a.presence.peers.slice(0, 4).map((p) => (
            <span key={p.id} className="flex items-center justify-center w-8 h-8 text-xs font-bold text-white border-2 border-[var(--s-bar)] rounded-full" style={{ background: p.color }}>
              {p.name?.[0]?.toUpperCase() || '?'}
            </span>
          ))}
        </div>
      )}
      <button className={cx(barButton, 'border border-[var(--s-border)]')} onClick={() => a.setUI({ presenting: { frameId: (a.frames.find((f) => f.flowStart) || a.selectedFrame || a.frames[0])?.id } })} title="Present the prototype">
        <Play size={15} /> <span className="hidden lg:inline">Present</span>
      </button>
      <button className={cx(barButton, 'ml-1 border border-[var(--s-border)] font-semibold')} onClick={a.continueToCode} title="Hand this design, the plan and your changes to Code">
        <span className="hidden lg:inline">Continue to Code</span>
        <ArrowRight size={15} className="lg:hidden" />
      </button>
      <button
        className="inline-flex items-center h-9 px-4 ml-1 rounded-full text-[13.5px] font-semibold shrink-0 bg-[var(--s-accent)] text-white hover:brightness-105 transition"
        onClick={() => a.setShowShareModal(true)}
        title="Team — members, projects, activity and sharing"
      >
        <Users size={15} className="mr-1.5" /> Team
      </button>
    </header>
  );
}
>>>>>>> 12ea3adb8054048648daff8328cd752e0f0a9e55
