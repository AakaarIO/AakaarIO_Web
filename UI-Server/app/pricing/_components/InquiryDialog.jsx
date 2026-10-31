'use client';

/**
 * The one flow behind every paid CTA until online checkout exists:
 *   request_access   Starter / Pro / Max — we set the plan up for you
 *   waitlist         Builder — in pricing review
 *   sales            Enterprise / Ecosystem — a quote
 *   addon_quote      a Data Belt configuration — scoped from your workload
 *   addon_request    add-ons, while online payment isn't switched on
 * Submits a real request (POST /pricing/inquiries); nothing pretends to take a payment.
 */

import { useEffect, useRef, useState } from 'react';
import { Check, X } from 'lucide-react';
import { pricingApi } from '@/lib/pricing';
import { PriceLine } from './PlanCards';
import s from '../pricing.module.css';
import { useSingleFlight } from '@/lib/singleFlight';

const COPY = {
  request_access: { title: (p) => `Get ${p.name}`, lead: 'Online checkout isn’t live yet. Tell us where to reach you and we’ll set up your plan and send a GST invoice.', send: 'Request access' },
  waitlist: { title: () => 'Join the Builder waitlist', lead: 'Builder is in pricing review — its price, credits and limits may change before launch. Join the waitlist and we’ll tell you when it opens.', send: 'Join the waitlist' },
  sales: { title: (p) => `Talk to us about ${p.name}`, lead: 'Enterprise and Ecosystem are quoted for your team: users, connectors, AI usage, data volume, infrastructure and SLA.', send: 'Send to sales' },
  addon_quote: {
    title: (p) => `Configure ${p.name}`,
    lead: 'Data Belt is priced from your workload. Tell us about your data and we’ll send a quote — nothing is charged now.',
    send: 'Request a quote',
  },
  addon_request: {
    title: () => 'Request these add-ons',
    lead: 'Online payment isn’t switched on yet. We’ll set these add-ons up on your account and send a GST invoice — nothing is charged now.',
    send: 'Send request',
  },
};
const INTERESTS = ['ORION CRM', 'Nova AI', 'Data Belt', 'Dedicated infrastructure', 'Enterprise SLA', 'Custom architecture'];

/** `plan` for plan CTAs; `request` ({ kind, name, interests, summary }) for add-on quotes and requests. */
export default function InquiryDialog({ plan, request, currency, interval, onClose }) {
  const kind = request?.kind || plan.cta.action;
  const target = request || plan;
  const copy = COPY[kind];
  const [form, setForm] = useState({ name: '', email: '', company: '', team_size: '', interests: [], message: '' });
  const [state, setState] = useState({ busy: false, error: null, done: null });
  const dialogRef = useRef(null);
  const firstRef = useRef(null);

  // focus in, Escape out, focus back to the trigger on close
  useEffect(() => {
    const prev = document.activeElement;
    firstRef.current?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'Tab' && dialogRef.current) {
        const f = [...dialogRef.current.querySelectorAll('button, input, select, textarea, a[href]')].filter((el) => !el.disabled);
        if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) {
          e.preventDefault();
          f[f.length - 1].focus();
        } else if (!e.shiftKey && document.activeElement === f[f.length - 1]) {
          e.preventDefault();
          f[0].focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      prev?.focus?.();
    };
  }, [onClose]);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const toggleInterest = (i) => setForm((f) => ({ ...f, interests: f.interests.includes(i) ? f.interests.filter((x) => x !== i) : [...f.interests, i] }));

  const single = useSingleFlight();
  const submit = async (e) => {
    e.preventDefault();
    setState({ busy: true, error: null, done: null });
    try {
      const body = request ? { ...form, kind, currency: 'INR', interval: 'month', interests: request.interests } : { kind, plan_id: plan.id, currency, interval, ...form };
      const r = await pricingApi.inquiry(body);
      setState({ busy: false, error: null, done: r });
    } catch (err) {
      setState({ busy: false, error: err.message, done: null });
    }
  };

  return (
    <div className={s.backdrop} onMouseDown={(e) => e.target === e.currentTarget && onClose()} role="presentation">
      <div ref={dialogRef} className={s.dialog} role="dialog" aria-modal="true" aria-labelledby="inquiry-title">
        <button type="button" className={s.close} onClick={onClose} aria-label="Close">
          <X size={16} />
        </button>
        {state.done ? (
          <div className={s.done} role="status">
            <span className={s.doneIcon}>
              <Check size={20} />
            </span>
            <h2 id="inquiry-title">{kind === 'waitlist' ? 'You’re on the list' : 'Request received'}</h2>
            <p>
              We’ll reply to <b>{form.email}</b>
              {kind === 'sales' || kind === 'addon_quote'
                ? ' to scope it with you.'
                : kind === 'waitlist'
                  ? ' when Builder opens.'
                  : kind === 'addon_request'
                    ? ' to set up your add-ons.'
                    : ' to set up your plan.'}{' '}
              Reference #{state.done.id}.
            </p>
            <button type="button" className={s.secondary} onClick={onClose}>
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={(e) => single(submit, e)}>
            <h2 id="inquiry-title">{copy.title(target)}</h2>
            <p className={s.dialogLead}>{copy.lead}</p>
            {request ? (
              request.summary
            ) : (
              <div className={s.dialogPlan}>
                <b>{plan.name}</b>
                <PriceLine plan={plan} currency={currency} interval={interval} large={false} />
              </div>
            )}
            <div className={s.formGrid}>
              <label className={s.field}>
                <span>Name</span>
                <input ref={firstRef} required minLength={2} maxLength={120} value={form.name} onChange={set('name')} autoComplete="name" />
              </label>
              <label className={s.field}>
                <span>Work email</span>
                <input required type="email" maxLength={200} value={form.email} onChange={set('email')} autoComplete="email" />
              </label>
              <label className={s.field}>
                <span>Company{kind === 'sales' || kind === 'addon_quote' ? '' : ' (optional)'}</span>
                <input required={kind === 'sales' || kind === 'addon_quote'} maxLength={160} value={form.company} onChange={set('company')} autoComplete="organization" />
              </label>
              <label className={s.field}>
                <span>Team size (optional)</span>
                <select value={form.team_size} onChange={set('team_size')}>
                  <option value="">—</option>
                  {['Just me', '2–10', '11–50', '51–200', '200+'].map((o) => (
                    <option key={o}>{o}</option>
                  ))}
                </select>
              </label>
            </div>
            {kind === 'sales' && (
              <fieldset className={s.interests}>
                <legend>What do you need?</legend>
                {INTERESTS.map((i) => (
                  <label key={i}>
                    <input type="checkbox" checked={form.interests.includes(i)} onChange={() => toggleInterest(i)} /> {i}
                  </label>
                ))}
              </fieldset>
            )}
            <label className={s.field}>
              <span>Anything we should know? (optional)</span>
              <textarea rows={3} maxLength={2000} value={form.message} onChange={set('message')} />
            </label>
            {state.error && (
              <p className={s.formError} role="alert">
                {state.error}
              </p>
            )}
            <div className={s.dialogActions}>
              <button type="button" className={s.textBtn} onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className={s.primary} disabled={state.busy}>
                {state.busy ? 'Sending…' : copy.send}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
