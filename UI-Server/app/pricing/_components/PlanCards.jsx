'use client';

/**
 * Plan cards. Every figure comes from the price book entry it's given:
 * price for the selected currency × interval (already resolved by the API),
 * credits, highlights, restrictions and the CTA's action.
 */

import { ArrowRight, Check, Minus, Sparkles } from 'lucide-react';
import { money, num } from '@/lib/pricing';
import s from '../pricing.module.css';

export function PriceLine({ plan, currency, interval, large = true }) {
  const q = plan.quote;
  if (q.free) {
    return (
      <div className={s.price} data-large={large || undefined}>
        <span className={s.amount}>Free</span>
        <span className={s.per}>forever</span>
      </div>
    );
  }
  const annual = interval === 'year';
  return (
    <div className={s.priceBlock}>
      <div className={s.price} data-large={large || undefined}>
        {q.from && <span className={s.from}>From</span>}
        <span className={s.amount}>{money(q.per_month, currency)}</span>
        <span className={s.per}>/month{q.from ? '+' : ''}</span>
      </div>
      <p className={s.billing}>
        {annual
          ? q.quote_only
            ? `Starting equivalent, billed annually · quote-dependent`
            : `${money(q.billed_amount, currency)} billed yearly · save ${money(q.saving_per_year, currency)}`
          : q.quote_only
            ? 'Billed monthly · quote-dependent'
            : 'Billed monthly'}
        <span className={s.tax}> · {q.tax_note}</span>
      </p>
    </div>
  );
}

export function Credits({ plan }) {
  const c = plan.credits;
  return (
    <p className={s.credits}>
      <Sparkles size={14} aria-hidden="true" />
      <span>
        <b>{num(c.amount)}{c.from ? '+' : ''}</b> AI credits {c.period === 'one-time' ? 'one-time' : '/ month'}
        <small>{c.note}</small>
      </span>
    </p>
  );
}

// What the main button says: any plan can be chosen (the server decides if it is instant or paid).
function ctaLabel(plan, currentPlan, busyPlan) {
  if (busyPlan === plan.id) return 'Working…';
  if (currentPlan === plan.id) return 'Your current plan';
  return plan.cta.action === 'signup' ? plan.cta.label : `Choose ${plan.name}`;
}

export function PlanCard({ plan, currency, interval, onAction, onCompare, featured, currentPlan, busyPlan }) {
  const proposed = plan.status === 'proposed';
  return (
    <article className={s.card} data-featured={featured || undefined} data-proposed={proposed || undefined} aria-labelledby={`plan-${plan.id}`}>
      <div className={s.cardTop}>
        <div className={s.cardTitle}>
          <h3 id={`plan-${plan.id}`}>{plan.name}</h3>
          {plan.badge && <span className={s.badge}>{plan.badge}</span>}
          {proposed && <span className={s.proposed} title={plan.proposal_note}>Proposed</span>}
        </div>
        <p className={s.audience}>{plan.audience}</p>
      </div>
      <PriceLine plan={plan} currency={currency} interval={interval} />
      <Credits plan={plan} />
      <ul className={s.list} aria-label={`${plan.name} includes`}>
        {plan.highlights.map((h) => (
          <li key={h}>
            <Check size={15} aria-hidden="true" /> {h}
          </li>
        ))}
      </ul>
      {plan.restrictions?.length > 0 && (
        <ul className={s.limits} aria-label={`${plan.name} limits`}>
          {plan.restrictions.map((r) => (
            <li key={r}>
              <Minus size={14} aria-hidden="true" /> {r}
            </li>
          ))}
        </ul>
      )}
      {proposed && <p className={s.proposalNote}>{plan.proposal_note}</p>}
      <div className={s.cardActions}>
        <button type="button" className={featured ? s.primary : s.secondary} onClick={() => onAction(plan)} disabled={currentPlan === plan.id || !!busyPlan}>
          {ctaLabel(plan, currentPlan, busyPlan)} <ArrowRight size={15} aria-hidden="true" />
        </button>
        {onCompare && (
          <button type="button" className={s.textBtn} onClick={() => onCompare(plan.id)}>
            Compare {plan.name} features
          </button>
        )}
      </div>
    </article>
  );
}

// Max, Enterprise and Ecosystem: wide cards in their own band.
export function WideCard({ plan, currency, interval, onAction, onSales, kicker, currentPlan, busyPlan }) {
  return (
    <article className={s.wide} aria-labelledby={`plan-${plan.id}`}>
      <div className={s.wideMain}>
        <span className={s.kicker}>{kicker}</span>
        <h3 id={`plan-${plan.id}`}>
          {plan.name} <span>— {plan.tagline.replace(/\.$/, '')}</span>
        </h3>
        <p className={s.audience}>{plan.audience}</p>
        <ul className={s.list} aria-label={`${plan.name} includes`}>
          {plan.highlights.map((h) => (
            <li key={h}>
              <Check size={15} aria-hidden="true" /> {h}
            </li>
          ))}
        </ul>
        {plan.restrictions?.length > 0 && (
          <ul className={s.limits} aria-label={`${plan.name} notes`}>
            {plan.restrictions.map((r) => (
              <li key={r}>
                <Minus size={14} aria-hidden="true" /> {r}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className={s.wideSide}>
        <PriceLine plan={plan} currency={currency} interval={interval} />
        <Credits plan={plan} />
        <p className={s.supportLine}>{plan.support}</p>
        <button type="button" className={plan.group === 'business' ? s.primary : s.secondary} onClick={() => onAction(plan)} disabled={currentPlan === plan.id || !!busyPlan}>
          {ctaLabel(plan, currentPlan, busyPlan)} <ArrowRight size={15} aria-hidden="true" />
        </button>
        {onSales && (
          <button type="button" className={s.textBtn} onClick={() => onSales(plan)}>
            {plan.cta.label}
          </button>
        )}
      </div>
    </article>
  );
}
