'use client';

// The Canva context toolbar above the canvas. What it shows depends on the
// selection; deeper settings (font list, colours, effects, animation,
// position) open in the left panel, as in Canva.

import React, { useRef } from 'react';
import {
  Minus,
  Plus,
  Bold,
  Italic,
  Underline,
  Strikethrough,
  CaseUpper,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Baseline,
  Blend,
  Wand2,
  Sparkles,
  Move,
  Group,
  Ungroup,
  ChevronDown,
  Replace,
  SquareDashed,
  Scan,
  AlignStartVertical,
  AlignCenterVertical,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignCenterHorizontal,
  AlignEndHorizontal,
  Link2,
  Spline,
} from 'lucide-react';
import { primaryFamily } from '../../_lib/fonts';
import { textAlignOf } from '../../_lib/elementStyle';
import { fileToImage, IMAGE_TYPES } from '../../_lib/images';
import { useEditorActions } from './actions';
import { ToolButton, Divider, Popover, Slider, Swatch, cx } from './ui';
import styles from './studio.module.css';

const TEXTUAL = new Set(['text', 'button', 'logo', 'input']);
const ALIGN_NEXT = { left: 'center', center: 'right', right: 'left' };
const ALIGN_ICON = { left: AlignLeft, center: AlignCenter, right: AlignRight };

function FontSize({ value, onChange }) {
  return (
    <div className="flex items-center h-8 rounded-md border border-[var(--s-border)]">
      <button type="button" title="Decrease font size" className="flex items-center justify-center w-7 h-full hover:bg-[var(--s-hover)] rounded-l-md" onClick={() => onChange(Math.max(1, value - 1))}>
        <Minus size={14} />
      </button>
      <input
        aria-label="Font size"
        type="number"
        value={Math.round(value)}
        onChange={(e) => e.target.value && onChange(Math.max(1, Number(e.target.value)))}
        className="w-10 h-full text-center text-[13px] bg-transparent outline-none tabular-nums [appearance:textfield]"
      />
      <button type="button" title="Increase font size" className="flex items-center justify-center w-7 h-full hover:bg-[var(--s-hover)] rounded-r-md" onClick={() => onChange(value + 1)}>
        <Plus size={14} />
      </button>
    </div>
  );
}

function TransparencyButton({ a }) {
  const value = a.selection[0]?.effects?.opacity ?? 100;
  return (
    <Popover
      align="right"
      width={260}
      trigger={({ toggle, open }) => (
        <ToolButton title="Transparency" active={open} onClick={toggle}>
          <Blend size={17} />
        </ToolButton>
      )}
    >
      <Slider label="Transparency" value={value} min={0} max={100} unit="%" onChange={(v) => a.updateSelection((el) => ({ effects: { ...(el.effects || {}), opacity: v } }))} />
    </Popover>
  );
}

function RoundingButton({ a, el }) {
  const r = typeof el.css?.borderRadius === 'number' ? el.css.borderRadius : parseFloat(a.computedStyle(el.id)?.borderTopLeftRadius) || 0;
  return (
    <Popover
      width={260}
      trigger={({ toggle, open }) => (
        <ToolButton title="Corner rounding" active={open} onClick={toggle}>
          <Scan size={17} />
        </ToolButton>
      )}
    >
      <Slider label="Corner rounding" value={Math.min(r, 200)} min={0} max={200} unit="px" onChange={(v) => a.applyCss({ borderRadius: v })} />
    </Popover>
  );
}

function BorderButton({ a, el }) {
  const css = el.css || {};
  const width = css.borderWidth ?? 0;
  const style = css.borderStyle || 'solid';
  const color = css.borderColor || '#111113';
  const set = (patch) => a.applyCss({ border: undefined, borderStyle: style, borderColor: color, borderWidth: width || 2, ...patch });
  return (
    <Popover
      width={280}
      trigger={({ toggle, open }) => (
        <ToolButton title="Border" active={open} onClick={toggle}>
          <SquareDashed size={17} />
        </ToolButton>
      )}
    >
      <div className="space-y-3">
        <div className="grid grid-cols-4 gap-1.5">
          {['none', 'solid', 'dashed', 'dotted'].map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => (s === 'none' ? a.applyCss({ border: undefined, borderWidth: undefined, borderStyle: undefined, borderColor: undefined }) : set({ borderStyle: s }))}
              className={cx('h-9 rounded-md border text-xs capitalize', (s === 'none' ? !width : width && style === s) ? 'border-[var(--s-accent)] bg-[var(--s-active)]' : 'border-[var(--s-border)] hover:bg-[var(--s-hover)]')}
            >
              {s}
            </button>
          ))}
        </div>
        <Slider label="Border weight" value={width} min={0} max={24} unit="px" onChange={(v) => set({ borderWidth: v })} />
        <label className="flex items-center justify-between text-xs text-[var(--s-muted)]">
          Colour
          <input type="color" value={/^#[0-9a-f]{6}$/i.test(color) ? color : '#111113'} onChange={(e) => set({ borderColor: e.target.value })} className="w-10 h-7 rounded border border-[var(--s-border)] bg-transparent" />
        </label>
      </div>
    </Popover>
  );
}

