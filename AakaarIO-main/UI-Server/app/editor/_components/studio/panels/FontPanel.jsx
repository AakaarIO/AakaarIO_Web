'use client';

import React, { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { FONTS, loadFont, primaryFamily, fontStack } from '../../../_lib/fonts';
import { useEditorActions } from '../actions';
import { cx } from '../ui';
import { PanelBody, SearchBox, matches } from './common';

export function FontPanel() {
  const a = useEditorActions();
  const [q, setQ] = useState('');
  useEffect(() => FONTS.forEach((f) => loadFont(f.family)), []);
  const current = primaryFamily(a.selection[0]?.css?.fontFamily);
  const groups = [...new Set(FONTS.map((f) => f.category))];

  return (
    <PanelBody>
      <SearchBox value={q} onChange={setQ} placeholder="Try “serif” or “Poppins”" />
      {a.brand?.fonts && (
        <div className="space-y-1">
          <h3 className="text-[13px] font-semibold">Brand fonts</h3>
          {[...new Set([a.brand.fonts.heading, a.brand.fonts.body])].map((f) => (
            <FontRow key={f} family={f} current={current} onPick={() => a.applyCss({ fontFamily: fontStack(f) })} />
          ))}
        </div>
      )}
      {groups.map((g) => {
        const list = FONTS.filter((f) => f.category === g && matches(q, f.family, f.category));
        if (!list.length) return null;
        return (
          <div key={g} className="space-y-1">
            <h3 className="text-[13px] font-semibold">{g}</h3>
            {list.map((f) => (
              <FontRow key={f.family} family={f.family} current={current} onPick={() => a.applyCss({ fontFamily: fontStack(f.family) })} />
            ))}
          </div>
        );
      })}
    </PanelBody>
  );
}

function FontRow({ family, current, onPick }) {
  return (
    <button
      type="button"
      onClick={onPick}
      className={cx('flex items-center justify-between w-full h-10 px-3 rounded-md text-left text-[16px]', family === current ? 'bg-[var(--s-active)]' : 'hover:bg-[var(--s-hover)]')}
      style={{ fontFamily: fontStack(family) }}
    >
      {family}
      {family === current && <Check size={16} className="text-[var(--s-accent)]" />}
    </button>
  );
}
