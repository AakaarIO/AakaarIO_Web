'use client';

// Position (Canva): arrange in the stack, align to the frame (or to each
// other for a multi-selection), and exact size/position. X/Y are relative to
// the element's frame, like Figma.

import React from 'react';
import {
  ArrowUp,
  ArrowDown,
  ArrowUpToLine,
  ArrowDownToLine,
  AlignStartVertical,
  AlignCenterVertical,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignCenterHorizontal,
  AlignEndHorizontal,
} from 'lucide-react';
import { useEditorActions } from '../actions';
import { Section, NumberField } from '../ui';
import { PanelBody } from './common';

const btn = 'flex items-center gap-2 h-9 px-3 rounded-md border border-[var(--s-border)] text-[13px] hover:bg-[var(--s-hover)] disabled:opacity-40';

export function PositionPanel() {
  const a = useEditorActions();
  const sel = a.selection;
  const single = sel.length === 1 ? sel[0] : null;
  const parent = single?.parentId ? a.elements.find((e) => e.id === single.parentId) : null;
  const ox = parent ? parent.x : 0;
  const oy = parent ? parent.y : 0;

  return (
    <PanelBody>
      <Section title="Arrange">
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className={btn} onClick={() => a.reorder('forward')} disabled={!sel.length}>
            <ArrowUp size={16} /> Forward
          </button>
          <button type="button" className={btn} onClick={() => a.reorder('backward')} disabled={!sel.length}>
            <ArrowDown size={16} /> Backward
          </button>
          <button type="button" className={btn} onClick={() => a.reorder('front')} disabled={!sel.length}>
            <ArrowUpToLine size={16} /> To front
          </button>
          <button type="button" className={btn} onClick={() => a.reorder('back')} disabled={!sel.length}>
            <ArrowDownToLine size={16} /> To back
          </button>
        </div>
      </Section>

      <Section title={sel.length > 1 ? 'Align elements' : parent ? 'Align to frame' : 'Align'}>
        <div className="grid grid-cols-3 gap-2">
          {[
            ['top', 'Top', AlignStartHorizontal],
            ['left', 'Left', AlignStartVertical],
            ['center-v', 'Middle', AlignCenterHorizontal],
            ['center-h', 'Centre', AlignCenterVertical],
            ['bottom', 'Bottom', AlignEndHorizontal],
            ['right', 'Right', AlignEndVertical],
          ].map(([dir, label, Icon]) => (
            <button key={dir} type="button" className={btn} onClick={() => a.alignTo(dir)} disabled={!sel.length || (sel.length === 1 && !parent)}>
              <Icon size={16} /> {label}
            </button>
          ))}
        </div>
        {sel.length > 2 && (
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className={btn} onClick={() => a.alignElements('distribute-h')}>
              Space evenly ↔
            </button>
            <button type="button" className={btn} onClick={() => a.alignElements('distribute-v')}>
              Space evenly ↕
            </button>
          </div>
        )}
      </Section>

      {single && (
        <Section title="Advanced">
          <div className="grid grid-cols-2 gap-2">
            <NumberField label="W" value={single.width} min={1} onChange={(v) => a.updateElement(single.id, { width: Math.max(1, v) }, false)} />
            <NumberField label="H" value={single.height} min={1} onChange={(v) => a.updateElement(single.id, { height: Math.max(1, v) }, false)} />
            <NumberField label="X" value={single.x - ox} onChange={(v) => a.updateElement(single.id, { x: v + ox })} />
            <NumberField label="Y" value={single.y - oy} onChange={(v) => a.updateElement(single.id, { y: v + oy })} />
          </div>
          <p className="text-xs text-[var(--s-muted)]">{parent ? 'Position is measured from the top-left of the frame.' : 'Position is on the canvas.'}</p>
        </Section>
      )}
    </PanelBody>
  );
}