function SpacingButton({ a, el }) {
  const cs = a.computedStyle(el.id);
  const letter = el.css?.letterSpacing ?? (parseFloat(cs?.letterSpacing) || 0);
  const fontSize = el.css?.fontSize ?? (parseFloat(cs?.fontSize) || 16);
  const line = el.css?.lineHeight ?? (cs && cs.lineHeight !== 'normal' ? Math.round((parseFloat(cs.lineHeight) / fontSize) * 100) / 100 : 1.2);
  return (
    <Popover
      width={260}
      trigger={({ toggle, open }) => (
        <ToolButton title="Spacing" active={open} onClick={toggle}>
          <Baseline size={17} />
        </ToolButton>
      )}
    >
      <div className="space-y-3">
        <Slider label="Letter spacing" value={letter} min={-5} max={30} step={0.5} unit="px" onChange={(v) => a.applyCss({ letterSpacing: v })} />
        <Slider label="Line spacing" value={line} min={0.6} max={3} step={0.05} onChange={(v) => a.applyCss({ lineHeight: v })} />
      </div>
    </Popover>
  );
}

// Simple mode's prototype link: "when clicked, open <frame>".
function LinkButton({ a, el }) {
  const frames = a.frames.filter((f) => f.id !== el.id);
  const name = (f, i) => f.screen || `Frame ${i + 1}`;
  return (
    <Popover
      width={260}
      trigger={({ toggle, open }) => (
        <ToolButton title="Link to a frame" active={open || !!el.link} onClick={toggle}>
          <Link2 size={17} />
        </ToolButton>
      )}
    >
      {({ close }) => (
        <div className="space-y-2">
          <p className="text-xs font-semibold">When clicked, open…</p>
          {frames.length === 0 && <p className="text-xs text-[var(--s-muted)]">Add another frame first.</p>}
          <div className="max-h-56 overflow-y-auto space-y-0.5">
            {frames.map((f, i) => (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  a.setLink(el.id, { ...(el.link || {}), to: f.id });
                  close();
                }}
                className={cx('flex items-center justify-between w-full h-8 px-2 rounded-md text-[13px] text-left', el.link?.to === f.id ? 'bg-[var(--s-active)]' : 'hover:bg-[var(--s-hover)]')}
              >
                <span className="truncate">{name(f, a.frames.indexOf(f))}</span>
                {el.link?.to === f.id && <span className="text-[var(--s-accent)]">✓</span>}
              </button>
            ))}
          </div>
          {el.link && (
            <button type="button" onClick={() => { a.setLink(el.id, null); close(); }} className="text-xs text-[var(--s-muted)] hover:text-[var(--s-text)] hover:underline">
              Remove link
            </button>
          )}
        </div>
      )}
    </Popover>
  );
}

