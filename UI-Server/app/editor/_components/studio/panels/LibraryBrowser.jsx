<<<<<<< HEAD
'use client';

// The categorised Library — sections & components from buttons to footers —
// as a collapsible tree like a design-system browser: click a category and
// its templates open right under that row (accordion), or "All components"
// for a preview of every category. Lives in the
// Elements panel; the parent passes its search query so one search box
// covers the whole panel.

import React, { useMemo, useState } from 'react';
import {
  Box,
  ChevronDown,
  Square,
  CreditCard,
  ListChecks,
  Menu as MenuIcon,
  Image as ImageIcon,
  LayoutGrid,
  Tag,
  Quote,
  HelpCircle,
  PanelBottom,
  Megaphone,
  BarChart3,
  Building2,
  Mail,
  LayoutTemplate,
} from 'lucide-react';
import { LIBRARY_COMPONENTS } from '../../../_lib/library';
import { TEMPLATE_CATEGORIES } from '../../../_lib/templates';
import { cx } from '../ui';
import { TileSection, ItemTile, matches, Empty } from './common';

const ICONS = {
  buttons: Square,
  cards: CreditCard,
  forms: ListChecks,
  navigation: MenuIcon,
  hero: ImageIcon,
  features: LayoutGrid,
  pricing: Tag,
  testimonials: Quote,
  faq: HelpCircle,
  cta: Megaphone,
  stats: BarChart3,
  logos: Building2,
  contact: Mail,
  footer: PanelBottom,
};

// The original six library pieces, filed under the matching category so
// they sit alongside the new templates rather than in a separate list.
const LEGACY_CATEGORY = {
  'Glass Navbar': 'navigation',
  'Feature Card': 'cards',
  'Login Form': 'forms',
  'Dark Footer': 'footer',
  'Hero Section': 'hero',
  'Pricing Card': 'pricing',
};

// Sections are wide (≈1200px) so they read best one per row; components are
// small and sit two per row.
const gridFor = (kind) => (kind === 'sections' ? { columns: 1, rowHeight: 150 } : { columns: 2, rowHeight: 116 });

// Every library item (new templates + the original six), grouped by category.
export function useLibrary() {
  return useMemo(
    () =>
      TEMPLATE_CATEGORIES.map((c) => ({
        ...c,
        items: [
          ...c.items,
          ...LIBRARY_COMPONENTS.filter((l) => LEGACY_CATEGORY[l.name] === c.id).map((l) => ({ ...l, key: `lib-${l.name}` })),
        ],
      })),
    [],
  );
}

// The templates under one expanded tree row.
function CategoryItems({ c, limit }) {
  const { columns, rowHeight } = gridFor(c.kind);
  const items = limit ? c.items.slice(0, limit) : c.items;
  if (!items.length) return <Empty>No templates in {c.label} yet.</Empty>;
  return (
    <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
      {items.map((item) => (
        <ItemTile key={item.key || item.name} item={item} label={item.name} height={Math.round(rowHeight * 0.85)} />
      ))}
    </div>
  );
}

