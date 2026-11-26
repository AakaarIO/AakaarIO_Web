'use client';

/**
 * Settings → Credits: the wallet (available, reserved, this month), daily
 * usage, where credits went (by action, agent, model, project), the token
 * mix, every ledger transaction, and a receipt for each AI task.
 *
 * Every number comes from the credit engine (API-Server/app/ace). Nothing is
 * computed here except formatting; empty states say so instead of showing
 * sample data.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Activity, AlertTriangle, BarChart3, Coins, History, Layers, ListChecks, Receipt, X } from 'lucide-react';
import { ACTION_LABEL, TYPE_LABEL, creditsApi } from '@/lib/credits';
import c from './credits.module.css';
import s from './settings.module.css';
import { SkeletonText } from '@/components/kit/Skeleton';
import { friendlyError } from '@/lib/friendlyError';

const num = (n) => Number(n || 0).toLocaleString('en-IN');
const day = (iso) => (iso ? new Date(iso.endsWith('Z') ? iso : `${iso}Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '—');
const when = (iso) =>
  iso ? new Date(iso.endsWith('Z') ? iso : `${iso}Z`).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';
const OUTCOME = {
  success: 'Completed',
  user_cancel: 'Cancelled by you',
  budget_exceeded: 'Stopped at budget',
  partial_failure: 'Partly completed',
  platform_failure: 'Our error — not charged',
  provider_failure: 'Model error — not charged',
  uncertain_usage: 'Timed out — not charged',
};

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
      {children && <div className={s.rowControl}>{children}</div>}
    </div>
  );
}

function Bars({ daily }) {
  const max = Math.max(1, ...daily.map((d) => d.credits));
  if (!daily.length) return <p className={c.empty}>No AI usage in the last 30 days.</p>;
  return (
    <div className={c.bars} role="img" aria-label={`Daily credits used, last ${daily.length} active days`}>
      {daily.map((d) => (
        <span key={d.date} className={c.bar} style={{ height: `${Math.max(4, (d.credits / max) * 100)}%` }} title={`${day(d.date)}: ${num(d.credits)} credits`} />
      ))}
    </div>
  );
}

function Breakdown({ title, rows, unit = 'credits' }) {
  const items = Object.entries(rows || {}).sort((a, b) => (b[1].tokens ?? b[1]) - (a[1].tokens ?? a[1]));
  if (!items.length) return null;
  return (
    <div className={c.breakdown}>
      <h4>{title}</h4>
      <ul>
        {items.slice(0, 6).map(([k, v]) => (
          <li key={k}>
            <span>{ACTION_LABEL[k] || k}</span>
            <b>{typeof v === 'object' ? `${num(v.calls)} calls · ${num(v.tokens)} tokens` : `${num(v)} ${unit}`}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ReceiptPanel({ id, onClose }) {
  const [r, setR] = useState(null);
  const [err, setErr] = useState(null);
  useEffect(() => {
    let live = true;
    creditsApi.task(id).then((x) => live && setR(x), (e) => live && setErr(friendlyError(e)));
    return () => {
      live = false;
    };
  }, [id]);
  return (
    <div className={c.receipt} role="dialog" aria-label="Task receipt">
      <button type="button" className={c.close} onClick={onClose} aria-label="Close receipt">
        <X size={14} />
      </button>
      {err && <p className={c.empty}>{err}</p>}
      {!r && !err && <SkeletonText lines={4} />}
      {r && (
        <>
          <h4>{ACTION_LABEL[r.action] || r.action}</h4>
          <p className={c.meta}>
            {OUTCOME[r.outcome] || r.status} · {when(r.created_at)}
          </p>
          <dl className={c.facts}>
            <div><dt>Estimated</dt><dd>{num(r.estimated_credits)}</dd></div>
            <div><dt>Reserved</dt><dd>{num(r.reserved_credits)}</dd></div>
            <div><dt>Used</dt><dd>{num(r.captured_credits)}</dd></div>
            <div><dt>Released</dt><dd>{num(r.released_credits)}</dd></div>
            {r.refunded_credits > 0 && <div><dt>Refunded</dt><dd>{num(r.refunded_credits)}</dd></div>}
          </dl>
          <p className={c.meta}>
            Tokens: {num(r.tokens.fresh_input)} input · {num(r.tokens.cached_input)} cached · {num(r.tokens.output)} output
          </p>
          {r.invocations.length > 0 && (
            <ul className={c.calls}>
              {r.invocations.map((i, n) => (
                <li key={n} data-billable={i.billable ? 'true' : 'false'}>
                  <span>{i.agent}</span>
                  <span>{i.model}</span>
                  <span>{i.billable ? `${num(i.fresh_input_tokens + i.cached_input_tokens)} in / ${num(i.output_tokens)} out` : i.status.toLowerCase()}</span>
                  {i.usage_source === 'ESTIMATED' && <em title="The provider didn't report usage; this call's tokens are estimated.">estimated</em>}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

export default function CreditsCard({ signedIn }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [open, setOpen] = useState(null);
  const [more, setMore] = useState(false);

  const load = useCallback(async () => {
    try {
      const [summary, usage, ledger, tasks] = await Promise.all([creditsApi.summary(), creditsApi.usage(30), creditsApi.ledger(50), creditsApi.tasks(20)]);
      setData({ summary, usage, ledger: ledger.items, tasks: tasks.items });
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

  const ledger = useMemo(() => (data ? data.ledger.filter((x) => more || !['RESERVE', 'RELEASE'].includes(x.type)) : []), [data, more]);

  if (!signedIn) {
    return (
      <Line icon={Coins} title="Not signed in" desc="Sign in to see your credits and usage.">
        <Link href="/login?next=/settings%23credits" className={s.btn}>
          Sign in
        </Link>
      </Line>
    );
  }
  if (error) {
    return (
      <Line icon={AlertTriangle} title="Couldn’t load credits" desc={error}>
        <button type="button" className={s.btn} onClick={load}>
          Retry
        </button>
      </Line>
    );
  }
  if (!data) return <Line icon={Coins} title="Loading credits…" />;

  const { summary, usage, tasks } = data;
  const failed = usage.tasks.failed_or_cancelled;

  return (
    <>
      <Line icon={Coins} title="Need more credits?" desc="Buy extra credits or change your plan on the pricing page.">
        <Link href="/pricing" className={s.btn} data-cursor="Pricing">
          View pricing
        </Link>
      </Line>
      <div className={c.tiles}>
        <div className={c.tile}>
          <span>Available</span>
          <b>{num(summary.available)}</b>
          <small>{summary.plan.name} · {summary.plan.period === 'one-time' ? `${num(summary.plan.allowance)} one-time` : `${num(summary.plan.allowance)} a month`}</small>
        </div>
        <div className={c.tile}>
          <span>Reserved</span>
          <b>{num(summary.reserved)}</b>
          <small>Held for tasks running now</small>
        </div>
        <div className={c.tile}>
          <span>Used this month</span>
          <b>{num(summary.month.consumed)}</b>
          <small>Since {day(summary.month.since)}</small>
        </div>
        <div className={c.tile}>
          <span>Added this month</span>
          <b>{num(summary.month.granted)}</b>
          <small>Plan credits, top-ups and grants</small>
        </div>
      </div>

      <Line icon={BarChart3} title="Daily usage" desc="Credits used per day, last 30 days." />
      <Bars daily={usage.daily} />

      <Line
        icon={Layers}
        title="Where credits went"
        desc={`${num(usage.tokens.fresh_input)} input · ${num(usage.tokens.cached_input)} cached · ${num(usage.tokens.output)} output tokens`}
      />
      <div className={c.grid}>
        <Breakdown title="By task" rows={usage.by_action} />
        <Breakdown title="By agent" rows={usage.by_agent} />
        <Breakdown title="By model" rows={usage.by_model} />
        <Breakdown title="By project" rows={usage.by_project} />
      </div>
      {failed > 0 && (
        <Line
          icon={Activity}
          title={`${num(failed)} task${failed === 1 ? '' : 's'} didn’t complete`}
          desc={`${num(usage.tasks.credits_released_on_failure)} reserved credits were returned${usage.tasks.credits_refunded ? ` · ${num(usage.tasks.credits_refunded)} refunded` : ''}.`}
        />
      )}

      <Line icon={ListChecks} title="Recent tasks" desc={tasks.length ? 'Open one for its receipt: estimate, reserved, used and released.' : 'No AI tasks yet.'} />
      {tasks.length > 0 && (
        <ul className={c.table}>
          {tasks.map((t) => (
            <li key={t.task_id}>
              <button type="button" onClick={() => setOpen(open === t.task_id ? null : t.task_id)} aria-expanded={open === t.task_id}>
                <span>{ACTION_LABEL[t.action] || t.action}</span>
                <span className={c.muted}>{OUTCOME[t.outcome] || t.status.toLowerCase()}</span>
                <span className={c.muted}>{when(t.created_at)}</span>
                <b>{t.status === 'RUNNING' || t.status === 'PAUSED' ? `${num(t.reserved_credits)} held` : num(t.captured_credits - t.refunded_credits)}</b>
              </button>
              {open === t.task_id && <ReceiptPanel id={t.task_id} onClose={() => setOpen(null)} />}
            </li>
          ))}
        </ul>
      )}

      <Line icon={History} title="Transactions" desc="Every change to your balance, newest first.">
        <button type="button" className={s.btn} onClick={() => setMore((m) => !m)}>
          {more ? 'Hide holds' : 'Show holds'}
        </button>
      </Line>
      {ledger.length ? (
        <ul className={c.table}>
          {ledger.map((x) => (
            <li key={x.id} className={c.txn}>
              <span>{TYPE_LABEL[x.type] || x.type}</span>
              <span className={c.muted}>{x.note || (x.task_id ? ACTION_LABEL[x.task_id] || 'AI task' : '')}</span>
              <span className={c.muted}>{when(x.at)}</span>
              <b data-sign={x.credits > 0 ? 'plus' : x.credits < 0 ? 'minus' : 'zero'}>
                {x.credits > 0 ? '+' : ''}
                {x.credits !== 0 ? num(x.credits) : x.reserved_delta < 0 && x.type === 'CAPTURE' ? `−${num(-x.reserved_delta)}` : '0'}
              </b>
              <span className={c.after}>{x.balance_after != null ? num(x.balance_after) : '—'}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className={c.empty}>No transactions yet.</p>
      )}
    </>
  );
}
