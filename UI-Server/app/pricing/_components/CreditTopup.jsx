'use client';

/**
 * Buy Extra Credits — kept apart from add-ons: credits are one-time and are
 * charged at your plan's own top-up rate. The server prices the quantity and
 * grants the credits only after it has verified the payment.
 */

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Check, Minus, Plus } from 'lucide-react';
import { inr, num, payOrder, pricingApi } from '@/lib/pricing';
import a$ from './addons.module.css';
import s from '../pricing.module.css';
import { useSingleFlight } from '@/lib/singleFlight';

const PRESETS = [500, 1000, 2500, 5000];

function rateText(r) {
  if (r.plan === 'start') return 'No top-ups';
  if (r.status === 'proposed') return `${r.rate_inr ? `${inr(r.rate_inr)} ` : ''}pending approval`;
  return r.rate_inr ? `${inr(r.rate_inr)} / credit` : 'By contract';
}

export default function CreditTopup({ book, signedIn }) {
  const t = book.credit_topup;
  const [st, setSt] = useState(null);
  const [balance, setBalance] = useState(null);
  const [qty, setQty] = useState(1000);
  const [preview, setPreview] = useState({ data: null, error: null, qty: null });
  const [pay, setPay] = useState({ busy: false, error: null, done: null });

  useEffect(() => {
    if (!signedIn) return undefined;
    const tm = setTimeout(async () => {
      try {
        const [status, me] = await Promise.all([pricingApi.addonStatus(), pricingApi.me()]);
        setSt(status);
        setBalance(me.credits.balance);
      } catch (e) {
        setPreview({ data: null, error: e });
      }
    }, 0);
    return () => clearTimeout(tm);
  }, [signedIn]);

  const rate = st?.topup?.rate_inr;
  const valid = qty >= t.min_qty && qty <= t.max_qty && qty % t.step === 0;

  useEffect(() => {
    if (!rate || !valid) return undefined;
    let live = true;
    const tm = setTimeout(async () => {
      try {
        const data = await pricingApi.creditsPreview(qty);
        if (live) setPreview({ data, error: null, qty });
      } catch (e) {
        if (live) setPreview({ data: null, error: e, qty });
      }
    }, 250);
    return () => {
      live = false;
      clearTimeout(tm);
    };
  }, [qty, rate, valid]);

  const single = useSingleFlight();
  const buy = async () => {
    setPay({ busy: true, error: null, done: null });
    try {
      const order = await pricingApi.creditsOrder(qty);
      const paid = await payOrder(order);
      const me = await pricingApi.me();
      setBalance(me.credits.balance);
      setPay({ busy: false, error: null, done: paid });
    } catch (e) {
      setPay({ busy: false, error: e.message, done: null });
    }
  };

  // a total is only shown for the exact quantity the server priced
  const p = preview.qty === qty ? preview.data : null;
  const step = (d) => setQty((q) => Math.max(t.min_qty, Math.min(t.max_qty, q + d)));

  let body;
  if (!signedIn) {
    body = (
      <>
        <p className={a$.cartEmpty}>Sign in to buy credits at your plan’s rate.</p>
        <Link href="/login?next=/pricing%23extra-credits" className={s.primary}>
          Sign in
        </Link>
      </>
    );
  } else if (!st) {
    body = preview.error ? <p className={s.formError}>{preview.error.message}</p> : <p className={a$.cartEmpty}>Loading your plan…</p>;
  } else if (!rate) {
    body = (
      <p className={a$.cartEmpty}>
        {st.topup.proposed_rate_inr
          ? `Top-ups on ${st.plan_name} are pending pricing approval, so they can’t be bought yet.`
          : st.plan === 'start'
            ? 'Start has no top-ups — move to Starter or above to buy extra credits.'
            : `Extra credits on ${st.plan_name} are set in your contract — talk to your account manager.`}
      </p>
    );
  } else {
    body = (
      <>
        <p className={a$.fine}>
          You’re on {st.plan_name} at {inr(rate)} per credit{balance !== null ? ` · balance ${num(balance)} credits` : ''}.
        </p>
        <div className={a$.presets} role="group" aria-label="Quick amounts">
          {PRESETS.map((n) => (
            <button key={n} type="button" aria-pressed={qty === n} onClick={() => setQty(n)}>
              {num(n)}
            </button>
          ))}
        </div>
        <div className={a$.qtyRow}>
          <span>Credits</span>
          <div className={s.stepper} role="group" aria-label="Credits to buy">
            <button type="button" onClick={() => step(-t.step)} aria-label="Fewer credits">
              <Minus size={14} />
            </button>
            <input
              type="number"
              inputMode="numeric"
              min={t.min_qty}
              max={t.max_qty}
              step={t.step}
              value={qty}
              onChange={(e) => setQty(Number(e.target.value) || 0)}
              aria-label="Credits to buy"
            />
            <button type="button" onClick={() => step(t.step)} aria-label="More credits">
              <Plus size={14} />
            </button>
          </div>
        </div>
        {!valid && (
          <p className={s.formError} role="alert">
            Choose {num(t.min_qty)}–{num(t.max_qty)} credits, in steps of {t.step}.
          </p>
        )}
        <dl className={a$.totals}>
          <dt>One-time</dt>
          <dd>{p && valid ? inr(p.one_time_inr) : '—'}</dd>
          <dt>GST ({Math.round(book.gst_rate * 100)}%)</dt>
          <dd>{p && valid ? inr(p.gst_inr) : '—'}</dd>
          <dt className={a$.total}>Total</dt>
          <dd className={a$.total}>{p && valid ? inr(p.total_inr) : '—'}</dd>
        </dl>
        {preview.error && preview.qty === qty && (
          <p className={s.formError} role="alert">
            {preview.error.message}
          </p>
        )}
        {pay.error && (
          <p className={s.formError} role="alert">
            {pay.error}
          </p>
        )}
        {pay.done && (
          <p className={a$.success} role="status">
            <Check size={16} aria-hidden="true" /> Payment confirmed — {num(pay.done.lines[0].quantity)} credits added (order #{pay.done.id}).
          </p>
        )}
        {st.payments ? (
          <button type="button" className={s.primary} disabled={!p || !valid || pay.busy} onClick={(e) => single(buy, e)}>
            {pay.busy ? 'Opening secure payment…' : p && valid ? `Buy ${num(qty)} credits · ${inr(p.total_inr)}` : 'Buy credits'}
          </button>
        ) : (
          <p className={a$.fine}>Online payment isn’t switched on yet, so credits can’t be bought here. Nothing will be charged.</p>
        )}
      </>
    );
  }

  return (
    <div className={a$.topup}>
      <div className={a$.rates}>
        <h3>Top-up rates</h3>
        <ul>
          {t.rates.map((r) => (
            <li key={r.plan} data-current={st?.plan === r.plan || undefined}>
              <span>{r.name}</span>
              <b>{rateText(r)}</b>
            </li>
          ))}
        </ul>
        <p className={a$.fine}>
          Credits are one-time, separate from add-ons and plan renewals, and are added only after your payment is confirmed. Prices exclude GST.
        </p>
      </div>
      <div className={a$.cart}>
        <h3>Buy extra credits</h3>
        {body}
      </div>
    </div>
  );
}
