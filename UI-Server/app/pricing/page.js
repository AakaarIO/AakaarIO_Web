'use client';

/**
 * /pricing — AakaarIO plans: Start → Starter → Builder → Pro → Max →
 * Enterprise → Ecosystem.
 *
 * Every price, credit, feature, add-on and policy comes from the versioned
 * price book (API-Server/app/billing) — the four billing variants (INR/USD ×
 * monthly/annual) are fetched once, so the toggles switch instantly.
 *
 * CTAs do real things: Start → sign up (or Build when signed in); paid plans
 * → a stored access request, Builder → the waitlist, Enterprise/Ecosystem →
 * a sales quote. Add-ons and extra credits check out through Razorpay, and are
 * granted only after the server verifies the payment; Data Belt is quoted.
 */

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, RefreshCw } from 'lucide-react';
import { DotGridCards } from '@/components/common/DotGridSkeleton';
import { inr, payOrder, pricingApi } from '@/lib/pricing';
import BrandWordmark from '../prompt-entry/_components/BrandWordmark';
import CompareMatrix from './_components/CompareMatrix';
import CreditEstimator from './_components/CreditEstimator';
import InquiryDialog from './_components/InquiryDialog';
import { PlanCard, WideCard } from './_components/PlanCards';
import CreditTopup from './_components/CreditTopup';
import { DataBelt, DevCost, Faq, Orion } from './_components/Sections';
import UniversalAddons from './_components/UniversalAddons';
import s from './pricing.module.css';

const PREF_KEY = 'aakaario:pricing-view';

function Toggle({ label, value, options, onChange }) {
  return (
    <div className={s.toggle} role="radiogroup" aria-label={label}>
      {options.map(([v, text, extra]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)}>
          {text}
          {extra && <span className={s.save}>{extra}</span>}
        </button>
      ))}
    </div>
  );
}

function Section({ id, kicker, title, lead, children }) {
  return (
    <section id={id} className={s.section} aria-labelledby={`${id}-title`}>
      <header className={s.sectionHead}>
        {kicker && <span className={s.kicker}>{kicker}</span>}
        <h2 id={`${id}-title`}>{title}</h2>
        {lead && <p>{lead}</p>}
      </header>
      {children}
    </section>
  );
}

