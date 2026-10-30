'use client';

/**
 * StatusBar
 * ----------------------------------------
 * The strip under the IDE — left: branch (+ changes), sync, errors and
 * warnings, what the agents are doing; right: caret position (click to go
 * to a line), indentation, encoding, line endings, the file's language
 * (click to change), running services, assistant toggle.
 */

import { Bell, CircleAlert, GitBranch, PanelBottom, RefreshCw, Server, Sparkles, TriangleAlert } from 'lucide-react';
import { LANGUAGES, languageLabel } from './highlight';
import { DropMenu } from './menus';
import styles from '../ide.module.css';

export default function StatusBar({ changes, errors, warnings, phase, cursor, lang, onLang, tabSize, onTabSize, services, aiOpen, onToggleAi, onGit, onProblems, onGoto, onServices, hasFile, saveState, panelOpen, onTogglePanel, mod, unread, notesOpen, onNotes }) {
  const building = phase !== 'ready';
  return (
    <footer className={styles.status} role="contentinfo" aria-label="Status bar">
      <div className={styles.statusSide}>
        <button type="button" className={styles.statusBtn} onClick={onGit} title="Source control">
          <GitBranch size={12} /> main{changes ? <b>{changes}</b> : null}
        </button>
        <span className={styles.statusItem} title="The workspace is saved to your project">
          <RefreshCw size={11} className={saveState === 'saving' ? styles.spin : undefined} /> {saveState === 'saving' ? 'Saving…' : saveState === 'unsaved' ? 'Unsaved changes' : 'Saved'}
        </span>
        <button type="button" className={styles.statusBtn} onClick={onProblems} title="Show problems" aria-label={`${errors} errors, ${warnings} warnings`}>
          <CircleAlert size={12} /> {errors}
          <TriangleAlert size={12} /> {warnings}
        </button>
        <span className={styles.statusItem} data-live={building ? 'true' : undefined}>
          <i className={building ? styles.statusPulse : styles.statusOk} />
          {building ? 'Agents are writing the project…' : 'Build ready'}
        </span>
      </div>

      <div className={styles.statusSide}>
        {hasFile && (
          <>
            <button type="button" className={styles.statusBtn} onClick={onGoto} title="Go to line (Ctrl+G)">
              Ln {cursor.line}, Col {cursor.col}
              {cursor.len ? ` (${cursor.len} selected)` : ''}
            </button>
            <button type="button" className={styles.statusBtn} onClick={onTabSize} title="Indent size — click to switch 2 / 4">
              Spaces: {tabSize}
            </button>
            <span className={styles.statusItem}>UTF-8</span>
            <span className={styles.statusItem}>LF</span>
            <DropMenu
              up
              align="right"
              className={styles.statusBtn}
              title="Select language mode"
              aria-label={`Language: ${languageLabel(lang)}`}
              label="Language"
              trigger={languageLabel(lang)}
              items={LANGUAGES.map((l) => ({ label: l.label, checked: l.id === lang, onClick: () => onLang(l.id) }))}
            />
          </>
        )}
        <button type="button" className={styles.statusBtn} onClick={onTogglePanel} aria-pressed={panelOpen} title={`${panelOpen ? 'Close' : 'Open'} the terminal / build log / problems panel (${mod} J)`}>
          <PanelBottom size={12} /> Panel
        </button>
        <button type="button" className={styles.statusBtn} onClick={onServices} title="Services">
          <Server size={12} /> {services.running}/{services.total}
        </button>
        <button type="button" className={styles.statusBtn} onClick={onToggleAi} aria-pressed={aiOpen} title="Toggle the assistant">
          <Sparkles size={12} /> AI
        </button>
        <button type="button" className={styles.statusBtn} data-notes-trigger onClick={onNotes} aria-pressed={notesOpen} aria-label={unread ? `${unread} new notifications` : 'Notifications'} title="Notifications">
          <Bell size={12} />
          {unread > 0 && <b>{unread}</b>}
        </button>
      </div>
    </footer>
  );
}
