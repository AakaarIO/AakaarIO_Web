'use client';

/**
 * Buy a month of Starter or Pro through Razorpay. The server prices the plan,
 * opens the order and switches the plan only after it has verified the payment
 * (billing/checkout.py). There's no auto-debit: a plan is renewed from a week
 * before it ends. When the plan can't be bought here (a downgrade, a contract
 * plan…) the server says why and the request flow is offered instead.
 */

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Check, X } from 'lucide-react';
import { inr, num, payOrder, pricingApi } from '@/lib/pricing';
import a$ from './addons.module.css';
import s from '../pricing.module.css';

const day = (iso) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

export default function PlanCheckout({ plan, payable = true, otherTerms = false, onClose, onRequest }) {
  const [preview, setPreview] = useState({ data: null, error: null });
  const [pay, setPay] = useState({ busy: false, error: null, done: null });
  const dialogRef = useRef(null);
  const closeRef = useRef(null);

  useEffect(() => {
    let live = true;
    pricingApi
      .planPreview(plan.id)
      .then((data) => live && setPreview({ data, error: null }))
      .catch((error) => live && setPreview({ data: null, error }));
    return () => {
      live = false;
    };
  }, [plan.id]);

  // Escape closes (not while the payment window is opening), focus returns to the trigger
  useEffect(() => {
    const prev = document.activeElement;
    closeRef.current?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape' && !pay.busy) onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      prev?.focus?.();
    };
  }, [onClose, pay.busy]);

  const buy = async () => {
    setPay({ busy: true, error: null, done: null });
    try {
      const order = await pricingApi.planOrder(plan.id);
      const paid = await payOrder(order);
      const status = paid.status === 'paid' ? await pricingApi.addonStatus() : null;
      setPay({ busy: false, error: null, done: { order: paid, term: status?.plan_term } });
    } catch (e) {
      setPay({ busy: false, error: e.message, done: null });
    }
  };

  const p = preview.data;
  const line = p?.lines[0];
  const { done } = pay;

  return (
    <div className={s.backdrop} onMouseDown={(e) => e.target === e.currentTarget && !pay.busy && onClose()} role="presentation">
      <div ref={dialogRef} className={s.dialog} role="dialog" aria-modal="true" aria-labelledby="plan-checkout-title">
        <button ref={closeRef} type="button" className={s.close} onClick={onClose} aria-label="Close" disabled={pay.busy}>
          <X size={16} />
        </button>
        {done?.order.status === 'paid' ? (
          <div className={s.done} role="status">
            <span className={s.doneIcon}>
              <Check size={20} />
            </span>
            <h2 id="plan-checkout-title">You’re on {plan.name}</h2>
            <p>
              Payment confirmed (order #{done.order.id}). {line ? `${num(line.credits)} credits were added. ` : ''}
              {done.term ? `${plan.name} is paid until ${day(done.term.until)}.` : ''}
            </p>
            <Link href="/prompt-entry" className={s.primary}>
              Start building
            </Link>
          </div>
        ) : done ? (
          <div className={s.done} role="status">
            <h2 id="plan-checkout-title">Paid, but not applied yet</h2>
            <p>{done.order.note}</p>
            <button type="button" className={s.secondary} onClick={onClose}>
              Close
            </button>
          </div>
        ) : (
          <>
            <h2 id="plan-checkout-title">Get {plan.name}</h2>
            <p className={s.dialogLead}>
              One month of {plan.name}, paid securely through Razorpay (UPI, cards, netbanking). No auto-debit: you renew from a week before it ends.
              {otherTerms ? ' Online checkout is monthly, in INR — talk to us for annual or USD billing.' : ''}
            </p>
            {preview.error ? (
              <>
                <p className={s.formError} role="alert">
                  {preview.error.message}
                </p>
                <div className={s.dialogActions}>
                  <button type="button" className={s.textBtn} onClick={onClose}>
                    Cancel
                  </button>
                  {['PLAN_DOWNGRADE', 'CONTRACT_PLAN', 'NOT_SOLD_ONLINE', 'PAYMENTS_NOT_CONFIGURED'].includes(preview.error.code) && (
                    <button type="button" className={s.primary} onClick={onRequest}>
                      Request access instead
                    </button>
                  )}
                </div>
              </>
            ) : (
              <>
                <div className={s.dialogPlan}>
                  <b>{line ? line.name : plan.name}</b>
                  <span>{line ? `${num(line.credits)} AI credits · ${p.period_days} days` : 'Pricing…'}</span>
                </div>
                <dl className={a$.totals}>
                  <dt>{plan.name}, 1 month</dt>
                  <dd>{p ? inr(p.subtotal_inr) : '—'}</dd>
                  <dt>GST ({p ? Math.round(p.gst_rate * 100) : 18}%)</dt>
                  <dd>{p ? inr(p.gst_inr) : '—'}</dd>
                  <dt className={a$.total}>Total today</dt>
                  <dd className={a$.total}>{p ? inr(p.total_inr) : '—'}</dd>
                </dl>
                {pay.error && (
                  <p className={s.formError} role="alert">
                    {pay.error}
                  </p>
                )}
                {!payable && (
                  <p className={a$.fine} role="status">
                    Online payment isn’t switched on yet, so this can’t be paid here. Nothing will be charged — send it as a request and our team will set it up.
                  </p>
                )}
                <div className={s.dialogActions}>
                  <button type="button" className={s.textBtn} onClick={onClose} disabled={pay.busy}>
                    Cancel
                  </button>
                  {!payable && (
                    <button type="button" className={s.secondary} onClick={onRequest}>
                      Send as a request
                    </button>
                  )}
                  <button type="button" className={s.primary} disabled={!p || !payable || pay.busy} onClick={buy}>
                    {pay.busy ? 'Opening secure payment…' : p ? `Pay ${inr(p.total_inr)}` : 'Pay'}
                  </button>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