export default function PricingPage() {
  const router = useRouter();
  const [books, setBooks] = useState(null);
  const [error, setError] = useState(null);
  const [currency, setCurrency] = useState('INR');
  const [interval, setBilling] = useState('month');
  const [inquiry, setInquiry] = useState(null);
  const [addonRequest, setAddonRequest] = useState(null);
  const [focusPlan, setFocusPlan] = useState(null);
  const [signedIn, setSignedIn] = useState(false);
  const [currentPlan, setCurrentPlan] = useState(null);
  const [busyPlan, setBusyPlan] = useState(null);
  const [notice, setNotice] = useState(null);
  // a result message goes away by itself (an error stays until dismissed)
  useEffect(() => {
    if (!notice || notice.kind === 'error') return undefined;
    const t = setTimeout(() => setNotice(null), 9000);
    return () => clearTimeout(t);
  }, [notice]);

  const load = useCallback(async (signal) => {
    setError(null);
    try {
      setBooks(await pricingApi.allBooks(signal));
    } catch (e) {
      if (e?.name !== 'AbortError') setError(e);
    }
  }, []);

  useEffect(() => {
    const ctl = new AbortController();
    const t = setTimeout(() => {
      try {
        const saved = JSON.parse(localStorage.getItem(PREF_KEY) || 'null');
        if (saved?.currency) setCurrency(saved.currency);
        if (saved?.interval) setBilling(saved.interval);
      } catch {
        /* storage blocked */
      }
      const isIn = pricingApi.signedIn();
      setSignedIn(isIn);
      if (isIn) pricingApi.me().then((m) => setCurrentPlan(m.plan)).catch(() => {});
      load(ctl.signal);
    }, 0);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [load]);

  useEffect(() => {
    try {
      localStorage.setItem(PREF_KEY, JSON.stringify({ currency, interval }));
    } catch {
      /* storage blocked */
    }
  }, [currency, interval]);

  const book = books?.[`${currency}:${interval}`];
  const plan = (id) => book?.plans.find((p) => p.id === id);

  // Choosing a plan: not signed in → create an account / sign in, then come straight back and
  // choose it. Signed in → the server activates it (no gateway yet) or returns a payment order
  // (gateway live); a paid plan only becomes active once its payment is verified.
  const choose = async (p, iv = interval) => {
    if (!pricingApi.signedIn()) {
      const next = `/pricing?select=${encodeURIComponent(p.id)}&interval=${iv}`;
      router.push(`/signup?next=${encodeURIComponent(next)}`);
      return;
    }
    setBusyPlan(p.id);
    setNotice(null);
    try {
      const r = await pricingApi.choosePlan(p.id, iv);
      if (r.mode === 'payment') await payOrder(r.checkout);
      const m = await pricingApi.me();
      setCurrentPlan(m.plan);
      setNotice({ kind: 'ok', text: r.mode === 'unchanged' ? `${p.name} is already your plan.` : `${p.name} is now your plan.` });
    } catch (e) {
      if (e?.code === 'SALES_ONLY') setInquiry(p);
      else if (e?.code === 'DISMISSED') setNotice({ kind: 'info', text: e.message });
      else setNotice({ kind: 'error', text: e?.message || 'Couldn’t change your plan. Please try again.' });
    } finally {
      setBusyPlan(null);
    }
  };
  const act = (p) => choose(p);
  const talkToSales = (p) => setInquiry(p);

  // Back from sign-up / sign-in with ?select=<plan>: choose it now.
  useEffect(() => {
    if (!books || !pricingApi.signedIn()) return;
    const q = new URLSearchParams(window.location.search);
    const id = q.get('select');
    const p = id && books[`${currency}:${interval}`]?.plans.find((x) => x.id === id);
    if (!p) return;
    window.history.replaceState(null, '', '/pricing');
    choose(p, q.get('interval') === 'year' ? 'year' : 'month');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [books]);
  // Data Belt → a quote, scoped from the workload; its pricing drivers are explained up front
  const configure = (a) => {
    const cfg = book.data_belt.find((d) => d.id === a.config);
    setAddonRequest({
      kind: 'addon_quote',
      name: a.name,
      interests: [a.id],
      summary: (
        <div className={s.dialogSummary}>
          <b>
            {a.name} · {a.from ? 'from ' : 'reference '}
            {inr(a.price_inr)}/month
          </b>
          {cfg && (
            <small>
              {cfg.volume} stored · {cfg.connectors} connectors · {cfg.runs} · {cfg.cdc ? 'CDC' : 'no CDC'} · {cfg.streaming ? 'streaming' : 'no streaming'}
            </small>
          )}
          <small>Priced on: {book.data_belt_drivers.join(', ').toLowerCase()}.</small>
        </div>
      ),
    });
  };
  const requestAddons = ({ interests, lines, total }) => {
    const byId = Object.fromEntries(book.addons.map((a) => [a.id, a]));
    setAddonRequest({
      kind: 'addon_request',
      name: 'add-ons',
      interests,
      summary: (
        <div className={s.dialogSummary}>
          <b>{lines.map((l) => `${byId[l.addon_id].name}${byId[l.addon_id].per_app ? ` (${l.app_ids.length} apps)` : l.quantity > 1 ? ` × ${l.quantity}` : ''}`).join(', ')}</b>
          {total && (
            <small>
              {inr(total.recurring_inr)}/month + GST {inr(total.gst_inr)} = {inr(total.total_inr)}
            </small>
          )}
        </div>
      ),
    });
  };
  const compare = (id) => {
    setFocusPlan(id);
    document.getElementById('compare')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className={s.page}>
      <header className={s.top}>
        <Link href="/" className={s.brand} aria-label="Aakaar.io home">
          <BrandWordmark />
        </Link>
        <nav className={s.topNav} aria-label="Main">
          <Link href="/templates">Templates</Link>
          <Link href="/gallery">Gallery</Link>
          <Link href="/pricing" aria-current="page">
            Pricing
          </Link>
        </nav>
        <Link href={signedIn ? '/prompt-entry' : '/login'} className={s.topCta}>
          {signedIn ? 'Open Build' : 'Sign in'}
        </Link>
      </header>

      <main>
        {/* A — hero */}
        <section className={s.hero}>
          <h1>
            From idea to production. <span>Without an engineering team.</span>
          </h1>
          <p>Choose the right level of AI-powered software development, deployment, and ongoing operations for your workflow.</p>
          <div className={s.controls}>
            <Toggle label="Billing" value={interval} onChange={setBilling} options={[['month', 'Monthly'], ['year', 'Annual', 'Save 20%']]} />
            <Toggle label="Currency" value={currency} onChange={setCurrency} options={[['INR', '₹ INR'], ['USD', '$ USD']]} />
          </div>
          <p className={s.taxNote}>
            Prices exclude applicable taxes{currency === 'INR' ? ' — 18% GST is added for customers in India' : ''}.{interval === 'year' ? ' Annual plans are billed once a year; the monthly figure is the equivalent.' : ''}
          </p>
          {notice && (
            <div className={`${s.notice} ${notice.kind === 'error' ? s.noticeError : notice.kind === 'ok' ? s.noticeOk : ''}`} role={notice.kind === 'error' ? 'alert' : 'status'}>
              <span>{notice.text}</span>
              {notice.kind === 'ok' && <Link href="/prompt-entry">Start building →</Link>}
              <button type="button" className={s.noticeClose} onClick={() => setNotice(null)} aria-label="Dismiss">×</button>
            </div>
          )}
        </section>

        {error && !book && (
          <div className={s.errorBox} role="alert">
            <p>{error.message}</p>
            <button type="button" className={s.secondary} onClick={() => load()}>
              <RefreshCw size={15} aria-hidden="true" /> Try again
            </button>
          </div>
        )}

        {!book && !error && (
          <div className={s.loading} aria-busy="true" aria-label="Loading prices">
            <DotGridCards count={4} />
          </div>
        )}

        {book && (
          <>
            {/* B — self-serve */}
            <section className={s.cardsSection} aria-label="Self-serve plans">
              <div className={s.cards}>
                {book.self_serve.map((id) => (
                  <PlanCard key={id} plan={plan(id)} currency={currency} interval={interval} featured={id === 'pro'} onAction={act} onCompare={compare} currentPlan={currentPlan} busyPlan={busyPlan} />
                ))}
              </div>
            </section>

            {/* C — advanced and business */}
            <Section id="advanced" kicker="Advanced and business" title="When you need more" lead="Higher usage and advanced operations on Max; the business platform on Enterprise and Ecosystem.">
              <div className={s.wideList}>
                <WideCard plan={plan('max')} currency={currency} interval={interval} onAction={act} onSales={talkToSales} kicker="Advanced AakaarIO" currentPlan={currentPlan} busyPlan={busyPlan} />
                <WideCard plan={plan('enterprise')} currency={currency} interval={interval} onAction={act} onSales={talkToSales} kicker="AakaarIO + ORION" currentPlan={currentPlan} busyPlan={busyPlan} />
                <WideCard plan={plan('ecosystem')} currency={currency} interval={interval} onAction={act} onSales={talkToSales} kicker="Complete AakaarIO ecosystem" currentPlan={currentPlan} busyPlan={busyPlan} />
              </div>
            </Section>

            {/* D — credits */}
            <Section id="credits" kicker="AI credits" title="What can you build with credits?" lead="Credits measure AI workload, not money. Pick a plan and a typical month to see roughly where you’d land.">
              <CreditEstimator book={book} />
            </Section>

            {/* E — comparison */}
            <Section id="compare" kicker="Compare" title="Every plan, side by side" lead="Open a category to compare. Limited features say exactly what the limit is.">
              <CompareMatrix book={book} focusPlan={focusPlan} />
            </Section>

            {/* F — add-ons */}
            <Section id="addons" kicker="Add-ons" title="Universal Add-ons" lead="Extend your AakaarIO workspace with the capabilities you need, whenever you need them.">
              {book.addon_categories ? (
                <UniversalAddons book={book} signedIn={signedIn} onRequest={requestAddons} onConfigure={configure} />
              ) : (
                <p className={s.disclaimer}>Add-on checkout needs the updated API server — restart it to load the add-on catalogue.</p>
              )}
              <h3 className={s.subhead}>Data Belt configurations</h3>
              <DataBelt book={book} />
            </Section>

            <Section id="extra-credits" kicker="Extra credits" title="Buy extra credits" lead="Run out before your month does? Top up at your plan’s own per-credit rate — separate from add-ons and charged once.">
              {book.credit_topup ? (
                <CreditTopup book={book} signedIn={signedIn} />
              ) : (
                <p className={s.disclaimer}>Credit top-ups need the updated API server — restart it to load the rates.</p>
              )}
            </Section>

            {/* G — ORION */}
            <Section id="orion" kicker="ORION" title="ORION and AakaarIO" lead="ORION is AakaarIO’s business-operations layer — CRM, Nova AI, Workforce, Intelligence and Automation. It comes with Enterprise and Ecosystem, and teams that only need the CRM can start standalone.">
              <Orion book={book} />
            </Section>

            {/* H — developer cost */}
            <Section id="value" kicker="Value" title="Compared with hiring" lead="An illustration of where production-oriented AI development sits against a developer’s annual cost.">
              <DevCost book={book} currency={currency} />
            </Section>

            {/* I — FAQ */}
            <Section id="faq" kicker="FAQ" title="Questions, answered">
              <Faq book={book} />
            </Section>

            <section className={s.finalCta}>
              <h2>Start free. Upgrade when you’re ready.</h2>
              <p>500 one-time credits on Start — no card needed.</p>
              <button type="button" className={s.primary} onClick={() => act(plan('start'))}>
                {plan('start').cta.label} <ArrowRight size={15} aria-hidden="true" />
              </button>
            </section>
          </>
        )}
      </main>

      {inquiry && <InquiryDialog plan={plan(inquiry.id)} currency={currency} interval={interval} onClose={() => setInquiry(null)} />}
      {addonRequest && <InquiryDialog request={addonRequest} currency="INR" interval="month" onClose={() => setAddonRequest(null)} />}
    </div>
  );
}
