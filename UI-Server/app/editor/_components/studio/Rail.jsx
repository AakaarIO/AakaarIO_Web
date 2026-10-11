<<<<<<< HEAD
'use client';

// Canva's left rail: icon over label. Clicking the open tab again collapses
// the panel, like Canva. Tools / Pages / Layers bring Figma's tools in.
// Rendered as a floating vertical pill over the canvas; below md it drops the
// labels (tooltips keep the names) so it stays compact.
//
// One calm, monochrome look: icons in a soft neutral tone; hover brightens
// and lifts them; the open panel's tab lights up in the brand colour — a
// glowing tile, a bold label and a small accent bar on the rail's edge.

import React from 'react';
import { LayoutTemplate, Shapes, Type, Palette, CloudUpload, PenTool, PanelsTopLeft, Layers } from 'lucide-react';
import { useEditorStore } from '../../_store/editorStore';
import { cx } from './ui';
import styles from './studio.module.css';

export const RAIL_TABS = [
  { id: 'design', label: 'Templates', Icon: LayoutTemplate },
  { id: 'elements', label: 'Elements', Icon: Shapes },
  { id: 'text', label: 'Text', Icon: Type },
  { id: 'brand', label: 'Brand', Icon: Palette },
  { id: 'uploads', label: 'Uploads', Icon: CloudUpload },
  { id: 'tools', label: 'Tools', Icon: PenTool },
  { id: 'pages', label: 'Pages', Icon: PanelsTopLeft },
  { id: 'layers', label: 'Layers', Icon: Layers },
  // Arix (the AI chat, formerly "Magic AI") isn't a rail tab any more: he
  // lives on the canvas as the walking fox mascot — click him to chat.
];

export function Rail() {
  const railTab = useEditorStore((s) => s.ui.railTab);
  const flyoutOpen = useEditorStore((s) => s.ui.flyoutOpen);
  const flyoutView = useEditorStore((s) => s.ui.flyoutView);
  const setUI = useEditorStore((s) => s.setUI);

  return (
    <nav
      aria-label="Editor panels"
      data-chrome-edge="left"
      className={cx('absolute z-[48] flex flex-col items-center py-2 gap-0.5 rounded-[28px] overflow-y-auto', styles.pill, styles.hscroll)}
      style={{
        top: 'var(--chrome-top)',
        left: 'var(--chrome-gap)',
        width: 'var(--chrome-rail-w)',
        maxHeight: 'calc(100% - var(--chrome-top) - var(--chrome-gap))',
      }}
    >
      {RAIL_TABS.map(({ id, label, Icon }) => {
        const active = flyoutOpen && !flyoutView && railTab === id;
        return (
          <button
            key={id}
            type="button"
            aria-pressed={active}
            title={label}
            onClick={() => setUI(active ? { flyoutOpen: false } : { railTab: id, flyoutOpen: true, flyoutView: null })}
            className={cx('group relative flex flex-col items-center w-full gap-1 py-1.5 shrink-0', styles.railItem, active && styles.railItemActive)}
          >
            <span className={cx('flex items-center justify-center w-10 h-9 rounded-xl', styles.railIcon, active && styles.railIconActive)}>
              <Icon size={20} strokeWidth={active ? 2 : 1.7} />
            </span>
            <span className={cx(styles.railLabel, 'leading-none whitespace-nowrap')}>{label}</span>
          </button>
        );
      })}
    </nav>
  );
}
=======
'use client';

// Canva's left rail: icon over label. Clicking the open tab again collapses
// the panel, like Canva. Tools / Pages / Layers bring Figma's tools in.
// Rendered as a floating vertical pill over the canvas; below md it drops the
// labels (tooltips keep the names) so it stays compact.
//
// One calm, monochrome look: icons in a soft neutral tone; hover brightens
// and lifts them; the open panel's tab lights up in the brand colour — a
// glowing tile, a bold label and a small accent bar on the rail's edge.

import React from 'react';
import { LayoutTemplate, Shapes, Type, Palette, CloudUpload, PenTool, PanelsTopLeft, Layers } from 'lucide-react';
import { useEditorStore } from '../../_store/editorStore';
import { cx } from './ui';
import styles from './studio.module.css';

export const RAIL_TABS = [
  { id: 'design', label: 'Templates', Icon: LayoutTemplate },
  { id: 'elements', label: 'Elements', Icon: Shapes },
  { id: 'text', label: 'Text', Icon: Type },
  { id: 'brand', label: 'Brand', Icon: Palette },
  { id: 'uploads', label: 'Uploads', Icon: CloudUpload },
  { id: 'tools', label: 'Tools', Icon: PenTool },
  { id: 'pages', label: 'Pages', Icon: PanelsTopLeft },
  { id: 'layers', label: 'Layers', Icon: Layers },
  // Arix (the AI chat, formerly "Magic AI") isn't a rail tab any more: he
  // lives on the canvas as the walking fox mascot — click him to chat.
];

export function Rail() {
  const railTab = useEditorStore((s) => s.ui.railTab);
  const flyoutOpen = useEditorStore((s) => s.ui.flyoutOpen);
  const flyoutView = useEditorStore((s) => s.ui.flyoutView);
  const setUI = useEditorStore((s) => s.setUI);

  return (
    <nav
      aria-label="Editor panels"
      data-chrome-edge="left"
      className={cx('absolute z-[48] flex flex-col items-center py-2 gap-0.5 rounded-[28px] overflow-y-auto', styles.pill, styles.hscroll)}
      style={{
        top: 'var(--chrome-top)',
        left: 'var(--chrome-gap)',
        width: 'var(--chrome-rail-w)',
        maxHeight: 'calc(100% - var(--chrome-top) - var(--chrome-gap))',
      }}
    >
      {RAIL_TABS.map(({ id, label, Icon }) => {
        const active = flyoutOpen && !flyoutView && railTab === id;
        return (
          <button
            key={id}
            type="button"
            aria-pressed={active}
            title={label}
            onClick={() => setUI(active ? { flyoutOpen: false } : { railTab: id, flyoutOpen: true, flyoutView: null })}
            className={cx('group relative flex flex-col items-center w-full gap-1 py-1.5 shrink-0', styles.railItem, active && styles.railItemActive)}
          >
            <span className={cx('flex items-center justify-center w-10 h-9 rounded-xl', styles.railIcon, active && styles.railIconActive)}>
              <Icon size={20} strokeWidth={active ? 2 : 1.7} />
            </span>
            <span className={cx(styles.railLabel, 'leading-none whitespace-nowrap')}>{label}</span>
          </button>
        );
      })}
    </nav>
  );
}
>>>>>>> 12ea3adb8054048648daff8328cd752e0f0a9e55
