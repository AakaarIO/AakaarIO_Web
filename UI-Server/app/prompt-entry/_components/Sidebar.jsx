'use client';

/**
 * Sidebar
 * ----------------------------------------
 * Left column with two tabs:
 *  - Templates: starting points that fill in the description, chosen for
 *               this account (saved, recently used, then "For you";
 *               see templateFeed.js).
 *  - History:   descriptions this person created before (kept in their
 *               browser, per account), one click to reuse, with remove /
 *               clear all.
 *
 * It collapses to a slim rail (the page animates the width); the rail keeps
 * one-click access to both tabs.
 */

import { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import Link from 'next/link';
import { ArrowRight, Check, History, LayoutTemplate, PanelLeftClose, PanelLeftOpen, RotateCcw, X } from 'lucide-react';
import styles from '../prompt-entry.module.css';
import { MODES } from './data';
import { STARTER_FEED } from './templateFeed';
import SideFooter from './SideFooter';
import { timeAgo } from './history';
import { EASE, prefersReducedMotion, trackSpotlight, useIsoLayoutEffect } from './motion';

const TABS = [
  { id: 'templates', label: 'Templates', Icon: LayoutTemplate },
  { id: 'history', label: 'History', Icon: History },
];

export default function Sidebar({
  collapsed,
  onToggleCollapse,
  tab,
  onTabChange,
  selectedTemplate,
  onPickTemplate,
  templateFeed = STARTER_FEED,
  onScratch,
  history,
  onReuse,
  onRemove,
  onClearAll,
  disabled,
  prefs,
  onPrefsChange,
}) {
  const tabsRef = useRef(null);
  const indRef = useRef(null);
  const panelRef = useRef(null);
  const tabBtns = useRef([]);
  const placed = useRef(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  // Keep "5 min ago" labels fresh.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);

  // "Clear all" asks once more, then resets itself.
  useEffect(() => {
    if (!confirmClear) return undefined;
    const t = setTimeout(() => setConfirmClear(false), 4000);
    return () => clearTimeout(t);
  }, [confirmClear]);

  // Sliding tab indicator.
  useIsoLayoutEffect(() => {
    if (collapsed) {
      placed.current = false;
      return;
    }
    const btn = tabBtns.current[TABS.findIndex((t) => t.id === tab)];
    if (!btn || !indRef.current) return;
    const vars = { x: btn.offsetLeft, width: btn.offsetWidth };
    if (placed.current && !prefersReducedMotion()) {
      gsap.to(indRef.current, { ...vars, duration: 0.4, ease: EASE.outQuart });
    } else {
      gsap.set(indRef.current, vars);
    }
    placed.current = true;
  }, [tab, collapsed]);

  // Items slide in when the tab changes.
  useIsoLayoutEffect(() => {
    if (collapsed || !panelRef.current || prefersReducedMotion()) return;
    gsap.fromTo(
      panelRef.current.querySelectorAll('[data-item]'),
      { opacity: 0, x: -8 },
      { opacity: 1, x: 0, duration: 0.35, stagger: 0.025, ease: EASE.outQuart },
    );
  }, [tab, collapsed]);

  const onTabKeys = (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const i = TABS.findIndex((t) => t.id === tab);
    const next = (i + (e.key === 'ArrowRight' ? 1 : -1) + TABS.length) % TABS.length;
    onTabChange(TABS[next].id);
    tabBtns.current[next]?.focus();
  };

  // Removed rows collapse before they leave the list.
  const removeItem = (e, id) => {
    const row = e.currentTarget.closest('[data-item]');
    if (!row || prefersReducedMotion()) {
      onRemove(id);
      return;
    }
    gsap.to(row, {
      height: 0,
      opacity: 0,
      marginTop: 0,
      marginBottom: 0,
      duration: 0.25,
      ease: EASE.inQuart,
      onComplete: () => onRemove(id),
    });
  };

  const footer = <SideFooter compact={collapsed} prefs={prefs} onPrefsChange={onPrefsChange} />;

  if (collapsed) {
    return (
      <div className={styles.sideInner}>
        <div className={styles.rail}>
          <button
            type="button"
            className={styles.railBtn}
            onClick={onToggleCollapse}
            aria-label="Show templates and history"
            aria-expanded="false"
            aria-controls="side-panel"
            data-cursor="Expand"
          >
            <PanelLeftOpen size={18} aria-hidden="true" />
            <span className={styles.railText} aria-hidden="true">
              Show
            </span>
          </button>
          <span className={styles.railDivider} aria-hidden="true" />
          {TABS.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              className={styles.railBtn}
              onClick={() => {
                onTabChange(id);
                onToggleCollapse();
              }}
              aria-label={`Open ${label}`}
              data-cursor={label}
            >
              <Icon size={18} aria-hidden="true" />
              <span className={styles.railText} aria-hidden="true">
                {label}
              </span>
              {id === 'history' && history.length > 0 && (
                <span className={styles.railBadge} aria-hidden="true">
                  {history.length > 9 ? '9+' : history.length}
                </span>
              )}
            </button>
          ))}
        </div>
        {footer}
      </div>
    );
  }

  return (
    <div className={styles.sideInner}>
      <div id="side-panel" className={styles.sidePanel}>
        <div className={styles.sideTop}>
          <div ref={tabsRef} className={styles.sideTabs} role="tablist" aria-label="Start from" onKeyDown={onTabKeys}>
            <span ref={indRef} className={styles.sideTabInd} aria-hidden="true" />
            {TABS.map(({ id, label }, i) => (
              <button
                key={id}
                ref={(el) => (tabBtns.current[i] = el)}
                type="button"
                role="tab"
                id={`side-tab-${id}`}
                aria-selected={tab === id}
                aria-controls={`side-tabpanel-${id}`}
                tabIndex={tab === id ? 0 : -1}
                className={styles.sideTab}
                onClick={() => onTabChange(id)}
              >
                {label}
                {id === 'history' && history.length > 0 && <span className={styles.tabCount}>{history.length}</span>}
              </button>
            ))}
          </div>
          <button
            type="button"
            className={styles.iconBtn}
            onClick={onToggleCollapse}
            aria-label="Hide templates and history"
            aria-expanded="true"
            aria-controls="side-panel"
          >
            <PanelLeftClose size={18} aria-hidden="true" />
          </button>
        </div>

        <div
          ref={panelRef}
          role="tabpanel"
          id={`side-tabpanel-${tab}`}
          aria-labelledby={`side-tab-${tab}`}
          className={styles.sideBody}
        >
          {tab === 'templates' ? (
            <>
              <p className={styles.sideNote} data-item>
                Optional. Fills in a description you can change.
              </p>
              <div className={styles.sideList}>
                <button
                  type="button"
                  className={`${styles.tpl} ${styles.spot}`}
                  aria-pressed={!selectedTemplate}
                  onClick={onScratch}
                  onPointerMove={trackSpotlight}
                  data-item
                >
                  <span className={styles.tplText}>
                    <span className={styles.tplName}>Start from scratch</span>
                    <span className={styles.tplDesc}>Write your own description</span>
                  </span>
                  {!selectedTemplate && (
                    <span className={styles.tplCheck} aria-hidden="true">
                      <Check size={12} strokeWidth={3} />
                    </span>
                  )}
                </button>
                <div className={styles.sideDivider} />
                {templateFeed.status === 'loading' ? (
                  <div className={styles.tplLoading} aria-busy="true" aria-label="Loading your templates">
                    {[0, 1, 2, 3, 4].map((i) => (
                      <span key={i} className={styles.tplSkeleton} aria-hidden="true" />
                    ))}
                  </div>
                ) : (
                  templateFeed.groups.map((g) => (
                    <div key={g.id} className={styles.tplGroup} role="group" aria-labelledby={`tpl-group-${g.id}`}>
                      <span id={`tpl-group-${g.id}`} className={styles.tplGroupLabel} data-item>
                        {g.label}
                      </span>
                      {g.items.map((t) => {
                        const on = selectedTemplate === t.id;
                        return (
                          <button
                            key={t.id}
                            type="button"
                            className={`${styles.tpl} ${styles.spot}`}
                            aria-pressed={on}
                            onClick={() => onPickTemplate(t)}
                            onPointerMove={trackSpotlight}
                            data-cursor={on ? undefined : 'Use template'}
                            data-item
                            disabled={disabled}
                          >
                            <span className={styles.tplText}>
                              <span className={styles.tplName}>{t.name}</span>
                              <span className={styles.tplDesc}>{t.desc}</span>
                            </span>
                            {on && (
                              <span className={styles.tplCheck} aria-hidden="true">
                                <Check size={12} strokeWidth={3} />
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  ))
                )}
                {templateFeed.status === 'offline' && (
                  <p className={styles.sideNote} data-item>
                    Showing starter templates — your personal list loads when the server is reachable.
                  </p>
                )}
                <Link href="/templates" className={styles.tplBrowse} data-item>
                  Browse all templates <ArrowRight size={13} aria-hidden="true" />
                </Link>
              </div>
            </>
          ) : history.length === 0 ? (
            <div className={styles.histEmpty} data-item>
              <span className={styles.histEmptyIcon} aria-hidden="true">
                <History size={18} />
              </span>
              <p>Nothing here yet.</p>
              <p>Every time you create something, your description is saved here so you can reuse or tweak it later.</p>
            </div>
          ) : (
            <>
              <p className={styles.sideNote} data-item>
                Your past descriptions. Click one to use it again.
              </p>
              <ul className={styles.histList}>
                {history.map((h) => {
                  const modeLabel = MODES.find((m) => m.id === h.mode)?.label || 'Website';
                  return (
                    <li key={h.id} className={styles.histRow} data-item>
                      <button
                        type="button"
                        className={`${styles.histMain} ${styles.spot}`}
                        onClick={() => onReuse(h)}
                        onPointerMove={trackSpotlight}
                        data-cursor="Reuse"
                        disabled={disabled}
                      >
                        <span className={styles.histPrompt}>{h.prompt}</span>
                        <span className={styles.histMeta}>
                          <span className={styles.histTag}>{modeLabel}</span>
                          {timeAgo(h.createdAt, now)}
                        </span>
                      </button>
                      <button
                        type="button"
                        className={styles.histRemove}
                        onClick={(e) => removeItem(e, h.id)}
                        aria-label={`Remove “${h.prompt.slice(0, 40)}” from history`}
                      >
                        <X size={14} aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}
              </ul>
              <button
                type="button"
                className={`${styles.clearAll} ${confirmClear ? styles.clearAllConfirm : ''}`}
                onClick={() => {
                  if (confirmClear) {
                    setConfirmClear(false);
                    onClearAll();
                  } else {
                    setConfirmClear(true);
                  }
                }}
                data-item
              >
                <RotateCcw size={14} aria-hidden="true" />
                {confirmClear ? 'Click again to clear all history' : 'Clear history'}
              </button>
            </>
          )}
        </div>
      </div>
      {footer}
    </div>
  );
}
