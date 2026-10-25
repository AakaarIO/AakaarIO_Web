'use client';

/**
 * Universal Add-ons — browse, filter, search, sort, choose quantities or apps,
 * and check out several add-ons in one order.
 *
 * Every rule shown here is enforced again on the server (billing/checkout.py):
 * the cart is priced by POST /checkout/preview, and an add-on only becomes
 * active after the payment is verified server-side. When online payment isn't
 * switched on, the cart becomes a stored purchase request instead — no button
 * pretends a purchase succeeded.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Check, Minus, Plus, Search, ShoppingBag, X } from 'lucide-react';
import { inr, payOrder, pricingApi } from '@/lib/pricing';
import a$ from './addons.module.css';
import s from '../pricing.module.css';
import { useSingleFlight } from '@/lib/singleFlight';

const SORTS = [
  ['featured', 'Featured'],
  ['name', 'Name'],
  ['category', 'Category'],
  ['price_asc', 'Price: low to high'],
  ['price_desc', 'Price: high to low'],
];

function names(book, ids = [], joiner = 'and') {
  const list = ids.map((id) => book.plans.find((p) => p.id === id)?.name).filter(Boolean);
  return list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} ${joiner} ${list.at(-1)}`;
}

/** Why this add-on can't be added for this user — display only; the server decides. */
function availability(a, st, byId, book) {
  if (!st) return null;
  if (a.included_in?.includes(st.plan)) return { code: 'included', text: `Included in your ${st.plan_name} plan` };
  // a workspace with ORION CRM may also buy ORION add-ons by its ORION plan (billing/checkout.py)
  const orion = st.orion_crm && a.orion ? st.orion_plan : null;
  const orionName = orion === 'orion_pro' ? 'ORION Pro' : 'ORION Basic';
  if (orion && a.orion_included?.includes(orion)) return { code: 'included', text: `Included in ${orionName}` };
  if (!a.eligible?.includes(st.plan) && !(orion && a.orion.includes(orion))) {
    if (orion) return { code: 'ineligible', text: `For ${a.orion.map((x) => (x === 'orion_pro' ? 'ORION Pro' : 'ORION Basic')).join(' or ')} — your workspace is on ${orionName}` };
    return { code: 'ineligible', text: `Needs ${names(book, a.eligible, 'or')} — you’re on ${st.plan_name}` };
  }
  if (a.requires === 'ORION CRM' && !st.orion_crm) return { code: 'orion', text: 'Needs ORION CRM on your account first' };
  if (a.per_app) return null;
  if (st.active.some((x) => x.addon_id === a.id)) return { code: 'active', text: 'Active on your account' };
  const tier = a.tier_group && st.active.find((x) => byId[x.addon_id]?.tier_group === a.tier_group);
  if (tier) return { code: 'tier', text: `You have ${byId[tier.addon_id].name} — one tier at a time` };
  return null;
}

function Stepper({ value, max, onChange, label }) {
  return (
    <div className={s.stepper} role="group" aria-label={label}>
      <button type="button" onClick={() => onChange(Math.max(1, value - 1))} disabled={value <= 1} aria-label={`Fewer — ${label}`}>
        <Minus size={14} />
      </button>
      <input type="number" inputMode="numeric" min={1} max={max} value={value} onChange={(e) => onChange(Math.max(1, Math.min(max, Number(e.target.value) || 1)))} aria-label={label} />
      <button type="button" onClick={() => onChange(Math.min(max, value + 1))} disabled={value >= max} aria-label={`More — ${label}`}>
        <Plus size={14} />
      </button>
    </div>
  );
}

