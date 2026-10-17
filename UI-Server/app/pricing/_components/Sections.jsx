'use client';

/**
 * Add-ons (with eligibility and quotas), Data Belt configurations, ORION and
 * its boundaries, the developer-cost comparison and the FAQ — all from the
 * price book.
 */

import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { inr, money, num } from '@/lib/pricing';
import s from '../pricing.module.css';

const planNames = (book, ids) => ids.map((id) => book.plans.find((p) => p.id === id)?.name).filter(Boolean).join(', ');

export function AddOns({ book }) {
  const groups = [...new Set(book.addons.map((a) => a.group))];
  return (
    <div className={s.addons}>
      {groups.map((g) => (
        <section key={g} className={s.addonGroup} aria-labelledby={`addon-${g}`}>
          <h3 id={`addon-${g}`}>{g}</h3>
          <ul>
            {book.addons
              .filter((a) => a.group === g)
              .map((a) => (
                <li key={a.id} className={s.addon}>
                  <div className={s.addonHead}>
                    <b>{a.name}</b>
                    <span className={s.addonPrice}>
                      {a.from ? 'From ' : ''}
                      {inr(a.price_inr)} <small>{a.unit}</small>
                    </span>
                  </div>
                  <p>{a.detail}</p>
                  <dl className={s.addonMeta}>
                    {a.quota && (
                      <>
                        <dt>Quota</dt>
                        <dd>{a.quota}</dd>
                      </>
                    )}
                    <dt>Available on</dt>
                    <dd>
                      {planNames(book, a.eligible || []) || '—'}
                      {a.requires ? ` · needs ${a.requires}` : ''}
                    </dd>
                    {a.included_in?.length > 0 && (
                      <>
                        <dt>Included in</dt>
                        <dd>{planNames(book, a.included_in)}</dd>
                      </>
                    )}
                  </dl>
                </li>
              ))}
          </ul>
        </section>
      ))}
      <p className={s.disclaimer}>Add-on prices are listed in INR, excluding GST. Connector, automation and Data Belt usage is metered against the quotas shown — none is unlimited.</p>
    </div>
  );
}

export function DataBelt({ book }) {
  return (
    <div className={s.dataBelt}>
      <div className={s.dbGrid}>
        {book.data_belt.map((d) => (
          <article key={d.id} className={s.dbCard}>
            <span className={s.kicker}>{d.name}</span>
            <p className={s.dbPrice}>
              {d.from ? 'From ' : ''}
              {inr(d.price_inr)}
              <small>/month</small>
            </p>
            <dl>
              <dt>Data stored</dt>
              <dd>{d.volume}</dd>
              <dt>Source connectors</dt>
              <dd>{d.connectors}</dd>
              <dt>Pipelines</dt>
              <dd>{d.runs}</dd>
              <dt>CDC</dt>
              <dd>{d.cdc ? 'Yes' : 'No'}</dd>
              <dt>Streaming</dt>
              <dd>{d.streaming ? 'Yes' : 'No'}</dd>
            </dl>
          </article>
        ))}
      </div>
      <p className={s.disclaimer}>
        Example configurations. The real price depends on data volume, connector count, compute, streaming, CDC and infrastructure needs — we scope it with you. Data Belt is
        an add-on on Max, optional on Enterprise and included in Ecosystem. Prices exclude GST.
      </p>
    </div>
  );
}

export function Orion({ book }) {
  return (
    <div className={s.orion}>
      <div className={s.orionGrid}>
        {book.orion.standalone.map((o) => (
          <article key={o.id} className={s.orionCard}>
            <h3>{o.name}</h3>
            <p className={s.orionPrice}>
              {o.price} <small>· {o.price_usd}</small>
            </p>
            <dl>
              <dt>Users</dt>
              <dd>{o.users}</dd>
              <dt>Nova AI</dt>
              <dd>{o.nova}</dd>
              <dt>Workforce</dt>
              <dd>{o.workforce}</dd>
              <dt>Intelligence</dt>
              <dd>{o.intelligence}</dd>
              <dt>Automation</dt>
              <dd>{o.automation}</dd>
              <dt>Connectors</dt>
              <dd>{o.connectors}</dd>
              <dt>Support</dt>
              <dd>{o.support}</dd>
            </dl>
          </article>
        ))}
      </div>
      <ul className={s.boundaries} aria-label="How ORION fits with AakaarIO plans">
        {book.orion.boundaries.map((b) => (
          <li key={b}>{b}</li>
        ))}
      </ul>
      <p className={s.disclaimer}>Standalone ORION prices are reference offers for teams that only need the CRM — they aren’t AakaarIO plan tiers. Prices exclude GST.</p>
    </div>
  );
}

