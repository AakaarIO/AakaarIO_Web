'use client';

/**
 * /pricing/return — where Stripe Checkout sends people back
 * (success_url = /pricing/return?session_id={CHECKOUT_SESSION_ID}).
 *
 * Asks the API to settle the session. The API re-fetches it from Stripe; the id
 * in the URL is only a lookup key, and it must belong to the signed-in user.
 * Stripe's webhook grants the order even if nobody ever lands here, so while
 * a payment is still processing this page just waits a little and says so.
 */

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertCircle, ArrowLeft, CheckCircle2, Clock, Loader2 } from 'lucide-react';
import { CHECKOUT_RETURN_KEY, inr, pricingApi } from '@/lib/pricing';
import s from './return.module.css';

const SESSION_ID = /^cs_(test|live)_[A-Za-z0-9]+$/;
const TRIES = 8;
const GAP_MS = 1500;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Back to wherever checkout started — a path on this site only.
function backTo() {
  try {
    const p = sessionStorage.getItem(CHECKOUT_RETURN_KEY) || '';
    if (p.startsWith('/') && !p.startsWith('//') && !p.startsWith('/pricing/return')) return p;
  } catch {
    /* storage blocked */
  }
  return '/pricing';
}

export default function CheckoutReturn() {
  const [state, setState] = useState({ phase: 'checking' }); // checking · paid · pending · closed · conflict · error
  const [back, setBack] = useState('/pricing');

  useEffect(() => {
    let live = true;
    setBack(backTo());
    const id = new URLSearchParams(window.location.search).get('session_id') || '';
    (async () => {
      if (!SESSION_ID.test(id)) {
        setState({ phase: 'error', message: 'This page needs a checkout reference from Stripe. If you just paid, your order is still applied automatically.' });
        return;
      }
      if (!pricingApi.signedIn()) {
        setState({ phase: 'error', message: 'Sign in to see this order. Your payment is applied to your account either way.' });
        return;
      }
      for (let n = 0; n < TRIES && live; n += 1) {
        let order;
        try {
          order = await pricingApi.stripeConfirm(id);
        } catch (e) {
          if (!live) return;
          if (e.code === 'PAYMENT_PROVIDER_ERROR' && n < TRIES - 1) {
            await wait(GAP_MS);
            continue;
          }
          setState({ phase: 'error', message: e.message });
          return;
        }
        if (!live) return;
        if (order.status === 'paid') return setState({ phase: 'paid', order });
        if (order.status === 'conflict') return setState({ phase: 'conflict', order });
        if (order.status === 'failed' || order.status === 'expired') return setState({ phase: 'closed', order });
        await wait(GAP_MS); // still "created": the payment is processing, or the webhook hasn't landed yet
      }
      if (live) setState({ phase: 'pending' });
    })();
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (state.phase === 'paid' || state.phase === 'closed') {
      try {
        sessionStorage.removeItem(CHECKOUT_RETURN_KEY);
      } catch {
        /* storage blocked */
      }
    }
  }, [state.phase]);

  const { phase, order, message } = state;
  return (
    <main className={s.page}>
      <section className={s.card} aria-live="polite">
        {phase === 'checking' && (
          <>
            <Loader2 className={s.spin} size={34} aria-hidden="true" />
            <h1>Confirming your payment…</h1>
            <p>Checking with Stripe. This usually takes a second or two.</p>
          </>
        )}
        {phase === 'paid' && (
          <>
            <CheckCircle2 className={s.ok} size={38} aria-hidden="true" />
            <h1>Payment received</h1>
            <p>Order #{order.id} is paid and active on your account.</p>
            <ul className={s.lines}>
              {order.lines.map((l, i) => (
                <li key={i}>
                  <span>{l.name}{l.quantity > 1 ? ` × ${l.quantity}` : ''}</span>
                  <span>{inr(l.amount_inr)}</span>
                </li>
              ))}
              <li className={s.tax}>
                <span>GST</span>
                <span>{inr(order.gst_inr)}</span>
              </li>
              <li className={s.total}>
                <span>Total paid</span>
                <span>{inr(order.total_inr)}</span>
              </li>
            </ul>
          </>
        )}
        {phase === 'pending' && (
          <>
            <Clock className={s.warn} size={36} aria-hidden="true" />
            <h1>Payment is processing</h1>
            <p>Stripe hasn’t confirmed it yet. That’s normal for some payment methods. It’s applied to your account automatically as soon as it does, and nothing more is needed from you.</p>
          </>
        )}
        {phase === 'closed' && (
          <>
            <AlertCircle className={s.bad} size={36} aria-hidden="true" />
            <h1>Payment didn’t go through</h1>
            <p>{order.note || 'Nothing was charged for this order.'} You can try again from the same place.</p>
          </>
        )}
        {phase === 'conflict' && (
          <>
            <AlertCircle className={s.warn} size={36} aria-hidden="true" />
            <h1>Paid, but not applied yet</h1>
            <p>{order.note}</p>
          </>
        )}
        {phase === 'error' && (
          <>
            <AlertCircle className={s.bad} size={36} aria-hidden="true" />
            <h1>We couldn’t confirm this here</h1>
            <p>{message}</p>
          </>
        )}
        {phase !== 'checking' && (
          <div className={s.actions}>
            <Link href={back} className={s.primary}>
              <ArrowLeft size={16} aria-hidden="true" /> Back
            </Link>
            <Link href="/settings" className={s.ghost}>
              Billing &amp; orders
            </Link>
          </div>
        )}
      </section>
    </main>
  );
}
