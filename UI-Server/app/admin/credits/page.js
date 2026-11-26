'use client';

/**
 * Admin → Credits (ACE operator console).
 *
 * Reconciliation and metrics, the model price book, FX, credit policies
 * (create → approve), wallet lookup with manual adjustments, and task lookup
 * with refunds. Access is enforced by the API (ACE_ADMIN_UIDS); this page
 * only reflects it. Every money change asks for a reason and carries an
 * idempotency key, so a double click can't apply it twice.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, ArrowLeft, CheckCircle2, Coins, Gauge, RefreshCw, Scale, Search, ShieldAlert, Tag } from 'lucide-react';
import { adminCreditsApi, ACTION_LABEL, TYPE_LABEL } from '@/lib/credits';
import { SkeletonList } from '@/components/kit/Skeleton';
import { friendlyError } from '@/lib/friendlyError';

const num = (n) => Number(n || 0).toLocaleString('en-IN');
const key = (p) => `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const usdPerM = (pico) => (Number(pico) / 1e6).toFixed(4).replace(/\.?0+$/, '');

function Panel({ icon: Icon, title, children, right }) {
  return (
    <section className="rounded-2xl border border-white/10 bg-white/[0.02] p-5">
      <header className="mb-4 flex items-center gap-2">
        <Icon size={16} className="text-orange-400" aria-hidden="true" />
        <h2 className="text-sm font-semibold text-white">{title}</h2>
        <div className="ml-auto">{right}</div>
      </header>
      {children}
    </section>
  );
}

function Field({ label, ...props }) {
  return (
    <label className="flex flex-col gap-1 text-xs text-gray-400">
      {label}
      <input
        {...props}
        className="rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-gray-100 placeholder-gray-600 focus:border-orange-500/60 focus:outline-none"
      />
    </label>
  );
}

function Btn({ children, ...props }) {
  return (
    <button
      type="button"
      {...props}
      className="rounded-lg bg-orange-500/90 px-3 py-2 text-xs font-semibold text-black hover:bg-orange-400 disabled:cursor-not-allowed disabled:opacity-40"
    >
      {children}
    </button>
  );
}

function Notice({ note }) {
  if (!note) return null;
  return (
    <p role={note.ok ? 'status' : 'alert'} className={`mt-3 rounded-lg px-3 py-2 text-xs ${note.ok ? 'bg-emerald-500/10 text-emerald-300' : 'bg-red-500/10 text-red-300'}`}>
      {note.text}
    </p>
  );
}

function useAction() {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null);
  const run = async (fn, okText) => {
    setBusy(true);
    setNote(null);
    try {
      const out = await fn();
      setNote({ ok: true, text: typeof okText === 'function' ? okText(out) : okText });
      return out;
    } catch (e) {
      setNote({ ok: false, text: friendlyError(e) });
      return null;
    } finally {
      setBusy(false);
    }
  };
  return { busy, note, run };
}

function PriceBook({ book, reload }) {
  const [f, setF] = useState({ provider: 'google', model: '', version: '', fresh: '', cached: '', output: '', verified: false, note: '' });
  const { busy, note, run } = useAction();
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const publish = () =>
    run(
      () =>
        adminCreditsApi.publishPrice({
          provider: f.provider.trim(), model: f.model.trim(), version: f.version.trim(), verified: f.verified, note: f.note,
          fresh_input_usd_per_million: f.fresh, cached_input_usd_per_million: f.cached, output_usd_per_million: f.output,
        }),
      (r) => `Published ${r.provider}/${r.model} ${r.version}. The previous version is retired and kept for past tasks.`,
    ).then((r) => r && reload());
  return (
    <Panel icon={Tag} title="Model price book">
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs text-gray-300">
          <thead className="text-gray-500">
            <tr>
              <th className="py-1 pr-3">Model</th><th className="pr-3">Version</th><th className="pr-3">$/M in</th><th className="pr-3">$/M cached</th>
              <th className="pr-3">$/M out</th><th className="pr-3">Status</th><th>Verified</th>
            </tr>
          </thead>
          <tbody>
            {book.models.map((p) => (
              <tr key={p.id} className="border-t border-white/5" data-status={p.status}>
                <td className="py-1.5 pr-3 font-mono">{p.provider}/{p.model}</td>
                <td className="pr-3">{p.version}</td>
                <td className="pr-3 tabular-nums">{usdPerM(p.fresh_input_pico_per_token)}</td>
                <td className="pr-3 tabular-nums">{usdPerM(p.cached_input_pico_per_token)}</td>
                <td className="pr-3 tabular-nums">{usdPerM(p.output_pico_per_token)}</td>
                <td className={`pr-3 ${p.status === 'ACTIVE' ? 'text-emerald-300' : 'text-gray-500'}`}>{p.status}</td>
                <td>{p.verified ? 'yes' : <span className="text-amber-300" title={p.note}>planning</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Field label="Provider" value={f.provider} onChange={set('provider')} placeholder="google" />
        <Field label="Model" value={f.model} onChange={set('model')} placeholder="gemini-flash-lite-latest" />
        <Field label="Version" value={f.version} onChange={set('version')} placeholder="2026-11-vendor" />
        <Field label="Note / source" value={f.note} onChange={set('note')} placeholder="Vendor price page, checked …" />
        <Field label="$ per M input" value={f.fresh} onChange={set('fresh')} inputMode="decimal" />
        <Field label="$ per M cached input" value={f.cached} onChange={set('cached')} inputMode="decimal" />
        <Field label="$ per M output" value={f.output} onChange={set('output')} inputMode="decimal" />
        <label className="flex items-end gap-2 pb-2 text-xs text-gray-400">
          <input type="checkbox" checked={f.verified} onChange={set('verified')} /> Checked on the vendor’s page
        </label>
      </div>
      <div className="mt-3">
        <Btn onClick={publish} disabled={busy || !f.model || !f.version || f.fresh === '' || f.cached === '' || f.output === ''}>
          Publish new version
        </Btn>
      </div>
      <Notice note={note} />
    </Panel>
  );
}

function Policies({ book, reload }) {
  const [f, setF] = useState({ version: '', inr: '1.29', basis: 'ACTUAL', profile: 'reference/routed', reason: '' });
  const { busy, note, run } = useAction();
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const fx = book.fx.find((x) => x.status === 'ACTIVE');
  return (
    <Panel icon={Scale} title="Credit policy & FX">
      <p className="mb-3 text-xs text-gray-400">
        Planning FX: <b className="text-gray-200">₹{fx ? (fx.rate_micro / 1e6).toFixed(2) : '—'}</b> per $ ({fx?.version}). Production refuses to settle until a policy is approved.
      </p>
      <ul className="mb-4 space-y-2">
        {book.policies.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-white/5 px-3 py-2 text-xs">
            <span className="font-mono text-gray-200">{p.version}</span>
            <span className="text-gray-400">₹{(p.inr_per_credit_pico / 1e12).toFixed(4)} / credit · {p.cost_basis}{p.cost_basis === 'PROFILE' ? ` (${p.basis_profile})` : ''} · min {p.min_credits_per_task}</span>
            <span className={p.status === 'APPROVED' ? 'text-emerald-300' : p.status === 'DRAFT' ? 'text-amber-300' : 'text-gray-500'}>{p.status}</span>
            {p.status === 'DRAFT' && (
              <Btn
                disabled={busy || f.reason.trim().length < 5}
                onClick={() => run(() => adminCreditsApi.approvePolicy(p.version, f.reason), `Approved ${p.version}.`).then((r) => r && reload())}
              >
                Approve
              </Btn>
            )}
          </li>
        ))}
      </ul>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Field label="New version" value={f.version} onChange={set('version')} placeholder="credit-policy-2026-11" />
        <Field label="₹ of model cost per credit" value={f.inr} onChange={set('inr')} inputMode="decimal" />
        <label className="flex flex-col gap-1 text-xs text-gray-400">
          Cost basis
          <select value={f.basis} onChange={set('basis')} className="rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-gray-100">
            <option value="ACTUAL">ACTUAL — the served model’s price</option>
            <option value="PROFILE">PROFILE — a fixed reference profile</option>
          </select>
        </label>
        <Field label="Reference profile" value={f.profile} onChange={set('profile')} disabled={f.basis !== 'PROFILE'} />
      </div>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <Btn
          disabled={busy || !f.version}
          onClick={() =>
            run(
              () => adminCreditsApi.createPolicy({ version: f.version, inr_per_credit: f.inr, cost_basis: f.basis, basis_profile: f.basis === 'PROFILE' ? f.profile : null }),
              'Draft created — approve it below.',
            ).then((r) => r && reload())
          }
        >
          Create draft
        </Btn>
        <div className="min-w-[260px] flex-1">
          <Field label="Approval reason (required to approve)" value={f.reason} onChange={set('reason')} placeholder="Signed off by finance on …" />
        </div>
      </div>
      <Notice note={note} />
    </Panel>
  );
}

function WalletTools() {
  const [owner, setOwner] = useState('');
  const [w, setW] = useState(null);
  const [adj, setAdj] = useState({ credits: '', reason: '' });
  const [refund, setRefund] = useState({ task: '', credits: '', reason: '' });
  const { busy, note, run } = useAction();
  const look = () => run(() => adminCreditsApi.wallet(owner.trim()), 'Loaded.').then((r) => r && setW(r));
  return (
    <Panel icon={Coins} title="Wallets, adjustments & refunds">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[280px] flex-1">
          <Field label="Account (user id)" value={owner} onChange={(e) => setOwner(e.target.value)} placeholder="uuid" />
        </div>
        <Btn onClick={look} disabled={busy || !owner.trim()}>
          <Search size={12} className="mr-1 inline" aria-hidden="true" />
          Look up
        </Btn>
      </div>
      {w && (
        <div className="mt-4 space-y-3 text-xs text-gray-300">
          <p>
            Available <b className="text-orange-300">{num(w.wallet.available)}</b> · reserved {num(w.wallet.reserved)} · granted {num(w.wallet.lifetime_granted)} · consumed {num(w.wallet.lifetime_consumed)} ·{' '}
            {w.reconciliation.ok ? <span className="text-emerald-300">ledger agrees</span> : <span className="text-red-300">LEDGER MISMATCH</span>}
          </p>
          <div className="max-h-56 overflow-y-auto rounded-lg border border-white/5">
            <table className="w-full text-left">
              <tbody>
                {w.ledger.map((x) => (
                  <tr key={x.id} className="border-t border-white/5">
                    <td className="px-2 py-1">{TYPE_LABEL[x.type] || x.type}</td>
                    <td className="px-2 tabular-nums">{x.credits}</td>
                    <td className="px-2 tabular-nums text-gray-500">res {x.reserved_delta}</td>
                    <td className="px-2 tabular-nums">→ {x.balance_after ?? '—'}</td>
                    <td className="px-2 text-gray-500">{x.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <Field label="Adjust by (+/− credits)" value={adj.credits} onChange={(e) => setAdj((a) => ({ ...a, credits: e.target.value }))} inputMode="numeric" />
            <div className="md:col-span-2">
              <Field label="Reason (audited)" value={adj.reason} onChange={(e) => setAdj((a) => ({ ...a, reason: e.target.value }))} />
            </div>
          </div>
          <Btn
            disabled={busy || !Number(adj.credits) || adj.reason.trim().length < 5}
            onClick={() =>
              run(
                () => adminCreditsApi.adjust({ owner_id: owner.trim(), credits: Number(adj.credits), reason: adj.reason, idempotency_key: key('adj') }),
                (r) => `Balance ${num(r.balance_before)} → ${num(r.balance_after)}.`,
              ).then((r) => r && look())
            }
          >
            Apply adjustment
          </Btn>
          <div className="grid grid-cols-1 gap-3 pt-3 md:grid-cols-4">
            <div className="md:col-span-2">
              <Field label="Refund task id" value={refund.task} onChange={(e) => setRefund((a) => ({ ...a, task: e.target.value }))} placeholder="tsk_…" />
            </div>
            <Field label="Credits" value={refund.credits} onChange={(e) => setRefund((a) => ({ ...a, credits: e.target.value }))} inputMode="numeric" />
            <Field label="Reason (audited)" value={refund.reason} onChange={(e) => setRefund((a) => ({ ...a, reason: e.target.value }))} />
          </div>
          <Btn
            disabled={busy || !refund.task || !(Number(refund.credits) > 0) || refund.reason.trim().length < 5}
            onClick={() =>
              run(() => adminCreditsApi.refund(refund.task.trim(), { credits: Number(refund.credits), reason: refund.reason, idempotency_key: key('rf') }), (r) => `Refunded — ${num(r.refunded_credits)} credits on this task in total.`).then(
                (r) => r && look(),
              )
            }
          >
            Refund
          </Btn>
          <ul className="space-y-1 pt-2">
            {w.tasks.slice(0, 12).map((t) => (
              <li key={t.task_id} className="flex flex-wrap gap-3 text-gray-400">
                <span className="font-mono text-gray-300">{t.task_id}</span>
                <span>{ACTION_LABEL[t.action] || t.action}</span>
                <span>{t.status}</span>
                <span>used {num(t.captured_credits)} / held {num(t.reserved_credits)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <Notice note={note} />
    </Panel>
  );
}

export default function AdminCredits() {
  const [state, setState] = useState({ status: 'loading' });

  const load = useCallback(async () => {
    try {
      const [book, recon, metrics] = await Promise.all([adminCreditsApi.priceBooks(), adminCreditsApi.reconciliation(), adminCreditsApi.metrics(30)]);
      setState({ status: 'ready', book, recon, metrics });
    } catch (e) {
      setState({ status: e.status === 403 ? 'forbidden' : e.status === 401 ? 'signed-out' : 'error', message: friendlyError(e) });
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  const issues = useMemo(() => {
    if (state.status !== 'ready') return 0;
    const r = state.recon;
    return r.wallet_mismatches.length + r.stuck_tasks.length + (r.unattributed_invocations ? 1 : 0);
  }, [state]);

  return (
    <main className="min-h-screen bg-[#07080a] px-4 py-8 text-gray-200 md:px-10">
      <div className="mx-auto max-w-6xl space-y-5">
        <header className="flex flex-wrap items-center gap-3">
          <Link href="/settings#credits" className="inline-flex items-center gap-1 text-xs text-gray-400 hover:text-gray-200">
            <ArrowLeft size={14} aria-hidden="true" /> Settings
          </Link>
          <h1 className="text-xl font-semibold text-white">Credit engine — operators</h1>
          <button type="button" onClick={load} className="ml-auto inline-flex items-center gap-1 rounded-lg border border-white/10 px-3 py-1.5 text-xs text-gray-300 hover:border-orange-500/50">
            <RefreshCw size={12} aria-hidden="true" /> Refresh
          </button>
        </header>

        {state.status === 'loading' && <SkeletonList rows={4} label="Loading credit accounts" />}
        {state.status === 'forbidden' && (
          <p className="flex items-center gap-2 rounded-xl border border-white/10 p-4 text-sm text-gray-300">
            <ShieldAlert size={16} className="text-orange-400" aria-hidden="true" /> This console is for credit operators only.
          </p>
        )}
        {state.status === 'signed-out' && (
          <p className="text-sm text-gray-300">
            <Link href="/login?next=/admin/credits" className="text-orange-400 underline">Sign in</Link> as an operator.
          </p>
        )}
        {state.status === 'error' && <p className="text-sm text-red-300">{state.message}</p>}

        {state.status === 'ready' && (
          <>
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              <Panel icon={issues ? AlertTriangle : CheckCircle2} title="Reconciliation">
                <ul className="space-y-1.5 text-xs text-gray-300">
                  <li>{num(state.recon.wallets_checked)} wallets checked · <b className={state.recon.wallet_mismatches.length ? 'text-red-300' : 'text-emerald-300'}>{state.recon.wallet_mismatches.length} mismatched</b></li>
                  <li>{state.recon.stuck_tasks.length} tasks without activity for 30+ minutes</li>
                  <li>{state.recon.uncaptured_tasks.length} tasks used more than they had reserved (absorbed)</li>
                  <li>{num(state.recon.uncertain_invocations)} timed-out calls (usage unknown, absorbed) · {num(state.recon.unattributed_invocations)} calls with no task</li>
                  {state.recon.fallback_priced_models.map((m) => (
                    <li key={m.model} className="text-amber-300">
                      {m.model}: {num(m.invocations)} calls priced with the fallback — publish its real price.
                    </li>
                  ))}
                </ul>
              </Panel>
              <Panel icon={Gauge} title="Last 30 days">
                <ul className="space-y-1.5 text-xs text-gray-300">
                  <li>{num(state.metrics.settled_tasks)} settled tasks · avg {state.metrics.average_credits_per_task ?? '—'} credits</li>
                  <li>
                    Estimate error P90: {state.metrics.estimation_error.p90 != null ? `${Math.round(state.metrics.estimation_error.p90 * 100)}%` : 'not enough data'} (target ≤ 20%, {num(state.metrics.estimation_error.samples)} samples)
                  </li>
                  <li>{num(state.metrics.failed_calls)} failed calls · {num(state.metrics.provider_timeouts)} timeouts · {num(state.metrics.estimated_usage_calls)} calls with estimated usage</li>
                  {Object.entries(state.metrics.actual_cost_usd_by_model).map(([m, v]) => (
                    <li key={m} className="text-gray-400">{m}: ${v} actual model cost</li>
                  ))}
                </ul>
              </Panel>
            </div>
            <PriceBook book={state.book} reload={load} />
            <Policies book={state.book} reload={load} />
            <WalletTools />
          </>
        )}
      </div>
    </main>
  );
}
