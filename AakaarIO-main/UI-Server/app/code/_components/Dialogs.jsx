'use client';

/**
 * Dialogs
 * ----------------------------------------
 *  <SettingsPanel>    editor + layout preferences (font size, indent size,
 *                     minimap, breadcrumbs, line highlight, auto save,
 *                     format on save, editor theme)
 *  <ShortcutsDialog>  every keyboard shortcut, by area
 *  <ConfirmDialog>    "Delete page.tsx?" — focus starts on the safe button
 *
 * Dialogs trap Escape, return focus to where they were opened and close on a
 * click outside.
 */

import { useEffect, useRef } from 'react';
import { Minus, Plus, RotateCcw, X } from 'lucide-react';
import { DEFAULT_PREFS } from '../_lib/prefs';
import styles from '../ide.module.css';

function useEscape(onClose) {
  useEffect(() => {
    const on = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', on, true);
    return () => window.removeEventListener('keydown', on, true);
  }, [onClose]);
}

function Modal({ title, onClose, children, wide = false, labelledBy }) {
  const ref = useRef(null);
  useEscape(onClose);
  useEffect(() => {
    const prev = document.activeElement;
    return () => prev?.focus?.();
  }, []);
  return (
    <div className={styles.modalBack} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} className={`${styles.modal} ${wide ? styles.modalWide : ''}`} role="dialog" aria-modal="true" aria-labelledby={labelledBy}>
        <header>
          <h2 id={labelledBy}>{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close">
            <X size={15} />
          </button>
        </header>
        {children}
      </div>
    </div>
  );
}

export function ConfirmDialog({ title, message, confirmLabel = 'Delete', danger = true, onConfirm, onCancel }) {
  const cancelRef = useRef(null);
  useEffect(() => cancelRef.current?.focus(), []);
  return (
    <Modal title={title} onClose={onCancel} labelledBy="confirm-title">
      <p className={styles.modalText}>{message}</p>
      <footer>
        <button ref={cancelRef} type="button" className={styles.btnGhost} onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className={danger ? styles.btnDanger : styles.btnAccent} onClick={onConfirm}>
          {confirmLabel}
        </button>
      </footer>
    </Modal>
  );
}

