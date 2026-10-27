'use client';

// Effects (Canva-style shadow presets + the existing opacity / blur /
// blend / texture controls). Writes the same `effects` object as before.

import React from 'react';
import { BLEND_MODES, TEXTURES } from '../../../_lib/effects';
import { useEditorActions } from '../actions';
import { Section, Slider, cx } from '../ui';
import { PanelBody } from './common';

const SHADOWS = [
  { key: 'none', name: 'None', shadow: { enabled: false } },
  { key: 'drop', name: 'Drop', shadow: { enabled: true, x: 0, y: 4, blur: 20, spread: 0, color: 'rgba(0,0,0,0.35)' } },
  { key: 'lift', name: 'Lift', shadow: { enabled: true, x: 0, y: 16, blur: 40, spread: -4, color: 'rgba(0,0,0,0.3)' } },
  { key: 'glow', name: 'Glow', shadow: { enabled: true, x: 0, y: 0, blur: 32, spread: 4, color: 'rgba(255,107,0,0.55)' } },
  { key: 'hard', name: 'Hard', shadow: { enabled: true, x: 6, y: 6, blur: 0, spread: 0, color: '#111111' } },
  { key: 'outline', name: 'Outline', shadow: { enabled: true, x: 0, y: 0, blur: 0, spread: 3, color: '#111111' } },
];

const css = (s) => (s.enabled ? `${s.x}px ${s.y}px ${s.blur}px ${s.spread}px ${s.color}` : 'none');

export function EffectsPanel() {
  const a = useEditorActions();
  const first = a.selection[0];
  const effects = first?.effects || {};
  const shadow = effects.shadow || { enabled: false, x: 0, y: 4, blur: 20, spread: 0, color: 'rgba(0,0,0,0.4)' };
  const apply = (patch) => a.updateSelection((el) => ({ effects: { ...(el.effects || {}), ...patch } }));
  const applyShadow = (patch) => apply({ shadow: { ...shadow, ...patch } });
  const activeShadow = SHADOWS.find((p) => (p.shadow.enabled ? shadow.enabled && css(p.shadow) === css(shadow) : !shadow.enabled))?.key;

  return (
    <PanelBody>
      <Section title="Shadows">
        <div className="grid grid-cols-3 gap-2">
          {SHADOWS.map((p) => (
            <button key={p.key} type="button" onClick={() => apply({ shadow: { ...shadow, ...p.shadow } })} className="flex flex-col items-center gap-1.5">
              <span
                className={cx('flex items-center justify-center w-full h-16 rounded-lg border bg-[var(--s-raised)]', activeShadow === p.key ? 'border-[var(--s-accent)] border-2' : 'border-[var(--s-border)]')}
              >
                <span className="w-8 h-8 rounded-md bg-[var(--s-panel)]" style={{ boxShadow: css(p.shadow) }} />
              </span>
              <span className="text-xs text-[var(--s-muted)]">{p.name}</span>
            </button>
          ))}
        </div>
        {shadow.enabled && (
          <div className="p-3 space-y-3 rounded-lg border border-[var(--s-border)]">
            <Slider label="Offset X" value={shadow.x ?? 0} min={-40} max={40} onChange={(v) => applyShadow({ x: v })} unit="px" />
            <Slider label="Offset Y" value={shadow.y ?? 0} min={-40} max={40} onChange={(v) => applyShadow({ y: v })} unit="px" />
            <Slider label="Blur" value={shadow.blur ?? 0} min={0} max={80} onChange={(v) => applyShadow({ blur: v })} unit="px" />
            <Slider label="Spread" value={shadow.spread ?? 0} min={-20} max={40} onChange={(v) => applyShadow({ spread: v })} unit="px" />
            <label className="flex items-center justify-between text-xs text-[var(--s-muted)]">
              Colour
              <input type="color" value={/^#[0-9a-f]{6}$/i.test(shadow.color || '') ? shadow.color : '#000000'} onChange={(e) => applyShadow({ color: e.target.value })} className="w-10 h-7 rounded border border-[var(--s-border)] bg-transparent" />
            </label>
          </div>
        )}
      </Section>

      <Section title="Adjust">
        <Slider label="Transparency" value={effects.opacity ?? 100} min={0} max={100} onChange={(v) => apply({ opacity: v })} unit="%" />
        <Slider label="Blur" value={effects.blur ?? 0} min={0} max={24} onChange={(v) => apply({ blur: v })} unit="px" />
        <label className="flex items-center justify-between gap-3 text-xs text-[var(--s-muted)]">
          Blend mode
          <select
            value={effects.blendMode || 'normal'}
            onChange={(e) => apply({ blendMode: e.target.value })}
            className="h-8 px-2 text-[13px] capitalize rounded-md border border-[var(--s-border)] bg-[var(--s-raised)] text-[var(--s-text)]"
          >
            {BLEND_MODES.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </label>
      </Section>

      <Section title="Texture">
        <div className="grid grid-cols-3 gap-2">
          {TEXTURES.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => apply({ texture: t.id === 'none' ? undefined : t.id })}
              className={cx(
                'h-9 text-xs font-medium rounded-md border',
                (effects.texture || 'none') === t.id ? 'border-[var(--s-accent)] bg-[var(--s-active)] text-[var(--s-text)]' : 'border-[var(--s-border)] text-[var(--s-muted)] hover:bg-[var(--s-hover)]',
              )}
            >
              {t.name}
            </button>
          ))}
        </div>
      </Section>
    </PanelBody>
  );
}
