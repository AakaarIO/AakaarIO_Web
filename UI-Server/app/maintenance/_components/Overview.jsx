'use client';

// MaintenanceOverview — the project's personalised dashboard. Widgets are
// views, not monitoring: adding a widget installs nothing, and a widget whose
// component isn't installed says so (with an "Add" shortcut) instead of
// showing empty or invented numbers. Everything comes from stored checks,
// incidents and usage.

import { useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, ArrowDown, ArrowUp, CheckCircle2, Circle, ExternalLink, LayoutGrid, Plus, Rocket, ShieldCheck, ShoppingCart, X } from 'lucide-react';
import { can, mio, needs } from '@/lib/maintenance';
import { timeAgo } from '@/lib/sitehost';
import s from '../maintenance.module.css';
import { Blueprint, Source, UsageBars, usd } from './Insights';
import { METRIC_TEXT, WIDGET_TEXT, explain } from './crewExplain';
import { ErrorBox, HealthBadge, Section, SevPill, Skeleton, StatusPill, fmtMs, fmtPct, useLoad } from './ui';

const RANGES = ['1h', '24h', '7d', '30d'];
const COMPONENT_NAME = { uptime: 'Website uptime', api_usage: 'API usage & cost', deployment: 'Deployment monitoring', commerce: 'E-commerce', heartbeat: 'Job heartbeat', ssl: 'SSL certificate', domain_expiry: 'Domain expiry', frontend: 'Frontend monitoring', database: 'Database monitoring', infrastructure: 'Infrastructure metrics', dependencies: 'Dependency vulnerabilities' };

function Chart({ series }) {
  if (!series?.length) return <p className={s.hint}>No availability data in this range yet.</p>;
  const max = Math.max(...series.map((p) => p.ms || 0), 1);
  const W = 600;
  const H = 90;
  const step = W / Math.max(series.length - 1, 1);
  const line = series.map((p, i) => `${i ? 'L' : 'M'}${(i * step).toFixed(1)},${(H - ((p.ms || 0) / max) * (H - 10) - 4).toFixed(1)}`).join(' ');
  return (
    <div className={s.chart}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-label="Response time over the selected range">
        <path d={line} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className={s.availBar} aria-label="Availability per period">
        {series.map((p, i) => (
          <i key={i} data-state={p.ok >= 0.999 ? 'up' : p.ok > 0 ? 'partial' : 'down'} title={`${new Date(p.at).toLocaleString()} · ${Math.round(p.ok * 100)}% up · ${fmtMs(p.ms)}`} />
        ))}
      </div>
    </div>
  );
}

function ComponentLines({ comps, kinds, empty }) {
  const list = comps.filter((c) => kinds.includes(c.kind));
  if (!list.length) return <p className={s.hint}>{empty}</p>;
  return (
    <ul className={s.miniList}>
      {list.map((c) => (
        <li key={c.id}>
          <span className={s.dot} data-state={c.status} aria-hidden="true" />
          <span className={s.grow}>{c.name}</span>
          <span className={s.dim} title={c.last?.summary}>{c.last?.summary?.slice(0, 60) || 'waiting for the first check'}</span>
        </li>
      ))}
    </ul>
  );
}

function Widget({ w, children, actions }) {
  return (
    <div className={s.widget} data-size={w.size} {...explain('miso', `widget-${w.key}`, WIDGET_TEXT[w.key])}>
      <Section title={w.title} actions={actions}>{children}</Section>
    </div>
  );
}

