'use client';

// Canva's left rail: icon over label. Clicking the open tab again collapses
// the panel, like Canva. Tools / Pages / Layers bring Figma's tools in.

import React from 'react';
import { LayoutTemplate, Shapes, Type, Palette, CloudUpload, PenTool, PanelsTopLeft, Layers, Sparkles } from 'lucide-react';
import { useEditorStore } from '../../_store/editorStore';
import { cx } from './ui';

export const RAIL_TABS = [
  { id: 'design', label: 'Templates', Icon: LayoutTemplate },
  { id: 'elements', label: 'Elements', Icon: Shapes },
  { id: 'text', label: 'Text', Icon: Type },
  { id: 'brand', label: 'Brand', Icon: Palette },
  { id: 'uploads', label: 'Uploads', Icon: CloudUpload },
  { id: 'tools', label: 'Tools', Icon: PenTool },
  { id: 'pages', label: 'Pages', Icon: PanelsTopLeft },
  { id: 'layers', label: 'Layers', Icon: Layers },
  { id: 'ai', label: 'Magic AI', Icon: Sparkles },
];

export function Rail() {
  const railTab = useEditorStore((s) => s.ui.railTab);
  const flyoutOpen = useEditorStore((s) => s.ui.flyoutOpen);
  const flyoutView = useEditorStore((s) => s.ui.flyoutView);
  const setUI = useEditorStore((s) => s.setUI);

  return (
    <nav aria-label="Editor panels" className="flex flex-col items-center w-[72px] py-2 gap-0.5 shrink-0 overflow-y-auto border-r border-[var(--s-border)] bg-[var(--s-rail)]">
      {RAIL_TABS.map(({ id, label, Icon }) => {
        const active = flyoutOpen && !flyoutView && railTab === id;
        return (
          <button
            key={id}
            type="button"
            aria-pressed={active}
            onClick={() => setUI(active ? { flyoutOpen: false } : { railTab: id, flyoutOpen: true, flyoutView: null })}
            className="group flex flex-col items-center w-full gap-1 py-2 text-[11px] font-medium text-[var(--s-muted)] hover:text-[var(--s-text)]"
          >
            <span
              className={cx(
                'flex items-center justify-center w-10 h-8 rounded-lg transition-colors',
                active ? 'bg-[var(--s-active)] text-[var(--s-accent)]' : 'group-hover:bg-[var(--s-hover)] text-[var(--s-text)]',
              )}
            >
              <Icon size={22} strokeWidth={1.75} />
            </span>
            <span className={active ? 'text-[var(--s-text)]' : ''}>{label}</span>
          </button>
        );
      })}
    </nav>
  );
}
