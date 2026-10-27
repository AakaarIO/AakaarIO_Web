'use client';

// Animate: GSAP entrance/hover presets (same `animation` object as before).
// Hovering a preset previews it on the selection.

import React from 'react';
import { PlayCircle } from 'lucide-react';
import { ANIM_PRESETS, playPresetAnimation } from '../../../_lib/effects';
import { useEditorActions } from '../actions';
import { Section, Slider, Toggle, cx } from '../ui';
import { PanelBody } from './common';

const EASES = ['power3.out', 'power1.out', 'back.out(1.7)', 'elastic.out(1,0.5)', 'bounce.out', 'linear'];

export function AnimatePanel() {
  const a = useEditorActions();
  const animation = a.selection[0]?.animation || {};
  const apply = (patch) => a.updateSelection((el) => ({ animation: { ...(el.animation || {}), ...patch } }));
  const play = (preset, opts = animation) =>
    a.selection.forEach((el) => playPresetAnimation(document.querySelector(`[data-anim-id="${el.id}"]`), preset, opts));
  const active = animation.preset && animation.preset !== 'none' ? animation.preset : 'none';

  return (
    <PanelBody>
      <Section title="Animations">
        <div className="grid grid-cols-3 gap-2">
          {[['none', { name: 'None' }], ...Object.entries(ANIM_PRESETS)].map(([key, p]) => (
            <button
              key={key}
              type="button"
              onMouseEnter={() => key !== 'none' && play(key, { duration: 0.6 })}
              onClick={() => apply({ preset: key })}
              className={cx(
                'h-16 rounded-lg border text-xs font-medium',
                active === key ? 'border-[var(--s-accent)] border-2 bg-[var(--s-active)]' : 'border-[var(--s-border)] bg-[var(--s-raised)] hover:bg-[var(--s-hover)]',
              )}
            >
              {p.name}
            </button>
          ))}
        </div>
      </Section>

      {active !== 'none' && (
        <Section title="Options">
          <label className="flex items-center justify-between gap-3 text-xs text-[var(--s-muted)]">
            Play
            <select value={animation.trigger || 'load'} onChange={(e) => apply({ trigger: e.target.value })} className="h-8 px-2 text-[13px] rounded-md border border-[var(--s-border)] bg-[var(--s-raised)] text-[var(--s-text)]">
              <option value="load">When the page loads</option>
              <option value="hover">On hover</option>
            </select>
          </label>
          <label className="flex items-center justify-between gap-3 text-xs text-[var(--s-muted)]">
            Easing
            <select value={animation.ease || 'power3.out'} onChange={(e) => apply({ ease: e.target.value })} className="h-8 px-2 text-[13px] rounded-md border border-[var(--s-border)] bg-[var(--s-raised)] text-[var(--s-text)]">
              {EASES.map((e) => (
                <option key={e} value={e}>
                  {e}
                </option>
              ))}
            </select>
          </label>
          <Slider label="Duration" value={animation.duration ?? 0.6} min={0.1} max={2} step={0.1} onChange={(v) => apply({ duration: v })} unit="s" />
          <Slider label="Delay" value={animation.delay ?? 0} min={0} max={1.5} step={0.1} onChange={(v) => apply({ delay: v })} unit="s" />
          <Toggle on={!!animation.loop} onChange={(v) => apply({ loop: v })} label="Loop" />
          <button
            type="button"
            onClick={() => play(animation.preset)}
            className="flex items-center justify-center w-full h-9 gap-2 rounded-lg text-[13px] font-semibold bg-[var(--s-accent)] text-[var(--s-on-accent)]"
          >
            <PlayCircle size={16} /> Preview
          </button>
        </Section>
      )}
    </PanelBody>
  );
}
