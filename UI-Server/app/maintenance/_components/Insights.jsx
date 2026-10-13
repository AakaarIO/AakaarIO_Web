'use client';

// Insights — API usage & cost, hosting usage, reports, integrations and the
// website blueprint. Every figure is labelled with where it comes from:
// "reported" / "confirmed by provider" (measured), "estimated" (your price
// table or unit rates), or missing ("—", never a made-up number).

import { useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Circle, Copy, ExternalLink, HelpCircle, Plug, Search, Send, Sparkles, X } from 'lucide-react';
import { can, mio, needs } from '@/lib/maintenance';
import { timeAgo } from '@/lib/sitehost';
import s from '../maintenance.module.css';
import { ActionButton, ErrorBox, Section, Skeleton, fmtMs, fmtPct, useLoad } from './ui';

const RANGES = ['1h', '24h', '7d', '30d'];
export const usd = (v, d = 2) => (v == null ? '—' : `$${Number(v).toFixed(v > 0 && v < 0.01 ? 4 : d)}`);
const num = (v) => (v == null ? '—' : Number(v).toLocaleString());
const gb = (v) => (v == null ? '—' : v >= 1 ? `${v.toFixed(2)} GB` : `${(v * 1000).toFixed(1)} MB`);

function CopyBtn({ text, label = 'Copy' }) {
  const [ok, setOk] = useState(false);
  return (
    <button type="button" className={s.btnGhost} onClick={async () => { try { await navigator.clipboard.writeText(text); setOk(true); setTimeout(() => setOk(false), 1300); } catch { /* blocked */ } }}>
      <Copy size={13} /> {ok ? 'Copied' : label}
    </button>
  );
}

export function Source({ kind }) {
  const label = { reported: 'reported', estimated: 'estimated', confirmed: 'confirmed by provider', budget: 'your budget', inferred: 'inferred', unknown: 'unknown' }[kind] || kind;
  return <span className={s.source} data-kind={kind}>{label}</span>;
}

/** Requests per bucket (bars) with failed calls stacked in red. */
export function UsageBars({ series, height = 80 }) {
  if (!series?.some((p) => p.requests)) return <p className={s.hint}>No API calls in this range.</p>;
  const max = Math.max(...series.map((p) => p.requests), 1);
  return (
    <div className={s.bars} style={{ height }} aria-label="API requests over the selected range">
      {series.map((p, i) => (
        <i key={i} title={`${new Date(p.at).toLocaleString()} · ${p.requests} calls · ${p.errors} failed · ${usd(p.cost, 3)}`} style={{ height: `${Math.max((p.requests / max) * 100, p.requests ? 3 : 0)}%` }}>
          {p.errors > 0 && <b style={{ height: `${(p.errors / p.requests) * 100}%` }} />}
        </i>
      ))}
    </div>
  );
}

function NeedsComponent({ kind, name, text, role, onAddKind }) {
  const manage = can(role, 'manage_components');
  return (
    <div className={s.callout}>
      <Plug size={15} aria-hidden="true" />
      <span>
        {text}{' '}
        <button type="button" className={s.linkBtn} disabled={!manage} title={manage ? '' : `Needs ${needs('manage_components')} or higher`} onClick={() => onAddKind(kind)}>Add {name}</button>
      </span>
    </div>
  );
}

// ── API usage & cost ─────────────────────────────────────────────────────────
const GROUPS = [['by_provider', 'Provider'], ['by_model', 'Model'], ['by_agent', 'Agent'], ['by_env', 'Environment']];

