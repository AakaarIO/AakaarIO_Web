'use client';

/**
 * /workspace/orion-plan — buy ORION on its own: Basic or Pro for a whole
 * company, by the month or the year, at one price with GST inside. ORION's Plans
 * page links here (?plan=orion_pro&per=month); so do /workspace/crm and /pricing#orion.
 *
 * It opens ORION only; the AakaarIO plan and credits stay as they are. What can
 * be bought, today's price and every refusal come from the server
 * (API-Server/app/billing/checkout.py → orion_offers), never from this page.
 */

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertCircle, ArrowLeft, ArrowRight, Check, Loader2, ShieldCheck } from 'lucide-react';
import { setNext } from '@/lib/authReturn';
import { friendlyError } from '@/lib/friendlyError';
import { CRM_PATH, ORION_PLAN_PATH, orionApi } from '@/lib/orion';
import { inr, payOrder, pricingApi } from '@/lib/pricing';
import c from '../crm/crm.module.css';
import s from './plan.module.css';

const INCLUDES = {
  orion_basic: ['Leads, deals, tasks and reports', 'Nova AI: 500 questions a month', 'Email support, reply within 24 hours'],
  orion_pro: ['Everything in Basic', 'Nova AI: 2,000 questions a month', 'Automation: 10,000 runs a month', 'Google Workspace and Microsoft 365', 'Priority chat support'],
};
// the API's dates are UTC without a marker
const day = (iso) => new Date(`${iso}Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
const ACTION = { new: 'Pay', renewal: 'Renew for', upgrade: 'Upgrade for', switch: 'Pay' };
const PERIODS = [
  ['month', 'Monthly'],
  ['year', 'Yearly, 2 months free'],
];

function Standing({ data }) {
  if (data.bought?.until) {
    return (
      <p className={s.standing}>
        Your company has <b>{data.bought.name}</b>, paid until <b>{day(data.bought.until)}</b>.
      </p>
    );
  }
  if (data.included) {
    return (
      <p className={s.standing}>
        Your AakaarIO {data.aakaario_plan_name} plan already includes <b>{data.included === 'orion_pro' ? 'ORION Pro' : 'ORION Basic'}</b>.
      </p>
    );
  }
  return null;
}

function Bill({ offer, per, quote }) {
  const line = quote.lines[0];
  return (
    <dl className={s.bill}>
      <dt>{offer.name}, {per === 'month' ? '1 month (30 days)' : '1 year'}</dt>
      <dd>{inr(line.list_inr)}</dd>
      {line.credit_inr > 0 && (
        <>
          <dt>Unused days on your current plan</dt>
          <dd>−{inr(line.credit_inr)}</dd>
        </>
      )}
      <dt className={s.total}>You pay</dt>
      <dd className={s.total}>{inr(quote.total_inr)}</dd>
      <dt className={s.small}>GST included in this price</dt>
      <dd className={s.small}>{inr(quote.gst_inr)}</dd>
    </dl>
  );
}

export default function OrionPlanPage() {
  // loading · signedout · problem · ready · paid · held
  const [phase, setPhase] = useState('loading');
  const [data, setData] = useState(null);
  const [who, setWho] = useState(null);
  const [pick, setPick] = useState(null);
  const [per, setPer] = useState('year');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    setError('');
    setPhase('loading');
    if (!pricingApi.signedIn()) {
      setPhase('signedout');
      return;
    }
    try {
      const [offers, st] = await Promise.all([pricingApi.orionOffers(), orionApi.status()]);
      const q = new URLSearchParams(window.location.search);
      const term = ['month', 'year'].includes(q.get('per')) ? q.get('per') : offers.bought?.interval || 'year';
      // the plan asked for, even if it can't be bought now: the page says why
      const first = offers.offers.find((o) => o.id === q.get('plan')) || offers.offers.find((o) => o.terms[term].quote) || offers.offers[0];
      setPer(term);
      setData(offers);
      setWho(st.account);
      setPick(first.id);
      setPhase('ready');
    } catch (e) {
      if (e.status === 401) setPhase('signedout');
      else {
        setError(friendlyError(e));
        setPhase('problem');
      }
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  const offer = data?.offers.find((o) => o.id === pick);
  const term = offer?.terms[per];
  const quote = term?.quote;

  const buy = async () => {
    setBusy(true);
    setError('');
    try {
      const paid = await payOrder(await pricingApi.orionOrder(pick, per), { name: who?.name, email: who?.email });
      if (paid.status === 'paid') {
        setData(await pricingApi.orionOffers().catch(() => data));
        setPhase('paid');
      } else {
        setNote(paid.note);
        setPhase('held');
      }
    } catch (e) {
      setError(e.message);
    }
    setBusy(false);
  };

  return (
    <div className={`${c.page} ${s.page}`} data-phase="signin">
      <div className={c.sky} aria-hidden="true" />
      <header className={c.top}>
        <Link href={CRM_PATH} className={c.back}>
          <ArrowLeft size={15} aria-hidden="true" /> ORION
        </Link>
      </header>
      <main className={s.main}>
        <div className={c.card} aria-live="polite">
          {phase === 'loading' && <p className={s.standing}>Loading ORION plans…</p>}

          {phase === 'signedout' && (
            <>
              <h1 className={c.title}>Sign in to get ORION</h1>
              <p className={s.lead}>ORION uses your AakaarIO account. Sign in, or create one, and you’ll come straight back here.</p>
              <Link href="/login" className={c.primary} onClick={() => setNext(ORION_PLAN_PATH + window.location.search)}>
                Sign in
              </Link>
            </>
          )}

          {phase === 'problem' && (
            <>
              <h1 className={c.title}>We couldn’t load the plans</h1>
              <p className={s.lead} role="alert">{error}</p>
              <button type="button" className={c.primary} onClick={load}>Try again</button>
            </>
          )}

          {phase === 'paid' && (
            <>
              <h1 className={c.title}>
                <Check size={22} aria-hidden="true" style={{ verticalAlign: '-3px' }} /> {data.bought?.name || offer.name} is yours
              </h1>
              <p className={s.lead}>
                Payment confirmed.{data.bought?.until ? ` ORION is paid until ${day(data.bought.until)}.` : ''} Open ORION now to switch the new plan on for your whole company.
              </p>
              <Link href={CRM_PATH} className={c.primary}>
                Open ORION <ArrowRight size={16} aria-hidden="true" />
              </Link>
            </>
          )}

          {phase === 'held' && (
            <>
              <h1 className={c.title}>Paid, but not applied yet</h1>
              <p className={s.lead}>{note}</p>
              <Link href="/settings#billing" className={c.primary}>See your orders</Link>
            </>
          )}

          {phase === 'ready' && (
            <>
              <h1 className={c.title}>ORION for your company</h1>
              <p className={s.lead}>One payment covers your whole company. The price includes GST, and nothing renews by itself.</p>
              <Standing data={data} />

              <div className={s.periods} role="group" aria-label="Pay by">
                {PERIODS.map(([id, label]) => (
                  <button key={id} type="button" aria-pressed={per === id} disabled={busy} onClick={() => { setPer(id); setError(''); }}>
                    {label}
                  </button>
                ))}
              </div>
              <div className={s.plans} role="group" aria-label="ORION plan">
                {data.offers.map((o) => (
                  <button key={o.id} type="button" aria-pressed={pick === o.id} className={s.plan} disabled={busy} onClick={() => { setPick(o.id); setError(''); }}>
                    <span className={s.name}>{o.name}</span>
                    <span className={s.price}>
                      {inr(o.terms[per].price_inr)} <small>a {per}</small>
                    </span>
                    <span className={s.people}>{o.users} people included</span>
                    {INCLUDES[o.id].map((x) => (
                      <span key={x} className={s.item}>
                        <Check size={14} aria-hidden="true" /> {x}
                      </span>
                    ))}
                  </button>
                ))}
              </div>

              {quote ? (
                <Bill offer={offer} per={per} quote={quote} />
              ) : (
                <p className={c.notice} role="status">
                  <AlertCircle size={15} aria-hidden="true" />
                  <span>{term.blocked.message}</span>
                </p>
              )}
              {quote && !data.payments && (
                <p className={c.notice} data-tone="warn" role="status">
                  <AlertCircle size={15} aria-hidden="true" />
                  <span>Online payment isn’t switched on yet, so this can’t be paid here. Nothing will be charged.</span>
                </p>
              )}
              {error && (
                <p className={c.error} role="alert">
                  <AlertCircle size={14} aria-hidden="true" />
                  {error}
                </p>
              )}
              {quote && (
                <button type="button" className={c.primary} onClick={buy} disabled={busy || !data.payments}>
                  {busy && <Loader2 size={16} className={c.spin} aria-hidden="true" />}
                  {busy ? 'Opening secure payment…' : `${ACTION[quote.lines[0].mode]} ${inr(quote.total_inr)}`}
                </button>
              )}
              <p className={s.who}>
                Buying for <b>{who.email}</b>. This account is the Owner of its ORION workspace. If your company already uses ORION, ask its Owner to renew or upgrade instead.
              </p>
              <p className={c.fine}>
                <ShieldCheck size={13} aria-hidden="true" />
                Paid through Razorpay: UPI, cards or netbanking. This opens ORION only; building apps in AakaarIO needs its own plan.
              </p>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
