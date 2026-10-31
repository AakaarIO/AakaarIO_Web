'use client';

// Design panel sections for components, connectors, prototyping and
// inspection (Figma's Design / Prototype / Inspect tabs).

import React, { useMemo, useState } from 'react';
import { Component as ComponentIcon, Diamond, Plus, Minus, RotateCcw, Unplug, CornerDownRight, Play, Copy, Check } from 'lucide-react';
import { selectActivePage } from '../../../_store/editorStore';
import { useEditorStoreApi } from '../../../_store/editorStore';
import { nodeToJsx } from '../../../_engine/toTailwind';
import { useEditorActions } from '../actions';
import { cx } from '../ui';

const iconBtn = 'flex items-center justify-center w-6 h-6 rounded text-[var(--s-muted)] hover:bg-[var(--s-hover)] hover:text-[var(--s-text)]';
const field = 'w-full h-7 px-1.5 text-[12px] rounded bg-[var(--s-raised)] text-[var(--s-text)] outline-none border border-transparent focus:border-[var(--s-accent)]';
const button = 'flex items-center justify-center gap-1.5 h-7 px-2 rounded text-[12px] font-medium bg-[var(--s-raised)] hover:bg-[var(--s-hover)] text-[var(--s-text)]';

export function Block({ title, action, children }) {
  return (
    <section className="px-4 py-3 border-b border-[var(--s-border)] space-y-2">
      {(title || action) && (
        <div className="flex items-center justify-between h-6">
          <h3 className="text-[11px] font-semibold">{title}</h3>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

function TextField({ value, onCommit, placeholder }) {
  const [draft, setDraft] = useState(null);
  return (
    <input
      value={draft ?? value ?? ''}
      placeholder={placeholder}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft !== null && draft !== value) onCommit(draft);
        setDraft(null);
      }}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      className={field}
    />
  );
}

function Pick({ value, onChange, options }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={cx(field, 'px-1')}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

// --- components ------------------------------------------------------------------
export function ComponentBlock({ a, el }) {
  const role = el.component?.role;
  if (!role) {
    return (
      <Block
        title="Component"
        action={
          <button type="button" title="Create component (Ctrl+Alt+K)" onClick={a.createComponent} className={iconBtn}>
            <Plus size={14} />
          </button>
        }
      >
        <p className="text-[11px] text-[var(--s-muted)]">Make this reusable: copies (instances) update when you edit it. Ctrl+Alt+K.</p>
      </Block>
    );
  }
  if (role === 'main') {
    const set = el.component.set || el.component.id;
    const siblings = a.components.filter((c) => c.set === set);
    const instances = Object.values(a.pageElements).flat().filter((e) => e.component?.role === 'instance' && siblings.some((s) => s.id === e.component.id)).length;
    return (
      <Block title={<span className="inline-flex items-center gap-1.5 text-purple-500"><ComponentIcon size={13} /> Main component</span>}>
        <TextField value={el.component.name} placeholder="Component name" onCommit={(name) => a.updateComponent(el.id, { name })} />
        {el.component.set && <TextField value={el.component.variant} placeholder="Variant name" onCommit={(variant) => a.updateComponent(el.id, { variant })} />}
        <div className="grid grid-cols-2 gap-1.5">
          <button type="button" className={button} onClick={() => a.addVariant(el.id)}>
            <Plus size={13} /> Variant
          </button>
          <button type="button" className={button} onClick={() => a.insertInstance(el.component.id, { x: el.x + el.width + 80, y: el.y })}>
            <Diamond size={13} /> Instance
          </button>
        </div>
        <p className="text-[11px] text-[var(--s-muted)]">
          {instances} instance{instances === 1 ? '' : 's'}
          {siblings.length > 1 ? ` · ${siblings.length} variants` : ''}. Edits here update every instance except values changed there.
        </p>
      </Block>
    );
  }
  const main = a.components.find((c) => c.id === el.component.id);
  const variants = main ? a.components.filter((c) => c.set === main.set) : [];
  return (
    <Block title={<span className="inline-flex items-center gap-1.5 text-purple-500"><Diamond size={13} /> Instance of {main?.name || 'a deleted component'}</span>}>
      {variants.length > 1 && (
        <Pick value={el.component.id} onChange={(id) => a.swapInstanceVariant(el.id, id)} options={variants.map((v) => ({ value: v.id, label: v.variant || v.name }))} />
      )}
      <div className="grid grid-cols-3 gap-1.5">
        <button type="button" className={button} title="Go to main component" disabled={!main} onClick={() => a.goToMain(el.component.id)}>
          <CornerDownRight size={13} /> Main
        </button>
        <button type="button" className={button} title="Reset all overrides" disabled={!main} onClick={() => a.resetInstance(el.id)}>
          <RotateCcw size={13} /> Reset
        </button>
        <button type="button" className={button} title="Detach instance" onClick={() => a.detachInstance(el.id)}>
          <Unplug size={13} /> Detach
        </button>
      </div>
    </Block>
  );
}

// --- connectors ------------------------------------------------------------------
export function ConnectorBlock({ a, el }) {
  const css = el.css || {};
  const set = (patch) => a.updateElement(el.id, patch, false);
  const caps = [
    { value: 'none', label: 'None' },
    { value: 'arrow', label: 'Arrow' },
    { value: 'dot', label: 'Dot' },
  ];
  return (
    <Block title="Connector">
      <div className="flex p-0.5 rounded bg-[var(--s-raised)]">
        {['elbow', 'straight', 'curved'].map((r) => (
          <button
            key={r}
            type="button"
            onClick={() => set({ route: r })}
            className={cx('flex-1 h-6 rounded text-[11px] font-medium capitalize', (el.route || 'elbow') === r ? 'bg-[var(--s-panel)] shadow-sm' : 'text-[var(--s-muted)] hover:text-[var(--s-text)]')}
          >
            {r}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        <label className="space-y-1 text-[11px] text-[var(--s-muted)]">
          Start
          <Pick value={el.startCap || 'none'} onChange={(v) => set({ startCap: v })} options={caps} />
        </label>
        <label className="space-y-1 text-[11px] text-[var(--s-muted)]">
          End
          <Pick value={el.endCap || 'arrow'} onChange={(v) => set({ endCap: v })} options={caps} />
        </label>
      </div>
      <div className="flex items-center gap-1.5">
        <label className="relative w-7 h-7 rounded border border-[var(--s-border)] overflow-hidden shrink-0 cursor-pointer" style={{ background: css.color || '#64748b' }}>
          <input type="color" value={/^#[0-9a-f]{6}$/i.test(css.color || '') ? css.color : '#64748b'} onChange={(e) => set({ css: { ...css, color: e.target.value } })} className="absolute inset-0 opacity-0 cursor-pointer" />
        </label>
        <Pick value={String(css.strokeWidth || 2)} onChange={(v) => set({ css: { ...css, strokeWidth: Number(v) } })} options={[1, 2, 3, 4, 6].map((w) => ({ value: String(w), label: `${w}px` }))} />
        <label className="flex items-center gap-1 text-[11px] text-[var(--s-muted)] shrink-0">
          <input type="checkbox" checked={!!css.dashed} onChange={(e) => set({ css: { ...css, dashed: e.target.checked } })} className="accent-[var(--s-accent)]" /> Dashed
        </label>
      </div>
      <TextField value={el.content} placeholder="Label" onCommit={(content) => set({ content })} />
      <p className="text-[11px] text-[var(--s-muted)]">
        {el.from?.id && el.to?.id ? 'Attached at both ends — it follows the shapes.' : 'A free end stays where it is; drag the line to move it.'}
      </p>
    </Block>
  );
}

// --- prototype -------------------------------------------------------------------
const TRANSITIONS = [
  { value: 'instant', label: 'Instant' },
  { value: 'dissolve', label: 'Dissolve' },
  { value: 'slide-left', label: 'Slide in from right' },
  { value: 'slide-up', label: 'Slide up' },
];

export function PrototypeTab({ a, el }) {
  const frameName = (f) => f.screen || (f.content ? String(f.content).slice(0, 30) : `Frame ${a.frames.indexOf(f) + 1}`);
  const flowStart = a.frames.find((f) => f.flowStart) || a.frames[0];
  const present = (frameId) => a.setUI({ presenting: { frameId: frameId || flowStart?.id } });

  if (!el) {
    const linked = a.elements.filter((e) => e.link?.to).length;
    return (
      <>
        <Block title="Flow">
          <p className="text-[11px] text-[var(--s-muted)]">
            {linked ? `${linked} interaction${linked === 1 ? '' : 's'} on this page.` : 'Select a button or any element, then choose a frame for it to open.'}
          </p>
          <button type="button" className={cx(button, 'w-full bg-[var(--s-accent)] text-[var(--s-on-accent)] hover:brightness-105 hover:bg-[var(--s-accent)]')} disabled={!a.frames.length} onClick={() => present()}>
            <Play size={13} /> Present{flowStart ? ` from “${frameName(flowStart)}”` : ''}
          </button>
        </Block>
      </>
    );
  }

  const isTopFrame = el.type === 'container' && !el.parentId;
  const link = el.link;
  const targets = a.frames.filter((f) => f.id !== el.id && !(el.parentId && f.id === topFrameOf(a.elements, el)?.id));
  return (
    <>
      {isTopFrame && (
        <Block title="Flow starting point">
          <label className="flex items-center gap-2 text-[12px]">
            <input
              type="checkbox"
              checked={!!el.flowStart}
              onChange={(e) => {
                a.frames.filter((f) => f.flowStart && f.id !== el.id).forEach((f) => a.updateElement(f.id, { flowStart: undefined }, false));
                a.updateElement(el.id, { flowStart: e.target.checked || undefined }, false);
              }}
              className="accent-[var(--s-accent)]"
            />
            Start the prototype here
          </label>
          <button type="button" className={cx(button, 'w-full')} onClick={() => present(el.id)}>
            <Play size={13} /> Present this frame
          </button>
        </Block>
      )}
      <Block
        title="Interaction"
        action={
          link ? (
            <button type="button" title="Remove interaction" onClick={() => a.setLink(el.id, null)} className={iconBtn}>
              <Minus size={14} />
            </button>
          ) : (
            <button type="button" title="Add interaction" disabled={!targets.length} onClick={() => a.setLink(el.id, { to: targets[0]?.id })} className={iconBtn}>
              <Plus size={14} />
            </button>
          )
        }
      >
        {!link && <p className="text-[11px] text-[var(--s-muted)]">{targets.length ? 'Add an interaction to open another frame when this is clicked.' : 'Add another frame to link to.'}</p>}
        {!isTopFrame && (
          <button type="button" className={cx(button, 'w-full')} onClick={() => present(topFrameOf(a.elements, el)?.id)}>
            <Play size={13} /> Present from here
          </button>
        )}
        {link && (
          <div className="space-y-1.5">
            <div className="grid grid-cols-[56px_1fr] items-center gap-1.5 text-[11px] text-[var(--s-muted)]">
              <span>On</span>
              <Pick value={link.trigger || 'click'} onChange={(trigger) => a.setLink(el.id, { ...link, trigger })} options={[{ value: 'click', label: 'Click' }, { value: 'hover', label: 'Hover' }]} />
              <span>Navigate to</span>
              <Pick value={link.to} onChange={(to) => a.setLink(el.id, { ...link, to })} options={targets.map((f) => ({ value: f.id, label: frameName(f) }))} />
              <span>Animation</span>
              <Pick value={link.transition || 'dissolve'} onChange={(transition) => a.setLink(el.id, { ...link, transition })} options={TRANSITIONS} />
            </div>
          </div>
        )}
      </Block>
    </>
  );
}

export function topFrameOf(elements, el) {
  const byId = new Map(elements.map((e) => [e.id, e]));
  let cur = el;
  const seen = new Set();
  while (cur?.parentId && byId.get(cur.parentId) && !seen.has(cur.id)) {
    seen.add(cur.id);
    cur = byId.get(cur.parentId);
  }
  return cur;
}

// --- inspect -------------------------------------------------------------------------
const CSS_PROPS = [
  ['width', 'width'],
  ['height', 'height'],
  ['font-family', 'fontFamily'],
  ['font-size', 'fontSize'],
  ['font-weight', 'fontWeight'],
  ['line-height', 'lineHeight'],
  ['letter-spacing', 'letterSpacing'],
  ['color', 'color'],
  ['background', 'background'],
  ['border', 'border'],
  ['border-radius', 'borderRadius'],
  ['box-shadow', 'boxShadow'],
  ['opacity', 'opacity'],
];

function CopyButton({ text }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      title="Copy"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1200);
        } catch {
          /* clipboard blocked */
        }
      }}
      className={iconBtn}
    >
      {done ? <Check size={13} className="text-green-500" /> : <Copy size={13} />}
    </button>
  );
}

export function InspectTab({ a, el }) {
  const store = useEditorStoreApi();
  const code = useMemo(() => {
    const page = selectActivePage(store.getState());
    return page && el ? nodeToJsx(page, el.id) : '';
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [el, a.elements]);
  if (!el) return <p className="px-4 py-6 text-[12px] text-[var(--s-muted)]">Select a layer to see its code and CSS.</p>;
  const cs = a.computedStyle(el.id);
  const rows = CSS_PROPS.map(([name, key]) => [name, key === 'width' || key === 'height' ? `${Math.round(el[key])}px` : cs?.[key]])
    .filter(([, v]) => v && v !== 'none' && v !== 'normal' && v !== 'rgba(0, 0, 0, 0)' && v !== '0px' && !(v === '1' && true));
  const cssText = rows.map(([k, v]) => `${k}: ${v};`).join('\n');
  return (
    <>
      <Block title="CSS" action={<CopyButton text={cssText} />}>
        <dl className="grid grid-cols-[96px_1fr] gap-x-2 gap-y-1 text-[11px] font-mono">
          {rows.map(([k, v]) => (
            <React.Fragment key={k}>
              <dt className="text-[var(--s-muted)]">{k}</dt>
              <dd className="truncate" title={v}>
                {v}
              </dd>
            </React.Fragment>
          ))}
        </dl>
      </Block>
      <Block title="React + Tailwind" action={<CopyButton text={code} />}>
        <pre className="p-2 overflow-auto text-[10.5px] leading-relaxed font-mono rounded bg-[var(--s-raised)] max-h-[360px] whitespace-pre">{code}</pre>
      </Block>
    </>
  );
}