export function DevCost({ book, currency }) {
  const pro = book.plans.find((p) => p.id === book.developer_comparison.plan);
  const [lo, hi] = book.developer_comparison.developer_inr_year;
  const proYear = pro.list_price.INR * 12;
  const max = hi;
  return (
    <div className={s.devCost}>
      <div className={s.devBars} role="img" aria-label={`A developer costs ${inr(lo)} to ${inr(hi)} a year; Pro costs ${inr(proYear)} a year on monthly billing.`}>
        <div className={s.devRow}>
          <span>A developer</span>
          <div className={s.devTrack}>
            <span className={s.devRange} style={{ left: `${(lo / max) * 100}%`, width: `${((hi - lo) / max) * 100}%` }} />
          </div>
          <b>
            ₹{lo / 100000}–{hi / 100000} lakh / year
          </b>
        </div>
        <div className={s.devRow}>
          <span>{pro.name}</span>
          <div className={s.devTrack}>
            <span className={s.devBar} style={{ width: `${(proYear / max) * 100}%` }} />
          </div>
          <b>₹{(proYear / 100000).toFixed(1)} lakh / year</b>
        </div>
      </div>
      <p className={s.disclaimer}>
        An illustration, not a promise: AakaarIO doesn’t fully replace a developer. What it saves depends on your workload, how much review your project needs and how
        complex it is. Pro shown at its monthly list price × 12, ex-GST{currency === 'USD' ? ` (${money(pro.list_price.USD * 12, 'USD')} a year in USD)` : ''}.
      </p>
    </div>
  );
}

function Policy({ book, id }) {
  const p = book.policies.find((x) => x.id === id);
  if (!p) return null;
  return (
    <>
      {p.rule}
      {!p.enforced && <em className={s.pending}> Applies once online billing launches.</em>}
    </>
  );
}

export function Faq({ book }) {
  const plan = (id) => book.plans.find((p) => p.id === id);
  const topups = ['starter', 'builder', 'pro', 'max'].map((id) => `${plan(id).name} ${inr(plan(id).topup_inr)}${plan(id).status === 'proposed' ? ' (proposed)' : ''}`).join(' · ');
  const items = [
    ['What counts as an AI credit?', <>Credits measure AI workload, not money. A small edit is about 1–3 credits, a new page or form 5–15, a larger multi-file feature 15–40 and a complex multi-agent build 40–100 or more. Each task gets an estimated range before it runs and is charged what it actually used.</>],
    ['Do unused credits roll over?', <Policy key="rollover" book={book} id="rollover" />],
    ['What happens when credits run out?', <>On Start, work stops at zero and you can upgrade — there are no top-ups. On paid plans you can buy extra credits per credit ({topups}) or move up a plan. Enterprise and Ecosystem credits follow your contract. Online top-ups arrive with online billing.</>],
    ['Can I upgrade or downgrade?', <span key="updown"><Policy book={book} id="upgrade" /> <Policy book={book} id="downgrade" /></span>],
    ['Can I cancel?', <>Yes. Today plans are set up with our team, so tell us and we’ll stop your renewal; your plan stays active for the period you’ve paid for. Self-serve cancellation arrives with online billing.</>],
    ['Who owns the code AakaarIO generates?', <>Your project’s code is yours to take: export it at any time — as a download on Starter and Builder, or through Git on Pro and above. The formal terms are part of the Terms of Service.</>],
    ['Do my apps stay live if I downgrade?', <Policy key="downgrade" book={book} id="downgrade" />],
    ['What happens if a payment fails?', <Policy key="failed_payment" book={book} id="failed_payment" />],
    ['Are GST and other taxes included?', <Policy key="tax" book={book} id="tax" />],
    ['What’s included in ORION?', <>ORION is AakaarIO’s business-operations layer: CRM, Nova AI, Workforce, Intelligence, Automation and business connectors. Enterprise includes the ORION package; Ecosystem includes ORION Max/Extreme; on Max, ORION CRM is an eligible add-on. Teams that only need the CRM can start with ORION Basic or Pro.</>],
    ['Is Data Belt included?', <>Only in Ecosystem. It’s an add-on on Max (from ₹25,000/month) and optional on Enterprise, priced by data volume, connectors, pipelines, CDC, streaming and infrastructure.</>],
    ['Can I use my own domain?', <>Custom domains are included on Pro and above. Starter and Builder apps use an aakaario.app subdomain.</>],
    ['What support and uptime commitments are there?', <>Support: community and docs on Start, best-effort email on Starter and Builder, priority support on Pro and Max, priority enterprise support with a shared CSM on Enterprise, and a dedicated support engineer on Ecosystem. Self-serve plans have no published response-time commitment. Uptime targets are 99.5% best-effort on Max, 99.9% on Enterprise and 99.95% on Ecosystem; contractual SLA terms are agreed per Enterprise or Ecosystem contract. We don’t currently offer contractual data-residency commitments on self-serve plans.</>],
  ];
  const [open, setOpen] = useState(0);
  return (
    <div className={s.faq}>
      {items.map(([q, a], i) => (
        <div key={q} className={s.faqItem}>
          <h3>
            <button type="button" aria-expanded={open === i} aria-controls={`faq-${i}`} onClick={() => setOpen(open === i ? -1 : i)}>
              {q}
              <ChevronDown size={17} aria-hidden="true" data-open={open === i || undefined} />
            </button>
          </h3>
          <div id={`faq-${i}`} className={s.faqBody} hidden={open !== i}>
            <p>{a}</p>
          </div>
        </div>
      ))}
      <p className={s.disclaimer}>
        Price book {book.version} · effective {book.effective_from} · prices exclude taxes. Credits on all plans: {book.plans.filter((p) => p.credits?.amount).map((p) => `${p.name} ${num(p.credits.amount)}${p.credits.from ? '+' : ''}`).join(' · ')}.
      </p>
    </div>
  );
}
