'use client';

import React, { useEffect, useMemo } from 'react';
import { Type } from 'lucide-react';
import { TEXT_STYLES, FONT_COMBOS, comboItem, DRAG_MIME } from '../../../_lib/insert';
import { loadFont, fontStack } from '../../../_lib/fonts';
import { useEditorActions } from '../actions';
import { Section } from '../ui';
import { PanelBody } from './common';

function Draggable({ item, children, className, style }) {
  const a = useEditorActions();
  return (
    <button
      type="button"
      draggable
      onDragStart={(e) => e.dataTransfer.setData(DRAG_MIME, JSON.stringify(item))}
      onClick={() => a.insertAtCenter(item, { edit: item.type === 'text' })}
      className={className}
      style={style}
    >
      {children}
    </button>
  );
}

export function TextPanel() {
  const a = useEditorActions();
  const combos = useMemo(() => FONT_COMBOS.map((c) => ({ ...c, item: comboItem(c) })), []);
  useEffect(() => FONT_COMBOS.forEach((c) => (loadFont(c.heading), loadFont(c.body))), []);

  const [heading, subheading, body] = TEXT_STYLES;
  const brandFont = a.brand?.fonts?.heading;

  return (
    <PanelBody>
      <button
        type="button"
        onClick={() => a.insertAtCenter({ ...body, content: 'Type something' }, { edit: true })}
        className="flex items-center justify-center w-full h-10 gap-2 rounded-lg text-[14px] font-semibold bg-[var(--s-accent)] text-[var(--s-on-accent)] hover:brightness-105"
      >
        <Type size={17} /> Add a text box
      </button>

      <Section title="Default text styles">
        <div className="space-y-2">
          {[heading, subheading, body].map((t) => (
            <Draggable
              key={t.key}
              item={brandFont && t.key !== 'body' ? { ...t, css: { ...t.css, fontFamily: fontStack(brandFont) } } : t}
              className="block w-full px-4 py-3 text-left rounded-lg border border-[var(--s-border)] hover:border-[var(--s-accent)] bg-[var(--s-raised)]"
              style={{ fontSize: t.key === 'heading' ? 26 : t.key === 'subheading' ? 18 : 13, fontWeight: t.css.fontWeight }}
            >
              {t.name}
            </Draggable>
          ))}
        </div>
      </Section>

      <Section title="Font combinations">
        <div className="grid grid-cols-2 gap-2">
          {combos.map((c) => (
            <Draggable
              key={c.key}
              item={c.item}
              className="flex flex-col justify-center gap-1 px-3 text-left rounded-lg h-28 border border-[var(--s-border)] hover:border-[var(--s-accent)] bg-[var(--s-raised)] overflow-hidden"
            >
              <span className="text-[19px] leading-tight text-[var(--s-text)] truncate" style={{ fontFamily: fontStack(c.heading), fontWeight: 700 }}>
                {c.title}
              </span>
              <span className="text-[11px] text-[var(--s-muted)] line-clamp-2" style={{ fontFamily: fontStack(c.body) }}>
                {c.sub}
              </span>
            </Draggable>
          ))}
        </div>
      </Section>
    </PanelBody>
  );
}
