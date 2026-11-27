'use client';

// Mounted once in app/layout.js: the confirm dialog, toasts, the Ctrl/Cmd+K
// command palette (with a ? shortcut sheet) and first sign-in onboarding.

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useRouter } from '@/lib/navigate';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { AlertTriangle, ArrowRight, Clock, Keyboard, Plus } from 'lucide-react';
import { closeConfirm, dismissToast, useKitState } from './store';
import { usePersistedState } from '@/hooks/usePersistedState';
import { loadProject } from '@/lib/project';
import Onboarding from './Onboarding';
import s from './kit.module.css';

// pages with their own Ctrl/Cmd+K
const PALETTE_OFF = ['/templates'];

export const PAGES = [
  { label: 'Home', href: '/' },
  { label: 'New project', href: '/prompt-entry', keywords: 'prompt build start' },
  { label: 'Editor', href: '/editor', keywords: 'canvas design' },
  { label: 'Code', href: '/code', keywords: 'ide files' },
  { label: 'Deployments', href: '/deployments', keywords: 'hosting domains' },
  { label: 'Deployer', href: '/deployer', keywords: 'deploy publish' },
  { label: 'Maintenance', href: '/maintenance', keywords: 'monitoring crew' },
  { label: 'CRM workspace', href: '/workspace/crm', keywords: 'orion' },
  { label: 'Templates', href: '/templates' },
  { label: 'Gallery', href: '/gallery' },
  { label: 'Pricing', href: '/pricing', keywords: 'plans billing' },
  { label: 'Settings', href: '/settings', keywords: 'account password billing credits preferences' },
];

const SHORTCUTS = [
  [['Ctrl / ⌘ + K'], 'Open the command palette'],
  [['?'], 'Show these shortcuts'],
  [['Esc'], 'Close a dialog or the palette'],
  [['↑', '↓', 'Enter'], 'Move and choose in the palette'],
];

export default function KitHost() {
  const kit = useKitState();
  return (
    // reducedMotion="user": with prefers-reduced-motion the enter/exit
    // animations below keep only their fades, no movement.
    <MotionConfig reducedMotion="user">
      <AnimatePresence>{kit.confirm ? <ConfirmDialog key="confirm" {...kit.confirm} /> : null}</AnimatePresence>
      <Toasts toasts={kit.toasts} />
      <Palette />
      <Onboarding />
    </MotionConfig>
  );
}

function useDialogFocus(ref, onEscape) {
  const escRef = useRef(onEscape);
  useEffect(() => {
    escRef.current = onEscape;
  });
  useEffect(() => {
    const previous = document.activeElement;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        escRef.current();
      } else if (e.key === 'Tab' && ref.current) {
        const items = ref.current.querySelectorAll('button, input, [href]');
        if (!items.length) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      previous?.focus?.();
    };
  }, [ref]);
}

function ConfirmDialog({ title, text, confirmLabel, cancelLabel, destructive }) {
  const ref = useRef(null);
  const cancelRef = useRef(null);
  const titleId = useId();
  const textId = useId();
  useDialogFocus(ref, () => closeConfirm(false));
  // the safe choice has focus, so a stray Enter never deletes anything
  useEffect(() => cancelRef.current?.focus(), []);
  return (
    <div className={s.overlay}>
      <motion.div className={s.scrim} onClick={() => closeConfirm(false)} aria-hidden="true" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }} />
      <motion.div
        ref={ref}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={text ? textId : undefined}
        className={s.dialog}
        initial={{ opacity: 0, scale: 0.96, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.97, y: 4 }}
        transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
      >
        <div style={{ display: 'flex', gap: 12 }}>
          {destructive ? (
            <span className={s.emptyIcon} style={{ background: 'rgba(239,68,68,0.12)', color: '#f87171', flexShrink: 0, width: 36, height: 36 }}>
              <AlertTriangle size={16} aria-hidden="true" />
            </span>
          ) : null}
          <div>
            <h2 id={titleId} className={s.dialogTitle}>{title}</h2>
            {text ? <p id={textId} className={s.dialogText}>{text}</p> : null}
          </div>
        </div>
        <div className={s.dialogActions}>
          <button ref={cancelRef} type="button" className={s.btn} onClick={() => closeConfirm(false)}>{cancelLabel}</button>
          <button type="button" className={destructive ? s.btnDanger : s.btnPrimary} onClick={() => closeConfirm(true)}>{confirmLabel}</button>
        </div>
      </motion.div>
    </div>
  );
}