export function ApiUsage({ projectId, role, version, onAddKind }) {
  const [range, setRange] = useState('24h');
  const [group, setGroup] = useState('by_provider');
  const u = useLoad(() => mio.usage(projectId, range), [projectId, range, version], { poll: 30000 });
  const comps = useLoad(() => mio.components(projectId), [projectId, version]);
  const snip = useLoad(() => mio.snippet(projectId), [projectId]);
  const [err, setErr] = useState(null);
  const [budget, setBudget] = useState(null);
  if (u.loading && !u.data) return <Skeleton lines={6} />;
  if (!u.data) return <ErrorBox error={u.error} onRetry={u.reload} />;
  const d = u.data;
  const t = d.totals;
  const installed = comps.data?.components?.some((c) => c.kind === 'api_usage');
  const b = budget || { daily_usd: d.budgets.daily_usd ?? '', monthly_usd: d.budgets.monthly_usd ?? '' };
  const q = d.provider_quota;
  const errors = t.errors_4xx + t.errors_5xx + t.rate_limited + t.timeouts;
  const policies = can(role, 'change_policies');
  const curl = snip.data?.usage_url
    ? `curl -X POST ${snip.data.usage_url} \\\n  -H "Content-Type: application/json" \\\n  -d '${JSON.stringify(snip.data.usage_example)}'`
    : '';
  const js = snip.data?.usage_url
    ? `// after each provider call (batch up to 200 events per request)\nawait fetch('${snip.data.usage_url}', {\n  method: 'POST',\n  headers: { 'Content-Type': 'text/plain' },\n  body: JSON.stringify({ events: [{\n    provider: 'openai', model: res.model, agent: 'support-bot', environment: 'production',\n    status: 200, latency_ms: Date.now() - started, retries: 0,\n    input_tokens: res.usage.prompt_tokens, output_tokens: res.usage.completion_tokens,\n    cost_usd: null, // send it when the provider reports it; otherwise it's estimated\n  }] }),\n});`
    : '';
  return (
    <div className={s.stack}>
      <ErrorBox error={err || u.error} onRetry={u.reload} />
      {comps.data && !installed && (
        <NeedsComponent kind="api_usage" name="API usage & cost" role={role} onAddKind={onAddKind} text="Usage is recorded as soon as events arrive, but alerts (budgets, spikes, 429s, runaway agents, provider quota) need the API usage & cost component." />
      )}
      <div className={s.overviewHead}>
        <p className={s.hint}>Calls your services make to external APIs and AI providers — from the usage events you send{q?.ok ? ' and your OpenRouter key' : ''}.</p>
        <div className={s.rangeTabs} role="tablist" aria-label="Time range">
          {RANGES.map((r) => <button key={r} type="button" role="tab" aria-selected={range === r} onClick={() => setRange(r)}>{r}</button>)}
        </div>
      </div>

      {!d.connected && !q && (
        <div className={s.callout}><HelpCircle size={15} aria-hidden="true" /><span>No usage data yet. Send usage events from your services (see <b>Send usage events</b> below) or add an OpenRouter key to the API usage component.</span></div>
      )}

      <div className={s.metrics}>
        <div className={s.metric}><span>Requests ({range})</span><b>{num(t.requests)}</b><small>{t.retries ? `${num(t.retries)} retries` : 'no retries'}</small></div>
        <div className={s.metric} data-alert={t.error_rate_pct >= 25 ? 'bad' : t.error_rate_pct >= 5 ? 'warn' : undefined}><span>Error rate</span><b>{fmtPct(t.error_rate_pct)}</b><small>{num(errors)} failed calls</small></div>
        <div className={s.metric} data-alert={t.rate_limited ? 'warn' : undefined}><span>Rate-limited (429)</span><b>{num(t.rate_limited)}</b><small>{num(t.timeouts)} timeouts</small></div>
        <div className={s.metric}><span>Latency p95</span><b>{fmtMs(t.p95_ms)}</b><small>p50 {fmtMs(t.p50_ms)} · p99 {fmtMs(t.p99_ms)}</small></div>
        <div className={s.metric}><span>Tokens</span><b>{num(t.input_tokens + t.output_tokens)}</b><small>{num(t.input_tokens)} in · {num(t.output_tokens)} out</small></div>
        <div className={s.metric}><span>Spend ({range})</span><b>{usd(t.cost_reported + t.cost_estimated)}</b><small>{usd(t.cost_reported)} reported · {usd(t.cost_estimated)} estimated</small></div>
      </div>

      <Section title="Requests & failures" sub="Bars are calls per period; the red part failed (4xx, 5xx, 429, timeouts)">
        <UsageBars series={d.series} />
      </Section>

      <div className={s.twoCol}>
        <Section title="Budget & forecast" sub="Spend includes estimates where providers don't report cost">
          <ul className={s.kvList}>
            <li><span>Today</span><b>{usd(d.today.spend)}</b>{d.budgets.daily_usd ? <small>of {usd(d.budgets.daily_usd)} <Source kind="budget" /></small> : <small className={s.dim}>no daily budget</small>}</li>
            <li><span>This month</span><b>{usd(d.month.spend)}</b><small>{usd(d.month.reported)} <Source kind="reported" /> + {usd(d.month.estimated)} <Source kind="estimated" /></small></li>
            <li><span>Month-end forecast</span><b data-alert={d.budgets.monthly_usd && d.month.forecast > d.budgets.monthly_usd ? 'warn' : undefined}>{d.month.spend ? usd(d.month.forecast) : '—'}</b>{d.budgets.monthly_usd ? <small>budget {usd(d.budgets.monthly_usd)} <Source kind="budget" /></small> : <small className={s.dim}>linear, from this month so far</small>}</li>
          </ul>
          {policies ? (
            <form className={s.inlineForm} onSubmit={async (e) => {
              e.preventDefault();
              setErr(null);
              try {
                await mio.setBudgets(projectId, { daily_usd: b.daily_usd === '' ? null : Number(b.daily_usd), monthly_usd: b.monthly_usd === '' ? null : Number(b.monthly_usd) });
                setBudget(null);
                u.reload();
              } catch (x) { setErr(x); }
            }}>
              <label className={s.field}><span>Daily budget (USD)</span><input type="number" min="0" step="0.01" value={b.daily_usd} onChange={(e) => setBudget({ ...b, daily_usd: e.target.value })} placeholder="none" /></label>
              <label className={s.field}><span>Monthly budget (USD)</span><input type="number" min="0" step="0.01" value={b.monthly_usd} onChange={(e) => setBudget({ ...b, monthly_usd: e.target.value })} placeholder="none" /></label>
              <button type="submit" className={s.btnGhost}>Save budgets</button>
            </form>
          ) : <p className={s.hint}>Budgets can be changed by admins.</p>}
        </Section>
        <Section title="Provider quota & billing" sub="Read from the providers — separate from the budgets you set">
          {d.provider_billed.length > 0 && (
            <ul className={s.kvList}>
              {d.provider_billed.map((x) => x.ok ? (
                <li key={x.provider}><span>{x.provider === 'openai' ? 'OpenAI' : 'Anthropic'} billed this month</span><b>{usd(x.month_usd)}</b><small>today {usd(x.today_usd)} · <Source kind="confirmed" /> {timeAgo(x.checked_at)}</small></li>
              ) : (
                <li key={x.provider}><span>{x.provider === 'openai' ? 'OpenAI' : 'Anthropic'} billing</span><b data-alert="warn">—</b><small className={s.badText}>{x.error}</small></li>
              ))}
            </ul>
          )}
          {!q ? (
            <p className={s.hint}>{d.provider_billed.length ? 'OpenRouter isn’t connected.' : 'Not connected.'} On the API usage component: an OpenRouter key reads credit usage and limit; an OpenAI or Anthropic admin key reads billed cost. Other providers: use budgets.</p>
          ) : !q.ok ? (
            <p className={s.badText}>Can't read OpenRouter usage: {q.error}</p>
          ) : (
            <ul className={s.kvList}>
              <li><span>Provider</span><b>OpenRouter</b><small><Source kind="confirmed" /> {q.checked_at ? timeAgo(q.checked_at) : ''}</small></li>
              <li><span>Used</span><b>{usd(q.usage_usd)}</b><small>{q.label || ''}</small></li>
              <li><span>Limit</span><b>{q.limit_usd == null ? 'No limit' : usd(q.limit_usd)}</b><small>{q.free_tier ? 'free tier' : ''}</small></li>
              <li><span>Remaining</span><b data-alert={q.limit_usd && q.remaining_usd <= 0.2 * q.limit_usd ? 'warn' : undefined}>{q.remaining_usd == null ? '—' : usd(q.remaining_usd)}</b><small /></li>
            </ul>
          )}
        </Section>
      </div>

      <Section title="Breakdown" actions={
        <div className={s.rangeTabs} role="tablist" aria-label="Group by">
          {GROUPS.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={group === k} onClick={() => setGroup(k)}>{l}</button>)}
        </div>
      }>
        {!d[group].length ? <p className={s.hint}>Nothing yet.</p> : (
          <div className={s.tableWrap}>
            <table className={s.table}>
              <thead><tr><th>{GROUPS.find(([k]) => k === group)[1]}</th><th>Calls</th><th>Errors</th><th>429</th><th>p95</th><th>Tokens</th><th>Spend</th></tr></thead>
              <tbody>
                {d[group].map((r) => (
                  <tr key={r.key}>
                    <td><code>{r.key}</code></td><td>{num(r.requests)}</td><td>{fmtPct(r.error_rate_pct)}</td><td>{num(r.rate_limited)}</td><td>{fmtMs(r.p95_ms)}</td>
                    <td>{num(r.input_tokens + r.output_tokens)}</td>
                    <td title={`${usd(r.cost_reported, 4)} reported · ${usd(r.cost_estimated, 4)} estimated`}>{usd(r.cost_reported + r.cost_estimated)}{r.cost_estimated > 0 && <small className={s.dim}> est.</small>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {t.unpriced_requests > 0 && <p className={s.hint}>{num(t.unpriced_requests)} calls used a model with no known price — add it to the price table on the API usage component to estimate their cost.</p>}
      </Section>

      <Section title="Send usage events" sub="Your services report each call: counts and metadata only — never prompts, responses or keys">
        {snip.data ? (
          <>
            <p className={s.hint}>POST to this project's write-only usage address (batch up to 200 events; <code>cost_usd</code> when the provider reports it, otherwise tokens are priced from the price table and marked estimated).</p>
            <pre className={s.code}>{js}</pre>
            <div className={s.rowActions}><CopyBtn text={js} label="Copy JavaScript" /><CopyBtn text={curl} label="Copy curl" /><CopyBtn text={snip.data.usage_url} label="Copy URL" /></div>
          </>
        ) : <Skeleton lines={2} />}
      </Section>
    </div>
  );
}

// ── infrastructure ───────────────────────────────────────────────────────────
const RATE_LABELS = [['bandwidth_gb', 'Bandwidth ($ per GB)'], ['storage_gb_month', 'Storage ($ per GB-month)'], ['build_minute', 'Builds ($ per minute)'], ['requests_million', 'Requests ($ per million)']];

export function Infrastructure({ projectId, role }) {
  const inf = useLoad(() => mio.infrastructure(projectId), [projectId]);
  const [rates, setRates] = useState(null);
  const [bill, setBill] = useState({ provider: '', month: new Date().toISOString().slice(0, 7), amount_usd: '', note: '' });
  const [err, setErr] = useState(null);
  if (inf.loading && !inf.data) return <Skeleton lines={5} />;
  if (!inf.data) return <ErrorBox error={inf.error} onRetry={inf.reload} />;
  const d = inf.data;
  const r = rates || Object.fromEntries(RATE_LABELS.map(([k]) => [k, d.rates[k] ?? '']));
  const policies = can(role, 'change_policies');
  const m = d.measured;
  const b = d.bills;
  return (
    <div className={s.stack}>
      <ErrorBox error={err || inf.error} onRetry={inf.reload} />
      {d.hosting === 'external' && <div className={s.callout}><HelpCircle size={15} aria-hidden="true" /><span>{d.reason} For server CPU, memory and disk, add the Infrastructure metrics component.</span></div>}
      <div className={s.metrics}>
        {d.usage && (
          <>
            <div className={s.metric}><span>Requests (30 days)</span><b>{num(d.usage.requests_30d)}</b><small>served by Deployer.io</small></div>
            <div className={s.metric}><span>Bandwidth (30 days)</span><b>{gb(d.usage.bandwidth_gb_30d)}</b><small>measured</small></div>
            <div className={s.metric}><span>Storage</span><b>{gb(d.usage.storage_gb)}</b><small>live + rollback releases</small></div>
            <div className={s.metric}><span>Build minutes (30 days)</span><b>{d.usage.build_minutes_30d}</b><small>measured</small></div>
            <div className={s.metric} data-alert={d.usage.failed_releases_30d ? 'warn' : undefined}><span>Releases (30 days)</span><b>{d.usage.releases_30d}</b><small>{d.usage.failed_releases_30d} failed</small></div>
          </>
        )}
        <div className={s.metric}><span>Uptime (30 days)</span><b>{fmtPct(m.uptime_pct_30d)}</b><small>{m.checks_30d ? `${num(m.checks_30d)} checks` : 'no uptime checks yet'}</small></div>
        <div className={s.metric}><span>Response time (30 days)</span><b>{fmtMs(m.avg_ms_30d)}</b><small>p95 {fmtMs(m.p95_ms_30d)}</small></div>
        <div className={s.metric}><span>Billed this month</span><b>{b.items.length ? usd(b.this_month_usd) : '—'}</b><small>{b.items.length ? `last month ${usd(b.last_month_usd)}` : 'no bills recorded'}</small></div>
        {d.cost && <div className={s.metric}><span>Estimated monthly cost</span><b>{d.cost.monthly_usd == null ? '—' : usd(d.cost.monthly_usd)}</b><small><Source kind="estimated" /></small></div>}
      </div>
      {d.usage && (
        <div className={s.twoCol}>
          <Section title="By environment" sub="Last 30 days">
            {!Object.keys(d.usage.by_env).length ? <p className={s.hint}>No environments yet.</p> : (
              <ul className={s.kvList}>
                {Object.entries(d.usage.by_env).map(([env, v]) => <li key={env}><span>{env}</span><b>{num(v.requests)} req</b><small>{gb(v.bytes / 1e9)} · {v.live ? 'live' : 'not live'}</small></li>)}
              </ul>
            )}
          </Section>
          <Section title="Cost estimate" sub={d.cost.note}>
            {Object.keys(d.cost.parts).length ? (
              <ul className={s.kvList}>{Object.entries(d.cost.parts).map(([k, v]) => <li key={k}><span>{k}</span><b>{usd(v)}</b><small><Source kind="estimated" /></small></li>)}</ul>
            ) : <p className={s.hint}>Add your unit prices below to estimate a monthly cost. Nothing is guessed.</p>}
            {d.cost.missing_rates.length > 0 && Object.keys(d.cost.parts).length > 0 && <p className={s.hint}>Not included (no rate): {d.cost.missing_rates.map((k) => RATE_LABELS.find(([x]) => x === k)?.[1].split(' (')[0]).join(', ')}.</p>}
          </Section>
        </div>
      )}
      <Section title="Hosting bills" sub={`What you actually paid — ${b.label}. Kept apart from estimates.`}>
        {b.items.length ? (
          <div className={s.tableWrap}>
            <table className={s.table}>
              <thead><tr><th>Month</th><th>Provider</th><th>Amount</th><th>Note</th><th /></tr></thead>
              <tbody>
                {b.items.map((x) => (
                  <tr key={x.id}>
                    <td>{x.month}</td><td>{x.provider}</td><td>{usd(x.amount_usd)} <Source kind="reported" /></td><td className={s.dim}>{x.note}</td>
                    <td>{policies && <ActionButton className={s.iconDanger} aria-label="Remove bill" onError={setErr} onClick={async () => { inf.setData(await mio.removeBill(projectId, x.id)); }}><X size={13} /></ActionButton>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className={s.hint}>No bills recorded. Add your hosting / cloud invoices to track real spend month by month.</p>}
        {policies && (
          <form className={s.inlineForm} onSubmit={async (e) => {
            e.preventDefault();
            setErr(null);
            try {
              inf.setData(await mio.addBill(projectId, { ...bill, amount_usd: Number(bill.amount_usd) }));
              setBill({ ...bill, amount_usd: '', note: '' });
            } catch (x) { setErr(x); }
          }}>
            <label className={s.field}><span>Provider</span><input required value={bill.provider} onChange={(e) => setBill({ ...bill, provider: e.target.value })} placeholder="AWS, Vercel, DigitalOcean…" /></label>
            <label className={s.field}><span>Month</span><input type="month" required value={bill.month} onChange={(e) => setBill({ ...bill, month: e.target.value })} /></label>
            <label className={s.field}><span>Amount (USD)</span><input type="number" min="0" step="0.01" required value={bill.amount_usd} onChange={(e) => setBill({ ...bill, amount_usd: e.target.value })} /></label>
            <label className={s.field}><span>Note</span><input value={bill.note} onChange={(e) => setBill({ ...bill, note: e.target.value })} placeholder="optional" /></label>
            <button type="submit" className={s.btnGhost}>Add bill</button>
          </form>
        )}
      </Section>
      {d.usage && (
        <Section title="Unit prices" sub="Your hosting prices — used only for estimates, clearly marked">
          {policies ? (
            <form className={s.formGrid} onSubmit={async (e) => {
              e.preventDefault();
              setErr(null);
              try { await mio.setCostRates(projectId, r); setRates(null); inf.reload(); } catch (x) { setErr(x); }
            }}>
              {RATE_LABELS.map(([k, label]) => (
                <label key={k} className={s.field}><span>{label}</span><input type="number" min="0" step="any" value={r[k]} onChange={(e) => setRates({ ...r, [k]: e.target.value })} placeholder="not set" /></label>
              ))}
              <div className={s.dialogActions}><button type="submit" className={s.btnPrimary}>Save prices</button></div>
            </form>
          ) : <p className={s.hint}>Admins can set unit prices.</p>}
        </Section>
      )}
    </div>
  );
}

// ── reports ──────────────────────────────────────────────────────────────────
export function Reports({ projectId, role }) {
  const [period, setPeriod] = useState('week');
  const rep = useLoad(() => mio.report(projectId, period), [projectId, period]);
  const [err, setErr] = useState(null);
  const [sent, setSent] = useState(null);
  if (rep.loading && !rep.data) return <Skeleton lines={6} />;
  if (!rep.data) return <ErrorBox error={rep.error} onRetry={rep.reload} />;
  const d = rep.data;
  const a = d.availability;
  const inc = d.incidents;
  return (
    <div className={s.stack}>
      <ErrorBox error={err || rep.error} onRetry={rep.reload} />
      <div className={s.overviewHead}>
        <p className={s.hint}>{new Date(d.from).toLocaleDateString()} → {new Date(d.to).toLocaleDateString()} · from stored checks, incidents, repairs and usage</p>
        <div className={s.rangeTabs} role="tablist" aria-label="Report period">
          {[['day', 'Daily'], ['week', 'Weekly']].map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={period === k} onClick={() => setPeriod(k)}>{l}</button>)}
        </div>
      </div>
      <div className={s.metrics}>
        <div className={s.metric}><span>Availability</span><b>{fmtPct(a.uptime_pct)}</b><small>{a.checks} checks · p95 {fmtMs(a.p95_ms)}</small></div>
        <div className={s.metric} data-alert={inc.critical ? 'bad' : inc.opened ? 'warn' : undefined}><span>Incidents opened</span><b>{inc.opened}</b><small>{inc.resolved} resolved · {inc.open_now} open now</small></div>
        <div className={s.metric}><span>Mean time to resolve</span><b>{inc.mttr_min == null ? '—' : `${inc.mttr_min} min`}</b><small>resolved this period</small></div>
        <div className={s.metric}><span>Repairs</span><b>{d.repairs.succeeded}/{d.repairs.proposed}</b><small>verified fixed · {d.repairs.failed} failed</small></div>
        <div className={s.metric}><span>API spend</span><b>{d.api ? usd(d.api.spend_reported + d.api.spend_estimated) : '—'}</b><small>{d.api ? `${num(d.api.requests)} calls` : 'no usage data'}</small></div>
        <div className={s.metric}><span>Releases</span><b>{d.releases ? d.releases.total : '—'}</b><small>{d.releases ? `${d.releases.failed} failed` : 'none / not Deployer.io'}</small></div>
      </div>
      <Section title="Report" actions={<CopyBtn text={d.text} />}>
        <pre className={s.code}>{d.text}</pre>
        <div className={s.rowActions}>
          <ActionButton className={s.btnPrimary} disabled={!can(role, 'connect_integrations')} title={can(role, 'connect_integrations') ? 'Send to every notification channel' : `Needs ${needs('connect_integrations')}`} onError={setErr} onClick={async () => { const r = await mio.sendReport(projectId, period); setSent(r); }}>
            <Send size={13} /> Send now
          </ActionButton>
          <label className={s.switchRow}>
            <input type="checkbox" checked={!!d.prefs?.weekly} disabled={!can(role, 'change_policies')} onChange={async (e) => { setErr(null); try { await mio.setReportPrefs(projectId, e.target.checked); rep.reload(); } catch (x) { setErr(x); } }} />
            <span>Email / Slack / Teams the weekly report automatically{d.prefs?.last_sent ? ` · last sent ${timeAgo(d.prefs.last_sent)}` : ''}</span>
          </label>
        </div>
        {sent && <p className={s.hint}>Sent to in-app and every enabled channel — see Alerts → Delivery status for each result.</p>}
      </Section>
    </div>
  );
}

// ── integrations ─────────────────────────────────────────────────────────────
export function Integrations({ projectId, go }) {
  const it = useLoad(() => mio.integrations(projectId), [projectId]);
  if (it.loading && !it.data) return <Skeleton lines={5} />;
  if (!it.data) return <ErrorBox error={it.error} onRetry={it.reload} />;
  return (
    <Section title="Integrations" sub="What's connected for this project — read from its real configuration">
      <ul className={s.integrations}>
        {it.data.integrations.map((x) => (
          <li key={x.key} data-state={x.unavailable ? 'unavailable' : x.connected ? 'on' : 'off'}>
            {x.connected ? <CheckCircle2 size={15} aria-hidden="true" /> : <Circle size={15} aria-hidden="true" />}
            <div><b>{x.name}</b><small>{x.detail}</small></div>
            {x.unavailable ? <span className={s.dim}>Coming later</span>
              : x.manage?.startsWith('/') ? <Link className={s.linkBtn} href={x.manage}>Manage <ExternalLink size={11} /></Link>
                : x.manage ? <button type="button" className={s.linkBtn} onClick={() => go(x.manage)}>{x.connected ? 'Manage' : 'Set up'}</button> : null}
          </li>
        ))}
      </ul>
    </Section>
  );
}

// ── website analysis → maintenance blueprint ────────────────────────────────
const KIND_LABEL = { ecommerce: 'E-commerce store', saas: 'SaaS / web app', business: 'Business website', fullstack: 'Full-stack application' };

export function Blueprint({ projectId, role, hasUrl, onChanged, compact = false }) {
  const an = useLoad(() => mio.analysis(projectId), [projectId]);
  const [pick, setPick] = useState(null);
  const [err, setErr] = useState(null);
  const [applied, setApplied] = useState(null);
  const [open, setOpen] = useState(!compact);
  const manage = can(role, 'manage_components');
  const res = an.data?.analysis;
  const run = async () => { setApplied(null); setPick(null); await mio.analyze(projectId); await an.reload(); setOpen(true); };
  if (an.loading && !an.data) return null;
  if (!res) {
    return (
      <div className={s.blueprintPrompt}>
        <Sparkles size={16} aria-hidden="true" />
        <div><b>Get a maintenance blueprint</b><small>Analyse the live site — technology, pages, store / app signals — and get the components that fit it. Facts are marked confirmed, inferred or unknown.</small></div>
        <ActionButton className={s.btnPrimary} disabled={!manage || !hasUrl} title={!hasUrl ? 'Add the website address first' : manage ? '' : `Needs ${needs('manage_components')} or higher`} onError={setErr} onClick={run}><Search size={13} /> Analyse website</ActionButton>
        <ErrorBox error={err} />
      </div>
    );
  }
  const todo = (res.recommendations || []).filter((r) => !r.installed);
  const chosen = pick || todo.filter((r) => r.priority !== 'optional').map((r) => r.key);
  return (
    <Section
      title="Maintenance blueprint"
      sub={res.ok ? `${KIND_LABEL[res.classification.type] || res.classification.type} · ${res.classification.confidence} confidence · analysed ${timeAgo(res.analyzed_at)}` : `Analysis failed ${timeAgo(res.analyzed_at)}`}
      actions={
        <>
          {compact && <button type="button" className={s.linkBtn} onClick={() => setOpen(!open)}>{open ? 'Hide' : 'Show'}</button>}
          <ActionButton className={s.btnGhost} disabled={!manage || !hasUrl} onError={setErr} onClick={run}><Search size={13} /> Re-analyse</ActionButton>
        </>
      }
    >
      <ErrorBox error={err} />
      {!res.ok ? <p className={s.badText}>Couldn't reach the site: {res.error}</p> : open && (
        <>
          <div className={s.factCols}>
            {[['confirmed', 'Confirmed', res.confirmed], ['inferred', 'Inferred', res.inferred], ['unknown', 'Unknown — needs a connection', res.unknown]].map(([k, title, list]) => (
              <div key={k} className={s.factCol} data-kind={k}>
                <h3><Source kind={k} /> {title}</h3>
                <ul>{list.map((f, i) => <li key={i} title={f.evidence || undefined}>{f.text}</li>)}</ul>
              </div>
            ))}
          </div>
          <h3 className={s.subHead}>Recommended components</h3>
          <ul className={s.recList}>
            {res.recommendations.map((r) => (
              <li key={r.key} data-installed={r.installed ? 'true' : undefined}>
                {r.installed ? <CheckCircle2 size={15} className={s.okText} aria-label="Installed" /> : (
                  <input type="checkbox" aria-label={`Add ${r.key}`} disabled={!manage} checked={chosen.includes(r.key)} onChange={(e) => setPick(e.target.checked ? [...chosen, r.key] : chosen.filter((x) => x !== r.key))} />
                )}
                <div><b>{r.name || r.key.replace(/_/g, ' ')}</b><small>{r.why}</small></div>
                <span className={s.prio} data-p={r.priority}>{r.priority}</span>
              </li>
            ))}
          </ul>
          {todo.length > 0 ? (
            <div className={s.rowActions}>
              <ActionButton className={s.btnPrimary} disabled={!manage || !chosen.length} onError={setErr} onClick={async () => { const out = await mio.applyRecommendations(projectId, chosen); setApplied(out); setPick(null); await an.reload(); onChanged?.(); }}>
                Add {chosen.length} selected
              </ActionButton>
              <span className={s.dim}>Uses the analysis's suggested settings (e.g. the store and cart pages for uptime). You can change them afterwards.</span>
            </div>
          ) : <p className={s.okText}><CheckCircle2 size={13} /> Every recommended component is installed.</p>}
          {applied && <p className={s.hint}>Added {applied.added.length ? applied.added.join(', ') : 'nothing'}{applied.skipped.length ? ` · skipped: ${applied.skipped.map((x) => `${x.kind} (${x.reason})`).join('; ')}` : ''}.</p>}
        </>
      )}
    </Section>
  );
}
