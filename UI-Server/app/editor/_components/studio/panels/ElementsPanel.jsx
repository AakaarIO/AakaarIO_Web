'use client';

import React, { useState } from 'react';
import { SHAPES, FRAMES, UI_ITEMS, WHITEBOARD, DRAG_MIME } from '../../../_lib/insert';
import { Diamond } from 'lucide-react';
import { MiniCanvas } from '../../canvas/MiniCanvas';
import { useEditorActions } from '../actions';
import { Section } from '../ui';
import { LIBRARY_COMPONENTS } from '../../../_lib/library';
import { PanelBody, SearchBox, TileSection, matches, Empty } from './common';

// A main component: click inserts an instance, drag drops one.
function ComponentTile({ c }) {
  const a = useEditorActions();
  return (
    <button
      type="button"
      draggable
      onDragStart={(e) => e.dataTransfer.setData(DRAG_MIME, JSON.stringify({ componentId: c.id }))}
      onClick={() => a.insertInstance(c.id)}
      title={`Insert ${c.name}${c.variant ? ` · ${c.variant}` : ''}`}
      className="group flex flex-col gap-1.5 text-left min-w-0"
    >
      <span className="flex items-center justify-center w-full h-20 overflow-hidden rounded-lg border border-[var(--s-border)] bg-[var(--s-raised)] group-hover:border-[var(--s-accent)]">
        <MiniCanvas elements={c.elements} width={150} height={78} padding={8} />
      </span>
      <span className="flex items-center gap-1 text-xs text-[var(--s-muted)] truncate group-hover:text-[var(--s-text)]">
        <Diamond size={11} className="text-purple-500 shrink-0" /> {c.name}
        {c.variant ? ` · ${c.variant}` : ''}
      </span>
    </button>
  );
}

const SECTIONS = LIBRARY_COMPONENTS.map((c) => ({ ...c, key: `lib-${c.name}` }));

export function ElementsPanel() {
  const a = useEditorActions();
  const [q, setQ] = useState('');
  const comps = a.components.filter((c) => matches(q, c.name, c.variant, 'component'));
  const board = WHITEBOARD.filter((i) => matches(q, i.name, 'sticky note whiteboard section'));
  const shapes = SHAPES.filter((i) => matches(q, i.name, 'shape'));
  const ui = UI_ITEMS.filter((i) => matches(q, i.name, 'button form input'));
  const frames = FRAMES.filter((i) => matches(q, i.name, i.note, 'frame'));
  const sections = SECTIONS.filter((i) => matches(q, i.name, 'section'));

  return (
    <PanelBody>
      <SearchBox value={q} onChange={setQ} placeholder="Search elements" />
      {comps.length > 0 && (
        <Section title="Your components">
          <div className="grid grid-cols-2 gap-2">
            {comps.map((c) => (
              <ComponentTile key={c.id} c={c} />
            ))}
          </div>
        </Section>
      )}
      <TileSection title="Shapes" items={shapes} columns={3} rowHeight={84} />
      <TileSection title="Buttons & forms" items={ui} columns={2} rowHeight={72} labelled initial={2} />
      <TileSection title="Frames" items={frames} columns={2} rowHeight={84} labelled initial={2} />
      <TileSection title="Whiteboard" items={board} columns={3} rowHeight={80} initial={3} />
      <TileSection title="Sections" items={sections} columns={2} rowHeight={96} labelled initial={2} background="#0b0b0d" />
      {!shapes.length && !ui.length && !frames.length && !sections.length && <Empty>No elements match “{q}”.</Empty>}
    </PanelBody>
  );
}