function AddonCard({ a, book, catLabel, line, st, byId, signedIn, onToggle, onChange, onConfigure }) {
  const quote = a.billing === 'quote';
  const avail = availability(a, st, byId, book);
  // a quote can be asked for on any plan — the plan change is scoped in the quote
  const block = quote && avail?.code === 'ineligible' ? null : avail;
  const hint = quote && avail?.code === 'ineligible' ? `${avail.text}; the quote includes the plan change.` : null;
  const selected = !!line;
  const maxQty = a.max_qty || 1;
  const apps = st?.apps || [];
  // apps already covered by a Maintenance tier you hold
  const covered = Object.fromEntries((st?.active || []).filter((x) => byId[x.addon_id]?.per_app).flatMap((x) => x.app_ids.map((id) => [id, byId[x.addon_id].name])));
  const qty = line?.quantity || 1;

  return (
    <article className={a$.card} data-selected={selected || undefined} data-blocked={block ? 'true' : undefined} aria-label={a.name}>
      <header className={a$.cardHead}>
        <span className={a$.cat}>{catLabel}</span>
        {selected && (
          <span className={a$.badge}>
            <Check size={12} aria-hidden="true" /> Selected
          </span>
        )}
      </header>
      <h3 className={a$.name}>{a.name}</h3>
      <p className={a$.price}>
        {a.from ? <small>From </small> : null}
        {inr(a.price_inr)} <small>{a.unit}</small>
      </p>
      <p className={a$.detail}>{a.detail}</p>
      <dl className={a$.meta}>
        {a.quota && (
          <>
            <dt>{quote ? 'Configuration' : 'Allowance'}</dt>
            <dd>{a.quota}</dd>
          </>
        )}
        {a.seats && (
          <>
            <dt>Seats</dt>
            <dd>
              +{a.seats} per pack{selected && qty > 1 ? ` · +${a.seats * qty} selected` : ''}
            </dd>
          </>
        )}
        {a.runs && (
          <>
            <dt>Runs</dt>
            <dd>
              {a.runs.toLocaleString('en-IN')} per pack / month{selected && qty > 1 ? ` · ${(a.runs * qty).toLocaleString('en-IN')} selected` : ''}
            </dd>
          </>
        )}
        {a.connectors && (
          <>
            <dt>Connectors</dt>
            <dd>{a.connectors.join(', ')}</dd>
          </>
        )}
        <dt>Available on</dt>
        <dd>
          {names(book, a.eligible)}
          {a.requires ? ` · needs ${a.requires}` : ''}
        </dd>
        {a.orion?.length > 0 && (
          <>
            <dt>ORION</dt>
            <dd>{a.orion.map((x) => (x === 'orion_pro' ? 'ORION Pro' : 'ORION Basic')).join(', ')} workspaces</dd>
          </>
        )}
        {a.included_in?.length > 0 && (
          <>
            <dt>Included in</dt>
            <dd>{names(book, a.included_in)}</dd>
          </>
        )}
      </dl>
      {a.authorization && <p className={a$.note}>{a.authorization}</p>}
      {hint && <p className={a$.note}>{hint}</p>}

      {selected && a.per_app && (
        <fieldset className={a$.apps}>
          <legend>Apps to cover</legend>
          {apps.length === 0 ? (
            <p className={a$.note}>
              {signedIn ? (
                <>
                  You don’t have a deployed app yet. <Link href="/prompt-entry">Build one</Link> first.
                </>
              ) : (
                'Sign in to choose your apps.'
              )}
            </p>
          ) : (
            apps.map((app) => {
              const has = covered[app.id];
              const checked = line.app_ids.includes(app.id);
              return (
                <label key={app.id} data-disabled={has ? 'true' : undefined}>
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={!!has}
                    onChange={() => onChange(a, { app_ids: checked ? line.app_ids.filter((x) => x !== app.id) : [...line.app_ids, app.id] })}
                  />
                  <span>{app.name}</span>
                  {has && <small>{has}</small>}
                </label>
              );
            })
          )}
        </fieldset>
      )}

      <footer className={a$.cardFoot}>
        {block ? (
          <p className={a$.blocked} data-code={block.code}>
            {block.code === 'active' || block.code === 'included' ? <Check size={14} aria-hidden="true" /> : null}
            {block.text}
          </p>
        ) : quote ? (
          <button type="button" className={s.secondary} onClick={() => onConfigure(a)}>
            Configure
          </button>
        ) : (
          <>
            {selected && maxQty > 1 && !a.per_app && <Stepper value={qty} max={maxQty} label={`${a.name} quantity`} onChange={(q) => onChange(a, { quantity: q })} />}
            <button type="button" className={selected ? s.secondary : s.primary} aria-pressed={selected} onClick={() => onToggle(a)}>
              {selected ? 'Remove' : 'Add to Plan'}
            </button>
          </>
        )}
      </footer>
    </article>
  );
}

