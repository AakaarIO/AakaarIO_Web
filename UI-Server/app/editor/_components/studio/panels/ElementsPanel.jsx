<<<<<<< HEAD
'use client';

import React, { useState } from 'react';
import { SHAPES, FRAMES, UI_ITEMS, WHITEBOARD, DRAG_MIME } from '../../../_lib/insert';
import { Diamond } from 'lucide-react';
import { MiniCanvas } from '../../canvas/MiniCanvas';
import { useEditorActions } from '../actions';
import { Section } from '../ui';
import { MORE_SHAPES, LINES, GRADIENTS, UI_CONTROLS } from '../../../_lib/elements';
import { PanelBody, SearchBox, TileSection, matches } from './common';
import { LibraryBrowser } from './LibraryBrowser';
import { WebImport } from './WebImport';
import { IconLibrary } from './IconLibrary';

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

const ALL_SHAPES = [...SHAPES, ...MORE_SHAPES];

export function ElementsPanel() {
  const a = useEditorActions();
  const [q, setQ] = useState('');
  const comps = a.components.filter((c) => matches(q, c.name, c.variant, 'component'));
  const board = WHITEBOARD.filter((i) => matches(q, i.name, 'sticky note whiteboard section'));
  const shapes = ALL_SHAPES.filter((i) => matches(q, i.name, 'shape'));
  const lines = LINES.filter((i) => matches(q, i.name, 'line arrow divider'));
  const gradients = GRADIENTS.filter((i) => matches(q, i.name, 'gradient background'));
  const controls = UI_CONTROLS.filter((i) => matches(q, i.name, 'ui control component'));
  const ui = UI_ITEMS.filter((i) => matches(q, i.name, 'button form input'));
  const frames = FRAMES.filter((i) => matches(q, i.name, i.note, 'frame'));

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
      {/* Icons: styled, searchable (the search box above searches them too). */}
      <Section title="Icons">
        <IconLibrary q={q} />
      </Section>
      <TileSection title="Shapes" items={shapes} columns={3} rowHeight={84} initial={6} />
      <TileSection title="Lines & arrows" items={lines} columns={2} rowHeight={64} labelled initial={4} />
      <TileSection title="UI controls" items={controls} columns={2} rowHeight={72} labelled initial={4} />
      <TileSection title="Buttons & forms" items={ui} columns={2} rowHeight={72} labelled initial={2} />
      <TileSection title="Gradients" items={gradients} columns={3} rowHeight={72} initial={3} />
      <TileSection title="Whiteboard" items={board} columns={3} rowHeight={80} initial={3} />
      <TileSection title="Frames" items={frames} columns={2} rowHeight={84} labelled initial={2} />

      {/* Sections & components library (moved here from Templates). */}
      <LibraryBrowser q={q} />

      {/* Photos, brand logos and image links from the web. */}
      <Section title="Photos & logos">
        <WebImport />
      </Section>
    </PanelBody>
  );
}
=======
'use client';

import React, { useState } from 'react';
import { SHAPES, FRAMES, UI_ITEMS, WHITEBOARD, DRAG_MIME } from '../../../_lib/insert';
import { Diamond } from 'lucide-react';
import { MiniCanvas } from '../../canvas/MiniCanvas';
import { useEditorActions } from '../actions';
import { Section } from '../ui';
import { MORE_SHAPES, LINES, GRADIENTS, UI_CONTROLS } from '../../../_lib/elements';
import { PanelBody, SearchBox, TileSection, matches } from './common';
import { LibraryBrowser } from './LibraryBrowser';
import { WebImport } from './WebImport';
import { IconLibrary } from './IconLibrary';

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

const ALL_SHAPES = [...SHAPES, ...MORE_SHAPES];

export function ElementsPanel() {
  const a = useEditorActions();
  const [q, setQ] = useState('');
  const comps = a.components.filter((c) => matches(q, c.name, c.variant, 'component'));
  const board = WHITEBOARD.filter((i) => matches(q, i.name, 'sticky note whiteboard section'));
  const shapes = ALL_SHAPES.filter((i) => matches(q, i.name, 'shape'));
  const lines = LINES.filter((i) => matches(q, i.name, 'line arrow divider'));
  const gradients = GRADIENTS.filter((i) => matches(q, i.name, 'gradient background'));
  const controls = UI_CONTROLS.filter((i) => matches(q, i.name, 'ui control component'));
  const ui = UI_ITEMS.filter((i) => matches(q, i.name, 'button form input'));
  const frames = FRAMES.filter((i) => matches(q, i.name, i.note, 'frame'));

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
      {/* Icons: styled, searchable (the search box above searches them too). */}
      <Section title="Icons">
        <IconLibrary q={q} />
      </Section>
      <TileSection title="Shapes" items={shapes} columns={3} rowHeight={84} initial={6} />
      <TileSection title="Lines & arrows" items={lines} columns={2} rowHeight={64} labelled initial={4} />
      <TileSection title="UI controls" items={controls} columns={2} rowHeight={72} labelled initial={4} />
      <TileSection title="Buttons & forms" items={ui} columns={2} rowHeight={72} labelled initial={2} />
      <TileSection title="Gradients" items={gradients} columns={3} rowHeight={72} initial={3} />
      <TileSection title="Whiteboard" items={board} columns={3} rowHeight={80} initial={3} />
      <TileSection title="Frames" items={frames} columns={2} rowHeight={84} labelled initial={2} />

      {/* Sections & components library (moved here from Templates). */}
      <LibraryBrowser q={q} />

      {/* Photos, brand logos and image links from the web. */}
      <Section title="Photos & logos">
        <WebImport />
      </Section>
    </PanelBody>
  );
}
>>>>>>> 12ea3adb8054048648daff8328cd752e0f0a9e55
