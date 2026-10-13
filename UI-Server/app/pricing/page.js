'use client';

// /pricing — ORION (the CRM & Maintenance side of AakaarIO).
// Prices, plans and add-ons come from the API (app/services/billing.py), so
// this page never disagrees with what checkout actually charges.
//
// The builder's effects (accent glow, glyph field and target cursor) live here
// rather than in the CRM tools, which stay plain. The glyph field and cursor
// follow the same AakaarIO → Settings → Appearance switches as the builder.

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, BadgeCheck, CalendarClock, Check, Lock, Minus, Receipt, ShieldCheck, Sparkles } from 'lucide-react';
import { apiFetch, getToken, loginRedirect } from '@/lib/auth';
import ShellGlyphs from '../prompt-entry/_components/ShellGlyphs';
import TargetCursor from '../prompt-entry/_components/TargetCursor';
import styles from './pricing.module.css';

const BUILDER_PREFS_KEY = 'aakaario:prompt-prefs';

function readEffectPrefs() {
  try {
    const p = JSON.parse(localStorage.getItem(BUILDER_PREFS_KEY) || '{}');
    return { glyphs: p.glyphs !== false, cursor: p.cursor !== false };
  } catch {
    return { glyphs: true, cursor: true };
  }
}

const TRUST = [
  { Icon: Lock, text: 'Secure checkout by Razorpay' },
  { Icon: Receipt, text: 'GST invoice on every INR charge' },
  { Icon: CalendarClock, text: 'Cancel anytime — keep access to the end of the period' },
];

const FAQ = [
  ['Do I need a card for the trial?', 'No. The 14-day trial gives you ORION Basic with no card and no charge. Subscribe whenever you are ready.'],
  ['How is GST handled?', 'INR prices are shown ex-GST; 18% GST is added at checkout and appears on your invoice. USD plans are billed as exports, without GST.'],
  ['What does annual billing save?', 'Annual plans are 20% cheaper than paying monthly, charged once a year.'],
  ['Can I cancel?', 'Yes. Cancelling stops the next renewal; your plan stays active until the end of the period you have paid for.'],
  ['My payment went through but the plan did not change.', 'Payments are confirmed by Razorpay in the background. If money left your account, the plan is applied automatically within a few minutes.'],
];

const MATRIX = [
  ['Leads, contacts, companies', '✓', '✓'],
  ['Deals and sales pipeline', '✓', 'Advanced — multiple pipelines, stage rules, forecasting'],
  ['Tasks and activities', '✓', '✓'],
  ['Reports and dashboards', 'Basic', 'Advanced'],
  ['Workforce management', '10 seats', '20 seats'],
  ['Nova AI', 'Basic · 500 queries/mo', 'Pro · 2,000 queries/mo'],
  ['Intelligence', 'Basic', 'Pro'],
  ['Workflow automation', 'Add-on', '✓ 10,000 runs/mo'],
  ['Git integration', '✓', '✓'],
  ['Google Workspace (Gmail, Calendar, Drive)', '—', '✓'],
  ['Microsoft 365 (Mail, Calendar)', '—', '✓'],
  ['Slack / Jira / Notion', 'Add-on', 'Add-on'],
  ['MCP connectors', 'Add-on', 'Add-on'],
  ['WhatsApp Business connector', 'Add-on', 'Add-on'],
  ['API / webhooks', 'Limited', '✓'],
  ['Data Belt', '—', 'Add-on'],
  ['India consent, erasure and export tools (DPDP)', '✓', '✓'],
  ['Support', 'Email, 24h', 'Priority chat, 4 business hours'],
  ['Maximum users', '25', '60'],
];

const money = (amount, currency) =>
  new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', { style: 'currency', currency, maximumFractionDigits: 0 }).format(amount);

function loadRazorpay() {
  return new Promise((resolve, reject) => {
    if (window.Razorpay) return resolve(window.Razorpay);
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = () => resolve(window.Razorpay);
    script.onerror = () => reject(new Error('Could not load the payment window. Check your connection.'));
    document.body.appendChild(script);
  });
}

function Cell({ value }) {
  if (value === '✓') return <Check size={16} className={styles.yes} aria-label="Included" />;
  if (value === '—') return <Minus size={16} className={styles.no} aria-label="Not available" />;
  return <span>{value}</span>;
}