export default function UniversalAddons({ book, signedIn, onRequest, onConfigure }) {
  const byId = useMemo(() => Object.fromEntries(book.addons.map((a) => [a.id, a])), [book.addons]);
  const cats = book.addon_categories;
  const catLabel = Object.fromEntries(cats.map((c) => [c.id, c.label]));
  const [cat, setCat] = useState('all');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('featured');
  const [cart, setCart] = useState({}); // addon_id → { quantity, app_ids }
  const [st, setSt] = useState(null);
  const [stError, setStError] = useState(null);
  const [preview, setPreview] = useState({ data: null, error: null, key: null });
  const [pay, setPay] = useState({ busy: false, error: null, done: null });

  const loadStatus = useCallback(async () => {
    try {
      setSt(await pricingApi.addonStatus());
      setStError(null);
    } catch (e) {
      setStError(e.message);
    }
  }, []);

  useEffect(() => {
    if (!signedIn) return undefined;
    const t = setTimeout(loadStatus, 0);
    return () => clearTimeout(t);
  }, [signedIn, loadStatus]);

  // A cart handed over in the link — ORION's add-ons page sends /pricing?cart=nova_pro:1,wf_10:2#addons.
  // Only add-ons that can go in a cart are taken (no quotes, no per-app tiers); the server re-checks all of it.
  const [handedOver, setHandedOver] = useState(0);
  useEffect(() => {
    const t = setTimeout(() => {
      const url = new URL(window.location.href);
      const raw = url.searchParams.get('cart');
      if (!raw) return;
      const next = {};
      const groups = {};
      for (const part of raw.split(',')) {
        const [id, q] = part.split(':');
        const a = byId[id];
        if (!a || a.billing === 'quote' || a.per_app) continue;
        if (a.tier_group) {
          if (groups[a.tier_group]) continue;
          groups[a.tier_group] = id;
        }
        next[id] = { quantity: Math.min(a.max_qty || 1, Math.max(1, parseInt(q, 10) || 1)), app_ids: [] };
      }
      url.searchParams.delete('cart');
      window.history.replaceState(null, '', url.pathname + url.search + url.hash);
      if (Object.keys(next).length) {
        setCart(next);
        setHandedOver(Object.keys(next).length);
      }
    }, 0);
    return () => clearTimeout(t);
  }, [byId]);

  const items = useMemo(() => Object.entries(cart).map(([addon_id, l]) => ({ addon_id, quantity: l.quantity, app_ids: l.app_ids })), [cart]);
  const cartKey = JSON.stringify(items);

  // the server prices and validates the cart
  useEffect(() => {
    if (!signedIn || !items.length) return undefined;
    let live = true;
    const t = setTimeout(async () => {
      try {
        const data = await pricingApi.preview(items);
        if (live) setPreview({ data, error: null, key: cartKey });
      } catch (e) {
        if (live) setPreview({ data: null, error: e, key: cartKey });
      }
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [items, cartKey, signedIn]);
  // a total is only shown for the exact cart the server priced
  const fresh = preview.key === cartKey;
  const p = fresh ? preview.data : null;
  const previewError = fresh ? preview.error : null;
  const checking = signedIn && items.length > 0 && !fresh;

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const order = Object.fromEntries(cats.map((c, i) => [c.id, i]));
    const list = book.addons.filter(
      (a) =>
        (cat === 'all' || a.category === cat) &&
        (!q || [a.name, a.detail, a.quota, catLabel[a.category], ...(a.connectors || [])].filter(Boolean).join(' ').toLowerCase().includes(q)),
    );
    const sorters = {
      featured: () => 0,
      name: (x, y) => x.name.localeCompare(y.name),
      category: (x, y) => order[x.category] - order[y.category] || x.name.localeCompare(y.name),
      price_asc: (x, y) => x.price_inr - y.price_inr,
      price_desc: (x, y) => y.price_inr - x.price_inr,
    };
    return [...list].sort(sorters[sort]);
  }, [book.addons, cat, query, sort, cats, catLabel]);

  const toggle = (a) => {
    setPay({ busy: false, error: null, done: null });
    setCart((c) => {
      if (c[a.id]) {
        const { [a.id]: _gone, ...rest } = c;
        return rest;
      }
      const next = { ...c };
      // choosing a tier replaces another tier from the same group (Maintenance tiers are per app, so they can sit side by side)
      if (a.tier_group && !a.per_app) for (const id of Object.keys(next)) if (byId[id].tier_group === a.tier_group) delete next[id];
      next[a.id] = { quantity: 1, app_ids: [] };
      return next;
    });
  };
  const change = (a, patch) =>
    setCart((c) => {
      const next = { ...c, [a.id]: { ...c[a.id], ...patch } };
      if (patch.app_ids) {
        // an app takes one Maintenance tier: picking it here removes it from the other tier
        for (const id of Object.keys(next)) {
          if (id !== a.id && byId[id].tier_group === a.tier_group && byId[id].per_app) {
            next[id] = { ...next[id], app_ids: next[id].app_ids.filter((x) => !patch.app_ids.includes(x)) };
          }
        }
        next[a.id].quantity = Math.max(1, patch.app_ids.length);
      }
      return next;
    });

  const estimate = items.reduce((sum, l) => sum + byId[l.addon_id].price_inr * (byId[l.addon_id].per_app ? l.app_ids.length : l.quantity), 0);
  const cartNames = items.map((l) => byId[l.addon_id].name);

  const single = useSingleFlight();
  const checkout = async () => {
    setPay({ busy: true, error: null, done: null });
    try {
      const order = await pricingApi.order(items);
      const paid = await payOrder(order);
      setPay({ busy: false, error: null, done: paid });
      setCart({});
      loadStatus();
    } catch (e) {
      if (e.code === 'PAYMENTS_NOT_CONFIGURED') {
        setPay({ busy: false, error: null, done: null });
        onRequest({ kind: 'addon_request', interests: items.map((l) => l.addon_id), lines: items, total: p });
        return;
      }
      setPay({ busy: false, error: e.message, done: null });
    }
  };

  return (
    <div className={a$.wrap}>
      <div className={a$.tools}>
        <div className={a$.chips} role="toolbar" aria-label="Filter add-ons by category">
          {[{ id: 'all', label: 'All' }, ...cats].map((c) => (
            <button key={c.id} type="button" aria-pressed={cat === c.id} onClick={() => setCat(c.id)}>
              {c.label}
            </button>
          ))}
        </div>
        <div className={a$.toolRow}>
          <label className={a$.search}>
            <Search size={15} aria-hidden="true" />
            <span className={s.srOnly}>Search add-ons</span>
            <input type="search" placeholder="Search add-ons" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          <label className={a$.sort}>
            <span>Sort</span>
            <select value={sort} onChange={(e) => setSort(e.target.value)}>
              {SORTS.map(([v, t]) => (
                <option key={v} value={v}>
                  {t}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className={a$.count} aria-live="polite">
          {visible.length} of {book.addons.length} add-ons
          {st ? ` · you’re on ${st.plan_name}` : ''}
          {stError ? ` · couldn’t load your account (${stError})` : ''}
        </p>
      </div>

      <div className={a$.layout}>
        <div className={a$.grid}>
          {visible.length === 0 && (
            <p className={a$.empty}>
              No add-ons match “{query}”.{' '}
              <button type="button" className={s.textBtn} onClick={() => {
                  setQuery('');
                  setCat('all');
                }}>
                Clear filters
              </button>
            </p>
          )}
          {visible.map((a) => (
            <AddonCard
              key={a.id}
              a={a}
              book={book}
              catLabel={catLabel[a.category]}
              line={cart[a.id]}
              st={st}
              byId={byId}
              signedIn={signedIn}
              onToggle={toggle}
              onChange={change}
              onConfigure={onConfigure}
            />
          ))}
        </div>

        <aside className={a$.cart} aria-labelledby="cart-title">
          {handedOver > 0 && (
            <p className={a$.handover} role="status">
              {handedOver === 1 ? 'Your ORION add-on is' : `Your ${handedOver} ORION add-ons are`} in the cart — review and pay below.
            </p>
          )}
          <h3 id="cart-title">
            <ShoppingBag size={16} aria-hidden="true" /> Your add-ons
          </h3>
          {pay.done ? (
            <div className={a$.success} role="status">
              <Check size={18} aria-hidden="true" />
              <div>
                <b>Payment confirmed — order #{pay.done.id}</b>
                <p>
                  {pay.done.status === 'paid'
                    ? `${pay.done.lines.map((l) => l.name).join(', ')} ${pay.done.lines.length > 1 ? 'are' : 'is'} active. Manage ${pay.done.lines.length > 1 ? 'them' : 'it'} in Settings → Billing.`
                    : pay.done.note}
                </p>
                <Link href="/settings#billing" className={s.textBtn}>
                  Open Billing settings
                </Link>
              </div>
            </div>
          ) : items.length === 0 ? (
            <p className={a$.cartEmpty}>Choose add-ons to see the monthly total, with GST, before you pay.</p>
          ) : (
            <>
              <ul className={a$.lines}>
                {items.map((l) => {
                  const a = byId[l.addon_id];
                  const q = a.per_app ? l.app_ids.length : l.quantity;
                  const server = p?.lines.find((x) => x.addon_id === l.addon_id);
                  return (
                    <li key={l.addon_id}>
                      <div>
                        <b>{a.name}</b>
                        <small>
                          {a.per_app ? `${q} app${q === 1 ? '' : 's'}` : `× ${q}`} · {inr(a.price_inr)} {a.unit}
                        </small>
                      </div>
                      <span>{inr(server ? server.amount_inr : a.price_inr * q)}</span>
                      <button type="button" className={a$.remove} onClick={() => toggle(a)} aria-label={`Remove ${a.name}`}>
                        <X size={14} />
                      </button>
                    </li>
                  );
                })}
              </ul>
              <dl className={a$.totals}>
                <dt>Recurring, per month</dt>
                <dd>{inr(p ? p.recurring_inr : estimate)}</dd>
                <dt>GST ({Math.round(book.gst_rate * 100)}%)</dt>
                <dd>{p ? inr(p.gst_inr) : '—'}</dd>
                <dt className={a$.total}>Due today</dt>
                <dd className={a$.total}>{p ? inr(p.total_inr) : '—'}</dd>
              </dl>
              <p className={a$.fine}>
                Covers {book.addon_policy.period_days} days. Renewal is manual — nothing is charged automatically. Cancel any time; it stays active to the end of the paid period.
              </p>
              {!signedIn ? (
                <Link href="/login?next=/pricing%23addons" className={s.primary}>
                  Sign in to check out
                </Link>
              ) : (
                <>
                  {previewError && (
                    <p className={s.formError} role="alert">
                      {previewError.message}
                    </p>
                  )}
                  {pay.error && (
                    <p className={s.formError} role="alert">
                      {pay.error}
                    </p>
                  )}
                  {st && !st.payments ? (
                    <button type="button" className={s.primary} disabled={!p} onClick={() => onRequest({ kind: 'addon_request', interests: items.map((l) => l.addon_id), lines: items, total: p })}>
                      Request these add-ons
                    </button>
                  ) : (
                    <button type="button" className={s.primary} disabled={!p || pay.busy} onClick={(e) => single(checkout, e)}>
                      {pay.busy ? 'Opening secure payment…' : p ? `Pay ${inr(p.total_inr)}` : checking ? 'Checking prices…' : 'Pay'}
                    </button>
                  )}
                  {st && !st.payments && <p className={a$.fine}>Online payment isn’t switched on yet. We’ll set these up and send a GST invoice — nothing is charged now.</p>}
                </>
              )}
              <span className={s.srOnly} aria-live="polite">
                {cartNames.length} add-on{cartNames.length === 1 ? '' : 's'} selected
              </span>
            </>
          )}
        </aside>
      </div>

      <p className={s.disclaimer}>
        Add-on prices are in INR and exclude GST, which is added at checkout. Metered add-ons stop or show overage at their allowance — none is unlimited; Intelligence Max
        is subject to fair use.
      </p>
    </div>
  );
}
