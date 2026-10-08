'use client';

// Brand kit: logo text, colours and fonts, saved with the project. Colours
// apply to the selection with one click; fonts drive the Text panel's
// heading styles. Starts from the Blueprint plan's palette when there is one.

import React, { useEffect, useRef } from 'react';
import { Plus, X, Moon, Sun } from 'lucide-react';
import { varRef } from '../../../_lib/variables';
import { FONTS, loadFont, fontStack } from '../../../_lib/fonts';
import { useEditorActions } from '../actions';
import { Section, Swatch, TextInput, LinkButton } from '../ui';
import { PanelBody, ItemTile } from './common';

export function BrandPanel() {
  const a = useEditorActions();
  const brand = a.brand;
  const colorInput = useRef(null);
  useEffect(() => {
    loadFont(brand.fonts.heading);
    loadFont(brand.fonts.body);
  }, [brand.fonts.heading, brand.fonts.body]);

  const set = (patch) => a.setBrand({ ...brand, ...patch });
  const hasSelection = a.selection.length > 0;

  return (
    <PanelBody>
      <p className="text-xs leading-relaxed text-[var(--s-muted)]">
        Your brand kit is saved with this project. {hasSelection ? 'Click a colour or font to apply it to the selection.' : 'Select something on the canvas to apply a colour or font.'}
      </p>

      <Section
        title="Colour variables"
        action={
          <LinkButton onClick={() => a.addVariable(brand.colors[0] || '#ff6b00')}>
            <span className="inline-flex items-center gap-1">
              <Plus size={13} /> New
            </span>
          </LinkButton>
        }
      >
        <div className="flex p-0.5 rounded-lg bg-[var(--s-raised)]">
          {['Light', 'Dark'].map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => a.setVariableMode(m)}
              className={`flex-1 flex items-center justify-center gap-1.5 h-8 rounded-md text-xs font-semibold ${a.variableMode === m ? 'bg-[var(--s-panel)] shadow-sm text-[var(--s-text)]' : 'text-[var(--s-muted)]'}`}
            >
              {m === 'Light' ? <Sun size={13} /> : <Moon size={13} />} {m}
            </button>
          ))}
        </div>
        {Object.entries(a.variables).length === 0 && (
          <p className="text-xs text-[var(--s-muted)]">Variables are colours with a value per mode. Use them for fills and text, then switch Light / Dark to restyle the whole design at once.</p>
        )}
        <ul className="space-y-1.5">
          {Object.entries(a.variables).map(([id, v]) => (
            <li key={id} className="flex items-center gap-2 group">
              <label className="relative w-8 h-8 rounded-md border border-[var(--s-border)] overflow-hidden shrink-0 cursor-pointer" style={{ background: varRef(id) }} title={`Value in ${a.variableMode}`}>
                <input
                  type="color"
                  value={/^#[0-9a-f]{6}$/i.test(v.values?.[a.variableMode] || '') ? v.values[a.variableMode] : '#000000'}
                  onChange={(e) => a.setVariable(id, { values: { ...v.values, [a.variableMode]: e.target.value } })}
                  className="absolute inset-0 opacity-0 cursor-pointer"
                />
              </label>
              <input
                defaultValue={v.name}
                onBlur={(e) => e.target.value.trim() && e.target.value !== v.name && a.setVariable(id, { name: e.target.value.trim() })}
                onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                className="flex-1 min-w-0 h-8 px-2 text-[13px] rounded-md bg-transparent hover:bg-[var(--s-raised)] focus:bg-[var(--s-raised)] outline-none"
              />
              <button
                type="button"
                disabled={!hasSelection}
                onClick={() => a.applyColor(varRef(id))}
                className="h-7 px-2 text-xs font-medium rounded-md border border-[var(--s-border)] hover:bg-[var(--s-hover)] disabled:opacity-40"
              >
                Apply
              </button>
              <button type="button" title="Delete variable" onClick={() => a.setVariable(id, null)} className="p-1 rounded-md opacity-0 group-hover:opacity-100 hover:bg-[var(--s-hover)] text-[var(--s-muted)]">
                <X size={13} />
              </button>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Logo">
        <TextInput value={brand.logoText} onChange={(e) => set({ logoText: e.target.value })} placeholder="Brand name" />
        <ItemTile
          item={{ key: 'brand-logo', name: 'Logo', type: 'logo', width: 220, height: 56, content: brand.logoText || 'Brand', style: '', css: { color: brand.colors[1] || '#111113', fontFamily: fontStack(brand.fonts.heading) } }}
          label="Add your logo"
          height={72}
        />
      </Section>

      <Section
        title="Brand colours"
        action={
          <LinkButton onClick={() => colorInput.current?.click()}>
            <span className="inline-flex items-center gap-1">
              <Plus size={13} /> Add
            </span>
          </LinkButton>
        }
      >
        <div className="flex flex-wrap gap-2">
          {brand.colors.map((c, i) => (
            <span key={`${c}-${i}`} className="relative group">
              <Swatch color={c} size={40} onClick={() => hasSelection && a.applyColor(c)} title={hasSelection ? `Apply ${c}` : c} />
              <button
                type="button"
                title="Remove colour"
                onClick={() => set({ colors: brand.colors.filter((_, j) => j !== i) })}
                className="absolute -top-1.5 -right-1.5 hidden group-hover:flex items-center justify-center w-4 h-4 rounded-full bg-[var(--s-text)] text-[var(--s-panel)]"
              >
                <X size={10} />
              </button>
            </span>
          ))}
          <input ref={colorInput} type="color" className="sr-only" onChange={(e) => set({ colors: [...brand.colors, e.target.value] })} />
        </div>
      </Section>

      <Section title="Brand fonts">
        {[
          ['heading', 'Heading'],
          ['body', 'Body'],
        ].map(([key, label]) => (
          <div key={key} className="flex items-center gap-2">
            <span className="w-16 text-xs text-[var(--s-muted)]">{label}</span>
            <select
              value={brand.fonts[key]}
              onChange={(e) => set({ fonts: { ...brand.fonts, [key]: e.target.value } })}
              className="flex-1 h-9 px-2 text-[13px] rounded-md border border-[var(--s-border)] bg-[var(--s-raised)] text-[var(--s-text)]"
              style={{ fontFamily: fontStack(brand.fonts[key]) }}
            >
              {FONTS.map((f) => (
                <option key={f.family} value={f.family}>
                  {f.family}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!hasSelection}
              onClick={() => a.applyCss({ fontFamily: fontStack(brand.fonts[key]) })}
              className="h-9 px-2.5 text-xs font-medium rounded-md border border-[var(--s-border)] hover:bg-[var(--s-hover)] disabled:opacity-40"
            >
              Apply
            </button>
          </div>
        ))}
      </Section>
    </PanelBody>
  );
}
