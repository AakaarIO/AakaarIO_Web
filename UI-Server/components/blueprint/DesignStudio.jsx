'use client';

/**
 * Design choices for a Blueprint plan, in two parts that can be shown
 * together (the plan sheet's "Design system" section) or as separate steps
 * (the floating Blueprint workspace):
 *
 *   DesignDirection  six recommendations from the template catalog that fit
 *                    the product (a new visual style first), "Start from
 *                    scratch", and "Browse more" — search and filter the
 *                    whole catalog in place
 *   BrandControls    light / dark, accent colour, type pairing
 *
 * Recommendations are real catalog templates (API-Server/app/catalog), never
 * invented: if the catalog can't be reached, the section says so and
 * "Start from scratch" still works.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, Check, LayoutGrid, Moon, PenLine, RotateCcw, Search, Sparkles, Sun } from 'lucide-react';
import { catalog } from '@/lib/catalog';
import { ACCENTS, FONTS, applyDesign, designFromScratch, designFromTemplate, pickDesigns } from '@/app/prompt-entry/_components/design';
import styles from './design-studio.module.css';

function useCatalog() {
  const [state, setState] = useState({ status: 'loading', items: [] });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const ctl = new AbortController();
    catalog
      .templates({ sort: 'recommended', page_size: 60 }, ctl.signal)
      .then((res) => setState({ status: res.items?.length ? 'ready' : 'empty', items: res.items || [] }))
      .catch((e) => {
        if (e?.name !== 'AbortError') setState({ status: 'error', items: [], message: e?.message || 'The template catalog could not be loaded.' });
      });
    return () => ctl.abort();
  }, [attempt]);
  const retry = useCallback(() => {
    setState({ status: 'loading', items: [] });
    setAttempt((n) => n + 1);
  }, []);
  return { ...state, retry };
}

function TemplateCard({ t, on, onPick }) {
  return (
    <button type="button" role="radio" aria-checked={on} className={styles.card} data-on={on || undefined} onClick={() => onPick(t)}>
      <span className={styles.cardTop}>
        <span className={styles.style}>{t.style}</span>
        <span className={styles.cat}>{t.category}</span>
        {on && <Check size={14} className={styles.check} aria-hidden="true" />}
      </span>
      <b className={styles.name}>{t.name}</b>
      <span className={styles.desc}>{t.description}</span>
      {t.pages?.length > 0 && (
        <span className={styles.pages}>
          {t.pages.slice(0, 4).join(' · ')}
          {t.pages.length > 4 ? ` +${t.pages.length - 4}` : ''}
        </span>
      )}
    </button>
  );
}

export function DesignDirection({ plan, onChange, heading = true }) {
  const design = plan.design;
  const cat = useCatalog();
  const [browsing, setBrowsing] = useState(false);
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');

  const recs = useMemo(() => pickDesigns(cat.items, plan.type), [cat.items, plan.type]);
  const categories = useMemo(() => [...new Set(cat.items.map((t) => t.category).filter(Boolean))], [cat.items]);
  const found = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return cat.items.filter((t) => {
      if (category && t.category !== category) return false;
      const hay = `${t.name} ${t.description} ${t.category} ${t.style} ${(t.tags || []).join(' ')}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }, [cat.items, q, category]);

  const chosenId = design.template?.id || null;
  const pick = (origin) => (t) => {
    onChange((d) => designFromTemplate(d, t, origin));
    catalog.track('template', t.id, 'view');
  };
  const scratch = () => onChange((d) => designFromScratch(d));

  return (
    <div className={styles.studio}>
      {heading && (
        <div className={styles.head}>
          <h4 className={styles.sub}>Design direction</h4>
          <Link href="/templates" className={styles.link} target="_blank" rel="noopener">
            Templates page <ArrowUpRight size={13} aria-hidden="true" />
          </Link>
        </div>
      )}
      <div className={styles.tabs} role="tablist" aria-label="How to choose a design">
        <button type="button" role="tab" aria-selected={!browsing} data-on={!browsing || undefined} onClick={() => setBrowsing(false)}>
          <Sparkles size={13} aria-hidden="true" /> Suggested for you
        </button>
        <button type="button" role="tab" aria-selected={browsing} data-on={browsing || undefined} onClick={() => setBrowsing(true)}>
          <LayoutGrid size={13} aria-hidden="true" /> Browse more templates
        </button>
      </div>

      {!browsing ? (
        <>
          <p className={styles.note}>
            Six designs picked for a {plan.typeLabel?.toLowerCase() || 'product'} like yours, each a different style — or start from scratch with a direction generated from your answers.
          </p>
          <div className={styles.grid} role="radiogroup" aria-label="Design direction">
            <button type="button" role="radio" aria-checked={!chosenId} className={styles.card} data-on={!chosenId || undefined} onClick={scratch}>
              <span className={styles.cardTop}>
                <PenLine size={15} aria-hidden="true" />
                <span className={styles.style}>Scratch</span>
                {!chosenId && <Check size={14} className={styles.check} aria-hidden="true" />}
              </span>
              <b className={styles.name}>Start from scratch</b>
              <span className={styles.desc}>{design.baseDirection || 'A design direction generated from your answers.'}</span>
            </button>
            {cat.status === 'loading' && [0, 1, 2, 3, 4, 5].map((i) => <span key={i} className={styles.skeleton} aria-hidden="true" />)}
            {cat.status === 'ready' && recs.map((t) => <TemplateCard key={t.id} t={t} on={chosenId === t.id} onPick={pick('recommended')} />)}
          </div>
        </>
      ) : (
        <>
          <div className={styles.browseBar}>
            <label className={styles.search}>
              <Search size={14} aria-hidden="true" />
              <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search templates" aria-label="Search templates" />
            </label>
            <div className={styles.chips} role="radiogroup" aria-label="Category">
              <button type="button" role="radio" aria-checked={!category} data-on={!category || undefined} onClick={() => setCategory('')}>
                All
              </button>
              {categories.map((c) => (
                <button key={c} type="button" role="radio" aria-checked={category === c} data-on={category === c || undefined} onClick={() => setCategory(c)}>
                  {c}
                </button>
              ))}
            </div>
          </div>
          {cat.status === 'loading' && (
            <div className={styles.grid}>
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <span key={i} className={styles.skeleton} aria-hidden="true" />
              ))}
            </div>
          )}
          {cat.status === 'ready' && (
            <>
              <p className={styles.note} aria-live="polite">
                {found.length} of {cat.items.length} templates
              </p>
              <div className={`${styles.grid} ${styles.browseGrid}`} role="radiogroup" aria-label="All templates">
                {found.map((t) => (
                  <TemplateCard key={t.id} t={t} on={chosenId === t.id} onPick={pick('catalog')} />
                ))}
              </div>
            </>
          )}
        </>
      )}

      {cat.status === 'error' && (
        <p className={styles.error} role="alert">
          {cat.message} You can still start from scratch.{' '}
          <button type="button" className={styles.retry} onClick={cat.retry}>
            <RotateCcw size={12} aria-hidden="true" /> Try again
          </button>
        </p>
      )}
      {cat.status === 'empty' && <p className={styles.note}>The template catalog is empty — start from scratch.</p>}
    </div>
  );
}

export function BrandControls({ plan, onChange, heading = true, palette = true }) {
  const design = plan.design;
  const brand = (patch) => onChange((d) => applyDesign(d, patch));
  return (
    <div className={styles.studio}>
      {heading && <h4 className={styles.sub}>Brand</h4>}
      <div className={styles.brand}>
        <div className={styles.field}>
          <span className={styles.label}>Theme</span>
          <div className={styles.segment} role="radiogroup" aria-label="Theme">
            {[
              ['dark', 'Dark', Moon],
              ['light', 'Light', Sun],
            ].map(([id, label, Icon]) => (
              <button key={id} type="button" role="radio" aria-checked={design.theme === id} data-on={design.theme === id || undefined} onClick={() => brand({ theme: id })}>
                <Icon size={13} aria-hidden="true" /> {label}
              </button>
            ))}
          </div>
        </div>

        <div className={styles.field}>
          <span className={styles.label}>Accent</span>
          <div className={styles.accents} role="radiogroup" aria-label="Accent colour">
            {ACCENTS.map((a) => (
              <button
                key={a.id}
                type="button"
                role="radio"
                aria-checked={design.accent === a.id}
                aria-label={a.name}
                title={`${a.name} ${a.hex}`}
                className={styles.swatch}
                data-on={design.accent === a.id || undefined}
                style={{ '--sw': a.hex }}
                onClick={() => brand({ accent: a.id })}
              />
            ))}
          </div>
        </div>

        <div className={styles.field}>
          <span className={styles.label}>Type</span>
          <div className={styles.segment} role="radiogroup" aria-label="Type pairing">
            {FONTS.map((f) => (
              <button key={f.id} type="button" role="radio" aria-checked={design.font === f.id} data-on={design.font === f.id || undefined} onClick={() => brand({ font: f.id })}>
                {f.name}
              </button>
            ))}
          </div>
        </div>

        {palette && (
        <div className={styles.field}>
          <span className={styles.label}>Palette</span>
          <ul className={styles.palette} aria-label="Resulting palette">
            {design.colors.map((c) => (
              <li key={c.name} title={`${c.name} ${c.hex}`}>
                <span style={{ background: c.hex }} />
                <small>{c.name}</small>
              </li>
            ))}
          </ul>
        </div>
        )}
      </div>
    </div>
  );
}

export default function DesignStudio({ plan, onChange }) {
  return (
    <>
      <DesignDirection plan={plan} onChange={onChange} />
      {/* the plan sheet shows the palette itself, right below */}
      <BrandControls plan={plan} onChange={onChange} palette={false} />
    </>
  );
}