function ConnectorTools({ a, el }) {
  const css = el.css || {};
  const set = (patch) => a.updateElement(el.id, patch, false);
  return (
    <>
      <label className="relative flex items-center justify-center w-8 h-8 rounded-md hover:bg-[var(--s-hover)] cursor-pointer" title="Line colour">
        <span className="w-5 h-5 rounded border border-[var(--s-border)]" style={{ background: css.color || '#64748b' }} />
        <input type="color" value={/^#[0-9a-f]{6}$/i.test(css.color || '') ? css.color : '#64748b'} onChange={(e) => set({ css: { ...css, color: e.target.value } })} className="absolute inset-0 opacity-0 cursor-pointer" />
      </label>
      {['elbow', 'straight', 'curved'].map((r) => (
        <ToolButton key={r} active={(el.route || 'elbow') === r} onClick={() => set({ route: r })} className="capitalize">
          {r === 'elbow' ? <Spline size={16} /> : null} {r}
        </ToolButton>
      ))}
      <Divider />
      <ToolButton active={el.endCap === 'arrow'} onClick={() => set({ endCap: el.endCap === 'arrow' ? 'none' : 'arrow' })} title="Arrow at the end">
        →
      </ToolButton>
      <ToolButton active={el.startCap === 'arrow'} onClick={() => set({ startCap: el.startCap === 'arrow' ? 'none' : 'arrow' })} title="Arrow at the start">
        ←
      </ToolButton>
      <ToolButton active={!!css.dashed} onClick={() => set({ css: { ...css, dashed: !css.dashed } })} title="Dashed line">
        - - -
      </ToolButton>
    </>
  );
}

function AlignMenu({ a }) {
  const items = [
    ['left', AlignStartVertical, 'Left'],
    ['center-h', AlignCenterVertical, 'Centre'],
    ['right', AlignEndVertical, 'Right'],
    ['top', AlignStartHorizontal, 'Top'],
    ['center-v', AlignCenterHorizontal, 'Middle'],
    ['bottom', AlignEndHorizontal, 'Bottom'],
  ];
  return (
    <Popover
      width={220}
      trigger={({ toggle, open }) => (
        <ToolButton active={open} onClick={toggle}>
          Align <ChevronDown size={14} />
        </ToolButton>
      )}
    >
      {({ close }) => (
        <div className="grid grid-cols-3 gap-1.5">
          {items.map(([dir, Icon, label]) => (
            <button
              key={dir}
              type="button"
              title={label}
              onClick={() => {
                a.alignTo(dir);
                close();
              }}
              className="flex flex-col items-center gap-1 py-2 text-[11px] rounded-md hover:bg-[var(--s-hover)]"
            >
              <Icon size={18} />
              {label}
            </button>
          ))}
        </div>
      )}
    </Popover>
  );
}

export function ContextToolbar() {
  const a = useEditorActions();
  const replaceInput = useRef(null);
  const sel = a.selection;
  const el = sel.length === 1 ? sel[0] : null;

  let content;
  if (el?.type === 'connector') {
    content = <ConnectorTools a={a} el={el} />;
  } else if (!sel.length) {
    content = (
      <span className="px-2 text-[13px] text-[var(--s-muted)]">
        {a.activeTool !== 'move' ? 'Drag on the canvas to draw — or click for a default size.' : 'Select something to edit it · Double-click text to type · Drag items in from the left'}
      </span>
    );
  } else {
    const textual = el && TEXTUAL.has(el.type);
    const cs = el && a.computedStyle(el.id);
    const fontSize = el?.css?.fontSize ?? (parseFloat(cs?.fontSize) || 16);
    const weight = Number(el?.css?.fontWeight ?? cs?.fontWeight ?? 400);
    const italic = (el?.css?.fontStyle ?? cs?.fontStyle) === 'italic';
    const deco = el?.css?.textDecorationLine ?? cs?.textDecorationLine ?? '';
    const upper = (el?.css?.textTransform ?? cs?.textTransform) === 'uppercase';
    const align = el ? textAlignOf(el) : 'left';
    const AlignIcon = ALIGN_ICON[align] || AlignLeft;
    const toggleDeco = (kind) => {
      const parts = new Set(String(deco).split(' ').filter((p) => p && p !== 'none'));
      parts.has(kind) ? parts.delete(kind) : parts.add(kind);
      a.applyCss({ textDecorationLine: parts.size ? [...parts].join(' ') : 'none' });
    };

    content = (
      <>
        {el && (el.type === 'container' || el.type === 'button') && (
          <ToolButton title="Colour" onClick={() => a.openView('color')} className="!px-1.5">
            <Swatch color={a.currentColor('fill')} size={22} />
          </ToolButton>
        )}
        {textual && (
          <>
            <ToolButton title="Font" onClick={() => a.openView('font')} className="justify-between w-40 border border-[var(--s-border)]">
              <span className="truncate" style={{ fontFamily: el.css?.fontFamily }}>
                {primaryFamily(el.css?.fontFamily) || 'Default font'}
              </span>
              <ChevronDown size={14} className="shrink-0 opacity-60" />
            </ToolButton>
            <FontSize value={fontSize} onChange={(v) => a.applyCss({ fontSize: v })} />
            <ToolButton title="Text colour" onClick={() => a.openView('textColor')} className="flex-col !gap-0 !px-2">
              <span className="text-[15px] font-bold leading-none">A</span>
              <span className="w-5 h-1 mt-0.5 rounded-sm" style={{ background: a.currentColor('text') }} />
            </ToolButton>
            <ToolButton title="Bold (Ctrl+B)" active={weight >= 600} onClick={() => a.applyCss({ fontWeight: weight >= 600 ? 400 : 700 })}>
              <Bold size={17} />
            </ToolButton>
            <ToolButton title="Italic (Ctrl+I)" active={italic} onClick={() => a.applyCss({ fontStyle: italic ? 'normal' : 'italic' })}>
              <Italic size={17} />
            </ToolButton>
            <ToolButton title="Underline (Ctrl+U)" active={String(deco).includes('underline')} onClick={() => toggleDeco('underline')}>
              <Underline size={17} />
            </ToolButton>
            <ToolButton title="Strikethrough" active={String(deco).includes('line-through')} onClick={() => toggleDeco('line-through')}>
              <Strikethrough size={17} />
            </ToolButton>
            <ToolButton title="Uppercase" active={upper} onClick={() => a.applyCss({ textTransform: upper ? 'none' : 'uppercase' })}>
              <CaseUpper size={18} />
            </ToolButton>
            {el.type === 'text' && (
              <ToolButton title={`Alignment: ${align}`} onClick={() => a.applyCss({ textAlign: ALIGN_NEXT[align] || 'left' })}>
                <AlignIcon size={17} />
              </ToolButton>
            )}
            <SpacingButton a={a} el={el} />
          </>
        )}
        {el?.type === 'container' && (
          <>
            <BorderButton a={a} el={el} />
            <RoundingButton a={a} el={el} />
          </>
        )}
        {el?.type === 'image' && (
          <>
            <ToolButton title="Replace image" onClick={() => replaceInput.current?.click()}>
              <Replace size={17} /> Replace
            </ToolButton>
            <input
              ref={replaceInput}
              type="file"
              accept={IMAGE_TYPES.join(',')}
              className="sr-only"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                const img = await fileToImage(f);
                a.addUpload(img);
                a.updateElement(el.id, { content: img.src });
                e.target.value = '';
              }}
            />
            <ToolButton
              title="Fill the box or fit inside it"
              onClick={() => a.applyCss({ objectFit: (el.css?.objectFit || 'cover') === 'cover' ? 'contain' : 'cover' })}
            >
              {(el.css?.objectFit || 'cover') === 'cover' ? 'Fill' : 'Fit'}
            </ToolButton>
            <RoundingButton a={a} el={el} />
          </>
        )}
        {sel.length > 1 && (
          <>
            <AlignMenu a={a} />
            {sel.some((s) => s.groupId) ? (
              <ToolButton onClick={() => a.ungroupElements(a.selectedIds)}>
                <Ungroup size={17} /> Ungroup
              </ToolButton>
            ) : (
              <ToolButton onClick={() => a.groupElements(a.selectedIds)}>
                <Group size={17} /> Group
              </ToolButton>
            )}
          </>
        )}
        {el && !(el.type === 'container' && !el.parentId) && <LinkButton a={a} el={el} />}
        <Divider />
        <ToolButton active={a.flyoutView === 'effects'} onClick={() => a.openView('effects')}>
          <Wand2 size={16} /> Effects
        </ToolButton>
        <ToolButton active={a.flyoutView === 'animate'} onClick={() => a.openView('animate')}>
          <Sparkles size={16} /> Animate
        </ToolButton>
        <Divider />
        <ToolButton active={a.flyoutView === 'position'} onClick={() => a.openView('position')}>
          <Move size={16} /> Position
        </ToolButton>
        <TransparencyButton a={a} />
      </>
    );
  }

  // Floats as a pill under the top nav, centred over the part of the canvas
  // that isn't covered by the rail/flyout (--chrome-left). The outer strip is
  // pointer-events:none so the canvas stays clickable on either side of it.
  return (
    <div
      className="absolute z-[47] flex justify-center pointer-events-none"
      style={{ top: 'var(--chrome-top)', left: 'var(--chrome-left)', right: 'var(--chrome-right)' }}
    >
      <div data-chrome-edge="top" className={cx('flex items-center h-11 gap-1 px-2 max-w-full rounded-full overflow-x-auto', styles.pill, styles.hscroll)}>
        {content}
      </div>
    </div>
  );
}
