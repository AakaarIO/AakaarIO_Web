'use client';

// The panel next to the rail. Shows the rail tab's panel, or a contextual
// panel opened from the context toolbar (Colour, Font, Effects, Animate,
// Position) — Canva shows those in this same spot. The tab on its right edge
// collapses it. Floats as a card beside the floating rail; the canvas runs
// underneath it rather than being pushed aside.

import React from 'react';
import { ChevronLeft, X } from 'lucide-react';
import { useEditorStore } from '../../_store/editorStore';
import styles from './studio.module.css';
import { cx } from './ui';
import { TemplatesPanel } from './panels/TemplatesPanel';
import { ElementsPanel } from './panels/ElementsPanel';
import { TextPanel } from './panels/TextPanel';
import { BrandPanel } from './panels/BrandPanel';
import { UploadsPanel } from './panels/UploadsPanel';
import { ToolsPanel } from './panels/ToolsPanel';
import { PagesPanel } from './panels/PagesPanel';
import { LayersPanel } from './panels/LayersPanel';
import { AIPanel } from './panels/AIPanel';
import { ColorPanel } from './panels/ColorPanel';
import { FontPanel } from './panels/FontPanel';
import { EffectsPanel } from './panels/EffectsPanel';
import { AnimatePanel } from './panels/AnimatePanel';
import { PositionPanel } from './panels/PositionPanel';

const TAB_PANELS = {
  design: TemplatesPanel,
  elements: ElementsPanel,
  text: TextPanel,
  brand: BrandPanel,
  uploads: UploadsPanel,
  tools: ToolsPanel,
  pages: PagesPanel,
  layers: LayersPanel,
  ai: AIPanel,
};

const VIEWS = {
  color: { title: 'Colour', Panel: () => <ColorPanel target="fill" /> },
  textColor: { title: 'Text colour', Panel: () => <ColorPanel target="text" /> },
  font: { title: 'Font', Panel: FontPanel },
  effects: { title: 'Effects', Panel: EffectsPanel },
  animate: { title: 'Animate', Panel: AnimatePanel },
  position: { title: 'Position', Panel: PositionPanel },
};

export function Flyout() {
  const { railTab, flyoutOpen, flyoutView } = useEditorStore((s) => s.ui);
  const setUI = useEditorStore((s) => s.setUI);
  if (!flyoutOpen) return null;

  const view = flyoutView && VIEWS[flyoutView];
  const Panel = view ? view.Panel : TAB_PANELS[railTab] || TemplatesPanel;

  return (
    <aside
      data-chrome-edge="left"
      className={cx('absolute z-[49] flex flex-col rounded-2xl', styles.pill)}
      style={{
        top: 'var(--chrome-top)',
        bottom: 'var(--chrome-gap)',
        left: 'var(--chrome-flyout-left)',
        width: 'min(var(--chrome-flyout-w), calc(100% - var(--chrome-flyout-left) - var(--chrome-gap)))',
        background: 'var(--s-panel)',
      }}
    >
      {view && (
        <div className="flex items-center justify-between h-12 px-4 border-b border-[var(--s-border)] shrink-0">
          <h2 className="text-[15px] font-semibold">{view.title}</h2>
          <button type="button" title="Close" onClick={() => setUI({ flyoutView: null })} className="p-1.5 rounded-md hover:bg-[var(--s-hover)] text-[var(--s-muted)]">
            <X size={18} />
          </button>
        </div>
      )}
      <div className={`flex-1 min-h-0 overflow-y-auto rounded-2xl ${styles.scroll}`}>
        <Panel />
      </div>
      <button
        type="button"
        title="Hide panel"
        onClick={() => setUI({ flyoutOpen: false })}
        className="absolute top-1/2 -right-3 -mt-4 flex items-center justify-center w-6 h-8 rounded-full border border-[var(--s-border)] bg-[var(--s-panel)] shadow-[var(--s-shadow)] text-[var(--s-muted)] hover:text-[var(--s-text)]"
      >
        <ChevronLeft size={14} />
      </button>
    </aside>
  );
}
