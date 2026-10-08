'use client';

// Pro mode's right-hand Design panel, modelled on Figma's: alignment, frame
// (position and size), auto layout, resizing / constraints, layer, text,
// fill, stroke, effects, Tailwind classes and "copy as code". Everything is
// an exact value; every change is one undo step.

import React, { useEffect, useRef, useState } from 'react';
import {
  AlignStartVertical,
  AlignCenterVertical,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignCenterHorizontal,
  AlignEndHorizontal,
  BetweenHorizontalStart,
  BetweenVerticalStart,
  ArrowDown,
  ArrowRight,
  Plus,
  Minus,
  Eye,
  EyeOff,
  Code2,
  Check,
  Scan,
  AlignLeft,
  AlignCenter,
  AlignRight,
  PanelRightClose,
  PanelRightOpen,
} from 'lucide-react';
import { FONTS, fontStack, primaryFamily, loadFont } from '../../../_lib/fonts';
import { BLEND_MODES } from '../../../_lib/effects';
import { FRAMES } from '../../../_lib/insert';
import { variableIdOf } from '../../../_lib/variables';
import { useEditorActions } from '../actions';
import { useEditorStore } from '../../../_store/editorStore';
import { cx } from '../ui';
import styles from '../studio.module.css';
import { ComponentBlock, ConnectorBlock, PrototypeTab, InspectTab } from './Phase4Blocks';

// --- compact Figma-style controls ------------------------------------------
function Block({ title, action, children }) {
  return (
    <section className="px-4 py-3 border-b border-[var(--s-border)] space-y-2">
      {(title || action) && (
        <div className="flex items-center justify-between h-6">
          <h3 className="text-[11px] font-semibold text-[var(--s-text)]">{title}</h3>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

const iconBtn = 'flex items-center justify-center w-6 h-6 rounded text-[var(--s-muted)] hover:bg-[var(--s-hover)] hover:text-[var(--s-text)]';

function Num({ label, value, onChange, step = 1, min, suffix, title, mixed }) {
  const [draft, setDraft] = useState(null);
  const shown = draft ?? (mixed ? '' : Number.isFinite(value) ? String(Math.round(value * 100) / 100) : '');
  const commit = () => {
    if (draft === null) return;
    const v = Number(draft);
    if (draft !== '' && Number.isFinite(v)) onChange(min !== undefined ? Math.max(min, v) : v);
    setDraft(null);
  };
  return (
    <label title={title} className="flex items-center h-7 gap-1 px-1.5 rounded border border-transparent bg-[var(--s-raised)] hover:border-[var(--s-border)] focus-within:border-[var(--s-accent)]">
      <span className="w-4 text-[11px] text-center text-[var(--s-faint)] shrink-0">{label}</span>
      <input
        value={shown}
        placeholder={mixed ? 'Mixed' : ''}
        inputMode="decimal"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const delta = (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : step);
            onChange((Number.isFinite(value) ? value : 0) + delta);
          }
        }}
        className="w-full min-w-0 text-[12px] bg-transparent outline-none tabular-nums text-[var(--s-text)] placeholder:text-[var(--s-faint)]"
      />
      {suffix && <span className="text-[11px] text-[var(--s-faint)]">{suffix}</span>}
    </label>
  );
}

function Select({ value, onChange, options, className }) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={cx('h-7 px-1.5 text-[12px] rounded border border-transparent bg-[var(--s-raised)] hover:border-[var(--s-border)] text-[var(--s-text)] outline-none', className)}
    >
      {options.map((o) => (
        <option key={o.value ?? o} value={o.value ?? o}>
          {o.label ?? o}
        </option>
      ))}
    </select>
  );
}

function Segmented({ value, onChange, options }) {
  return (
    <div className="flex p-0.5 rounded bg-[var(--s-raised)]">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          title={o.title || o.label}
          onClick={() => onChange(o.value)}
          className={cx('flex-1 flex items-center justify-center h-6 gap-1 rounded text-[11px] font-medium', value === o.value ? 'bg-[var(--s-panel)] shadow-sm text-[var(--s-text)]' : 'text-[var(--s-muted)] hover:text-[var(--s-text)]')}
        >
          {o.icon}
          {o.label && !o.iconOnly && <span>{o.label}</span>}
        </button>
      ))}
    </div>
  );
}