export function LibraryBrowser({ q = '' }) {
  // Which category is expanded inline under its row (accordion: one at a
  // time; clicking the open row again folds it). null = all folded.
  const [open, setOpen] = useState(null);
  const [treeOpen, setTreeOpen] = useState(true);
  const categories = useLibrary();
  const total = categories.reduce((n, c) => n + c.items.length, 0);

  if (q.trim()) {
    const hits = categories.flatMap((c) => c.items.filter((i) => matches(q, i.name, c.label)));
    return hits.length ? <TileSection title={`Library · ${hits.length} match${hits.length === 1 ? '' : 'es'}`} items={hits} columns={1} rowHeight={140} labelled initial={hits.length} /> : null;
  }

  const rows = [...categories, { id: 'all', label: 'All components', items: { length: total } }];

  return (
    <nav aria-label="Library" className="rounded-xl border border-[var(--s-border)] bg-[var(--s-raised)] p-1.5">
      <div className="flex items-center gap-2 px-2 pt-1 pb-2 text-[13px] font-semibold text-[var(--s-text)]">
        <LayoutTemplate size={16} className="text-[var(--s-muted)]" /> Library
        <span className="ml-auto text-[11px] font-medium tabular-nums text-[var(--s-faint)]">{total}</span>
      </div>
      <button
        type="button"
        onClick={() => setTreeOpen((v) => !v)}
        aria-expanded={treeOpen}
        className="flex items-center w-full gap-2 h-9 px-2 rounded-lg text-[13.5px] font-semibold text-[var(--s-accent)] hover:bg-[var(--s-hover)]"
      >
        <Box size={17} /> Components
        <ChevronDown size={15} className={cx('ml-auto transition-transform', !treeOpen && '-rotate-90')} />
      </button>
      {treeOpen && (
        <ul className="relative mt-0.5 ml-4 pl-2 border-l border-[var(--s-border)] space-y-0.5">
          {rows.map((c) => {
            const Icon = c.id === 'all' ? LayoutTemplate : ICONS[c.icon] || Square;
            const on = open === c.id;
            return (
              <li key={c.id}>
                <button
                  type="button"
                  aria-expanded={on}
                  onClick={() => setOpen(on ? null : c.id)}
                  className={cx(
                    'flex items-center w-full gap-2.5 h-8 px-2 rounded-md text-[13px] transition-colors',
                    on ? 'bg-[var(--s-active)] text-[var(--s-accent)] font-semibold' : 'text-[var(--s-text)] hover:bg-[var(--s-hover)]',
                  )}
                >
                  <Icon size={15} className={on ? '' : 'text-[var(--s-muted)]'} />
                  {c.label}
                  <span className="ml-auto text-[11px] tabular-nums text-[var(--s-faint)]">{c.items.length}</span>
                  <ChevronDown size={13} className={cx('shrink-0 transition-transform', on ? 'text-[var(--s-accent)]' : '-rotate-90 text-[var(--s-faint)]')} />
                </button>

                {/* The category's templates, right under its row. */}
                {on && (
                  <div className="pt-2 pb-3 pl-1 pr-0.5">
                    {c.id === 'all' ? (
                      <div className="space-y-4">
                        {categories.map((cat) => (
                          <div key={cat.id} className="space-y-2">
                            <div className="flex items-center justify-between px-0.5">
                              <span className="text-[11.5px] font-semibold uppercase tracking-wide text-[var(--s-muted)]">{cat.label}</span>
                              {cat.items.length > gridFor(cat.kind).columns && (
                                <button type="button" onClick={() => setOpen(cat.id)} className="text-[11.5px] font-semibold text-[var(--s-accent)] hover:underline">
                                  All {cat.items.length}
                                </button>
                              )}
                            </div>
                            <CategoryItems c={cat} limit={gridFor(cat.kind).columns} />
                          </div>
                        ))}
                      </div>
                    ) : (
                      <CategoryItems c={c} />
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </nav>
  );
}
=======
'use client';

// The categorised Library — sections & components from buttons to footers —
// as a collapsible tree like a design-system browser: click a category and
// its templates open right under that row (accordion), or "All components"
// for a preview of every category. Lives in the
// Elements panel; the parent passes its search query so one search box
// covers the whole panel.

import React, { useMemo, useState } from 'react';
import {
  Box,
  ChevronDown,
  Square,
  CreditCard,
  ListChecks,
  Menu as MenuIcon,
  Image as ImageIcon,
  LayoutGrid,
  Tag,
  Quote,
  HelpCircle,
  PanelBottom,
  Megaphone,
  BarChart3,
  Building2,
  Mail,
  LayoutTemplate,
} from 'lucide-react';
import { LIBRARY_COMPONENTS } from '../../../_lib/library';
import { TEMPLATE_CATEGORIES } from '../../../_lib/templates';
import { cx } from '../ui';
import { TileSection, ItemTile, matches, Empty } from './common';

const ICONS = {
  buttons: Square,
  cards: CreditCard,
  forms: ListChecks,
  navigation: MenuIcon,
  hero: ImageIcon,
  features: LayoutGrid,
  pricing: Tag,
  testimonials: Quote,
  faq: HelpCircle,
  cta: Megaphone,
  stats: BarChart3,
  logos: Building2,
  contact: Mail,
  footer: PanelBottom,
};

// The original six library pieces, filed under the matching category so
// they sit alongside the new templates rather than in a separate list.
const LEGACY_CATEGORY = {
  'Glass Navbar': 'navigation',
  'Feature Card': 'cards',
  'Login Form': 'forms',
  'Dark Footer': 'footer',
  'Hero Section': 'hero',
  'Pricing Card': 'pricing',
};

// Sections are wide (≈1200px) so they read best one per row; components are
// small and sit two per row.
const gridFor = (kind) => (kind === 'sections' ? { columns: 1, rowHeight: 150 } : { columns: 2, rowHeight: 116 });

// Every library item (new templates + the original six), grouped by category.
export function useLibrary() {
  return useMemo(
    () =>
      TEMPLATE_CATEGORIES.map((c) => ({
        ...c,
        items: [
          ...c.items,
          ...LIBRARY_COMPONENTS.filter((l) => LEGACY_CATEGORY[l.name] === c.id).map((l) => ({ ...l, key: `lib-${l.name}` })),
        ],
      })),
    [],
  );
}

// The templates under one expanded tree row.
function CategoryItems({ c, limit }) {
  const { columns, rowHeight } = gridFor(c.kind);
  const items = limit ? c.items.slice(0, limit) : c.items;
  if (!items.length) return <Empty>No templates in {c.label} yet.</Empty>;
  return (
    <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
      {items.map((item) => (
        <ItemTile key={item.key || item.name} item={item} label={item.name} height={Math.round(rowHeight * 0.85)} />
      ))}
    </div>
  );
}

export function LibraryBrowser({ q = '' }) {
  // Which category is expanded inline under its row (accordion: one at a
  // time; clicking the open row again folds it). null = all folded.
  const [open, setOpen] = useState(null);
  const [treeOpen, setTreeOpen] = useState(true);
  const categories = useLibrary();
  const total = categories.reduce((n, c) => n + c.items.length, 0);

  if (q.trim()) {
    const hits = categories.flatMap((c) => c.items.filter((i) => matches(q, i.name, c.label)));
    return hits.length ? <TileSection title={`Library · ${hits.length} match${hits.length === 1 ? '' : 'es'}`} items={hits} columns={1} rowHeight={140} labelled initial={hits.length} /> : null;
  }

  const rows = [...categories, { id: 'all', label: 'All components', items: { length: total } }];

  return (
    <nav aria-label="Library" className="rounded-xl border border-[var(--s-border)] bg-[var(--s-raised)] p-1.5">
      <div className="flex items-center gap-2 px-2 pt-1 pb-2 text-[13px] font-semibold text-[var(--s-text)]">
        <LayoutTemplate size={16} className="text-[var(--s-muted)]" /> Library
        <span className="ml-auto text-[11px] font-medium tabular-nums text-[var(--s-faint)]">{total}</span>
      </div>
      <button
        type="button"
        onClick={() => setTreeOpen((v) => !v)}
        aria-expanded={treeOpen}
        className="flex items-center w-full gap-2 h-9 px-2 rounded-lg text-[13.5px] font-semibold text-[var(--s-accent)] hover:bg-[var(--s-hover)]"
      >
        <Box size={17} /> Components
        <ChevronDown size={15} className={cx('ml-auto transition-transform', !treeOpen && '-rotate-90')} />
      </button>
      {treeOpen && (
        <ul className="relative mt-0.5 ml-4 pl-2 border-l border-[var(--s-border)] space-y-0.5">
          {rows.map((c) => {
            const Icon = c.id === 'all' ? LayoutTemplate : ICONS[c.icon] || Square;
            const on = open === c.id;
            return (
              <li key={c.id}>
                <button
                  type="button"
                  aria-expanded={on}
                  onClick={() => setOpen(on ? null : c.id)}
                  className={cx(
                    'flex items-center w-full gap-2.5 h-8 px-2 rounded-md text-[13px] transition-colors',
                    on ? 'bg-[var(--s-active)] text-[var(--s-accent)] font-semibold' : 'text-[var(--s-text)] hover:bg-[var(--s-hover)]',
                  )}
                >
                  <Icon size={15} className={on ? '' : 'text-[var(--s-muted)]'} />
                  {c.label}
                  <span className="ml-auto text-[11px] tabular-nums text-[var(--s-faint)]">{c.items.length}</span>
                  <ChevronDown size={13} className={cx('shrink-0 transition-transform', on ? 'text-[var(--s-accent)]' : '-rotate-90 text-[var(--s-faint)]')} />
                </button>

                {/* The category's templates, right under its row. */}
                {on && (
                  <div className="pt-2 pb-3 pl-1 pr-0.5">
                    {c.id === 'all' ? (
                      <div className="space-y-4">
                        {categories.map((cat) => (
                          <div key={cat.id} className="space-y-2">
                            <div className="flex items-center justify-between px-0.5">
                              <span className="text-[11.5px] font-semibold uppercase tracking-wide text-[var(--s-muted)]">{cat.label}</span>
                              {cat.items.length > gridFor(cat.kind).columns && (
                                <button type="button" onClick={() => setOpen(cat.id)} className="text-[11.5px] font-semibold text-[var(--s-accent)] hover:underline">
                                  All {cat.items.length}
                                </button>
                              )}
                            </div>
                            <CategoryItems c={cat} limit={gridFor(cat.kind).columns} />
                          </div>
                        ))}
                      </div>
                    ) : (
                      <CategoryItems c={c} />
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </nav>
  );
}
>>>>>>> 12ea3adb8054048648daff8328cd752e0f0a9e55
