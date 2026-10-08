'use client';

import React, { useMemo, useRef } from 'react';
import { Plus } from 'lucide-react';
import { useEditorActions } from '../actions';
import { Section, Swatch } from '../ui';
import { PanelBody } from './common';
import { varRef } from '../../../_lib/variables';

const DEFAULT_SOLIDS = [
  '#000000', '#3f3f46', '#71717a', '#a1a1aa', '#d4d4d8', '#ffffff',
  '#ef4444', '#f97316', '#f59e0b', '#eab308', '#84cc16', '#22c55e',
  '#10b981', '#14b8a6', '#06b6d4', '#0ea5e9', '#3b82f6', '#6366f1',
  '#8b5cf6', '#a855f7', '#d946ef', '#ec4899', '#f43f5e', '#7c2d12',
];

const GRADIENTS = [
  'linear-gradient(135deg, #ff6b00, #ffb26b)',
  'linear-gradient(135deg, #2563eb, #06b6d4)',
  'linear-gradient(135deg, #7c3aed, #ec4899)',
  'linear-gradient(135deg, #10b981, #84cc16)',
  'linear-gradient(135deg, #0f172a, #334155)',
  'linear-gradient(135deg, #f43f5e, #f59e0b)',
];

const COLOR_RE = /#[0-9a-f]{3,8}\b|rgba?\([^)]+\)|linear-gradient\([^;]+\)/gi;

// target: 'fill' (background) or 'text'
export function ColorPanel({ target }) {
  const a = useEditorActions();
  const custom = useRef(null);
  const current = a.currentColor(target);

  // Colours already used in the design (from toolbar/panel edits).
  const documentColors = useMemo(() => {
    const out = new Set();
    for (const el of a.elements) {
      for (const v of Object.values(el.css || {})) {
        if (typeof v === 'string') for (const m of v.match(COLOR_RE) || []) out.add(m.toLowerCase());
      }
    }
    return [...out].filter((c) => target === 'fill' || !c.startsWith('linear')).slice(0, 18);
  }, [a.elements, target]);

  const apply = (c) => a.applyColor(c, target);

  return (
    <PanelBody>
      <Section title="Document colours">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            title="Custom colour"
            onClick={() => custom.current?.click()}
            className="flex items-center justify-center w-10 h-10 rounded-md border border-[var(--s-border)]"
            style={{ background: 'conic-gradient(#f43f5e, #f59e0b, #84cc16, #06b6d4, #6366f1, #d946ef, #f43f5e)' }}
          >
            <span className="flex items-center justify-center w-5 h-5 rounded-full bg-white text-[#111]">
              <Plus size={13} />
            </span>
          </button>
          <input ref={custom} type="color" className="sr-only" value={/^#[0-9a-f]{6}$/i.test(current) ? current : '#000000'} onChange={(e) => apply(e.target.value)} />
          {documentColors.map((c) => (
            <Swatch key={c} color={c} size={40} selected={c === current} onClick={() => apply(c)} />
          ))}
        </div>
      </Section>

      {Object.keys(a.variables).length > 0 && (
        <Section title={`Variables · ${a.variableMode}`}>
          <div className="flex flex-wrap gap-2">
            {Object.entries(a.variables).map(([id, v]) => (
              <Swatch key={id} color={varRef(id)} size={40} title={v.name} selected={current === varRef(id)} onClick={() => apply(varRef(id))} />
            ))}
          </div>
        </Section>
      )}

      {a.brand.colors.length > 0 && (
        <Section title="Brand colours">
          <div className="flex flex-wrap gap-2">
            {a.brand.colors.map((c, i) => (
              <Swatch key={`${c}-${i}`} color={c} size={40} selected={c.toLowerCase() === current} onClick={() => apply(c)} />
            ))}
          </div>
        </Section>
      )}

      <Section title="Default solid colours">
        <div className="grid grid-cols-6 gap-2">
          {DEFAULT_SOLIDS.map((c) => (
            <Swatch key={c} color={c} size={40} selected={c === current} onClick={() => apply(c)} />
          ))}
        </div>
      </Section>

      {target === 'fill' && (
        <Section title="Gradients">
          <div className="grid grid-cols-6 gap-2">
            {GRADIENTS.map((g) => (
              <Swatch key={g} color={g} size={40} onClick={() => apply(g)} />
            ))}
          </div>
          <button type="button" onClick={() => apply('transparent')} className="text-xs font-medium text-[var(--s-muted)] hover:text-[var(--s-text)] hover:underline">
            No fill
          </button>
        </Section>
      )}
    </PanelBody>
  );
}
