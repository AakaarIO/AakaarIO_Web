'use client';

/**
 * EstimateChip — "≈ 9 credits" next to a prompt: what running it will likely
 * cost, from the credit engine's estimate (debounced; reserves nothing).
 * The tooltip gives the most that will be held while it runs. Hidden when
 * signed out or before there's anything to estimate.
 */

import { useEffect, useRef, useState } from 'react';
import { Coins } from 'lucide-react';
import { creditsApi } from '@/lib/credits';
import { authToken } from '@/lib/sitehost';
import s from './CreditsPill.module.css';

export default function EstimateChip({ action, prompt, className = '' }) {
  const [est, setEst] = useState(null);
  const ctrl = useRef(null);

  useEffect(() => {
    const text = (prompt || '').trim();
    if (!authToken() || text.length < 3) {
      const t = setTimeout(() => setEst(null), 0);
      return () => clearTimeout(t);
    }
    const t = setTimeout(async () => {
      ctrl.current?.abort();
      const c = new AbortController();
      ctrl.current = c;
      try {
        setEst(await creditsApi.estimate(action, text, 0, c.signal));
      } catch {
        /* an estimate is a hint: stay quiet if it can't be fetched */
      }
    }, 700);
    return () => clearTimeout(t);
  }, [action, prompt]);

  if (!est) return null;
  const short = est.maxCredits > est.availableCredits;
  return (
    <span
      className={`${s.chip} ${className}`}
      data-low={short ? 'true' : undefined}
      title={`Usually about ${est.estimatedCredits} credits (${est.complexity.toLowerCase().replace('_', ' ')} ${est.taskType.toLowerCase()}). Up to ${est.maxCredits} are held while it runs; only what it uses is charged.${short ? ' You don’t have enough credits for this.' : ''}`}
    >
      <Coins size={12} aria-hidden="true" />≈ {est.estimatedCredits} credit{est.estimatedCredits === 1 ? '' : 's'}
    </span>
  );
}
