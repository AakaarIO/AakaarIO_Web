'use client';

// ECommerceAlerts — inventory and checkout health from the store integration.
// Read-only: Maintenance IO never changes stock, prices or orders.

import { useMemo } from 'react';
import { ExternalLink, PackageX, ShoppingCart } from 'lucide-react';
import { mio } from '@/lib/maintenance';
import { timeAgo } from '@/lib/sitehost';
import s from '../maintenance.module.css';
import { Empty, ErrorBox, Section, SevPill, Skeleton, useLoad } from './ui';

export default function ECommerceAlerts({ projectId, onOpenIncident, go }) {
  const comps = useLoad(() => mio.components(projectId), [projectId]);
  const commerce = comps.data?.components.find((c) => c.kind === 'commerce');
  const checks = useLoad(() => (commerce ? mio.checks(projectId, commerce.id, 1) : Promise.resolve({ checks: [] })), [projectId, commerce?.id], { poll: 30000 });
  const incs = useLoad(() => mio.incidents(projectId, { status: 'open' }), [projectId], { poll: 30000 });
  const ev = checks.data?.checks?.[0]?.evidence;
  const alerts = useMemo(() => (incs.data?.incidents || []).filter((i) => i.category === 'commerce'), [incs.data]);
  if (comps.loading && !comps.data) return <Skeleton lines={5} />;
  if (!commerce)
    return (
      <Empty icon={ShoppingCart} title="No store connected" text="Connect Shopify, WooCommerce or your own products API to watch stock levels, prices and checkout failures. Maintenance IO only reads — it never changes inventory.">
        <button type="button" className={s.btnPrimary} onClick={() => go('components', null, 'commerce')}>Connect a store</button>
      </Empty>
    );
  const last = checks.data?.checks?.[0];
  return (
    <div className={s.stack}>
      <ErrorBox error={comps.error || checks.error || incs.error} />
      <div className={s.metrics}>
        <div className={s.metric}><span>Products</span><b>{ev?.products ?? '—'}</b><small>{ev ? `${ev.tracked} with stock tracking` : 'not read yet'}</small></div>
        <div className={s.metric} data-alert={ev?.low?.length ? 'warn' : undefined}><span>Low stock</span><b>{ev?.low?.length ?? '—'}</b><small>below {ev?.threshold ?? '—'} units</small></div>
        <div className={s.metric} data-alert={ev?.out_of_stock?.length ? 'warn' : undefined}><span>Out of stock</span><b>{ev?.out_of_stock?.length ?? '—'}</b><small>{ev?.platform?.replace('_', ' ') || ''}</small></div>
        <div className={s.metric} data-alert={ev?.orders_window?.failure_rate_pct >= 5 ? 'bad' : undefined}>
          <span>Checkout failures</span>
          <b>{ev?.orders_window?.failure_rate_pct != null ? `${ev.orders_window.failure_rate_pct}%` : '—'}</b>
          <small>{ev?.orders_window?.events_connected ? `${ev.orders_window.total} orders last window` : 'order events not connected'}</small>
        </div>
      </div>
      {last && <p className={s.hint}>Last read {timeAgo(last.checked_at)} · {last.summary}</p>}

      <Section title="Store alerts" sub="Each alert says the product, the stock, your threshold and what to do">
        {alerts.length ? (
          <ul className={s.miniList}>
            {alerts.map((i) => (
              <li key={i.id}>
                <button type="button" onClick={() => onOpenIncident(i.id)}>
                  <SevPill severity={i.severity} /> <span>{i.title}</span> <small className={s.dim}>{timeAgo(i.first_seen)}</small>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className={s.hint}>No open store alerts.</p>
        )}
      </Section>

      <div className={s.twoCol}>
        <Section title="Low stock">
          {ev?.low?.length ? (
            <table className={s.table}>
              <thead><tr><th>Product</th><th>SKU</th><th>Stock</th></tr></thead>
              <tbody>{ev.low.map((p) => <tr key={p.sku}><td>{p.name}</td><td><code>{p.sku}</code></td><td className={s.warnText}>{p.stock}</td></tr>)}</tbody>
            </table>
          ) : <p className={s.hint}>Nothing below the threshold.</p>}
        </Section>
        <Section title="Out of stock">
          {ev?.out_of_stock?.length ? (
            <table className={s.table}>
              <thead><tr><th>Product</th><th>SKU</th></tr></thead>
              <tbody>{ev.out_of_stock.map((p) => <tr key={p.sku}><td>{p.name}</td><td><code>{p.sku}</code></td></tr>)}</tbody>
            </table>
          ) : <p className={s.hint}><PackageX size={13} /> Nothing out of stock.</p>}
        </Section>
      </div>
      {ev?.critical?.length > 0 && (
        <Section title="Critical products" sub="Your own thresholds per product">
          <table className={s.table}>
            <thead><tr><th>SKU</th><th>Threshold</th><th>Stock</th></tr></thead>
            <tbody>{ev.critical.map((c) => <tr key={c.sku}><td><code>{c.sku}</code></td><td>{c.threshold}</td><td className={c.stock != null && c.stock < c.threshold ? s.badText : ''}>{c.stock ?? 'not found'}</td></tr>)}</tbody>
          </table>
        </Section>
      )}
      <p className={s.hint}>
        Restock or change availability in your store’s admin <ExternalLink size={11} /> — Maintenance IO alerts you, but inventory changes always stay with you.
      </p>
    </div>
  );
}