// Hex text field + native picker for a CSS colour value.
function ColorRow({ value, onChange, onRemove }) {
  const a = useEditorActions();
  const [draft, setDraft] = useState(null);
  const varId = variableIdOf(value);
  if (varId) {
    return (
      <div className="flex items-center gap-1.5">
        <span className="w-7 h-7 rounded border border-[var(--s-border)] shrink-0" style={{ background: value }} />
        <span className="flex-1 min-w-0 h-7 px-2 flex items-center gap-1 text-[12px] rounded bg-[var(--s-active)] truncate" title="Bound to a colour variable">
          ◈ {a.variables[varId]?.name || 'Missing variable'}
        </span>
        <button type="button" title="Detach variable (keep the current colour)" onClick={() => onChange(a.variables[varId]?.values?.[a.variableMode] || '#000000')} className={iconBtn}>
          <Minus size={14} />
        </button>
      </div>
    );
  }
  const isGradient = /gradient/.test(value || '');
  const hex = /^#[0-9a-f]{6}$/i.test(value || '') ? value : null;
  return (
    <div className="flex items-center gap-1.5">
      <label className="relative w-7 h-7 rounded border border-[var(--s-border)] overflow-hidden shrink-0 cursor-pointer" style={{ background: value || 'transparent' }}>
        <input type="color" value={hex || '#000000'} onChange={(e) => onChange(e.target.value)} className="absolute inset-0 opacity-0 cursor-pointer" />
      </label>
      <input
        value={draft ?? (isGradient ? 'Gradient' : (value || '').replace(/^#/, '').toUpperCase())}
        disabled={isGradient}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (draft !== null) {
            const v = draft.trim();
            if (/^[0-9a-f]{3,8}$/i.test(v)) onChange(`#${v.toLowerCase()}`);
            else if (v) onChange(v);
          }
          setDraft(null);
        }}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        className="flex-1 min-w-0 h-7 px-1.5 text-[12px] rounded bg-[var(--s-raised)] text-[var(--s-text)] outline-none border border-transparent focus:border-[var(--s-accent)] disabled:opacity-60 uppercase"
      />
      {onRemove && (
        <button type="button" title="Remove" onClick={onRemove} className={iconBtn}>
          <Minus size={14} />
        </button>
      )}
    </div>
  );
}

// --- sections ----------------------------------------------------------------
function AlignBlock({ a }) {
  const many = a.selection.length > 1;
  const parent = !many && a.selection[0]?.parentId && a.elements.find((e) => e.id === a.selection[0].parentId);
  const disabled = !many && !parent;
  const items = [
    ['left', AlignStartVertical, 'Align left'],
    ['center-h', AlignCenterVertical, 'Align horizontal centres'],
    ['right', AlignEndVertical, 'Align right'],
    ['top', AlignStartHorizontal, 'Align top'],
    ['center-v', AlignCenterHorizontal, 'Align vertical centres'],
    ['bottom', AlignEndHorizontal, 'Align bottom'],
  ];
  return (
    <div className="flex items-center justify-between px-3 py-2 border-b border-[var(--s-border)]">
      {items.map(([dir, Icon, title]) => (
        <button key={dir} type="button" title={title} disabled={disabled} onClick={() => a.alignTo(dir)} className={cx(iconBtn, 'w-7 h-7 disabled:opacity-30')}>
          <Icon size={16} />
        </button>
      ))}
      <button type="button" title="Distribute horizontal spacing" disabled={a.selection.length < 3} onClick={() => a.alignElements('distribute-h')} className={cx(iconBtn, 'w-7 h-7 disabled:opacity-30')}>
        <BetweenHorizontalStart size={16} />
      </button>
      <button type="button" title="Distribute vertical spacing" disabled={a.selection.length < 3} onClick={() => a.alignElements('distribute-v')} className={cx(iconBtn, 'w-7 h-7 disabled:opacity-30')}>
        <BetweenVerticalStart size={16} />
      </button>
    </div>
  );
}

function FrameBlock({ a, el, parent }) {
  const ox = parent ? parent.x : 0;
  const oy = parent ? parent.y : 0;
  const isFrame = el.type === 'container';
  const preset = FRAMES.find((f) => f.width === el.width && f.height === el.height)?.key || 'custom';
  const clip = el.css?.overflow === 'hidden' || /\boverflow-hidden\b/.test(el.style || '');
  const kidOfLayout = parent?.layout?.mode;
  return (
    <Block title={isFrame && !parent ? 'Frame' : 'Position'}>
      {isFrame && !parent && (
        <Select
          className="w-full"
          value={preset}
          onChange={(k) => {
            const f = FRAMES.find((x) => x.key === k);
            if (f) a.updateElement(el.id, { width: f.width, height: f.height }, false);
          }}
          options={[...FRAMES.map((f) => ({ value: f.key, label: `${f.name} · ${f.note}` })), { value: 'custom', label: 'Custom size' }]}
        />
      )}
      <div className="grid grid-cols-2 gap-1.5">
        <Num label="X" title={parent ? 'From the frame’s left edge' : 'Canvas X'} value={el.x - ox} onChange={(v) => !kidOfLayout && a.updateElement(el.id, { x: v + ox })} />
        <Num label="Y" title={parent ? 'From the frame’s top edge' : 'Canvas Y'} value={el.y - oy} onChange={(v) => !kidOfLayout && a.updateElement(el.id, { y: v + oy })} />
        <Num label="W" value={el.width} min={1} onChange={(v) => a.updateElement(el.id, { width: v }, false)} />
        <Num label="H" value={el.height} min={1} onChange={(v) => a.updateElement(el.id, { height: v }, false)} />
      </div>
      {kidOfLayout && <p className="text-[11px] text-[var(--s-muted)]">Position is set by the frame’s auto layout. Drag to reorder.</p>}
      {isFrame && (
        <label className="flex items-center gap-2 text-[12px] text-[var(--s-text)]">
          <input type="checkbox" checked={clip} onChange={(e) => a.applyCss({ overflow: e.target.checked ? 'hidden' : 'visible' })} className="accent-[var(--s-accent)]" />
          Clip content
        </label>
      )}
    </Block>
  );
}

const JUSTIFY = ['start', 'center', 'end'];
function AutoLayoutBlock({ a, el }) {
  const L = el.layout;
  if (!L?.mode) {
    return (
      <Block
        title="Auto layout"
        action={
          <button type="button" title="Add auto layout (Shift+A)" onClick={a.addAutoLayout} className={iconBtn}>
            <Plus size={14} />
          </button>
        }
      >
        <p className="text-[11px] text-[var(--s-muted)]">Stack the contents in a row or column with even spacing. Shift+A.</p>
      </Block>
    );
  }
  const set = (patch) => a.setLayout(el.id, patch);
  const row = L.mode === 'row';
  const [pt, pr, pb, pl] = L.padding || [0, 0, 0, 0];
  // 3×3 alignment grid: columns/rows map to justify (main) and align (cross).
  const cell = (i) => {
    const across = ['start', 'center', 'end'][i % 3];
    const down = ['start', 'center', 'end'][Math.floor(i / 3)];
    return row ? { justify: across, align: down } : { justify: down, align: across };
  };
  const active = (i) => {
    const c = cell(i);
    return (L.justify === 'between' || L.justify === c.justify) && (L.align === c.align || (L.align === 'stretch' && c.align === 'start'));
  };
  return (
    <Block
      title="Auto layout"
      action={
        <button type="button" title="Remove auto layout" onClick={() => a.setLayout(el.id, null)} className={iconBtn}>
          <Minus size={14} />
        </button>
      }
    >
      <div className="grid grid-cols-[1fr_auto] gap-2">
        <div className="space-y-1.5">
          <Segmented
            value={L.mode}
            onChange={(mode) => set({ mode })}
            options={[
              { value: 'column', icon: <ArrowDown size={14} />, title: 'Vertical', label: 'Vertical', iconOnly: true },
              { value: 'row', icon: <ArrowRight size={14} />, title: 'Horizontal', label: 'Horizontal', iconOnly: true },
            ]}
          />
          <Num label={row ? '↔' : '↕'} title="Gap between items" value={L.gap} min={0} onChange={(gap) => set({ gap, justify: L.justify === 'between' ? 'start' : L.justify })} />
          <button
            type="button"
            onClick={() => set({ justify: L.justify === 'between' ? 'start' : 'between' })}
            className={cx('w-full h-7 rounded text-[11px] font-medium', L.justify === 'between' ? 'bg-[var(--s-active)] text-[var(--s-text)]' : 'bg-[var(--s-raised)] text-[var(--s-muted)] hover:text-[var(--s-text)]')}
          >
            Space between
          </button>
        </div>
        <div className="grid grid-cols-3 gap-0.5 p-1 rounded bg-[var(--s-raised)] w-[72px] h-[72px]" role="group" aria-label="Alignment">
          {Array.from({ length: 9 }, (_, i) => (
            <button
              key={i}
              type="button"
              title={`${cell(i).justify} / ${cell(i).align}`}
              onClick={() => set({ ...cell(i), justify: L.justify === 'between' ? 'between' : cell(i).justify })}
              className="flex items-center justify-center rounded hover:bg-[var(--s-hover)]"
            >
              <span className={cx('rounded-full', active(i) ? 'w-2 h-2 bg-[var(--s-accent)]' : 'w-1 h-1 bg-[var(--s-faint)]')} />
            </button>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-4 gap-1.5">
        <Num label="↑" title="Padding top" value={pt} min={0} onChange={(v) => set({ padding: [v, pr, pb, pl] })} />
        <Num label="→" title="Padding right" value={pr} min={0} onChange={(v) => set({ padding: [pt, v, pb, pl] })} />
        <Num label="↓" title="Padding bottom" value={pb} min={0} onChange={(v) => set({ padding: [pt, pr, v, pl] })} />
        <Num label="←" title="Padding left" value={pl} min={0} onChange={(v) => set({ padding: [pt, pr, pb, v] })} />
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        <Select value={L.hugW ? 'hug' : 'fixed'} onChange={(v) => set({ hugW: v === 'hug' })} options={[{ value: 'fixed', label: 'W: Fixed' }, { value: 'hug', label: 'W: Hug' }]} />
        <Select value={L.hugH ? 'hug' : 'fixed'} onChange={(v) => set({ hugH: v === 'hug' })} options={[{ value: 'fixed', label: 'H: Fixed' }, { value: 'hug', label: 'H: Hug' }]} />
      </div>
      <Select
        className="w-full"
        value={L.align === 'stretch' ? 'stretch' : 'auto'}
        onChange={(v) => set({ align: v === 'stretch' ? 'stretch' : 'start' })}
        options={[{ value: 'auto', label: 'Items keep their size' }, { value: 'stretch', label: `Items stretch to the frame ${row ? 'height' : 'width'}` }]}
      />
    </Block>
  );
}

function ResizingBlock({ a, el }) {
  const s = el.sizing || {};
  const set = (patch) => a.updateElement(el.id, { sizing: { w: 'fixed', h: 'fixed', ...s, ...patch } }, false);
  return (
    <Block title="Resizing">
      <div className="grid grid-cols-2 gap-1.5">
        <Select value={s.w || 'fixed'} onChange={(w) => set({ w })} options={[{ value: 'fixed', label: 'W: Fixed' }, { value: 'fill', label: 'W: Fill container' }]} />
        <Select value={s.h || 'fixed'} onChange={(h) => set({ h })} options={[{ value: 'fixed', label: 'H: Fixed' }, { value: 'fill', label: 'H: Fill container' }]} />
      </div>
    </Block>
  );
}

function ConstraintsBlock({ a, el }) {
  const c = el.constraints || { h: 'left', v: 'top' };
  const set = (patch) => a.updateElement(el.id, { constraints: { h: 'left', v: 'top', ...el.constraints, ...patch } }, false);
  const on = (k) => cx('absolute rounded-full transition-colors', k ? 'bg-[var(--s-accent)]' : 'bg-[var(--s-strong-border)] hover:bg-[var(--s-muted)]');
  return (
    <Block title="Constraints">
      <div className="flex gap-3">
        <div className="relative w-[64px] h-[64px] shrink-0 rounded border border-[var(--s-border)] bg-[var(--s-raised)]" aria-label="Constraints">
          <span className="absolute inset-[18px] rounded-sm border border-[var(--s-strong-border)]" />
          <button type="button" title="Top" className={cx(on(c.v === 'top' || c.v === 'topBottom'), 'left-1/2 -translate-x-1/2 top-1.5 w-0.5 h-3')} onClick={() => set({ v: c.v === 'bottom' ? 'topBottom' : c.v === 'topBottom' ? 'bottom' : 'top' })} />
          <button type="button" title="Bottom" className={cx(on(c.v === 'bottom' || c.v === 'topBottom'), 'left-1/2 -translate-x-1/2 bottom-1.5 w-0.5 h-3')} onClick={() => set({ v: c.v === 'top' ? 'topBottom' : c.v === 'topBottom' ? 'top' : 'bottom' })} />
          <button type="button" title="Left" className={cx(on(c.h === 'left' || c.h === 'leftRight'), 'top-1/2 -translate-y-1/2 left-1.5 h-0.5 w-3')} onClick={() => set({ h: c.h === 'right' ? 'leftRight' : c.h === 'leftRight' ? 'right' : 'left' })} />
          <button type="button" title="Right" className={cx(on(c.h === 'right' || c.h === 'leftRight'), 'top-1/2 -translate-y-1/2 right-1.5 h-0.5 w-3')} onClick={() => set({ h: c.h === 'left' ? 'leftRight' : c.h === 'leftRight' ? 'left' : 'right' })} />
          <button type="button" title="Centre" className={cx(on(c.h === 'center' && c.v === 'center'), 'left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-2 h-2')} onClick={() => set({ h: 'center', v: 'center' })} />
        </div>
        <div className="flex-1 space-y-1.5">
          <Select
            className="w-full"
            value={c.h}
            onChange={(h) => set({ h })}
            options={[
              { value: 'left', label: 'Left' },
              { value: 'right', label: 'Right' },
              { value: 'leftRight', label: 'Left & right' },
              { value: 'center', label: 'Centre' },
              { value: 'scale', label: 'Scale' },
            ]}
          />
          <Select
            className="w-full"
            value={c.v}
            onChange={(v) => set({ v })}
            options={[
              { value: 'top', label: 'Top' },
              { value: 'bottom', label: 'Bottom' },
              { value: 'topBottom', label: 'Top & bottom' },
              { value: 'center', label: 'Centre' },
              { value: 'scale', label: 'Scale' },
            ]}
          />
        </div>
      </div>
      {!el.constraints && <p className="text-[11px] text-[var(--s-muted)]">Not set: stays where it is when the frame is resized.</p>}
    </Block>
  );
}

function LayerBlock({ a, el }) {
  const opacity = el.effects?.opacity ?? 100;
  const radius = el.css?.borderRadius;
  const corners = Array.isArray(radius) ? radius : typeof radius === 'string' && radius.trim().split(/\s+/).length === 4 ? radius.split(/\s+/).map(parseFloat) : null;
  const single = typeof radius === 'number' ? radius : corners ? corners[0] : parseFloat(a.computedStyle(el.id)?.borderTopLeftRadius) || 0;
  const [split, setSplit] = useState(!!corners);
  return (
    <Block
      title="Layer"
      action={
        <button type="button" title={el.hidden ? 'Show (Ctrl+Shift+H)' : 'Hide (Ctrl+Shift+H)'} onClick={a.toggleHidden} className={iconBtn}>
          {el.hidden ? <EyeOff size={14} /> : <Eye size={14} />}
        </button>
      }
    >
      <div className="grid grid-cols-2 gap-1.5">
        <Select value={el.effects?.blendMode || 'normal'} onChange={(v) => a.updateSelection((e) => ({ effects: { ...(e.effects || {}), blendMode: v } }))} options={BLEND_MODES.map((m) => ({ value: m, label: m[0].toUpperCase() + m.slice(1) }))} />
        <Num label="◐" title="Opacity" value={opacity} min={0} suffix="%" onChange={(v) => a.updateSelection((e) => ({ effects: { ...(e.effects || {}), opacity: Math.min(100, v) } }))} />
      </div>
      {el.type !== 'text' && (
        <div className="flex items-center gap-1.5">
          {split ? (
            <div className="grid flex-1 grid-cols-4 gap-1">
              {(corners || [single, single, single, single]).map((v, i) => (
                <Num
                  key={i}
                  label={['↖', '↗', '↘', '↙'][i]}
                  value={v}
                  min={0}
                  onChange={(nv) => {
                    const next = [...(corners || [single, single, single, single])];
                    next[i] = nv;
                    a.applyCss({ borderRadius: next.map((n) => `${n}px`).join(' ') });
                  }}
                />
              ))}
            </div>
          ) : (
            <div className="flex-1">
              <Num label="⌜" title="Corner radius" value={single} min={0} onChange={(v) => a.applyCss({ borderRadius: v })} />
            </div>
          )}
          <button type="button" title="Independent corners" onClick={() => setSplit(!split)} className={cx(iconBtn, 'w-7 h-7', split && 'bg-[var(--s-active)] text-[var(--s-text)]')}>
            <Scan size={14} />
          </button>
        </div>
      )}
    </Block>
  );
}

const WEIGHTS = [
  { value: '400', label: 'Regular' },
  { value: '500', label: 'Medium' },
  { value: '600', label: 'Semi bold' },
  { value: '700', label: 'Bold' },
  { value: '800', label: 'Extra bold' },
];

function TextBlock({ a, el }) {
  const cs = a.computedStyle(el.id);
  const family = primaryFamily(el.css?.fontFamily);
  const size = el.css?.fontSize ?? (parseFloat(cs?.fontSize) || 16);
  const weight = String(el.css?.fontWeight ?? cs?.fontWeight ?? 400);
  const lh = el.css?.lineHeight ?? (cs && cs.lineHeight !== 'normal' ? Math.round((parseFloat(cs.lineHeight) / size) * 100) / 100 : 1.2);
  const ls = el.css?.letterSpacing ?? (parseFloat(cs?.letterSpacing) || 0);
  const align = el.css?.textAlign || (/\btext-center\b/.test(el.style || '') ? 'center' : /\btext-right\b/.test(el.style || '') ? 'right' : 'left');
  useEffect(() => {
    if (family) loadFont(family);
  }, [family]);
  return (
    <Block title="Text">
      <Select
        className="w-full"
        value={family || ''}
        onChange={(f) => a.applyCss({ fontFamily: f ? fontStack(f) : undefined })}
        options={[{ value: '', label: 'Default font' }, ...FONTS.map((f) => ({ value: f.family, label: f.family }))]}
      />
      <div className="grid grid-cols-2 gap-1.5">
        <Select value={WEIGHTS.some((w) => w.value === weight) ? weight : '400'} onChange={(w) => a.applyCss({ fontWeight: Number(w) })} options={WEIGHTS} />
        <Num label="Aa" title="Font size" value={size} min={1} onChange={(v) => a.applyCss({ fontSize: v })} />
        <Num label="↕" title="Line height (× font size)" value={lh} step={0.05} min={0.5} onChange={(v) => a.applyCss({ lineHeight: v })} />
        <Num label="↔" title="Letter spacing" value={ls} step={0.5} suffix="px" onChange={(v) => a.applyCss({ letterSpacing: v })} />
      </div>
      {el.type === 'text' && (
        <Segmented
          value={align}
          onChange={(textAlign) => a.applyCss({ textAlign })}
          options={[
            { value: 'left', icon: <AlignLeft size={14} />, title: 'Align left', iconOnly: true, label: 'Left' },
            { value: 'center', icon: <AlignCenter size={14} />, title: 'Align centre', iconOnly: true, label: 'Centre' },
            { value: 'right', icon: <AlignRight size={14} />, title: 'Align right', iconOnly: true, label: 'Right' },
          ]}
        />
      )}
      <ColorRow value={a.currentColor('text')} onChange={(c) => a.applyColor(c, 'text')} />
    </Block>
  );
}

function FillBlock({ a, el }) {
  const fill = el.css?.background;
  const current = fill ?? a.currentColor('fill');
  const none = !fill && (current === 'transparent' || !current);
  return (
    <Block
      title="Fill"
      action={
        none && (
          <button type="button" title="Add fill" onClick={() => a.applyColor('#d9d9d9', 'fill')} className={iconBtn}>
            <Plus size={14} />
          </button>
        )
      }
    >
      {!none && <ColorRow value={current} onChange={(c) => a.applyColor(c, 'fill')} onRemove={() => a.applyColor('transparent', 'fill')} />}
    </Block>
  );
}

function StrokeBlock({ a, el }) {
  const css = el.css || {};
  const has = (css.borderWidth ?? 0) > 0;
  const set = (patch) => a.applyCss({ border: undefined, borderStyle: css.borderStyle || 'solid', borderColor: css.borderColor || '#000000', borderWidth: css.borderWidth || 1, ...patch });
  return (
    <Block
      title="Stroke"
      action={
        !has && (
          <button type="button" title="Add stroke" onClick={() => set({})} className={iconBtn}>
            <Plus size={14} />
          </button>
        )
      }
    >
      {has && (
        <>
          <ColorRow value={css.borderColor || '#000000'} onChange={(c) => set({ borderColor: c })} onRemove={() => a.applyCss({ borderWidth: undefined, borderStyle: undefined, borderColor: undefined })} />
          <div className="grid grid-cols-2 gap-1.5">
            <Num label="≡" title="Stroke weight" value={css.borderWidth} min={0} onChange={(v) => set({ borderWidth: v })} />
            <Select value={css.borderStyle || 'solid'} onChange={(v) => set({ borderStyle: v })} options={['solid', 'dashed', 'dotted']} />
          </div>
        </>
      )}
    </Block>
  );
}

function EffectsBlock({ a, el }) {
  const fx = el.effects || {};
  const sh = fx.shadow || {};
  const setFx = (patch) => a.updateSelection((e) => ({ effects: { ...(e.effects || {}), ...patch } }));
  const setShadow = (patch) => setFx({ shadow: { x: 0, y: 4, blur: 16, spread: 0, color: 'rgba(0,0,0,0.25)', ...sh, ...patch } });
  return (
    <Block
      title="Effects"
      action={
        !(sh.enabled || fx.blur) && (
          <button type="button" title="Add drop shadow" onClick={() => setShadow({ enabled: true })} className={iconBtn}>
            <Plus size={14} />
          </button>
        )
      }
    >
      {sh.enabled && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[12px]">
            <span>Drop shadow</span>
            <button type="button" title="Remove" onClick={() => setShadow({ enabled: false })} className={iconBtn}>
              <Minus size={14} />
            </button>
          </div>
          <div className="grid grid-cols-4 gap-1">
            <Num label="X" value={sh.x ?? 0} onChange={(x) => setShadow({ x })} />
            <Num label="Y" value={sh.y ?? 0} onChange={(y) => setShadow({ y })} />
            <Num label="B" title="Blur" value={sh.blur ?? 0} min={0} onChange={(blur) => setShadow({ blur })} />
            <Num label="S" title="Spread" value={sh.spread ?? 0} onChange={(spread) => setShadow({ spread })} />
          </div>
          <ColorRow value={sh.color || 'rgba(0,0,0,0.25)'} onChange={(color) => setShadow({ color })} />
        </div>
      )}
      <div className="flex items-center justify-between gap-2 text-[12px]">
        <span className="text-[var(--s-muted)]">Layer blur</span>
        <div className="w-24">
          <Num label="◌" value={fx.blur ?? 0} min={0} suffix="px" onChange={(blur) => setFx({ blur })} />
        </div>
      </div>
    </Block>
  );
}

function ClassesBlock({ a, el }) {
  const [draft, setDraft] = useState(null);
  return (
    <Block title="Tailwind classes">
      <textarea
        value={draft ?? el.style ?? ''}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (draft !== null && draft !== el.style) a.updateElement(el.id, { style: draft.replace(/\s+/g, ' ').trim() });
          setDraft(null);
        }}
        rows={3}
        spellCheck={false}
        placeholder="e.g. rounded-xl shadow-lg"
        className="w-full p-1.5 text-[11px] font-mono rounded bg-[var(--s-raised)] text-[var(--s-text)] outline-none border border-transparent focus:border-[var(--s-accent)] resize-none"
      />
      <p className="text-[11px] text-[var(--s-muted)]">Only classes already used somewhere in the app's source get CSS, so new arbitrary values (like bg-[#123456]) won't show. Use the controls above for those.</p>
    </Block>
  );
}

function CodeBlock({ a, el }) {
  const [copied, setCopied] = useState(false);
  return (
    <Block title="Code">
      <button
        type="button"
        onClick={async () => {
          if (await a.copyCode(el.id)) {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }
        }}
        className="flex items-center justify-center w-full h-8 gap-1.5 rounded text-[12px] font-medium bg-[var(--s-raised)] hover:bg-[var(--s-hover)]"
      >
        {copied ? <Check size={14} className="text-green-500" /> : <Code2 size={14} />}
        {copied ? 'Copied' : 'Copy as React + Tailwind'}
      </button>
    </Block>
  );
}

const TEXTUAL = new Set(['text', 'button', 'logo', 'input']);

// Width limits for the drag-to-resize handle on the panel's left edge.
export const DESIGN_MIN_W = 240;
export const DESIGN_MAX_W = 480;
export const DESIGN_DEFAULT_W = 280;

// Collapsed state: a small floating pill in the panel's corner that brings
// it back. Tagged as right-edge chrome so Fit/zoom/insert steer clear of it.
function CollapsedDesignPill({ onOpen, count }) {
  return (
    <button
      type="button"
      data-chrome-edge="right"
      onClick={onOpen}
      title="Show Design panel"
      className={cx('absolute z-[48] flex items-center gap-2 h-10 pl-3 pr-3.5 rounded-full text-[12.5px] font-semibold text-[var(--s-text)] hover:bg-[var(--s-hover)] transition-colors', styles.pill)}
      style={{ top: 'var(--chrome-top)', right: 'var(--chrome-gap)' }}
    >
      <PanelRightOpen size={16} />
      Design
      {count > 0 && <span className="px-1.5 rounded-full text-[10.5px] bg-[var(--s-active)] text-[var(--s-accent)]">{count}</span>}
    </button>
  );
}

export function DesignPanel() {
  const a = useEditorActions();
  const collapsed = useEditorStore((s) => s.ui.designCollapsed);
  const width = useEditorStore((s) => s.ui.designWidth) || DESIGN_DEFAULT_W;
  const setUI = useEditorStore((s) => s.setUI);
  const drag = useRef(null);
  const sel = a.selection;
  const el = sel.length === 1 ? sel[0] : null;
  const parent = el?.parentId ? a.elements.find((e) => e.id === el.parentId) : null;
  const tab = a.designTab || 'design';
  const connector = el?.type === 'connector';

  if (collapsed) return <CollapsedDesignPill onOpen={() => setUI({ designCollapsed: false })} count={sel.length} />;

  // Drag the left edge to resize. Pointer capture keeps the drag alive when
  // the cursor leaves the thin handle; the width lives in the editor store so
  // the rest of the floating chrome (context bar, quick bar, Fit) re-centres
  // around it live.
  const onResizeDown = (e) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, w: width };
  };
  const onResizeMove = (e) => {
    if (!drag.current) return;
    const next = drag.current.w + (drag.current.x - e.clientX);
    setUI({ designWidth: Math.round(Math.min(DESIGN_MAX_W, Math.max(DESIGN_MIN_W, next))) });
  };
  const onResizeUp = (e) => {
    drag.current = null;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
  };

  return (
    <aside
      aria-label="Design"
      data-chrome-edge="right"
      className={cx('absolute z-[48] flex flex-col rounded-2xl text-[var(--s-text)]', styles.pill)}
      style={{
        top: 'var(--chrome-top)',
        right: 'var(--chrome-gap)',
        bottom: 'var(--chrome-gap)',
        width: `min(${width}px, calc(100% - var(--chrome-gap) * 2))`,
        background: 'var(--s-panel)',
      }}
    >
      {/* Resize handle — the left edge of the card. */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize Design panel"
        title="Drag to resize · double-click to reset"
        onPointerDown={onResizeDown}
        onPointerMove={onResizeMove}
        onPointerUp={onResizeUp}
        onPointerCancel={onResizeUp}
        onDoubleClick={() => setUI({ designWidth: DESIGN_DEFAULT_W })}
        className="group absolute top-4 bottom-4 -left-1.5 w-3 z-10 cursor-col-resize"
      >
        <span className="absolute left-1/2 top-1/2 -ml-px -mt-6 w-0.5 h-12 rounded-full bg-[var(--s-strong-border)] opacity-0 group-hover:opacity-100 transition-opacity" />
      </div>
      <div className="flex items-center h-11 gap-1 px-2 border-b border-[var(--s-border)] shrink-0" role="tablist">
        {[
          ['design', 'Design'],
          ['prototype', 'Prototype'],
          ['inspect', 'Inspect'],
        ].map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => a.setUI({ designTab: id })}
            className={cx('h-7 px-2.5 rounded text-[12px] font-semibold', tab === id ? 'bg-[var(--s-raised)] text-[var(--s-text)]' : 'text-[var(--s-muted)] hover:text-[var(--s-text)]')}
          >
            {label}
          </button>
        ))}
        <span className="flex-1" />
        {sel.length > 1 && <span className="pr-1 text-[11px] text-[var(--s-muted)] whitespace-nowrap">{sel.length} selected</span>}
        <button
          type="button"
          title="Hide Design panel"
          onClick={() => setUI({ designCollapsed: true })}
          className="flex items-center justify-center w-7 h-7 rounded-md shrink-0 text-[var(--s-muted)] hover:text-[var(--s-text)] hover:bg-[var(--s-hover)]"
        >
          <PanelRightClose size={15} />
        </button>
      </div>
      <div className={cx('flex-1 min-h-0 overflow-y-auto rounded-b-2xl', styles.scroll)}>
        {tab === 'prototype' && <PrototypeTab a={a} el={el} />}
        {tab === 'inspect' && <InspectTab a={a} el={el} />}
        {tab === 'design' && (
          <>
            {!sel.length && (
              <div className="px-4 py-6 space-y-2 text-[12px] text-[var(--s-muted)]">
                <p>Select a layer to see and change its exact values.</p>
                <p>Tips: Shift+A adds auto layout · Ctrl+Alt+K makes a component · X draws a connector · Ctrl+Shift+H hides a layer.</p>
              </div>
            )}
            {sel.length > 0 && !connector && <AlignBlock a={a} />}
            {sel.length > 1 && <AutoLayoutBlock a={a} el={{ id: null }} />}
            {sel.length > 1 && <ComponentBlock a={a} el={{}} />}
            {connector && <ConnectorBlock a={a} el={el} />}
            {el && !connector && (
              <>
                <ComponentBlock a={a} el={el} />
                <FrameBlock a={a} el={el} parent={parent} />
                {el.type === 'container' && <AutoLayoutBlock a={a} el={el} />}
                {parent?.layout?.mode && <ResizingBlock a={a} el={el} />}
                {parent && !parent.layout?.mode && <ConstraintsBlock a={a} el={el} />}
                <LayerBlock a={a} el={el} />
                {TEXTUAL.has(el.type) && <TextBlock a={a} el={el} />}
                {(el.type === 'container' || el.type === 'button' || el.type === 'input') && <FillBlock a={a} el={el} />}
                {el.type !== 'text' && <StrokeBlock a={a} el={el} />}
                <EffectsBlock a={a} el={el} />
                <ClassesBlock a={a} el={el} />
                <CodeBlock a={a} el={el} />
              </>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