export default function PricingPage() {
  const [catalog, setCatalog] = useState(null);
  const [me, setMe] = useState(null);
  const [currency, setCurrency] = useState('INR');
  const [cycle, setCycle] = useState('monthly');
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState('');
  const [demo, setDemo] = useState(null);
  const [effects, setEffects] = useState({ glyphs: false, cursor: false });
  const pageRef = useRef(null);

  useEffect(() => {
    setEffects(readEffectPrefs());
    apiFetch('/api/v1/app/billing/plans').then(setCatalog).catch((e) => setError(e.message));
    if (getToken()) apiFetch('/api/v1/app/billing/me').then(setMe).catch(() => {});
  }, []);

  const requireLogin = () => {
    if (getToken()) return true;
    loginRedirect();
    return false;
  };

  const startTrial = async () => {
    if (!requireLogin()) return;
    setBusy('trial');
    setError('');
    try {
      await apiFetch('/api/v1/app/billing/trial', { method: 'POST' });
      window.location.assign('/workspace/crm');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };

  const subscribe = async (plan) => {
    if (!requireLogin()) return;
    setBusy(plan.id);
    setError('');
    try {
      const session = await apiFetch('/api/v1/app/billing/checkout', { method: 'POST', body: { plan: plan.id, cycle, currency } });
      if (session.provider === 'demo') {
        setDemo(session);
        return;
      }
      const Razorpay = await loadRazorpay();
      const rzp = new Razorpay({
        key: session.key_id,
        subscription_id: session.subscription_id,
        name: 'AakaarIO',
        description: `${session.plan_name} · ${cycle}`,
        prefill: session.prefill,
        theme: { color: '#ff6b00' },
        handler: async (response) => {
          try {
            await apiFetch('/api/v1/app/billing/verify', { method: 'POST', body: response });
            window.location.assign('/workspace/crm');
          } catch (e) {
            setError(`${e.message}. If money left your account, it will be applied automatically within a few minutes.`);
          }
        },
        modal: { ondismiss: () => setBusy(null) },
      });
      rzp.open();
    } catch (e) {
      setError(e.message);
      setBusy(null);
    }
  };

  const confirmDemo = async () => {
    try {
      await apiFetch('/api/v1/app/billing/demo-confirm', { method: 'POST', body: { checkout_token: demo.checkout_token } });
      window.location.assign('/workspace/crm');
    } catch (e) {
      setError(e.message);
      setDemo(null);
      setBusy(null);
    }
  };

  const currentPlan = me?.plan;
  return (
    <main ref={pageRef} className={styles.page}>
      <div className={styles.backdrop} aria-hidden="true" />
      {effects.glyphs && <ShellGlyphs rootRef={pageRef} />}
      {effects.cursor && <TargetCursor />}

      <div className={styles.content}>
        <header className={styles.top}>
          <Link href="/prompt-entry" className={styles.back}>← Back to the builder</Link>
          {me && (
            <span className={styles.current}>
              Your plan: <b>{me.plan_name}</b>
              {me.expires_at && ` · until ${new Date(me.expires_at).toLocaleDateString()}`}
              {me.crm && <Link href="/workspace/crm"> · Open CRM →</Link>}
            </span>
          )}
        </header>

        <section className={styles.hero}>
          <span className={styles.kicker}><Sparkles size={14} aria-hidden="true" /> ORION — CRM &amp; Maintenance</span>
          <h1>Run the business behind <span className={styles.accent}>the apps you build</span></h1>
          <p>
            Your customers, deals, tasks and the health of every app you deploy — kept in sync by the
            Maintenance Agent. Start with a free 14-day trial, no card needed.
          </p>
          <div className={styles.toggles} role="group" aria-label="Billing options">
            <div className={styles.segment}>
              {['INR', 'USD'].map((c) => (
                <button key={c} type="button" aria-pressed={currency === c} onClick={() => setCurrency(c)}>{c === 'INR' ? '₹ INR' : '$ USD'}</button>
              ))}
            </div>
            <div className={styles.segment}>
              <button type="button" aria-pressed={cycle === 'monthly'} onClick={() => setCycle('monthly')}>Monthly</button>
              <button type="button" aria-pressed={cycle === 'annual'} onClick={() => setCycle('annual')}>Annual <em>−20%</em></button>
            </div>
          </div>
        </section>

        {error && <p className={styles.error} role="alert">{error}</p>}

        <section className={styles.plans} aria-busy={!catalog}>
          {!catalog && !error && [0, 1].map((i) => (
            <div key={i} className={`${styles.plan} ${styles.skeleton}`} aria-hidden="true">
              <span /><span /><span /><span />
            </div>
          ))}
          {(catalog?.plans || []).map((plan) => {
            const price = plan.prices[currency][cycle];
            const perMonth = cycle === 'annual' ? price.list / 12 : price.list;
            const saving = plan.prices[currency].monthly.list * 12 - plan.prices[currency].annual.list;
            const active = currentPlan === plan.id || (plan.id === 'orion_pro' && currentPlan === 'premium');
            return (
              <article key={plan.id} className={`${styles.plan} ${plan.id === 'orion_pro' ? styles.featured : ''} ${active ? styles.active : ''}`}>
                {active ? (
                  <span className={`${styles.badge} ${styles.badgeActive}`}><BadgeCheck size={13} aria-hidden="true" /> Your plan</span>
                ) : (
                  plan.id === 'orion_pro' && <span className={styles.badge}>Most popular</span>
                )}
                <h2>{plan.name}</h2>
                <p className={styles.tagline}>{plan.tagline}</p>
                <p className={styles.price}>
                  <b>{money(perMonth, currency)}</b>
                  <span>/ month{cycle === 'annual' ? ', billed yearly' : ''}</span>
                </p>
                <p className={styles.fine}>
                  {currency === 'INR' ? `+ 18% GST · ${money(price.total, 'INR')} charged per ${cycle === 'annual' ? 'year' : 'month'}` : `${money(price.total, 'USD')} per ${cycle === 'annual' ? 'year' : 'month'}`}
                </p>
                {cycle === 'annual' && saving > 0 && (
                  <p className={styles.saving}>You save {money(saving, currency)} a year</p>
                )}
                <p className={styles.users}>
                  {plan.users_included} users included · extra {money(plan.extra_user[currency], currency)}/user · up to {plan.max_users}
                </p>
                <ul className={styles.list}>
                  {plan.highlights.map((h) => (
                    <li key={h}><Check size={15} aria-hidden="true" />{h}</li>
                  ))}
                </ul>
                <div className={styles.ctas}>
                  {active ? (
                    <Link href="/workspace/crm" className={styles.primary}>Open CRM <ArrowRight size={16} aria-hidden="true" /></Link>
                  ) : (
                    <button type="button" className={styles.primary} disabled={!!busy} onClick={() => subscribe(plan)}>
                      {busy === plan.id ? 'Opening checkout…' : `Subscribe to ${plan.name.replace('ORION ', '')}`}
                      <ArrowRight size={16} aria-hidden="true" />
                    </button>
                  )}
                  {plan.id === 'orion_basic' && (me ? me.trial_available : true) && !active && (
                    <button type="button" className={styles.secondary} disabled={!!busy} onClick={startTrial}>
                      {busy === 'trial' ? 'Starting…' : 'Start 14-day free trial — no card'}
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </section>

        <ul className={styles.trust}>
          {TRUST.map(({ Icon, text }) => (
            <li key={text}><Icon size={15} aria-hidden="true" />{text}</li>
          ))}
        </ul>

        <p className={styles.enterprise}>
          More than 60 users, SLA, SSO, audit logs or Data Belt at scale? <a href="mailto:sales@aakaar.io?subject=Aakaario%20Enterprise">Talk to us about Aakaario Enterprise</a>.
        </p>

        <section className={styles.block}>
          <h2>Compare plans</h2>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead><tr><th scope="col">Feature</th><th scope="col">ORION Basic</th><th scope="col" className={styles.proCol}>ORION Pro</th></tr></thead>
              <tbody>
                {MATRIX.map(([feature, basic, pro]) => (
                  <tr key={feature}><th scope="row">{feature}</th><td><Cell value={basic} /></td><td className={styles.proCol}><Cell value={pro} /></td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className={styles.block}>
          <h2>Add-ons</h2>
          <p className={styles.note}>Add-ons are enabled by our team for now — <a href="mailto:sales@aakaar.io?subject=ORION%20add-on">ask for one</a>. Prices ex-GST.</p>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead><tr><th scope="col">Add-on</th><th scope="col">Price</th><th scope="col">What you get</th><th scope="col">For</th></tr></thead>
              <tbody>
                {(catalog?.add_ons || []).map((a) => (
                  <tr key={a.name}><th scope="row">{a.name}</th><td>{a.price}</td><td>{a.detail}</td><td>{a.for}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className={styles.block}>
          <h2>Questions</h2>
          <div className={styles.faq}>
            {FAQ.map(([q, a]) => (
              <details key={q}>
                <summary>{q}</summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
          <p className={styles.secure}><ShieldCheck size={15} aria-hidden="true" /> Card and UPI details go straight to Razorpay — AakaarIO never sees or stores them.</p>
        </section>
      </div>

      {demo && (
        <div className={styles.modalBack} role="dialog" aria-modal="true" aria-labelledby="demo-title">
          <div className={styles.modal}>
            <h2 id="demo-title">Demo checkout</h2>
            <p>
              Payments aren&apos;t connected on this server yet (no Razorpay keys), so this is a demo:
              <b> no money is charged</b>. {demo.plan_name} — {money(demo.price.total, demo.price.currency)} per {demo.price.cycle === 'annual' ? 'year' : 'month'}.
            </p>
            <div className={styles.ctas}>
              <button type="button" className={styles.primary} onClick={confirmDemo}>Activate (demo)</button>
              <button type="button" className={styles.secondary} onClick={() => { setDemo(null); setBusy(null); }}>Cancel</button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
