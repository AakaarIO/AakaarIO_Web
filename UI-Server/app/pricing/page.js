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
 * a sales quote. Online checkout isn't integrated yet, so no button pretends
 * to take a payment.
 */

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, RefreshCw } from 'lucide-react';
import { DotGridCards } from '@/components/common/DotGridSkeleton';
import { pricingApi } from '@/lib/pricing';
import BrandWordmark from '../prompt-entry/_components/BrandWordmark';
import CompareMatrix from './_components/CompareMatrix';
import CreditEstimator from './_components/CreditEstimator';
import InquiryDialog from './_components/InquiryDialog';
import { PlanCard, WideCard } from './_components/PlanCards';
import { AddOns, DataBelt, DevCost, Faq, Orion } from './_components/Sections';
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
  const [focusPlan, setFocusPlan] = useState(null);
  const [signedIn, setSignedIn] = useState(false);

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
      setSignedIn(pricingApi.signedIn());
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

  const act = (p) => {
    if (p.cta.action === 'signup') router.push(signedIn ? '/prompt-entry' : '/signup');
    else setInquiry(p);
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
                  <PlanCard key={id} plan={plan(id)} currency={currency} interval={interval} featured={id === 'pro'} onAction={act} onCompare={compare} />
                ))}
              </div>
            </section>

            {/* C — advanced and business */}
            <Section id="advanced" kicker="Advanced and business" title="When you need more" lead="Higher usage and advanced operations on Max; the business platform on Enterprise and Ecosystem.">
              <div className={s.wideList}>
                <WideCard plan={plan('max')} currency={currency} interval={interval} onAction={act} kicker="Advanced AakaarIO" />
                <WideCard plan={plan('enterprise')} currency={currency} interval={interval} onAction={act} kicker="AakaarIO + ORION" />
                <WideCard plan={plan('ecosystem')} currency={currency} interval={interval} onAction={act} kicker="Complete AakaarIO ecosystem" />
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
            <Section id="addons" kicker="Add-ons" title="Optional capabilities" lead="Plans include a core set of features. Add-ons extend them where a plan is eligible.">
              <AddOns book={book} />
              <h3 className={s.subhead}>Data Belt configurations</h3>
              <DataBelt book={book} />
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
    </div>
  );
}
