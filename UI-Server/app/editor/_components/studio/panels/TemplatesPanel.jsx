'use client';

import React, { useMemo, useState } from 'react';
import { elementsFromPlan } from '@/lib/canvasFromPlan';
import { LIBRARY_COMPONENTS } from '../../../_lib/library';
import { FRAMES } from '../../../_lib/insert';
import { useEditorActions } from '../actions';
import { PanelBody, SearchBox, TileSection, matches, Empty } from './common';

// One insertable item per screen of the Blueprint plan.
function planScreenItems(plan) {
  if (!plan?.pages) return [];
  const { elements } = elementsFromPlan(plan);
  return elements
    .filter((el) => el.type === 'container' && el.screen && !el.parentId)
    .map((frame) => {
      const { id, x, y, parentId, ...root } = frame;
      return {
        key: `plan-${frame.id}`,
        name: frame.screen,
        ...root,
        elements: elements
          .filter((el) => el.parentId === frame.id)
          .map(({ id: _id, parentId: _p, ...k }) => ({ ...k, x: k.x - frame.x, y: k.y - frame.y })),
      };
    });
}

export function TemplatesPanel() {
  const a = useEditorActions();
  const [q, setQ] = useState('');
  const screens = useMemo(() => planScreenItems(a.project?.plan), [a.project?.plan]);
  const sections = useMemo(() => LIBRARY_COMPONENTS.map((c) => ({ ...c, key: `lib-${c.name}` })), []);

  const s = screens.filter((i) => matches(q, i.name));
  const l = sections.filter((i) => matches(q, i.name, i.type));
  const f = FRAMES.filter((i) => matches(q, i.name, i.note));

  return (
    <PanelBody>
      <SearchBox value={q} onChange={setQ} placeholder="Search templates" />
      {s.length > 0 && <TileSection title={`From your plan · ${a.project?.plan?.name || ''}`} items={s} columns={2} rowHeight={120} labelled initial={4} background="#0b0b0d" />}
      <TileSection title="Sections" items={l} columns={2} rowHeight={110} labelled initial={4} background="#0b0b0d" />
      <TileSection title="Blank frames" items={f} columns={2} rowHeight={90} labelled initial={4} />
      {!s.length && !l.length && !f.length && <Empty>No templates match “{q}”.</Empty>}
    </PanelBody>
  );
}
