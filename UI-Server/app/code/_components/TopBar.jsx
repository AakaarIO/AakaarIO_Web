'use client';

/**
 * TopBar
 * ----------------------------------------
 *  brand · project switcher · branch  |  search / command palette (Ctrl K)  |
 *  edit design · Run · Deploy · account
 *
 * The project menu reaches the plan, the Canvas.io design and a fresh
 * Blueprint; the branch menu the source-control panel; the avatar menu
 * settings, shortcuts and sign-in.
 */

import Link from 'next/link';
import { useHomeHref } from '@/lib/homeHref';
import { Cloud, Command, FileText, GitBranch, Keyboard, Layers, LogIn, Palette, Minimize2, PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen, Pencil, Play, Plus, Search, Settings, ChevronDown } from 'lucide-react';
import { LogoMark } from '@/components/landing/sections/Footer';
import { DropMenu } from './menus';
import PillNav from './PillNav';
import styles from '../ide.module.css';

export default function TopBar({ project, changes, mod, running, canRun, canDeploy, onPalette, onRun, onDeploy, onPlan, onDesign, onNewProject, onGit, onSignIn, onSettings, onShortcuts, onView, sidebarOpen, rightOpen, onToggleSidebar, onToggleRight, pill, onPill, onCollapse }) {
  const home = useHomeHref();
  const initial = (project || 'P').trim().charAt(0).toUpperCase();
  return (
    <header className={styles.topbar}>
      <div className={styles.topLeft}>
        <Link href={home} className={styles.brand} aria-label="Aakaar.io home">
          <span className={styles.wordmark}>
            <LogoMark />
            <span>
              akaar<span className={styles.io}>.io</span>
            </span>
          </span>
        </Link>
        <span className={styles.topSep} aria-hidden="true" />
        <DropMenu
          className={styles.crumbBtn}
          label="Project"
          title="Switch project"
          trigger={
            <>
              <Layers size={15} />
              <span className={styles.crumbText}>{project}</span>
              <ChevronDown size={13} />
            </>
          }
          items={[
            { label: 'Blueprint plan', icon: FileText, onClick: onPlan },
            { label: 'Design in Canvas.io', icon: Palette, onClick: onDesign },
            { divider: true },
            { label: 'Database', onClick: () => onView('database') },
            { label: 'Build & deploy', icon: Cloud, onClick: () => onView('deploy') },
            { divider: true },
            { label: 'New project…', icon: Plus, onClick: onNewProject },
          ]}
        />
        <DropMenu
          className={styles.crumbBtn}
          label="Branch"
          title="Branch"
          trigger={
            <>
              <GitBranch size={14} />
              <span className={styles.crumbText}>main</span>
              {changes ? <b className={styles.crumbBadge}>{changes}</b> : null}
            </>
          }
          items={[
            { label: 'main', checked: true },
            { label: changes ? `Review ${changes} change${changes === 1 ? '' : 's'}…` : 'Source control', icon: GitBranch, onClick: onGit },
          ]}
        />
      </div>

      <PillNav variant="ide" active={pill} onPick={onPill} />

      <button type="button" className={styles.paletteTrigger} onClick={onPalette} aria-label="Search files, components, or ask AI. Opens the command palette">
        <Search size={15} aria-hidden="true" />
        <span>Search files, components, or ask AI…</span>
        <kbd>
          {mod === '⌘' ? '⌘' : 'Ctrl'} K
        </kbd>
      </button>

      <div className={styles.topRight}>
        <button type="button" className={styles.collapseBtn} onClick={onCollapse} title="Collapse the IDE and go back to the Builder">
          <Minimize2 size={14} /> Collapse IDE
        </button>
        <span className={styles.topSep} aria-hidden="true" />
        <button type="button" className={styles.iconTop} onClick={onToggleSidebar} aria-pressed={sidebarOpen} aria-label={sidebarOpen ? 'Collapse the sidebar' : 'Open the sidebar'} title={`${sidebarOpen ? 'Collapse' : 'Open'} the sidebar (${mod} B)`}>
          {sidebarOpen ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}
        </button>
        <button type="button" className={styles.iconTop} onClick={onToggleRight} aria-pressed={rightOpen} aria-label={rightOpen ? 'Collapse the assistant panel' : 'Open the assistant panel'} title={`${rightOpen ? 'Collapse' : 'Open'} the assistant panel (${mod} ⇧ A)`}>
          {rightOpen ? <PanelRightClose size={16} /> : <PanelRightOpen size={16} />}
        </button>
        <span className={styles.topSep} aria-hidden="true" />
        <button type="button" className={styles.iconTop} onClick={onDesign} title="Edit the design in Canvas.io" aria-label="Edit the design in Canvas.io">
          <Pencil size={16} />
        </button>
        <button type="button" className={styles.topBtn} onClick={onRun} disabled={!canRun} title={running ? 'Services are running — click to restart them (npm run dev)' : 'Start the dev servers (npm run dev)'}>
          <Play size={13} fill="currentColor" /> Run
          {running && <i className={styles.liveDot} aria-hidden="true" />}
        </button>
        <button type="button" className={styles.topBtn} onClick={onDeploy} disabled={!canDeploy} title="Build & deploy">
          <Cloud size={14} /> Deploy
        </button>
        <DropMenu
          className={styles.avatar}
          align="right"
          label="Account"
          title="Account"
          aria-label="Account menu"
          trigger={initial}
          items={[
            { label: 'Settings', icon: Settings, shortcut: `${mod} ,`, onClick: onSettings },
            { label: 'Keyboard shortcuts', icon: Keyboard, shortcut: `${mod} ⇧ /`, onClick: onShortcuts },
            { label: 'Command palette', icon: Command, shortcut: `${mod} K`, onClick: onPalette },
            { divider: true },
            { label: 'Sign in', icon: LogIn, onClick: onSignIn },
          ]}
        />
      </div>
    </header>
  );
}
