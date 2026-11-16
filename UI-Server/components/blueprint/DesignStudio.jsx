'use client';

/**
 * DesignStudio — choose the plan's design direction and brand, inside the
 * plan sheet's "Design system" section (Build.io only; read-only elsewhere).
 *
 *   Direction  six recommendations from the template catalog that fit the
 *              product (each a different visual style), browse the whole
 *              catalog, or start from scratch
 *   Brand      light / dark, accent colour, type pairing
 *
 * Recommendations are real catalog templates (API-Server/app/catalog), never
 * invented: if the catalog can't be reached, the section says so and
 * "Start from scratch" still works.
 */

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, Check, Moon, PenLine, RotateCcw, Sun } from 'lucide-react';
import { catalog } from '@/lib/catalog';
import { ACCENTS, FONTS, applyDesign, designFromScratch, designFromTemplate, pickDesigns } from '@/app/prompt-entry/_components/design';
import styles from './design-studio.module.css';

export default function DesignStudio({ plan, onChange }) {
  const design = plan.design;
  const [recs, setRecs] = useState({ status: 'loading', items: [] });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const ctl = new AbortController();
    catalog
      .templates({ sort: 'recommended', page_size: 60 }, ctl.signal)
      .then((res) => {
        const items = pickDesigns(res.items, plan.type);
        setRecs({ status: items.length ? 'ready' : 'empty', items });
      })
      .catch((e) => {
        if (e?.name !== 'AbortError') setRecs({ status: 'error', items: [], message: e?.message || 'The template catalog could not be loaded.' });
      });
    return () => ctl.abort();
  }, [plan.type, attempt]);

  const retry = useCallback(() => {
    setRecs({ status: 'loading', items: [] });
    setAttempt((n) => n + 1);
  }, []);

  const chosenId = design.template?.id || null;
  const pick = (t) => {
    onChange((d) => designFromTemplate(d, t, 'recommended'));
    catalog.track('template', t.id, 'view');
  };
  const scratch = () => onChange((d) => designFromScratch(d));
  const brand = (patch) => onChange((d) => applyDesign(d, patch));
  const browseHref = `/templates${plan.type ? `?type=${encodeURIComponent(plan.type)}` : ''}`;

  return (
    <div className={styles.studio}>
      <div className={styles.head}>
        <h4 className={styles.sub}>Design direction</h4>
        <Link href={browseHref} className={styles.link} target="_blank" rel="noopener">
          Browse all templates <ArrowUpRight size={13} aria-hidden="true" />
        </Link>
      </div>
      <p className={styles.note}>
        Picked for a {plan.typeLabel?.toLowerCase() || 'product'} like this one. Each follows a different visual style; your choice shapes the design system and Canvas.io.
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

        {recs.status === 'loading' &&
          [0, 1, 2, 3, 4, 5].map((i) => <span key={i} className={styles.skeleton} aria-hidden="true" />)}

        {recs.status === 'ready' &&
          recs.items.map((t) => {
            const on = chosenId === t.id;
            return (
              <button key={t.id} type="button" role="radio" aria-checked={on} className={styles.card} data-on={on || undefined} onClick={() => pick(t)}>
                <span className={styles.cardTop}>
                  <span className={styles.style}>{t.style}</span>
                  <span className={styles.cat}>{t.category}</span>
                  {on && <Check size={14} className={styles.check} aria-hidden="true" />}
                </span>
                <b className={styles.name}>{t.name}</b>
                <span className={styles.desc}>{t.description}</span>
                {t.pages?.length > 0 && <span className={styles.pages}>{t.pages.slice(0, 4).join(' · ')}{t.pages.length > 4 ? ` +${t.pages.length - 4}` : ''}</span>}
              </button>
            );
          })}
      </div>

      {recs.status === 'error' && (
        <p className={styles.error} role="alert">
          {recs.message} You can still start from scratch.{' '}
          <button type="button" className={styles.retry} onClick={retry}>
            <RotateCcw size={12} aria-hidden="true" /> Try again
          </button>
        </p>
      )}
      {recs.status === 'empty' && <p className={styles.note}>No catalog templates fit yet — start from scratch or browse all templates.</p>}

      <h4 className={styles.sub}>Brand</h4>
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
      </div>
    </div>
  );
}