export function ShortcutsDialog({ mod, onClose }) {
  const groups = [
    ['General', [['Command palette', `${mod} K`], ['Quick open file', `${mod} P`], ['Commands only', `${mod} ⇧ P`], ['Settings', `${mod} ,`], ['Keyboard shortcuts', `${mod} /`.replace('/', '⇧ /')]]],
    ['Layout', [['Toggle sidebar', `${mod} B`], ['Toggle bottom panel', `${mod} J`], ['Toggle terminal', `${mod} \``], ['Toggle assistant', `${mod} ⇧ A`], ['Focus mode (full editor)', `${mod} ⇧ M`]]],
    ['Panels', [['Explorer', `${mod} ⇧ E`], ['Search in files', `${mod} ⇧ F`], ['Source control', `${mod} ⇧ G`], ['Problems', `${mod} ⇧ X`]]],
    ['Editor', [['Save', `${mod} S`], ['Find', `${mod} F`], ['Replace', `${mod} H`], ['Go to line', `${mod} G`], ['Toggle line comment', `${mod} /`], ['Move line up / down', 'Alt ↑ / ↓'], ['Copy line up / down', 'Alt ⇧ ↑ / ↓'], ['Delete line', `${mod} ⇧ K`], ['Indent / outdent', 'Tab / ⇧ Tab'], ['Insert line below', `${mod} Enter`], ['Zoom in / out', `${mod} + / −`], ['Trigger suggestions', `${mod} Space`], ['Accept suggestion', 'Tab / Enter'], ['Next / previous change (in a diff)', 'F7 / ⇧ F7']]],
    ['Files & tabs', [['Rename (in the explorer)', 'F2'], ['Delete (in the explorer)', 'Del'], ['Close tab', 'Alt W'], ['Next / previous tab', 'Ctrl Tab / Ctrl ⇧ Tab'], ['New file', 'Alt N']]],
  ];
  return (
    <Modal title="Keyboard shortcuts" onClose={onClose} wide labelledBy="shortcuts-title">
      <div className={styles.shortcutGrid}>
        {groups.map(([name, rows]) => (
          <section key={name}>
            <h3>{name}</h3>
            <dl>
              {rows.map(([label, keys]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>
                    {keys.split(' ').map((k, i) => (
                      <kbd key={i}>{k}</kbd>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Modal>
  );
}

function Switch({ checked, onChange, label, hint }) {
  return (
    <label className={styles.setRow}>
      <span>
        {label}
        {hint && <small>{hint}</small>}
      </span>
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} className={styles.switch} />
    </label>
  );
}

export function SettingsPanel({ prefs, update, onClose }) {
  const ref = useRef(null);
  useEffect(() => {
    const down = (e) => !ref.current?.contains(e.target) && !e.target.closest('[data-settings-trigger]') && onClose();
    window.addEventListener('pointerdown', down, true);
    return () => window.removeEventListener('pointerdown', down, true);
  }, [onClose]);
  useEscape(onClose);
  useEffect(() => ref.current?.querySelector('button, input')?.focus(), []);

  return (
    <div ref={ref} className={styles.settings} role="dialog" aria-label="Settings">
      <header>
        <h2>Settings</h2>
        <button type="button" onClick={() => update(DEFAULT_PREFS)} title="Reset to defaults" aria-label="Reset to defaults">
          <RotateCcw size={13} />
        </button>
      </header>

      <p className={styles.setGroup}>Interface</p>
      <div className={styles.setRow}>
        <span>
          Interface size
          <small>How large the whole IDE is drawn</small>
        </span>
        <div className={styles.segmented} role="radiogroup" aria-label="Interface size">
          {[[0.7, '70%'], [0.8, '80%'], [0.9, '90%'], [1, '100%']].map(([v, label]) => (
            <button key={v} type="button" role="radio" aria-checked={prefs.uiScale === v} onClick={() => update({ uiScale: v })}>
              {label}
            </button>
          ))}
        </div>
      </div>

      <p className={styles.setGroup}>Editor</p>
      <div className={styles.setRow}>
        <span>Font size</span>
        <div className={styles.stepper}>
          <button type="button" onClick={() => update({ fontSize: Math.max(10, prefs.fontSize - 1) })} aria-label="Decrease font size">
            <Minus size={13} />
          </button>
          <output aria-live="polite">{prefs.fontSize}px</output>
          <button type="button" onClick={() => update({ fontSize: Math.min(24, prefs.fontSize + 1) })} aria-label="Increase font size">
            <Plus size={13} />
          </button>
        </div>
      </div>
      <div className={styles.setRow}>
        <span>Indent size</span>
        <div className={styles.segmented} role="radiogroup" aria-label="Indent size">
          {[2, 4].map((n) => (
            <button key={n} type="button" role="radio" aria-checked={prefs.tabSize === n} onClick={() => update({ tabSize: n })}>
              {n} spaces
            </button>
          ))}
        </div>
      </div>
      <div className={styles.setRow}>
        <span>Theme</span>
        <div className={styles.segmented} role="radiogroup" aria-label="Editor theme">
          {[['dark', 'Dark'], ['light', 'Light']].map(([id, label]) => (
            <button key={id} type="button" role="radio" aria-checked={prefs.editorTheme === id} onClick={() => update({ editorTheme: id })}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <Switch label="Minimap" checked={prefs.minimap} onChange={(v) => update({ minimap: v })} />
      <Switch label="Breadcrumbs" checked={prefs.breadcrumbs} onChange={(v) => update({ breadcrumbs: v })} />
      <Switch label="Highlight current line" checked={prefs.lineHighlight} onChange={(v) => update({ lineHighlight: v })} />

      <p className={styles.setGroup}>Files</p>
      <Switch label="Auto save" hint="Save the project a moment after you stop typing" checked={prefs.autoSave} onChange={(v) => update({ autoSave: v })} />
      <Switch label="Format on save" hint="Tidy whitespace; pretty-print JSON" checked={prefs.formatOnSave} onChange={(v) => update({ formatOnSave: v })} />
    </div>
  );
}
