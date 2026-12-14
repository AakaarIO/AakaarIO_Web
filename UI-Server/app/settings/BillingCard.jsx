'use client';

/**
 * Settings → Billing: your plan and credits, the add-ons you hold and what
 * they cost each month, usage against metered allowances, orders, and the
 * audit trail of every entitlement change.
 *
 * Policy (from the price book): cancelling keeps an add-on active to the end
 * of its paid period; quantity changes apply at the next renewal; renewal is
 * manual — nothing is charged automatically.
 */

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Activity, AlertTriangle, CreditCard, Minus, Plus, Puzzle, Receipt } from 'lucide-react';
import { inr, num, payOrder, pricingApi } from '@/lib/pricing';
import b from './billing.module.css';
import s from './settings.module.css';
import { friendlyError } from '@/lib/friendlyError';

const METER = { nova_queries: 'Nova AI queries', automation_runs: 'Automation runs' };
const EVENT = {
  activate: 'Activated',
  renew: 'Renewed',
  upgrade: 'Upgraded',
  cancel: 'Set to cancel',
  resume: 'Cancellation undone',
  quantity: 'Quantity change scheduled',
  expire: 'Ended',
  credits: 'Credits added',
  contract: 'Added by contract',
  conflict: 'Payment held for review',
  usage_warning: 'Usage passed 80%',
};
const STATUS = { created: 'Awaiting payment', paid: 'Paid', failed: 'Failed', expired: 'Abandoned', conflict: 'Held for review' };