function Toasts({ toasts }) {
  return (
    <div className={s.toasts} role="status" aria-live="polite">
      <AnimatePresence initial={false}>
      {toasts.map((t) => (
        <motion.div
          key={t.id}
          className={`${s.toast} ${t.tone === 'error' ? s.toastError : ''}`}
          initial={{ opacity: 0, y: 10, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 6, scale: 0.98 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
        >
          <span>{t.message}</span>
          {t.action ? (
            <button type="button" className={s.toastAction} onClick={t.action.onClick}>{t.action.label}</button>
          ) : (
            <button type="button" className={s.toastAction} aria-label="Dismiss" onClick={() => dismissToast(t.id)} style={{ color: 'rgba(255,255,255,0.5)' }}>✕</button>
          )}
        </motion.div>
      ))}
      </AnimatePresence>
    </div>
  );
}

const isTyping = (el) => el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));

function Palette() {
  const pathname = usePathname() || '/';
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [help, setHelp] = useState(false);
  const [recent, setRecent] = usePersistedState('aakaar:recent-pages', []);

  // remember the last few pages visited, for "Recent"
  useEffect(() => {
    const page = PAGES.find((p) => p.href !== '/' && pathname.startsWith(p.href));
    if (page) setRecent((r) => [page.href, ...r.filter((h) => h !== page.href)].slice(0, 4));
  }, [pathname, setRecent]);

  useEffect(() => {
    const onKey = (e) => {
      if (PALETTE_OFF.some((p) => pathname.startsWith(p))) return;
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && (e.key?.toLowerCase() === 'k' || e.code === 'KeyK')) {
        e.preventDefault();
        setOpen((o) => !o);
        return;
      }
      if (e.key === '?' && !e.ctrlKey && !e.metaKey && !isTyping(e.target) && !document.querySelector('[role="dialog"],[role="alertdialog"]')) {
        e.preventDefault();
        setHelp((h) => !h);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pathname]);

  if (help) return <ShortcutSheet onClose={() => setHelp(false)} />;
  if (!open) return null;
  return (
    <PaletteDialog
      recent={recent}
      onClose={() => setOpen(false)}
      onHelp={() => {
        setOpen(false);
        setHelp(true);
      }}
      go={(href) => {
        setOpen(false);
        router.push(href);
      }}
    />
  );
}

function PaletteDialog({ recent, onClose, onHelp, go }) {
  const ref = useRef(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  useDialogFocus(ref, onClose);

  const items = useMemo(() => {
    const project = loadProject();
    const out = [];
    if (project?.prompt) {
      const where = project.stage === 'canvas' ? '/editor' : project.stage === 'code' ? '/code' : '/prompt-entry';
      out.push({ group: 'Continue', label: `Continue “${String(project.name || project.prompt).slice(0, 48)}”`, href: where, icon: Clock });
    }
    out.push({ group: 'Actions', label: 'Start a new project', href: '/prompt-entry', icon: Plus, keywords: 'create build' });
    out.push({ group: 'Actions', label: 'Keyboard shortcuts', run: onHelp, icon: Keyboard, keywords: 'help keys' });
    recent.forEach((href) => {
      const page = PAGES.find((p) => p.href === href);
      if (page) out.push({ group: 'Recent', label: page.label, href, icon: Clock });
    });
    PAGES.forEach((p) => out.push({ group: 'Pages', label: p.label, href: p.href, keywords: p.keywords, icon: ArrowRight }));
    const q = query.trim().toLowerCase();
    if (!q) return out;
    // while searching, each page once (no Recent duplicates)
    const seen = new Set();
    return out.filter((i) => {
      const hit = `${i.label} ${i.keywords || ''} ${i.href || ''}`.toLowerCase().includes(q);
      const key = i.href || i.label;
      if (!hit || (i.group === 'Recent' && seen.has(key))) return false;
      seen.add(key);
      return i.group !== 'Recent';
    });
  }, [query, recent, onHelp]);

  const choose = (item) => (item.run ? item.run() : go(item.href));
  const current = Math.min(active, Math.max(items.length - 1, 0));
  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((current + 1) % Math.max(items.length, 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((current - 1 + items.length) % Math.max(items.length, 1));
    } else if (e.key === 'Enter' && items[current]) {
      e.preventDefault();
      choose(items[current]);
    }
  };

  let lastGroup = null;
  return (
    <div className={s.overlay}>
      <div className={s.scrim} onClick={onClose} aria-hidden="true" />
      <div ref={ref} role="dialog" aria-modal="true" aria-label="Command palette" className={s.palette}>
        <input
          autoFocus
          className={s.paletteInput}
          placeholder="Jump to a page or action…"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
          role="combobox"
          aria-expanded="true"
          aria-controls="kit-palette-list"
          aria-activedescendant={items[current] ? `kit-palette-${current}` : undefined}
        />
        {items.length === 0 ? (
          <p className={s.paletteEmpty}>Nothing matches “{query}”. Try a page name like “settings”.</p>
        ) : (
          <ul id="kit-palette-list" role="listbox" className={s.paletteList}>
            {items.map((item, i) => {
              const header = item.group !== lastGroup ? item.group : null;
              lastGroup = item.group;
              const Icon = item.icon;
              return (
                <li key={`${item.group}-${item.label}`} role="presentation">
                  {header ? <div className={s.paletteGroup}>{header}</div> : null}
                  <div
                    id={`kit-palette-${i}`}
                    role="option"
                    aria-selected={i === current}
                    className={s.paletteItem}
                    onMouseMove={() => setActive(i)}
                    onClick={() => choose(item)}
                  >
                    {Icon ? <Icon size={15} aria-hidden="true" style={{ opacity: 0.7 }} /> : null}
                    <span>{item.label}</span>
                    {item.href ? <span className={s.paletteHint}>{item.href}</span> : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <div className={s.paletteFoot}>↑ ↓ to move · Enter to open · Esc to close · ? for shortcuts</div>
      </div>
    </div>
  );
}

function ShortcutSheet({ onClose }) {
  const ref = useRef(null);
  const closeRef = useRef(null);
  useDialogFocus(ref, onClose);
  useEffect(() => closeRef.current?.focus(), []);
  return (
    <div className={s.overlay}>
      <div className={s.scrim} onClick={onClose} aria-hidden="true" />
      <div ref={ref} role="dialog" aria-modal="true" aria-label="Keyboard shortcuts" className={s.dialog}>
        <h2 className={s.dialogTitle}>Keyboard shortcuts</h2>
        <ul style={{ listStyle: 'none', padding: 0, margin: '12px 0 0' }}>
          {SHORTCUTS.map(([keys, label]) => (
            <li key={label} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '8px 0', borderBottom: '1px solid rgba(255,255,255,0.06)', fontSize: 13 }}>
              <span>{label}</span>
              <span style={{ display: 'flex', gap: 4 }}>{keys.map((k) => <kbd key={k} className={s.kbd}>{k}</kbd>)}</span>
            </li>
          ))}
        </ul>
        <p className={s.muted} style={{ marginTop: 10 }}>The editor and code IDE have their own shortcuts too.</p>
        <div className={s.dialogActions}>
          <button ref={closeRef} type="button" className={s.btn} onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}