export default function MaintenanceOverview({ projectId, role, hasUrl, range, onRange, go, version, onAddKind, onChanged }) {
  const { data: o, error, loading, reload } = useLoad(() => mio.overview(projectId, range), [projectId, range, version], { poll: 30000 });
  const dash = useLoad(() => mio.dashboard(projectId), [projectId, version]);
  const keys = new Set((dash.data?.layout || []).filter((x) => x.ready).map((x) => x.key));
  const wantUsage = keys.has('api_spend') || keys.has('api_traffic');
  const wantComps = ['jobs', 'certificates', 'frontend', 'database', 'servers', 'vulnerabilities'].some((k) => keys.has(k));
  const usage = useLoad(() => (wantUsage ? mio.usage(projectId, '24h') : null), [projectId, wantUsage, version], { poll: wantUsage ? 60000 : 0 });
  const infra = useLoad(() => (keys.has('infrastructure') ? mio.infrastructure(projectId) : null), [projectId, keys.has('infrastructure')]);
  const comps = useLoad(() => (wantComps ? mio.components(projectId) : null), [projectId, wantComps, version]);
  const [editing, setEditing] = useState(null); // layout keys while customising
  const [err, setErr] = useState(null);
  if (loading && !o) return <Skeleton lines={6} />;
  if (!o) return <ErrorBox error={error} onRetry={reload} />;
  const manage = can(role, 'manage_components');
  const todo = o.onboarding.filter((x) => !x.done);
  const all = dash.data ? [...dash.data.layout, ...dash.data.available] : [];
  const byKey = Object.fromEntries(all.map((x) => [x.key, x]));
  const layout = editing ? editing.map((k) => byKey[k]).filter(Boolean) : dash.data?.layout || [];

  const move = (i, d) => {
    const next = [...editing];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    setEditing(next);
  };
  const save = async () => {
    setErr(null);
    try {
      dash.setData(await mio.saveDashboard(projectId, editing));
      setEditing(null);
    } catch (x) {
      setErr(x);
    }
  };

  const render = (w) => {
    if (!w.ready) {
      const kind = w.missing[0];
      return (
        <Widget key={w.key} w={w}>
          <div className={s.widgetMissing}>
            <span>Needs the <b>{COMPONENT_NAME[kind] || kind}</b> component — this widget shows its data once it’s installed.</span>
            <button type="button" className={s.btnGhost} disabled={!manage} title={manage ? '' : `Needs ${needs('manage_components')} or higher`} onClick={() => onAddKind(kind)}><Plus size={13} /> Add {COMPONENT_NAME[kind] || kind}</button>
          </div>
        </Widget>
      );
    }
    const u = usage.data;
    switch (w.key) {
      case 'health':
        return (
          <div key={w.key} className={s.widget} data-size="wide">
            <div className={s.metrics}>
              <div className={s.metric} {...explain('miso', 'm-uptime', METRIC_TEXT.uptime(o, range))}><span>Uptime ({range})</span><b>{fmtPct(o.uptime_pct)}</b><small>{o.checks_in_range ? `${o.checks_in_range} checks` : 'no checks yet'}</small></div>
              <div className={s.metric} {...explain('miso', 'm-response', METRIC_TEXT.response(o))}><span>Response time</span><b>{fmtMs(o.avg_ms)}</b><small>p95 {fmtMs(o.p95_ms)}</small></div>
              <div className={s.metric} {...explain('miso', 'm-errors', METRIC_TEXT.errors(o))}><span>Error rate</span><b>{fmtPct(o.error_rate_pct)}</b><small>failed website & API checks</small></div>
              <button type="button" className={s.metric} data-alert={o.incidents.critical ? 'bad' : o.incidents.open ? 'warn' : undefined} onClick={() => go('incidents')} {...explain('miso', 'm-incidents', METRIC_TEXT.incidents(o))}>
                <span>Open incidents</span><b>{o.incidents.open}</b><small>{o.incidents.critical} critical · {o.incidents.warning} warning</small>
              </button>
              <button type="button" className={s.metric} data-alert={o.approvals_pending ? 'warn' : undefined} onClick={() => go('fix')} {...explain('bolt', 'm-approvals', METRIC_TEXT.approvals(o))}>
                <span>Awaiting approval</span><b>{o.approvals_pending}</b><small>{o.repairs_pending} repairs in progress / proposed</small>
              </button>
              <button type="button" className={s.metric} onClick={() => go('components')} {...explain('miso', 'm-components', METRIC_TEXT.components(o))}>
                <span>Components</span><b>{o.components.passing}/{o.components.total}</b>
                <small>passing{o.components.failing ? ` · ${o.components.failing} failing` : ''}{o.components.pending ? ` · ${o.components.pending} waiting` : ''}</small>
              </button>
            </div>
          </div>
        );
      case 'uptime':
        return <Widget key={w.key} w={{ ...w, title: `${w.title} (${range})` }}><Chart series={o.series} /></Widget>;
      case 'setup':
        return (
          <Widget key={w.key} w={w}>
            {todo.length ? (
              <ul className={s.checklist}>
                {o.onboarding.map((x) => <li key={x.key} data-done={x.done ? 'true' : undefined}>{x.done ? <CheckCircle2 size={14} /> : <Circle size={14} />} {x.label}</li>)}
              </ul>
            ) : <p className={s.okText}><CheckCircle2 size={13} /> Everything on the checklist is connected.</p>}
          </Widget>
        );
      case 'incidents':
        return (
          <Widget key={w.key} w={w} actions={<button type="button" className={s.linkBtn} onClick={() => go('incidents')}>All incidents</button>}>
            {o.recent_incidents.length ? (
              <ul className={s.miniList}>
                {o.recent_incidents.map((i) => (
                  <li key={i.id}><button type="button" onClick={() => go('incidents', i.id)}><SevPill severity={i.severity} /><span>{i.title}</span><StatusPill status={i.status} /></button></li>
                ))}
              </ul>
            ) : <p className={s.hint}><ShieldCheck size={13} /> No incidents in the record.</p>}
          </Widget>
        );
      case 'approvals':
        return (
          <Widget key={w.key} w={w} actions={<button type="button" className={s.linkBtn} onClick={() => go('fix')}>Fix Center</button>}>
            {o.approvals_pending ? <p className={s.warnText}>{o.approvals_pending} repair{o.approvals_pending > 1 ? 's' : ''} waiting for an admin’s approval.</p> : <p className={s.hint}>Nothing waiting for approval.</p>}
            <p className={s.hint}>{o.repairs_pending} repair{o.repairs_pending === 1 ? '' : 's'} proposed or in progress.</p>
          </Widget>
        );
      case 'activity':
        return (
          <Widget key={w.key} w={w} actions={<button type="button" className={s.linkBtn} onClick={() => go('activity')}>Activity log</button>}>
            {o.activity.length ? (
              <ul className={s.miniList}>{o.activity.slice(0, 7).map((a, i) => <li key={i}><span className={s.dim}>{timeAgo(a.at)}</span> <span>{a.text}</span></li>)}</ul>
            ) : <p className={s.hint}>Nothing yet.</p>}
          </Widget>
        );
      case 'components':
        return (
          <Widget key={w.key} w={w} actions={<button type="button" className={s.linkBtn} onClick={() => go('components')}>Monitoring</button>}>
            <ul className={s.kvList}>
              <li><span>Passing</span><b>{o.components.passing}</b><small /></li>
              <li><span>Failing</span><b data-alert={o.components.failing ? 'bad' : undefined}>{o.components.failing}</b><small /></li>
              <li><span>Waiting for first check</span><b>{o.components.pending}</b><small /></li>
            </ul>
          </Widget>
        );
      case 'api_spend':
        return (
          <Widget key={w.key} w={w} actions={<button type="button" className={s.linkBtn} onClick={() => go('usage')}>API usage</button>}>
            {!u ? <Skeleton lines={2} /> : (
              <ul className={s.kvList}>
                <li><span>Today</span><b>{usd(u.today.spend)}</b><small>{u.budgets.daily_usd ? <>of {usd(u.budgets.daily_usd)} <Source kind="budget" /></> : 'no daily budget'}</small></li>
                <li><span>This month</span><b>{usd(u.month.spend)}</b><small>{usd(u.month.estimated)} <Source kind="estimated" /></small></li>
                <li><span>Forecast</span><b data-alert={u.budgets.monthly_usd && u.month.forecast > u.budgets.monthly_usd ? 'warn' : undefined}>{u.month.spend ? usd(u.month.forecast) : '—'}</b><small>{u.budgets.monthly_usd ? `budget ${usd(u.budgets.monthly_usd)}` : 'month-end, linear'}</small></li>
                {u.provider_quota?.ok && <li><span>OpenRouter left</span><b>{usd(u.provider_quota.remaining_usd)}</b><small><Source kind="confirmed" /></small></li>}
              </ul>
            )}
          </Widget>
        );
      case 'api_traffic':
        return (
          <Widget key={w.key} w={w} actions={<button type="button" className={s.linkBtn} onClick={() => go('usage')}>API usage</button>}>
            {!u ? <Skeleton lines={2} /> : (
              <>
                <p className={s.hint}>{u.totals.requests.toLocaleString()} calls in 24 h · errors {fmtPct(u.totals.error_rate_pct)} · 429s {u.totals.rate_limited} · p95 {fmtMs(u.totals.p95_ms)}</p>
                <UsageBars series={u.series} height={56} />
              </>
            )}
          </Widget>
        );
      case 'infrastructure': {
        const d = infra.data;
        return (
          <Widget key={w.key} w={w} actions={<button type="button" className={s.linkBtn} onClick={() => go('infra')}>Infrastructure</button>}>
            {!d ? <Skeleton lines={2} /> : (
              <ul className={s.kvList}>
                {d.usage ? (
                  <>
                    <li><span>Requests (30 d)</span><b>{d.usage.requests_30d.toLocaleString()}</b><small>measured</small></li>
                    <li><span>Bandwidth (30 d)</span><b>{d.usage.bandwidth_gb_30d} GB</b><small>measured</small></li>
                  </>
                ) : <li><span>Response time (30 d)</span><b>{fmtMs(d.measured.avg_ms_30d)}</b><small>measured by our checks</small></li>}
                <li><span>Billed this month</span><b>{d.bills.items.length ? usd(d.bills.this_month_usd) : '—'}</b><small>{d.bills.items.length ? 'entered by you' : 'no bills recorded'}</small></li>
                {d.cost && <li><span>Estimated monthly</span><b>{d.cost.monthly_usd == null ? '—' : usd(d.cost.monthly_usd)}</b><small>{d.cost.monthly_usd == null ? 'set unit prices to estimate' : <Source kind="estimated" />}</small></li>}
              </ul>
            )}
          </Widget>
        );
      }
      case 'store':
        return (
          <Widget key={w.key} w={w} actions={<button type="button" className={s.linkBtn} onClick={() => go('commerce')}>E-commerce</button>}>
            {o.commerce_alerts.length ? (
              <ul className={s.miniList}>
                {o.commerce_alerts.map((i) => <li key={i.id}><button type="button" onClick={() => go('incidents', i.id)}><ShoppingCart size={13} /> <span>{i.title}</span> <SevPill severity={i.severity} /></button></li>)}
              </ul>
            ) : <p className={s.hint}><ShieldCheck size={13} /> No store alerts.</p>}
          </Widget>
        );
      case 'jobs':
        return <Widget key={w.key} w={w}>{comps.data ? <ComponentLines comps={comps.data.components} kinds={['heartbeat']} empty="No job heartbeats." /> : <Skeleton lines={2} />}</Widget>;
      case 'certificates':
        return <Widget key={w.key} w={w}>{comps.data ? <ComponentLines comps={comps.data.components} kinds={['ssl', 'domain_expiry']} empty="No certificate or domain checks." /> : <Skeleton lines={2} />}</Widget>;
      case 'database':
        return <Widget key={w.key} w={w}>{comps.data ? <ComponentLines comps={comps.data.components} kinds={['database']} empty="No database monitoring." /> : <Skeleton lines={2} />}</Widget>;
      case 'servers':
        return <Widget key={w.key} w={w}>{comps.data ? <ComponentLines comps={comps.data.components} kinds={['infrastructure']} empty="No server metrics." /> : <Skeleton lines={2} />}</Widget>;
      case 'vulnerabilities':
        return <Widget key={w.key} w={w}>{comps.data ? <ComponentLines comps={comps.data.components} kinds={['dependencies']} empty="No dependency scan." /> : <Skeleton lines={2} />}</Widget>;
      case 'frontend':
        return <Widget key={w.key} w={w}>{comps.data ? <ComponentLines comps={comps.data.components} kinds={['frontend']} empty="No frontend monitoring." /> : <Skeleton lines={2} />}</Widget>;
      case 'releases':
        return (
          <Widget key={w.key} w={w} actions={<Link className={s.linkBtn} href="/deployer">Open Deployer.io <ExternalLink size={11} /></Link>}>
            {o.deployments.length ? (
              <ul className={s.miniList}>
                {o.deployments.map((d) => (
                  <li key={d.id} className={s.releaseRow}>
                    <Rocket size={13} aria-hidden="true" />
                    <span className={s.releaseLabel} title={d.commit || d.id}>{d.commit && /^[0-9a-f]{7,40}$/i.test(d.commit) ? <code>{d.commit.slice(0, 10)}</code> : d.commit || <code>{d.id.slice(0, 8)}</code>}</span>
                    <span className={s.releaseEnv} data-env={d.env}>{d.env}</span>
                    <span className={s.releaseStatus} data-status={d.status}>{d.status.toLowerCase()}</span>
                    <span className={s.dim}>{timeAgo(d.created_at)}</span>
                    {d.incidents_after > 0 ? <span className={s.warnText}>{d.incidents_after} incident{d.incidents_after > 1 ? 's' : ''} after</span> : <span />}
                  </li>
                ))}
              </ul>
            ) : <p className={s.hint}>No releases yet.</p>}
          </Widget>
        );
      default:
        return null;
    }
  };

  return (
    <div className={s.stack}>
      <ErrorBox error={error || err} onRetry={reload} />
      <div className={s.overviewHead}>
        <HealthBadge health={o.health} size="lg" />
        <div className={s.rowActions}>
          <div className={s.rangeTabs} role="tablist" aria-label="Time range">
            {RANGES.map((r) => <button key={r} type="button" role="tab" aria-selected={range === r} onClick={() => onRange(r)}>{r}</button>)}
          </div>
          {editing ? (
            <>
              <button type="button" className={s.btnGhost} onClick={() => setEditing(null)}>Cancel</button>
              <button type="button" className={s.btnPrimary} onClick={save}>Save layout</button>
            </>
          ) : (
            <button type="button" className={s.btnGhost} disabled={!manage || !dash.data} title={manage ? 'Choose and order the widgets' : `Needs ${needs('manage_components')} or higher`} onClick={() => setEditing(dash.data.layout.map((x) => x.key))}>
              <LayoutGrid size={13} /> Customise
            </button>
          )}
        </div>
      </div>
      {o.health === 'not_connected' && (
        <div className={s.callout}>
          <AlertTriangle size={15} aria-hidden="true" />
          <span>
            Not monitored yet — {o.components.total ? 'waiting for the first check results.' : 'add a monitoring component to start.'}{' '}
            <button type="button" className={s.linkBtn} onClick={() => go('components')}>Monitoring components</button>
          </span>
        </div>
      )}
      {o.paused_until && (
        <div className={s.callout}><AlertTriangle size={15} aria-hidden="true" /><span>Maintenance window: checks are paused until {new Date(o.paused_until).toLocaleString()}.</span></div>
      )}

      {!editing && <Blueprint projectId={projectId} role={role} hasUrl={hasUrl} onChanged={onChanged} compact />}

      {editing && (
        <Section title="Customise dashboard" sub="Widgets only show data — adding one doesn't install monitoring. Widgets marked “needs …” stay empty until that component is added.">
          <ul className={s.layoutEditor}>
            {editing.map((k, i) => {
              const w = byKey[k];
              return (
                <li key={k}>
                  <span className={s.grow}>{w.title}{!w.ready && <small className={s.warnText}> · needs {COMPONENT_NAME[w.missing[0]] || w.missing[0]}</small>}</span>
                  <button type="button" className={s.iconBtn} aria-label="Move up" disabled={!i} onClick={() => move(i, -1)}><ArrowUp size={13} /></button>
                  <button type="button" className={s.iconBtn} aria-label="Move down" disabled={i === editing.length - 1} onClick={() => move(i, 1)}><ArrowDown size={13} /></button>
                  <button type="button" className={s.iconDanger} aria-label={`Remove ${w.title}`} onClick={() => setEditing(editing.filter((x) => x !== k))}><X size={13} /></button>
                </li>
              );
            })}
          </ul>
          <div className={s.chips}>
            {all.filter((w) => !editing.includes(w.key)).map((w) => (
              <button key={w.key} type="button" onClick={() => setEditing([...editing, w.key])} title={w.ready ? '' : `Needs ${COMPONENT_NAME[w.missing[0]] || w.missing[0]}`}>
                <Plus size={11} /> {w.title}{!w.ready ? ' ·  needs component' : ''}
              </button>
            ))}
          </div>
        </Section>
      )}

      <div className={s.widgetGrid}>{layout.map(render)}</div>
    </div>
  );
}
