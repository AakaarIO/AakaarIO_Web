'use client';

/**
 * "What can you build with credits?" — an estimator over the documented
 * reference ranges (small 1–3, normal 5–15, large 15–40, complex 40–100+).
 * Ranges in, a range out: never a single promised number.
 */

import { useMemo, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { inr, num } from '@/lib/pricing';
import s from '../pricing.module.css';

const START_COUNTS = { small: 30, normal: 12, large: 4, complex: 1 };

export default function CreditEstimator({ book }) {
  const plans = book.plans.filter((p) => p.credits?.amount);
  const [planId, setPlanId] = useState('pro');
  const [counts, setCounts] = useState(START_COUNTS);
  const plan = plans.find((p) => p.id === planId) || plans[0];
  const allowance = plan.credits.amount;

  const total = useMemo(() => book.credit_tasks.reduce((acc, t) => ({ min: acc.min + t.min * (counts[t.id] || 0), max: acc.max + t.max * (counts[t.id] || 0) }), { min: 0, max: 0 }), [book.credit_tasks, counts]);
  const openEnded = book.credit_tasks.some((t) => t.open_ended && counts[t.id] > 0);
  const fitsMax = total.max <= allowance;
  const fitsMin = total.min <= allowance;
  const set = (id, v) => setCounts((c) => ({ ...c, [id]: Math.max(0, Math.min(999, v)) }));
  const pct = (n) => Math.min(100, (n / allowance) * 100);

  let verdict;
  if (fitsMax && !openEnded) verdict = `Fits within ${plan.name}'s ${num(allowance)} credits${plan.credits.period === 'one-time' ? '' : ' a month'}, even at the top of the range.`;
  else if (fitsMin) verdict = `Likely fits — but at the top of the range this could pass ${num(allowance)} credits.`;
  else verdict = `Probably more than ${plan.name}'s ${num(allowance)} credits.`;
  const topup = plan.topup_inr;
  // complex multi-agent builds need the Boss and Backend agents
  const boss = book.features.find((f) => f.id === 'boss')?.values[plan.id]?.state;
  const noMultiAgent = (counts.complex || 0) > 0 && boss === 'none';

  return (
    <div className={s.estimator}>
      <div className={s.estControls}>
        <label className={s.field}>
          <span>Plan</span>
          <select value={planId} onChange={(e) => setPlanId(e.target.value)}>
            {plans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} — {num(p.credits.amount)}{p.credits.from ? '+' : ''} credits {p.credits.period === 'one-time' ? 'one-time' : '/ month'}
                {p.status === 'proposed' ? ' (proposed)' : ''}
              </option>
            ))}
          </select>
        </label>
        {book.credit_tasks.map((t) => (
          <div key={t.id} className={s.estRow}>
            <div>
              <b>{t.label}</b>
              <small>
                {t.example} · {t.min}–{t.max}
                {t.open_ended ? '+' : ''} credits each
              </small>
            </div>
            <div className={s.stepper} role="group" aria-label={`${t.label} per month`}>
              <button type="button" onClick={() => set(t.id, counts[t.id] - 1)} aria-label={`Fewer ${t.label.toLowerCase()}`}>
                <Minus size={14} />
              </button>
              <input
                type="number"
                inputMode="numeric"
                min={0}
                max={999}
                value={counts[t.id]}
                onChange={(e) => set(t.id, Number(e.target.value) || 0)}
                aria-label={`${t.label} per month`}
              />
              <button type="button" onClick={() => set(t.id, counts[t.id] + 1)} aria-label={`More ${t.label.toLowerCase()}`}>
                <Plus size={14} />
              </button>
            </div>
          </div>
        ))}
      </div>

      <div className={s.estResult} aria-live="polite">
        <span className={s.kicker}>Estimated use</span>
        <p className={s.estTotal}>
          {num(total.min)}–{num(total.max)}
          {openEnded ? '+' : ''} <small>credits</small>
        </p>
        <div className={s.meter} aria-hidden="true">
          <span className={s.meterMax} style={{ width: `${pct(total.max)}%` }} />
          <span className={s.meterMin} style={{ width: `${pct(total.min)}%` }} />
        </div>
        <p className={s.meterLegend}>
          of {num(allowance)}
          {plan.credits.from ? '+' : ''} on {plan.name}
        </p>
        <p className={s.verdict} data-ok={fitsMax && !openEnded ? 'true' : fitsMin ? 'maybe' : 'false'}>{verdict}</p>
        {noMultiAgent && (
          <p className={s.estNote} data-warn="true">
            {plan.name} doesn’t include the Boss and Backend agents, so complex multi-agent builds aren’t available on it — they need Pro or above (limited on Builder).
          </p>
        )}
        {!fitsMax && (
          <p className={s.estNote}>
            {plan.id === 'start'
              ? 'Start has no top-ups: work stops at zero and you can upgrade.'
              : topup
                ? `Extra credits top up at ${inr(topup)} per credit${plan.status === 'proposed' ? ' (proposed)' : ''}, or move up a plan.`
                : 'Extra credits are set in your contract.'}
          </p>
        )}
        <div className={s.estWith}>
          <b>
            With {num(allowance)} credits, roughly{plan.credits.period === 'one-time' ? '' : ' each month'}:
          </b>
          <ul>
            {book.credit_tasks.map((t) => (
              <li key={t.id}>
                {num(Math.floor(allowance / t.max))}–{num(Math.floor(allowance / t.min))} {t.label.toLowerCase()}
                <small> — or a mix</small>
              </li>
            ))}
          </ul>
        </div>
        <p className={s.disclaimer}>
          Estimates only. Credits measure AI workload, not money. Real use depends on how complex the task is, how many agents work on it, how much they write and
          whether they retry — the Boss Agent shows an estimate before a task runs, then deducts what it actually used.
        </p>
      </div>
    </div>
  );
}
