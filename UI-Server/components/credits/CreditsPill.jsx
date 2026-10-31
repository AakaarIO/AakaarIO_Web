'use client';

/**
 * CreditsPill — the signed-in user's credit balance, live.
 *
 * Idle:     "488 credits"
 * Working:  "488 · 15 held" with a pulse while an AI step runs (the API holds
 *           the step's maximum budget up front)
 * Charged:  "−2" flashes when the step settles, then the new balance
 *
 * Opens Settings → Credits for the full history and receipts.
 */

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Coins } from 'lucide-react';
import { installCreditsWatcher, refreshCredits, subscribeCredits } from '@/lib/creditsLive';
import s from './CreditsPill.module.css';

const num = (n) => Number(n || 0).toLocaleString('en-IN');

export default function CreditsPill({ className = '' }) {
  const [c, setC] = useState(null);
  const [flash, setFlash] = useState(null);

  useEffect(() => {
    installCreditsWatcher();
    const off = subscribeCredits(setC);
    refreshCredits();
    const onFocus = () => refreshCredits();
    window.addEventListener('focus', onFocus);
    return () => {
      off();
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  const charge = c?.lastCharge;
  useEffect(() => {
    if (!charge) return undefined;
    const show = setTimeout(() => setFlash(charge), 0);
    const hide = setTimeout(() => setFlash(null), 2600);
    return () => {
      clearTimeout(show);
      clearTimeout(hide);
    };
  }, [charge]);

  if (!c || c.available == null) return null;
  const working = c.inFlight > 0 || c.reserved > 0;
  const low = c.available < 20;

  return (
    <Link
      href="/settings#credits"
      className={`${s.pill} ${className}`}
      data-working={working ? 'true' : undefined}
      data-low={low ? 'true' : undefined}
      aria-live="polite"
      title={working ? 'An AI step is running — its maximum cost is held, and only what it really uses is charged.' : 'Your AI credits — open for usage and receipts'}
    >
      <Coins size={15} aria-hidden="true" />
      <b>{num(c.available)}</b>
      <span className={s.unit}>credits</span>
      {c.reserved > 0 && <span className={s.held}>· {num(c.reserved)} held</span>}
      {flash && (
        <span key={flash.at} className={s.flash}>
          {flash.credits > 0 ? `−${num(flash.credits)}` : 'free'}
        </span>
      )}
    </Link>
  );
}
