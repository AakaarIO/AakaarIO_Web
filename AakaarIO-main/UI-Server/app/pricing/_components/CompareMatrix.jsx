'use client';

/**
 * The detailed comparison: every plan × every feature, grouped by category,
 * straight from the price book's feature matrix. A "Limited" cell always says
 * what the limit is. Desktop: a table with collapsible groups. Phones: one
 * plan at a time (no giant tables on small screens).
 */

import { useId, useState } from 'react';
import { Check, ChevronDown, Info, Minus } from 'lucide-react';
import s from '../pricing.module.css';

const STATE_LABEL = { included: 'Included', limited: 'Limited', manual: 'Manual', addon: 'Add-on', optional: 'Optional', custom: 'Custom', none: 'Not included' };

function Cell({ v }) {
  if (v.state === 'included' && !v.note) {
    return (
      <span className={s.state} data-state="included">
        <Check size={15} aria-hidden="true" />
        <span className={s.srOnly}>Included</span>
      </span>
    );
  }
  if (v.state === 'none' && !v.note) {
    return (
      <span className={s.state} data-state="none">
        <Minus size={15} aria-hidden="true" />
        <span className={s.srOnly}>Not included</span>
      </span>
    );
  }
  return (
    <span className={s.stateText}>
      <span className={s.state} data-state={v.state}>{STATE_LABEL[v.state]}</span>
      {v.note && <small>{v.note}</small>}
    </span>
  );
}

function Tip({ text, label }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <span className={s.tipWrap}>
      <button
        type="button"
        className={s.tipBtn}
        aria-label={`About ${label}`}
        aria-describedby={open ? id : undefined}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        onBlur={() => setOpen(false)}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
      >
        <Info size={13} aria-hidden="true" />
      </button>
      {open && (
        <span role="tooltip" id={id} className={s.tip}>
          {text}
        </span>
      )}
    </span>
  );
}

export default function CompareMatrix({ book, focusPlan }) {
  const plans = book.plans;
  const [open, setOpen] = useState(() => new Set(['build']));
  const [mobilePlan, setMobilePlan] = useState(focusPlan || 'pro');
  const allOpen = open.size === book.categories.length;
  const toggle = (id) => setOpen((o) => {
    const n = new Set(o);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });
  const rowsOf = (cat) => book.features.filter((f) => f.category === cat);
  const shownPlan = focusPlan && focusPlan !== mobilePlan ? focusPlan : mobilePlan;

  return (
    <div className={s.compare}>
      <div className={s.compareBar}>
        <div className={s.legend} aria-label="Legend">
          {['included', 'limited', 'addon', 'optional', 'custom', 'none'].map((k) => (
            <span key={k}>
              <span className={s.state} data-state={k}>{k === 'included' ? <Check size={13} /> : k === 'none' ? <Minus size={13} /> : STATE_LABEL[k]}</span>
              {k === 'included' ? 'Included' : k === 'none' ? 'Not included' : ''}
            </span>
          ))}
        </div>
        <button type="button" className={s.textBtn} onClick={() => setOpen(allOpen ? new Set() : new Set(book.categories.map((c) => c.id)))}>
          {allOpen ? 'Collapse all' : 'Expand all'}
        </button>
      </div>

      {/* desktop / tablet: the full table */}
      <div className={s.tableWrap}>
        <table className={s.table}>
          <caption className={s.srOnly}>Plan comparison</caption>
          <thead>
            <tr>
              <th scope="col" className={s.featCol}>Feature</th>
              {plans.map((p) => (
                <th key={p.id} scope="col" data-focus={p.id === focusPlan || undefined}>
                  {p.name}
                  {p.status === 'proposed' && <small>proposed</small>}
                </th>
              ))}
            </tr>
          </thead>
          {book.categories.map((cat) => {
            const isOpen = open.has(cat.id);
            return (
              <tbody key={cat.id}>
                <tr className={s.groupRow}>
                  <th colSpan={plans.length + 1} scope="colgroup">
                    <button type="button" aria-expanded={isOpen} onClick={() => toggle(cat.id)}>
                      <ChevronDown size={16} aria-hidden="true" data-open={isOpen || undefined} />
                      {cat.label}
                      <small>{rowsOf(cat.id).length} features</small>
                    </button>
                  </th>
                </tr>
                {isOpen &&
                  rowsOf(cat.id).map((f) => (
                    <tr key={f.id}>
                      <th scope="row" className={s.featCol}>
                        {f.label}
                        {f.tip && <Tip text={f.tip} label={f.label} />}
                      </th>
                      {plans.map((p) => (
                        <td key={p.id} data-focus={p.id === focusPlan || undefined}>
                          <Cell v={f.values[p.id]} />
                        </td>
                      ))}
                    </tr>
                  ))}
              </tbody>
            );
          })}
        </table>
      </div>

      {/* phones: one plan at a time */}
      <div className={s.mobileCompare}>
        <label className={s.field}>
          <span>Show features for</span>
          <select value={shownPlan} onChange={(e) => setMobilePlan(e.target.value)}>
            {plans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.status === 'proposed' ? ' (proposed)' : ''}
              </option>
            ))}
          </select>
        </label>
        {book.categories.map((cat) => {
          const isOpen = open.has(cat.id);
          return (
            <section key={cat.id} className={s.mGroup}>
              <button type="button" className={s.mGroupHead} aria-expanded={isOpen} onClick={() => toggle(cat.id)}>
                <ChevronDown size={16} aria-hidden="true" data-open={isOpen || undefined} /> {cat.label}
              </button>
              {isOpen && (
                <ul className={s.mList}>
                  {rowsOf(cat.id).map((f) => (
                    <li key={f.id}>
                      <span>
                        {f.label}
                        {f.tip && <Tip text={f.tip} label={f.label} />}
                      </span>
                      <Cell v={f.values[shownPlan]} />
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
