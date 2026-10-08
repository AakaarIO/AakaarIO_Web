'use client';

// Figma's tools in a Canva-simple panel: pick a tool, then drag on the
// canvas (or click for a default size). The tool returns to Move after one
// use, like Figma.

import React from 'react';
import { MousePointer2, Hand, Frame, Square, Circle, Type, Spline } from 'lucide-react';
import { useEditorActions } from '../actions';
import { Section, Toggle, Kbd, cx } from '../ui';
import { PanelBody } from './common';

export const TOOLS = [
  { id: 'move', name: 'Move', key: 'V', Icon: MousePointer2, hint: 'Select, move and resize' },
  { id: 'hand', name: 'Hand', key: 'H', Icon: Hand, hint: 'Pan around the canvas' },
  { id: 'frame', name: 'Frame', key: 'F', Icon: Frame, hint: 'Draw a frame (a screen or section)' },
  { id: 'rect', name: 'Rectangle', key: 'R', Icon: Square, hint: 'Draw a rectangle' },
  { id: 'ellipse', name: 'Ellipse', key: 'O', Icon: Circle, hint: 'Draw a circle or ellipse' },
  { id: 'text', name: 'Text', key: 'T', Icon: Type, hint: 'Click to add text' },
  { id: 'connector', name: 'Connector', key: 'X', Icon: Spline, hint: 'Drag from one shape to another to connect them' },
];

export function ToolsPanel() {
  const a = useEditorActions();
  return (
    <PanelBody>
      <Section title="Tools">
        <div className="grid grid-cols-2 gap-2">
          {TOOLS.map(({ id, name, key, Icon, hint }) => (
            <button
              key={id}
              type="button"
              title={hint}
              onClick={() => a.setActiveTool(id)}
              className={cx(
                'flex items-center gap-3 h-14 px-3 rounded-lg border text-left transition-colors',
                a.activeTool === id ? 'border-[var(--s-accent)] bg-[var(--s-active)]' : 'border-[var(--s-border)] hover:bg-[var(--s-hover)]',
              )}
            >
              <Icon size={20} className={a.activeTool === id ? 'text-[var(--s-accent)]' : ''} />
              <span className="flex-1 text-[13px] font-medium">{name}</span>
              <Kbd>{key}</Kbd>
            </button>
          ))}
        </div>
      </Section>

      <Section title="Canvas">
        <Toggle on={a.dragSelectEnabled} onChange={a.setDragSelectEnabled} label="Drag on empty canvas to select" />
        <p className="text-xs leading-relaxed text-[var(--s-muted)]">
          When off, dragging empty canvas pans instead. You can always pan with Space + drag or the scroll wheel, and zoom with Ctrl + scroll.
        </p>
        <p className="text-xs leading-relaxed text-[var(--s-muted)]">
          Moving things snaps to the edges and centres of nearby elements. Hold <Kbd>Ctrl</Kbd> while dragging to move freely.
        </p>
      </Section>
    </PanelBody>
  );
}
