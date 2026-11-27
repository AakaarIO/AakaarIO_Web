'use client';

import React from 'react';
import ec from './EditorChrome.module.css';

// Shared chrome for the three Features-section demo panels (Generate /
// Customize / Launch). Extracted so all three tabs render an IDENTICAL
// title bar and sidebar shell instead of three slightly-different copies —
// they sit in the same slot in Features.js and swap on tab click, so any
// mismatch between them (different title bar heights, different sidebar
// widths) would read as a layout jump rather than a tab switch.

export function EditorTitleBar({ navRight, publishLabel = 'Publish' }) {
  return (
    <div style={{ background: '#16161a', display: 'flex', alignItems: 'center', padding: '9px 12px', borderBottom: '1px solid rgba(255,255,255,0.06)', gap: 8, minWidth: 0 }}>
      <div style={{ display: 'flex', gap: 5, flexShrink: 0 }}>
        <div style={{ width: 9, height: 9, borderRadius: '50%', background: '#FF5F56' }} />
        <div style={{ width: 9, height: 9, borderRadius: '50%', background: '#FFBD2E' }} />
        <div style={{ width: 9, height: 9, borderRadius: '50%', background: '#27C93F' }} />
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0, minWidth: 0 }}>
        <span style={{ color: 'var(--c-main)', fontWeight: 800, fontSize: "calc(0.875rem / var(--landing-zoom, 1))", flexShrink: 0 }}>A</span>
        <span style={{ fontSize: "calc(0.75rem / var(--landing-zoom, 1))", fontWeight: 600, color: '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>Aakaar Studio</span>
      </div>
      <div style={{ flex: 1, minWidth: 4 }} />
      {navRight}
      <div className={ec.titleExtra} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: "calc(0.75rem / var(--landing-zoom, 1))", color: 'rgba(255,255,255,0.4)', flexShrink: 0, whiteSpace: 'nowrap' }}>
        <span>Home</span>
        <span>Contact</span>
      </div>
      <div className={ec.titleExtra} style={{ display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 }} aria-hidden="true">
        {[{ id: 'desktop', w: 12, h: 8 }, { id: 'mobile', w: 5, h: 9 }].map((d) => (
          <span key={d.id} style={{ width: 16, height: 15, borderRadius: 4, display: 'flex', alignItems: 'center', justifyContent: 'center', background: d.id === 'desktop' ? 'rgba(var(--c-main-rgb),0.18)' : 'transparent' }}>
            <span style={{ width: d.w, height: d.h, borderRadius: 1.5, border: `1.2px solid ${d.id === 'desktop' ? 'var(--c-main)' : 'rgba(255,255,255,0.35)'}` }} />
          </span>
        ))}
      </div>
      <button type="button" tabIndex={-1} aria-label="Preview" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 22, height: 22, borderRadius: 6, color: 'rgba(255,255,255,0.55)', background: 'rgba(255,255,255,0.05)', border: 'none', cursor: 'default', flexShrink: 0 }}>
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z" /><circle cx="12" cy="12" r="3" /></svg>
      </button>
      <button type="button" tabIndex={-1} style={{ padding: '5px 10px', borderRadius: 6, fontSize: "calc(0.75rem / var(--landing-zoom, 1))", fontWeight: 600, color: '#fff', background: 'var(--c-main)', border: 'none', flexShrink: 0, cursor: 'default', whiteSpace: 'nowrap' }}>{publishLabel}</button>
    </div>
  );
}

export function EditorSidebar({ items, active, onSelect, enabled }) {
  return (
    <div className={ec.sidebar} style={{ flexShrink: 0, borderRight: '1px solid rgba(255,255,255,0.06)', padding: '12px 5px', display: 'flex', flexDirection: 'column', gap: 2, background: '#0d0d10' }}>
      {items.map((item) => {
        const isActive = active === item.key;
        return (
          <div
            key={item.key}
            title={item.label}
            onClick={() => enabled && onSelect(item.key)}
            style={{
              display: 'flex', alignItems: 'center', gap: 6, padding: '6px 7px', borderRadius: 7,
              fontSize: "calc(0.75rem / var(--landing-zoom, 1))", fontWeight: 500, cursor: enabled ? 'pointer' : 'default',
              color: isActive ? 'var(--c-main)' : 'rgba(255,255,255,0.45)',
              background: isActive ? 'rgba(var(--c-main-rgb),0.13)' : 'transparent',
              transition: 'all 0.25s ease',
            }}
          >
            <span style={{ fontSize: "calc(0.75rem / var(--landing-zoom, 1))", width: 11, textAlign: 'center', opacity: isActive ? 1 : 0.65, flexShrink: 0, display: 'flex', justifyContent: 'center' }}>{item.icon}</span>
            <span className={ec.sidebarLabel}>{item.label}</span>
          </div>
        );
      })}
    </div>
  );
}

export function Panel({ title, children }) {
  return (
    <div className={ec.panel} style={{ flexShrink: 0, borderLeft: '1px solid rgba(255,255,255,0.06)', background: '#0d0d10', padding: '12px 10px', display: 'flex', flexDirection: 'column', gap: 11, overflowY: 'auto' }}>
      <div style={{ fontSize: "calc(0.75rem / var(--landing-zoom, 1))", fontWeight: 600, color: '#fff' }}>{title}</div>
      {children}
    </div>
  );
}

export function Field({ label, children }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
      <label style={{ fontSize: "calc(0.75rem / var(--landing-zoom, 1))", color: 'rgba(255,255,255,0.4)', fontWeight: 600 }}>{label}</label>
      {children}
    </div>
  );
}

export function MiniSelect({ value, onChange, options, disabled }) {
  return (
    <select
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      style={{ width: '100%', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 6, color: '#fff', fontSize: "calc(0.75rem / var(--landing-zoom, 1))", padding: '5px 6px', outline: 'none', cursor: disabled ? 'default' : 'pointer' }}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value} style={{ background: '#18181c' }}>{o.label}</option>
      ))}
    </select>
  );
}

export function Toggle({ on, onClick, disabled }) {
  return (
    <button
      type="button" onClick={onClick} disabled={disabled}
      style={{
        width: 30, height: 17, borderRadius: 50, border: 'none', position: 'relative', flexShrink: 0,
        background: on ? 'var(--c-main)' : 'rgba(255,255,255,0.12)', cursor: disabled ? 'default' : 'pointer', transition: 'background 0.25s ease',
      }}
    >
      <span style={{ position: 'absolute', top: 2, left: on ? 15 : 2, width: 13, height: 13, borderRadius: '50%', background: '#fff', transition: 'left 0.25s ease' }} />
    </button>
  );
}

// Fixed content-row height shared by all three tabs — see ThemeForm.js for
// why: without this the tallest tab's right-panel content stretches the
// whole card, and since Features.js swaps these three panels in and out of
// the same slot, differing heights would also make the page jump every time
// the tab changes.
export const CONTENT_HEIGHT = 320;

/** Put on each demo card's root so the chrome can respond to its width. */
export const editorCardClass = ec.card;
