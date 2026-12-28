'use client';

/**
 * /pricing — AakaarIO plans: Start → Starter → Builder → Pro → Max →
 * Enterprise → Ecosystem.
 *
 * Every price, credit, feature, add-on and policy comes from the versioned
 * price book (API-Server/app/billing) — the four billing variants (INR/USD ×
 * monthly/annual) are fetched once, so the toggles switch instantly.
 *
 * CTAs do real things: Start → sign up (or Build when signed in); Starter,
 * Builder, Pro and Max → the checkout dialog (INR, monthly; Pay works once
 * payments are on, `buy_online`, otherwise it offers a request); Enterprise/Ecosystem →
 * a sales quote. Add-ons and extra credits check out through Razorpay, and are
 * granted only after the server verifies the payment; Data Belt is quoted.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { APP_HOME } from '@/lib/homeHref';
import { useRouter } from '@/lib/navigate';
import { ArrowRight, Menu, RefreshCw, X } from 'lucide-react';
import { inr, pricingApi } from '@/lib/pricing';
import { useUserSettings } from '@/lib/userSettings';
import Logo from '@/components/home/Logo';
import Social from '@/components/home/Social';
import CompareMatrix from './_components/CompareMatrix';
import CreditEstimator from './_components/CreditEstimator';
import InquiryDialog from './_components/InquiryDialog';
import PlanCheckout from './_components/PlanCheckout';
import { PlanCard, WideCard } from './_components/PlanCards';
import CreditTopup from './_components/CreditTopup';
import { DataBelt, DevCost, Faq, Orion } from './_components/Sections';
import UniversalAddons from './_components/UniversalAddons';
import s from './pricing.module.css';

const PREF_KEY = 'aakaario:pricing-view';

// The page's parts, in order: the bar under the top bar jumps to them and
// shows which one is on screen.
const PARTS = [
  ['plans', 'Plans'],
  ['advanced', 'Max and business'],
  ['credits', 'Credits'],
  ['compare', 'Compare'],
  ['addons', 'Add-ons'],
  ['extra-credits', 'Extra credits'],
  ['orion', 'ORION'],
  ['value', 'Value'],
  ['faq', 'FAQ'],
];
const SITE = [
  ['/templates', 'Templates'],
  ['/gallery', 'Gallery'],
  ['/pricing', 'Pricing'],
];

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
    <section id={id} className={s.section} aria-labelledby={`${id}-title`} data-part>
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
  const [buying, setBuying] = useState(null);
  const [addonRequest, setAddonRequest] = useState(null);
  const [focusPlan, setFocusPlan] = useState(null);
  const [signedIn, setSignedIn] = useState(false);
  const [solid, setSolid] = useState(false);
  const [menu, setMenu] = useState(false);
  const [part, setPart] = useState('plans');
  const { reduceMotion } = useUserSettings();
  const topMark = useRef(null);
  const menuBtn = useRef(null);
  const jumpLinks = useRef(null);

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
  const loaded = Boolean(book);

  // the top bar turns solid once the page has moved under it
  useEffect(() => {
    const io = new IntersectionObserver(([entry]) => setSolid(!entry.isIntersecting));
    io.observe(topMark.current);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!menu) return undefined;
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      setMenu(false);
      menuBtn.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menu]);

  // Which part is on screen (the one crossing a line a third of the way down),
  // and each part's arrival: it starts a little low and faded, and settles once
  // when it first comes into view. Parts are only held back from here, so
  // without this script they are simply there.
  useEffect(() => {
    if (!loaded) return undefined;
    const parts = [...document.querySelectorAll('[data-part]')];
    const spy = new IntersectionObserver(
      (entries) => entries.forEach((e) => e.isIntersecting && setPart(e.target.id)),
      { rootMargin: '-34% 0px -65% 0px' },
    );
    const arrive = new IntersectionObserver(
      (entries) =>
        entries.forEach((e) => {
          if (!e.isIntersecting) return;
          e.target.dataset.seen = 'true';
          arrive.unobserve(e.target);
        }),
      { rootMargin: '0px 0px -8% 0px' },
    );
    parts.forEach((el) => {
      spy.observe(el);
      if (el.id === 'plans') return;
      el.dataset.seen = 'false';
      arrive.observe(el);
    });
    return () => {
      spy.disconnect();
      arrive.disconnect();
      parts.forEach((el) => delete el.dataset.seen);
    };
  }, [loaded]);

  // keep the current part's link in view in its own row (phones scroll that row)
  useEffect(() => {
    const row = jumpLinks.current;
    const link = row?.querySelector('[aria-current="true"]');
    if (!link) return;
    const left = link.offsetLeft - (row.clientWidth - link.offsetWidth) / 2;
    row.scrollTo({ left, behavior: 'smooth' });
  }, [part, loaded]);

  // /pricing#orion (ORION's "Upgrade" buttons), #addons …: the sections only
  // exist once the price book has loaded, after the browser's own jump to the
  // fragment — so scroll there once they're on the page.
  const jumped = useRef(false);
  useEffect(() => {
    if (!book || jumped.current) return undefined;
    jumped.current = true;
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (!id) return undefined;
    const t = setTimeout(() => document.getElementById(id)?.scrollIntoView({ block: 'start' }), 80);
    return () => clearTimeout(t);
  }, [book]);

  // A plan the book sells online (Starter, Builder, Pro, Max) always opens checkout,
  // even before payments are switched on: the dialog then says so and offers
  // the request instead. Only Enterprise and Ecosystem are requested.
  const act = (p) => {
    const sellable = p.checkout?.available && !p.free;
    if (p.cta.action === 'signup') router.push(signedIn ? '/prompt-entry' : '/signup');
    else if (sellable && !signedIn) router.push(`/login?next=${encodeURIComponent(`/pricing?select=${p.id}`)}`);
    else if (sellable) setBuying(p);
    else setInquiry(p);
  };
  // /pricing?select=<plan> (from sign-up, or back from signing in): continue
  // with that plan once the book is here. Paid plans open checkout; nothing
  // is ever activated without a verified payment.
  const [selected, setSelected] = useState(null);
  useEffect(() => {
    try {
      const id = new URLSearchParams(window.location.search).get('select');
      if (id) {
        setSelected(id);
        window.history.replaceState(null, '', '/pricing');
      }
    } catch {
      /* no selection */
    }
  }, []);
  useEffect(() => {
    if (!selected || !book) return;
    const p = plan(selected);
    setSelected(null);
    if (p && p.cta.action !== 'signup') act(p);
  }, [selected, book]);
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
    <div className={s.page} data-motion={reduceMotion ? 'off' : undefined}>
      <div className={s.mesh} aria-hidden="true">
        <span />
        <span />
        <span />
        <span />
      </div>
      <span ref={topMark} className={s.topMark} aria-hidden="true" />
      <header className={s.top} data-solid={solid || menu || undefined}>
        <div className={s.topRow}>
          <Link href={signedIn ? APP_HOME : '/'} className={s.brand} aria-label="AakaarIO home">
            <Logo />
          </Link>
          <nav className={s.topNav} aria-label="Main">
            {SITE.map(([href, label]) => (
              <Link key={href} href={href} aria-current={href === '/pricing' ? 'page' : undefined}>
                {label}
              </Link>
            ))}
          </nav>
          <div className={s.topActions}>
            {!signedIn && (
              <Link href="/login" className={s.topLink}>
                Sign in
              </Link>
            )}
            <Link href={signedIn ? '/prompt-entry' : '/signup'} className={s.topCta}>
              {signedIn ? 'Open Build' : 'Start building'}
            </Link>
            <button
              ref={menuBtn}
              type="button"
              className={s.menuBtn}
              onClick={() => setMenu((m) => !m)}
              aria-expanded={menu}
              aria-controls="pricing-menu"
              aria-label={menu ? 'Close menu' : 'Open menu'}
            >
              {menu ? <X size={24} aria-hidden="true" /> : <Menu size={24} aria-hidden="true" />}
            </button>
          </div>
        </div>
        <nav id="pricing-menu" className={s.menu} aria-label="Menu" hidden={!menu}>
          {[...SITE, ...(signedIn ? [] : [['/login', 'Sign in']])].map(([href, label]) => (
            <Link key={href} href={href} onClick={() => setMenu(false)}>
              {label}
            </Link>
          ))}
        </nav>
      </header>

      {book && (
        <div className={s.jump} data-solid={solid || undefined}>
          <div className={s.jumpRow}>
            <nav ref={jumpLinks} className={s.jumpLinks} aria-label="On this page">
              {PARTS.map(([id, label]) => (
                <a key={id} href={`#${id}`} aria-current={part === id ? 'true' : undefined}>
                  {label}
                </a>
              ))}
            </nav>
            <div className={s.jumpControls}>
              <Toggle label="Billing, from the bar" value={interval} onChange={setBilling} options={[['month', 'Monthly'], ['year', 'Annual']]} />
              <Toggle label="Currency, from the bar" value={currency} onChange={setCurrency} options={[['INR', '₹'], ['USD', '$']]} />
            </div>
          </div>
        </div>
      )}

      <main>
        {/* A — hero */}
        <section className={s.hero}>
          <h1>
            From idea to production. <span>Without an engineering team.</span>
          </h1>
          <p>Every plan builds, hosts and maintains your app. Higher plans add more AI credits, custom domains and faster support.</p>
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
          <div className={s.loading} role="status" aria-busy="true" aria-label="Loading prices">
            <div className={s.skeleton} aria-hidden="true">
              <span />
              <span />
              <span />
              <span />
            </div>
          </div>
        )}

        {book && (
          <>
            {/* B — self-serve */}
            <section id="plans" className={s.cardsSection} aria-label="Self-serve plans" data-part>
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
            <Section id="orion" kicker="ORION" title="ORION and AakaarIO" lead="ORION is AakaarIO’s business-operations layer — CRM, Nova AI, Workforce, Intelligence and Automation. It comes with Max, Enterprise and Ecosystem, or on its own by the month or year.">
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

      <footer className={s.foot}>
        <nav aria-label="Site">
          <Link href={signedIn ? APP_HOME : '/'}>Home</Link>
          {SITE.slice(0, 2).map(([href, label]) => (
            <Link key={href} href={href}>
              {label}
            </Link>
          ))}
          <a href="#plans">Back to the plans</a>
          <Link href="/terms">Terms</Link>
          <Link href="/privacy">Privacy</Link>
          <Link href="/refunds">Refunds</Link>
          <Link href="/contact">Contact</Link>
        </nav>
        <Social />
        <small>Prices exclude applicable taxes.</small>
      </footer>

      {buying && (
        <PlanCheckout
          plan={buying}
          // Checkout always sells one month in INR, whatever the toggles show.
          payable={Boolean(books?.['INR:month']?.plans.find((p) => p.id === buying.id)?.buy_online)}
          otherTerms={currency !== 'INR' || interval !== 'month'}
          onClose={() => setBuying(null)}
          onRequest={() => {
            setBuying(null);
            setInquiry(buying);
          }}
        />
      )}
      {inquiry && <InquiryDialog plan={plan(inquiry.id)} currency={currency} interval={interval} onClose={() => setInquiry(null)} />}
      {addonRequest && <InquiryDialog request={addonRequest} currency="INR" interval="month" onClose={() => setAddonRequest(null)} />}
    </div>
  );
}