const day = (iso) => (iso ? new Date(`${iso}Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

function Line({ icon: Icon, title, desc, children, tone }) {
  return (
    <div className={s.row} data-tone={tone}>
      {Icon && (
        <span className={s.rowIcon} aria-hidden="true">
          <Icon size={16} />
        </span>
      )}
      <div className={s.rowText}>
        <div className={s.rowTitle}>{title}</div>
        {desc && <div className={s.rowDesc}>{desc}</div>}
      </div>
      {children && <div className={`${s.rowControl} ${b.controls}`}>{children}</div>}
    </div>
  );
}

function AddonRow({ sub, busy, onAction }) {
  const [qty, setQty] = useState(sub.pending_quantity || sub.quantity);
  const active = sub.status === 'active';
  const contract = sub.source === 'contract';
  const what = sub.per_app ? sub.apps.map((a) => a.name).join(', ') : sub.quantity > 1 ? `× ${sub.quantity}` : '';
  const facts = [
    contract ? 'Included by contract' : sub.orion_inr ? `${inr(sub.orion_inr)}/${sub.interval}, GST included` : `${inr(sub.monthly_inr)}/month`,
    active ? (sub.period_end ? `${sub.cancel_at_period_end ? 'ends' : 'paid through'} ${day(sub.period_end)}` : null) : `${sub.status} ${day(sub.period_end)}`,
    sub.pending_quantity ? `changes to ${sub.pending_quantity} at renewal (${inr(sub.next_monthly_inr)}/month)` : null,
    sub.seats ? `+${sub.seats} seats` : null,
  ].filter(Boolean);
  const canQty = active && !contract && !sub.per_app && sub.max_qty > 1 && !sub.cancel_at_period_end;
  const target = sub.pending_quantity || sub.quantity;

  return (
    <div className={b.addon} data-status={sub.status} data-cancelling={sub.cancel_at_period_end || undefined}>
      <div className={s.rowText}>
        <div className={s.rowTitle}>
          {sub.name} {what && <span className={b.what}>{what}</span>}
        </div>
        <div className={s.rowDesc}>{facts.join(' · ')}</div>
      </div>
      {!contract && (
        <div className={b.controls}>
          {canQty && (
            <span className={b.qty}>
              <button type="button" onClick={() => setQty((q) => Math.max(1, q - 1))} disabled={qty <= 1 || busy} aria-label={`Fewer — ${sub.name}`}>
                <Minus size={13} />
              </button>
              <output aria-label={`${sub.name} quantity at renewal`}>{qty}</output>
              <button type="button" onClick={() => setQty((q) => Math.min(sub.max_qty, q + 1))} disabled={qty >= sub.max_qty || busy} aria-label={`More — ${sub.name}`}>
                <Plus size={13} />
              </button>
              {qty !== target && (
                <button type="button" className={s.btn} disabled={busy} onClick={() => onAction('quantity', sub, qty)}>
                  Save
                </button>
              )}
            </span>
          )}
          {sub.renewable !== false && (sub.status === 'expired' || (active && !sub.cancel_at_period_end)) && (
            <button type="button" className={s.btn} disabled={busy} onClick={() => onAction('renew', sub)}>
              Renew
            </button>
          )}
          {active &&
            !sub.orion_inr && // a paid term simply ends; there is nothing to cancel
            (sub.cancel_at_period_end ? (
              <button type="button" className={s.btn} disabled={busy} onClick={() => onAction('resume', sub)}>
                Keep it
              </button>
            ) : (
              <button type="button" className={s.btnDanger} disabled={busy} onClick={() => onAction('cancel', sub)}>
                Cancel
              </button>
            ))}
        </div>
      )}
    </div>
  );
}

export default function BillingCard({ signedIn }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);

  const load = useCallback(async () => {
    try {
      const [me, addons, usage, orders, events] = await Promise.all([pricingApi.me(), pricingApi.myAddons(), pricingApi.myUsage(), pricingApi.myOrders(), pricingApi.myEvents()]);
      setData({ me, addons, usage: usage.items, orders: orders.items, events: events.items });
      setError(null);
    } catch (e) {
      setError(friendlyError(e));
    }
  }, []);

  useEffect(() => {
    if (!signedIn) return undefined;
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [signedIn, load]);

  const act = async (kind, sub, value) => {
    setBusy(true);
    setNotice(null);
    try {
      if (kind === 'cancel') {
        const r = await pricingApi.cancelAddon(sub.id);
        setNotice({ ok: true, text: `${sub.name} stays active until ${day(r.period_end)}, then ends. Nothing more is charged.` });
      } else if (kind === 'resume') {
        await pricingApi.resumeAddon(sub.id);
        setNotice({ ok: true, text: `${sub.name} will no longer end — renew it before ${day(sub.period_end)} to keep it running.` });
      } else if (kind === 'quantity') {
        await pricingApi.setQuantity(sub.id, value);
        setNotice({ ok: true, text: `${sub.name} changes to ${value} at your next renewal.` });
      } else if (kind === 'renew') {
        const order = await pricingApi.renew(sub.id);
        const paid = await payOrder(order);
        setNotice({ ok: paid.status === 'paid', text: paid.status === 'paid' ? `${sub.name} renewed — order #${paid.id}.${sub.orion_inr ? ' Open ORION once to switch the new dates on for your company.' : ''}` : paid.note });
      }
      await load();
    } catch (e) {
      setNotice({ ok: false, text: friendlyError(e) });
    } finally {
      setBusy(false);
    }
  };

  if (!signedIn) {
    return (
      <Line icon={CreditCard} title="Not signed in" desc="Sign in to see your plan, add-ons and orders.">
        <Link href="/login?next=/settings%23billing" className={s.btn}>
          Sign in
        </Link>
      </Line>
    );
  }
  if (error) {
    return (
      <Line icon={AlertTriangle} title="Couldn’t load billing" desc={error}>
        <button type="button" className={s.btn} onClick={load}>
          Retry
        </button>
      </Line>
    );
  }
  if (!data) return <Line icon={CreditCard} title="Loading billing…" />;

  const { me, addons, usage, orders, events } = data;
  const held = addons.items.filter((x) => x.status === 'active');
  const monthly = held.filter((x) => !x.orion_inr);

  return (
    <>
      <Line
        icon={CreditCard}
        title={`${me.plan_name} plan`}
        desc={`${num(me.credits.balance)} credits available${me.credits.allowance ? ` · ${num(me.credits.allowance)} ${me.credits.period === 'one-time' ? 'one-time' : 'a month'}` : ''}`}
      >
        <Link href="/pricing#extra-credits" className={s.btn}>
          Buy credits
        </Link>
        <Link href="/pricing" className={s.btn}>
          Plans
        </Link>
      </Line>

      <Line
        icon={Puzzle}
        title="Add-ons"
        desc={
          monthly.length
            ? `${inr(addons.recurring_inr)}/month + GST for ${monthly.length} add-on${monthly.length === 1 ? '' : 's'} · next renewals ${inr(addons.next_renewal_inr)}/month${addons.orion_seats ? ` · ${addons.orion_seats} ORION seats` : ''}`
            : 'No monthly add-ons yet.'
        }
      >
        <Link href="/pricing#addons" className={s.btn}>
          Browse add-ons
        </Link>
      </Line>
      {held.length > 0 && (
        <div className={b.list}>
          {held.map((sub) => (
            <AddonRow key={`${sub.id}:${sub.pending_quantity || sub.quantity}`} sub={sub} busy={busy} onAction={act} />
          ))}
          <p className={b.policy}>
            Cancelling keeps an add-on to the end of its paid period. Quantity changes apply at the next renewal. Renewal is manual — nothing is charged automatically.
          </p>
        </div>
      )}
      {notice && (
        <p className={b.notice} data-ok={notice.ok ? 'true' : 'false'} role={notice.ok ? 'status' : 'alert'}>
          {notice.text}
        </p>
      )}

      {usage.map((m) => (
        <Line
          key={m.meter}
          icon={Activity}
          tone={m.over ? 'danger' : m.warn ? 'warn' : undefined}
          title={METER[m.meter] || m.meter}
          desc={
            <>
              <span className={b.meter} data-tone={m.over ? 'danger' : m.warn ? 'warn' : undefined}>
                <span style={{ width: `${Math.min(100, m.ratio * 100)}%` }} />
              </span>
              {num(m.used)} of {num(m.allowance)} since {day(m.since)}
              {m.over ? ` · ${num(m.over)} over${m.overage_due_inr ? ` (${inr(m.overage_due_inr)} overage)` : ''}` : m.warn ? ' · nearly used — add a pack or upgrade the tier' : ''}
            </>
          }
        />
      ))}

      <Line icon={Receipt} title="Orders" desc={orders.length ? null : 'No orders yet.'} />
      {orders.length > 0 && (
        <ul className={b.orders}>
          {orders.slice(0, 6).map((o) => (
            <li key={o.id}>
              <span>
                #{o.id} · {o.lines.map((l) => l.name).join(', ')}
              </span>
              <span className={b.when}>{day(o.paid_at || o.created_at)}</span>
              <b>{inr(o.total_inr)}</b>
              <span className={b.status} data-status={o.status} title={o.note || undefined}>
                {STATUS[o.status] || o.status}
              </span>
            </li>
          ))}
        </ul>
      )}

      {events.length > 0 && (
        <details className={b.history}>
          <summary>Activity</summary>
          <ul>
            {events.slice(0, 12).map((e, i) => (
              <li key={`${e.at}:${i}`}>
                <span>{EVENT[e.kind] || e.kind}</span>
                <span>{e.name || (e.kind === 'credits' ? `${num(e.detail?.credits || 0)} credits` : '')}</span>
                <span className={b.when}>{day(e.at)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}
