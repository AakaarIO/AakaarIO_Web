'use client';

/**
 * SEO — a module of the Maintenance IO project dashboard.
 *
 *   Overview         SEO health, open issues, pages analysed, last / next run, budget use
 *   Site audit       run an audit now; the crawled pages with what each one says
 *   Dynamic rules    schedules (timezone, window, catch-up), deploy trigger, alerts
 *   Recommendations  issues with evidence and Miso's diagnosis; dismiss / defer / reopen
 *   History          every audit (incl. skipped and failed runs, with the reason) + settings
 *
 * Everything comes from API-Server/app/maintenance/seo.py. Audits read the
 * site's public pages only; nothing here changes the website, and the page
 * says what a public audit can't see.
 */

import { useState } from 'react';
import { AlertTriangle, CalendarClock, CheckCircle2, ChevronDown, ChevronRight, ClipboardList, History, Play, Plus, Search, Settings2, Trash2 } from 'lucide-react';
import { mio } from '@/lib/maintenance';
import { ActionButton, Empty, ErrorBox, Section, SevPill, Skeleton, fmtMs, useLoad } from './ui';
import s from '../maintenance.module.css';
import x from './seo.module.css';

const TABS = [
  ['overview', 'Overview', Search],
  ['audit', 'Site audit', ClipboardList],
  ['rules', 'Dynamic rules', CalendarClock],
  ['findings', 'Recommendations', CheckCircle2],
  ['history', 'History & settings', History],
];
const CATEGORY = {
  metadata: 'Metadata', links: 'Links', indexability: 'Indexability', sitemap: 'Sitemap', structured_data: 'Structured data', social: 'Social',
  content: 'Content', mobile: 'Mobile', performance: 'Performance', security: 'Security',
};
const AUDIT_STATUS = { queued: 'Queued', running: 'Running', succeeded: 'Done', partial: 'Done (limit reached)', failed: 'Failed', skipped: 'Skipped' };
const TRIGGER = { manual: 'Manual', schedule: 'Schedule', deployment: 'Deployment' };
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

const when = (iso) => (iso ? new Date(iso.endsWith('Z') || iso.includes('+') ? iso : `${iso}Z`).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—');
const day = (iso) => (iso ? new Date(iso.endsWith('Z') || iso.includes('+') ? iso : `${iso}Z`).toLocaleDateString(undefined, { dateStyle: 'medium', timeZone: 'UTC' }) : '—');
const path = (url) => {
  try {
    const u = new URL(url);
    return u.pathname + u.search || '/';
  } catch {
    return url || 'Site-wide';
  }
};
const tone = (h) => (h == null ? 'muted' : h >= 85 ? 'ok' : h >= 60 ? 'warn' : 'bad');

function Health({ value, size = 'lg' }) {
  return (
    <span className={x.health} data-tone={tone(value)} data-size={size}>
      {value == null ? '—' : value}
      {value != null && <small>/100</small>}
    </span>
  );
}

function Trend({ points }) {
  if (!points?.length) return null;
  return (
    <div className={x.trend} role="img" aria-label={`SEO health over the last ${points.length} audits: ${points.map((p) => p.health).join(', ')}`}>
      {points.map((p) => (
        <span key={p.id} data-tone={tone(p.health)} style={{ height: `${Math.max(6, p.health ?? 0)}%` }} title={`${p.health}/100 · ${when(p.at)}`} />
      ))}
    </div>
  );
}

function Meter({ label, used, of }) {
  const pct = of ? Math.min(100, Math.round((100 * used) / of)) : 0;
  return (
    <div className={x.meter}>
      <div>
        <span>{label}</span>
        <b>
          {used.toLocaleString()} / {of.toLocaleString()}
        </b>
      </div>
      <i data-tone={pct >= 90 ? 'bad' : pct >= 70 ? 'warn' : 'ok'}>
        <span style={{ width: `${pct}%` }} />
      </i>
    </div>
  );
}

function RunButton({ projectId, ov, onDone, onError }) {
  if (!ov.can.manage_components) return null;
  const busy = !!ov.running;
  return (
    <ActionButton className={s.btnPrimary} disabled={busy} onError={onError} onClick={async () => onDone(await mio.seoRun(projectId))}>
      <Play size={13} aria-hidden="true" /> {busy ? 'Audit running…' : 'Run audit now'}
    </ActionButton>
  );
}

// ── overview ───────────────────────────────────────────────────────────────
function Overview({ projectId, ov, reload, onError, go }) {
  const last = ov.last_audit;
  const b = ov.config.budget;
  return (
    <div className={s.stack}>
      <div className={x.hero}>
        <div className={x.heroMain}>
          <span className={x.kicker}>SEO health</span>
          <Health value={ov.health} />
          <p className={s.hint}>{last ? `From ${ov.pages_analyzed} page${ov.pages_analyzed === 1 ? '' : 's'} audited ${when(last.finished_at)}.` : 'No audit yet — run one to get a baseline.'}</p>
          <Trend points={ov.trend} />
        </div>
        <dl className={x.facts}>
          <div>
            <dt>Critical</dt>
            <dd data-tone={ov.open.critical ? 'bad' : 'ok'}>{ov.open.critical}</dd>
          </div>
          <div>
            <dt>Warnings</dt>
            <dd data-tone={ov.open.warning ? 'warn' : 'ok'}>{ov.open.warning}</dd>
          </div>
          <div>
            <dt>Notes</dt>
            <dd>{ov.open.info}</dd>
          </div>
          <div>
            <dt>Pages analysed</dt>
            <dd>{ov.pages_analyzed}</dd>
          </div>
          <div>
            <dt>Last run</dt>
            <dd className={x.small}>{ov.latest ? `${AUDIT_STATUS[ov.latest.status]} · ${when(ov.latest.finished_at || ov.latest.created_at)}` : 'Never'}</dd>
          </div>
          <div>
            <dt>Next run</dt>
            <dd className={x.small}>{ov.next_run_at ? when(ov.next_run_at) : 'No schedule'}</dd>
          </div>
          <div>
            <dt>Approval-gated changes</dt>
            <dd>{ov.pending_approvals}</dd>
          </div>
        </dl>
      </div>

      {ov.running && (
        <div className={x.running} role="status">
          <span className={s.spinner} aria-hidden="true" /> Auditing up to {ov.running.max_pages} pages ({TRIGGER[ov.running.trigger].toLowerCase()} run, started {when(ov.running.started_at)}). This page updates by itself.
        </div>
      )}
      {ov.latest && ['failed', 'skipped'].includes(ov.latest.status) && (
        <div className={x.notice} data-tone={ov.latest.status === 'failed' ? 'bad' : 'warn'}>
          <AlertTriangle size={14} aria-hidden="true" />
          <span>
            Last {TRIGGER[ov.latest.trigger].toLowerCase()} run {ov.latest.status}: {ov.latest.detail}
          </span>
        </div>
      )}

      <div className={s.twoCol}>
        <Section title="Open issues by area" actions={<button type="button" className={s.linkBtn} onClick={() => go('findings')}>See all</button>}>
          {Object.keys(ov.by_category).length === 0 ? (
            <p className={s.hint}>{last ? 'No open issues.' : 'Run an audit to see issues.'}</p>
          ) : (
            <ul className={x.cats}>
              {Object.entries(ov.by_category)
                .sort((a, b2) => b2[1] - a[1])
                .map(([k, n]) => (
                  <li key={k}>
                    <span>{CATEGORY[k] || k}</span>
                    <b>{n}</b>
                  </li>
                ))}
            </ul>
          )}
        </Section>
        <Section title="Limits this period" sub="Enforced on the server before any audit starts.">
          <Meter label="Audits in the last 24 h" used={ov.usage.audits_24h} of={b.audits_per_day} />
          <Meter label="Pages this month" used={ov.usage.pages_month} of={b.pages_per_month} />
          <p className={s.hint}>{ov.ai}</p>
        </Section>
      </div>

      <Section title="What a public audit can’t see">
        <ul className={x.unknown}>
          {(last?.summary?.unavailable || ['Run an audit to see its limits.']).map((u) => (
            <li key={u}>{u}</li>
          ))}
        </ul>
      </Section>
      <div className={s.rowActions}>
        <RunButton projectId={projectId} ov={ov} onDone={reload} onError={onError} />
      </div>
    </div>
  );
}

// ── site audit ─────────────────────────────────────────────────────────────
function AuditView({ projectId, auditId, ov, reload, onError }) {
  const { data: a, error, loading } = useLoad(() => (auditId ? mio.seoAudit(projectId, auditId) : Promise.resolve(null)), [projectId, auditId, ov.last_audit?.id]);
  if (!auditId) {
    return (
      <Empty icon={ClipboardList} title="No audit yet" text="An audit reads the site’s public pages, robots.txt and sitemap, and checks each page.">
        <RunButton projectId={projectId} ov={ov} onDone={reload} onError={onError} />
      </Empty>
    );
  }
  if (error) return <ErrorBox error={error} />;
  // no data yet — including the moment between "no audit" and the first audit's details loading
  if (!a || a.id !== auditId) return <Skeleton lines={6} label={loading ? 'Loading the audit…' : 'Loading…'} />;
  const site = a.summary || {};
  return (
    <div className={s.stack}>
      <Section
        title={`Audit of ${when(a.finished_at || a.created_at)}`}
        sub={`${TRIGGER[a.trigger]} · ${AUDIT_STATUS[a.status]}${a.detail ? ` — ${a.detail}` : ''}`}
        actions={<RunButton projectId={projectId} ov={ov} onDone={reload} onError={onError} />}
      >
        <dl className={x.siteFacts}>
          <div>
            <dt>Health</dt>
            <dd>
              <Health value={a.health} size="sm" />
            </dd>
          </div>
          <div>
            <dt>Pages</dt>
            <dd>
              {a.pages_crawled} of up to {a.max_pages}
            </dd>
          </div>
          <div>
            <dt>robots.txt</dt>
            <dd>{site.robots?.present ? (site.robots.blocks_all ? 'Blocks everything' : 'Present') : 'Missing'}</dd>
          </div>
          <div>
            <dt>Sitemap</dt>
            <dd>{site.sitemap ? `${site.sitemap.urls} URLs` : 'Not found'}</dd>
          </div>
          <div>
            <dt>HTTPS</dt>
            <dd>{site.https ? (site.http_redirect ? 'Yes, HTTP redirects' : 'Yes') : 'No'}</dd>
          </div>
          <div>
            <dt>Requests</dt>
            <dd>
              {a.cost?.requests ?? '—'} · {fmtMs(a.cost?.ms)}
            </dd>
          </div>
        </dl>
        {a.diff?.health_before != null && (
          <p className={s.hint}>
            Against the previous audit: {a.diff.new} new, {a.diff.resolved} resolved, {a.diff.regressed} came back, {a.diff.persisting} unchanged · health {a.diff.health_delta >= 0 ? '+' : ''}
            {a.diff.health_delta}.
          </p>
        )}
        {site.blocked_by_robots?.length > 0 && <p className={s.hint}>Skipped because robots.txt disallows them: {site.blocked_by_robots.slice(0, 5).map(path).join(', ')}</p>}
      </Section>
      <Section title="Pages">
        <div className={x.tableScroll}>
          <table className={s.table}>
            <thead>
              <tr>
                <th>Page</th>
                <th>Status</th>
                <th>Time</th>
                <th>Title</th>
                <th>H1</th>
                <th>Words</th>
                <th>Indexable</th>
              </tr>
            </thead>
            <tbody>
              {a.pages.map((p) => (
                <tr key={p.url}>
                  <td>
                    <b className={x.mono}>{path(p.url)}</b>
                    {p.in_sitemap && <small className={x.tag}>in sitemap</small>}
                  </td>
                  <td data-tone={!p.status || p.status >= 400 ? 'bad' : p.redirects?.length ? 'warn' : 'ok'}>{p.status || p.error || '—'}</td>
                  <td>{fmtMs(p.ms)}</td>
                  <td className={x.clip}>{p.data?.title || <em>missing</em>}</td>
                  <td className={x.clip}>{p.data?.h1?.[0] || <em>missing</em>}</td>
                  <td>{p.data?.words ?? '—'}</td>
                  <td>{p.data ? (p.data.noindex ? 'noindex' : 'yes') : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
    </div>
  );
}

// ── recommendations ────────────────────────────────────────────────────────
function Finding({ f, projectId, canAct, canAdmin, onChanged, onError, onOpenTask }) {
  const [open, setOpen] = useState(false);
  const [until, setUntil] = useState('');
  const [tomorrow] = useState(() => new Date(Date.now() + 864e5).toISOString().slice(0, 10)); // the earliest date a deferral can end
  const act = async (action, extra = {}) => onChanged(await mio.seoAct(projectId, f.id, { action, ...extra }));
  const d = f.diagnosis || {};
  return (
    <li className={x.finding} data-status={f.status}>
      <button type="button" className={x.findingHead} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {open ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
        <SevPill severity={f.severity} />
        <span className={x.findingTitle}>
          <b>{f.title}</b>
          <small>
            {f.url ? path(f.url) : 'Site-wide'} · {CATEGORY[f.category] || f.category}
            {f.how === 'inferred' ? ' · inferred' : ''}
            {f.regressions ? ` · came back ${f.regressions}×` : ''}
          </small>
        </span>
        {f.status !== 'open' && <span className={x.state}>{f.status === 'deferred' ? `deferred to ${day(f.deferred_until)}` : f.status}</span>}
      </button>
      {open && (
        <div className={x.findingBody}>
          <div className={x.miso}>
            <span className={x.kicker}>Miso’s diagnosis · {d.confidence} confidence</span>
            <p>
              <b>Cause.</b> {d.root_cause}
            </p>
            <p>
              <b>Impact.</b> {d.impact}
            </p>
            <p>
              <b>Recommended fix.</b> {d.fix}
            </p>
            <p className={x.small}>Miso only recommends — it doesn’t change code, content or settings. {f.how === 'inferred' ? 'This one is inferred from what the page served, not seen directly.' : 'Seen directly in the page the audit fetched.'}</p>
          </div>
          {Object.keys(f.evidence || {}).length > 0 && (
            <div>
              <span className={x.kicker}>Evidence</span>
              <pre className={x.evidence}>{JSON.stringify(f.evidence, null, 2)}</pre>
            </div>
          )}
          <p className={x.small}>
            First seen {when(f.first_seen)} · last seen {when(f.last_seen)}
            {f.resolved_at ? ` · resolved ${when(f.resolved_at)}` : ''}
          </p>
          {f.history?.length > 1 && (
            <ol className={x.history}>
              {f.history.map((h, i) => (
                <li key={`${h.at}:${i}`}>
                  {when(h.at)} — {h.from ? `${h.from} → ` : ''}
                  {h.to} by {h.by}
                  {h.why ? `: ${h.why}` : ''}
                </li>
              ))}
            </ol>
          )}
          {f.bolt_task_id && (
            <p className={x.small}>
              Sent to Bolt —{' '}
              <button type="button" className={s.linkBtn} onClick={() => onOpenTask?.(f.bolt_task_id)}>
                open the task
              </button>
            </p>
          )}
          {canAct && f.status !== 'resolved' && (
            <div className={s.rowActions}>
              {f.status === 'open' && !f.bolt_task_id && (f.risk !== 'high' || canAdmin) && (
                <ActionButton
                  className={s.btnPrimary}
                  onError={onError}
                  title={f.risk === 'high' ? 'High-risk change: an admin approves the approach and the release' : 'Bolt reviews it, proposes an approach for your approval, tests it on a preview, and publishes only with an admin’s approval'}
                  onClick={async () => {
                    const t = await mio.seoSendToBolt(projectId, f.id);
                    onChanged({ ...f, bolt_task_id: t.id });
                    onOpenTask?.(t.id);
                  }}
                >
                  Send to Bolt ({f.risk} risk)
                </ActionButton>
              )}
              {f.status === 'open' && (
                <>
                  <ActionButton className={s.btnGhost} onError={onError} onClick={() => act('dismiss', { note: 'Not an issue for this site' })}>
                    Dismiss
                  </ActionButton>
                  <label className={x.defer}>
                    <span>Defer until</span>
                    <input type="date" value={until} min={tomorrow} onChange={(e) => setUntil(e.target.value)} />
                  </label>
                  <ActionButton className={s.btnGhost} disabled={!until} onError={onError} onClick={() => act('defer', { until: `${until}T00:00:00Z` })}>
                    Defer
                  </ActionButton>
                </>
              )}
              {['dismissed', 'deferred'].includes(f.status) && (
                <ActionButton className={s.btnGhost} onError={onError} onClick={() => act('reopen')}>
                  Reopen
                </ActionButton>
              )}
            </div>
          )}
        </div>
      )}
    </li>
  );
}

function Findings({ projectId, ov, onError, onOpenTask }) {
  const [status, setStatus] = useState('open');
  const [severity, setSeverity] = useState('');
  const [category, setCategory] = useState('');
  const { data, error, loading, setData } = useLoad(() => mio.seoFindings(projectId, { status, severity, category }), [projectId, status, severity, category, ov.last_audit?.id]);
  const list = data?.findings || [];
  const changed = (f) => setData((d) => ({ findings: d.findings.map((y) => (y.id === f.id ? f : y)).filter((y) => !status || y.status === status) }));
  return (
    <Section title="Recommendations" sub="Each issue carries the evidence that was seen and Miso’s diagnosis. Fixes to code or content go through a Bolt task, with your approval.">
      <div className={x.filters}>
        <div className={s.chips} role="tablist" aria-label="Status">
          {[['open', 'Open'], ['deferred', 'Deferred'], ['dismissed', 'Dismissed'], ['resolved', 'Resolved'], ['', 'All']].map(([k, l]) => (
            <button key={k} type="button" role="tab" aria-selected={status === k} onClick={() => setStatus(k)}>
              {l}
            </button>
          ))}
        </div>
        <select aria-label="Severity" value={severity} onChange={(e) => setSeverity(e.target.value)}>
          <option value="">Any severity</option>
          <option value="critical">Critical</option>
          <option value="warning">Warning</option>
          <option value="info">Note</option>
        </select>
        <select aria-label="Area" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">Any area</option>
          {Object.entries(CATEGORY).map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
      </div>
      {loading && !data ? (
        <Skeleton lines={5} />
      ) : error ? (
        <ErrorBox error={error} />
      ) : list.length === 0 ? (
        <Empty icon={CheckCircle2} title={status === 'open' ? 'No open issues' : 'Nothing here'} text={ov.last_audit ? 'Matching issues from the latest audits show here.' : 'Run an audit first.'} />
      ) : (
        <ul className={x.findings}>
          {list.map((f) => (
            <Finding key={f.id} f={f} projectId={projectId} canAct={ov.can.propose_repair} canAdmin={ov.can.change_policies} onChanged={changed} onError={onError} onOpenTask={onOpenTask} />
          ))}
        </ul>
      )}
    </Section>
  );
}

// ── dynamic rules ──────────────────────────────────────────────────────────
const NEW_SCHEDULE = { frequency: 'weekly', time_of_day: '03:00', weekday: 0, day_of_month: 1, interval_hours: 24, timezone: '', window_minutes: 120, catch_up: true, max_pages: '', max_retries: 1, enabled: true };

function ScheduleForm({ initial, timezones, onSave, onCancel, onError }) {
  const [f, setF] = useState(() => ({ ...NEW_SCHEDULE, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', ...initial, max_pages: initial?.max_pages ?? '' }));
  const set = (k) => (e) => setF((v) => ({ ...v, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const body = () => {
    const out = { frequency: f.frequency, timezone: f.timezone, window_minutes: Number(f.window_minutes), catch_up: f.catch_up, max_retries: Number(f.max_retries), enabled: f.enabled, max_pages: f.max_pages === '' ? null : Number(f.max_pages) };
    if (f.frequency === 'custom') out.interval_hours = Number(f.interval_hours);
    else out.time_of_day = f.time_of_day;
    if (f.frequency === 'weekly') out.weekday = Number(f.weekday);
    if (f.frequency === 'monthly') out.day_of_month = Number(f.day_of_month);
    return out;
  };
  return (
    <div className={x.form}>
      <div className={s.formGrid}>
        <label className={s.field}>
          <span>Runs</span>
          <select value={f.frequency} onChange={set('frequency')}>
            <option value="daily">Daily</option>
            <option value="weekly">Weekly</option>
            <option value="monthly">Monthly</option>
            <option value="custom">Every N hours</option>
          </select>
        </label>
        {f.frequency === 'custom' ? (
          <label className={s.field}>
            <span>Every (hours)</span>
            <input type="number" min={6} max={336} value={f.interval_hours} onChange={set('interval_hours')} />
            <small>6 to 336 hours.</small>
          </label>
        ) : (
          <label className={s.field}>
            <span>At (local time)</span>
            <input type="time" value={f.time_of_day} onChange={set('time_of_day')} />
          </label>
        )}
        {f.frequency === 'weekly' && (
          <label className={s.field}>
            <span>On</span>
            <select value={f.weekday} onChange={set('weekday')}>
              {DAYS.map((d, i) => (
                <option key={d} value={i}>
                  {d}
                </option>
              ))}
            </select>
          </label>
        )}
        {f.frequency === 'monthly' && (
          <label className={s.field}>
            <span>Day of the month</span>
            <input type="number" min={1} max={28} value={f.day_of_month} onChange={set('day_of_month')} />
            <small>1–28, so it exists every month.</small>
          </label>
        )}
        <label className={s.field}>
          <span>Timezone</span>
          <select value={f.timezone} onChange={set('timezone')}>
            {(timezones?.includes(f.timezone) ? timezones : [f.timezone, ...(timezones || [])]).map((z) => (
              <option key={z} value={z}>
                {z}
              </option>
            ))}
          </select>
        </label>
        <label className={s.field}>
          <span>Start window (minutes)</span>
          <input type="number" min={10} max={1440} value={f.window_minutes} onChange={set('window_minutes')} />
          <small>A run that can’t start this soon after its time counts as missed.</small>
        </label>
        <label className={s.field}>
          <span>Pages per run</span>
          <input type="number" min={1} max={200} placeholder="Project limit" value={f.max_pages} onChange={set('max_pages')} />
          <small>Never above the project’s page limit.</small>
        </label>
        <label className={s.field}>
          <span>Retries if the site doesn’t answer</span>
          <input type="number" min={0} max={3} value={f.max_retries} onChange={set('max_retries')} />
        </label>
        <label className={s.field} data-type="bool">
          <input type="checkbox" checked={f.catch_up} onChange={set('catch_up')} />
          <span>Catch up a missed run once</span>
          <small>Off: a missed run is skipped and the reason recorded.</small>
        </label>
        <label className={s.field} data-type="bool">
          <input type="checkbox" checked={f.enabled} onChange={set('enabled')} />
          <span>Enabled</span>
        </label>
      </div>
      <div className={s.rowActions}>
        <ActionButton className={s.btnPrimary} onError={onError} onClick={() => onSave(body())}>
          Save schedule
        </ActionButton>
        <button type="button" className={s.btnGhost} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}

function describe(sc) {
  if (sc.frequency === 'custom') return `Every ${sc.interval_hours} hours`;
  const at = `at ${sc.time_of_day} ${sc.timezone}`;
  if (sc.frequency === 'weekly') return `Every ${DAYS[sc.weekday]} ${at}`;
  if (sc.frequency === 'monthly') return `Monthly on day ${sc.day_of_month} ${at}`;
  return `Daily ${at}`;
}

function Rules({ projectId, ov, reload, onError }) {
  const [editing, setEditing] = useState(null); // 'new' | schedule id
  const { data: tz } = useLoad(() => mio.seoTimezones(), []);
  const rules = ov.config.rules;
  const canEdit = ov.can.manage_components;
  const canPolicy = ov.can.change_policies;
  const saveRule = async (patch) => {
    await mio.seoConfig(projectId, { rules: patch });
    await reload();
  };
  return (
    <div className={s.stack}>
      <Section
        title="Schedules"
        sub="Audits run only when a schedule is due or a trigger fires — never continuously. Times are in each schedule’s own timezone."
        actions={canEdit && !editing && ov.schedules.length < 5 ? (
          <button type="button" className={s.btnGhost} onClick={() => setEditing('new')}>
            <Plus size={13} aria-hidden="true" /> Add schedule
          </button>
        ) : null}
      >
        {editing === 'new' && (
          <ScheduleForm
            timezones={tz?.timezones}
            onError={onError}
            onCancel={() => setEditing(null)}
            onSave={async (body) => {
              await mio.seoAddSchedule(projectId, body);
              setEditing(null);
              reload();
            }}
          />
        )}
        {ov.schedules.length === 0 && editing !== 'new' ? (
          <p className={s.hint}>No schedules. Audits run when you start them{rules.on_deploy ? ' or after a deployment' : ''}.</p>
        ) : (
          <ul className={x.schedules}>
            {ov.schedules.map((sc) =>
              editing === sc.id ? (
                <li key={sc.id}>
                  <ScheduleForm
                    initial={sc}
                    timezones={tz?.timezones}
                    onError={onError}
                    onCancel={() => setEditing(null)}
                    onSave={async (body) => {
                      await mio.seoEditSchedule(projectId, sc.id, body);
                      setEditing(null);
                      reload();
                    }}
                  />
                </li>
              ) : (
                <li key={sc.id} data-enabled={sc.enabled}>
                  <div>
                    <b>{describe(sc)}</b>
                    <small>
                      {sc.enabled ? `Next: ${sc.upcoming.map(when).join(' · ')}` : 'Paused'}
                      {' · '}
                      {sc.catch_up ? 'catches up a missed run once' : 'skips missed runs'} · {sc.window_minutes}-minute window
                      {sc.max_pages ? ` · up to ${sc.max_pages} pages` : ''}
                    </small>
                    {sc.last_run_at && (
                      <small>
                        Last: {when(sc.last_run_at)} — {sc.last_status || 'started'}
                        {sc.last_detail ? ` (${sc.last_detail})` : ''}
                      </small>
                    )}
                  </div>
                  {canEdit && (
                    <div className={s.rowActions}>
                      <ActionButton className={s.btnGhost} onError={onError} onClick={async () => { await mio.seoEditSchedule(projectId, sc.id, { enabled: !sc.enabled }); reload(); }}>
                        {sc.enabled ? 'Pause' : 'Resume'}
                      </ActionButton>
                      <button type="button" className={s.btnGhost} onClick={() => setEditing(sc.id)}>
                        Edit
                      </button>
                      <ActionButton className={s.btnGhost} aria-label="Delete schedule" onError={onError} onClick={async () => { await mio.seoDeleteSchedule(projectId, sc.id); reload(); }}>
                        <Trash2 size={13} aria-hidden="true" />
                      </ActionButton>
                    </div>
                  )}
                </li>
              ),
            )}
          </ul>
        )}
      </Section>

      <Section title="Triggers and alerts" sub={canPolicy ? 'Admins change these.' : 'Only admins can change these.'}>
        <div className={x.toggles}>
          <Toggle label="Audit after each production deployment" note="Deployer.io projects: one audit per new live release." checked={rules.on_deploy} disabled={!canPolicy} onChange={(v) => saveRule({ on_deploy: v }).catch(onError)} />
          <Toggle label="Alert on new critical issues" checked={rules.notify_new_critical} disabled={!canPolicy} onChange={(v) => saveRule({ notify_new_critical: v }).catch(onError)} />
          <Toggle label="Alert when a fixed issue comes back" checked={rules.notify_regressions} disabled={!canPolicy} onChange={(v) => saveRule({ notify_regressions: v }).catch(onError)} />
          <label className={x.inline}>
            <span>Alert when health drops by</span>
            <input type="number" min={0} max={100} disabled={!canPolicy} defaultValue={rules.notify_health_drop} onBlur={(e) => Number(e.target.value) !== rules.notify_health_drop && saveRule({ notify_health_drop: Number(e.target.value) }).catch(onError)} />
            <span>points (0 = off)</span>
          </label>
        </div>
        <p className={s.hint}>Alerts go to the project’s channels (Alerts tab). The first audit never alerts — it’s the baseline.</p>
      </Section>
    </div>
  );
}

function Toggle({ label, note, checked, disabled, onChange }) {
  // shows the new state at once; falls back to the saved value once the save settles (or fails)
  const [pending, setPending] = useState(null);
  return (
    <label className={x.toggle}>
      <input
        type="checkbox"
        checked={pending ?? !!checked}
        disabled={disabled}
        aria-busy={pending !== null || undefined}
        onChange={async (e) => {
          setPending(e.target.checked);
          try {
            await onChange(e.target.checked);
          } finally {
            setPending(null);
          }
        }}
      />
      <span>
        {label}
        {note && <small>{note}</small>}
      </span>
    </label>
  );
}

// ── history & settings ─────────────────────────────────────────────────────
function HistoryView({ projectId, ov, onOpen }) {
  const { data, error, loading } = useLoad(() => mio.seoAudits(projectId, 50), [projectId, ov.latest?.id, ov.latest?.status]);
  if (error && !data) return <ErrorBox error={error} />;
  if (!data) return <Skeleton lines={5} label={loading ? 'Loading history…' : 'Loading…'} />;
  return (
    <Section title="Audit history" sub="Every run, including skipped and failed ones with the reason.">
      {!data.audits.length ? (
        <p className={s.hint}>No audits yet.</p>
      ) : (
        <div className={x.tableScroll}>
          <table className={s.table}>
            <thead>
              <tr>
                <th>When</th>
                <th>Trigger</th>
                <th>Result</th>
                <th>Pages</th>
                <th>Health</th>
                <th>vs previous</th>
              </tr>
            </thead>
            <tbody>
              {data.audits.map((a) => (
                <tr key={a.id} className={['succeeded', 'partial'].includes(a.status) ? x.clickable : undefined} onClick={() => ['succeeded', 'partial'].includes(a.status) && onOpen(a.id)}>
                  <td>{when(a.finished_at || a.created_at)}</td>
                  <td>{TRIGGER[a.trigger]}</td>
                  <td data-tone={a.status === 'failed' ? 'bad' : a.status === 'skipped' ? 'warn' : undefined}>
                    <b>{AUDIT_STATUS[a.status]}</b>
                    {a.detail && <small className={x.small}>{a.detail}</small>}
                  </td>
                  <td>{a.pages_crawled || '—'}</td>
                  <td>{a.health ?? '—'}</td>
                  <td className={x.small}>{a.diff?.health_before != null ? `${a.diff.new} new · ${a.diff.resolved} resolved · ${a.diff.regressed} back · ${a.diff.health_delta >= 0 ? '+' : ''}${a.diff.health_delta}` : a.health != null ? 'baseline' : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}

function SettingsView({ projectId, ov, reload, onError }) {
  const c = ov.config;
  const [f, setF] = useState(() => ({ ...c, include_paths: c.include_paths.join('\n'), exclude_paths: c.exclude_paths.join('\n'), budget: { ...c.budget } }));
  const set = (k) => (e) => setF((v) => ({ ...v, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const setB = (k) => (e) => setF((v) => ({ ...v, budget: { ...v.budget, [k]: e.target.value } }));
  const lines = (t) => t.split('\n').map((y) => y.trim()).filter(Boolean);
  const canEdit = ov.can.manage_components;
  const save = async () => {
    const body = { enabled: f.enabled, start_path: f.start_path, include_paths: lines(f.include_paths), exclude_paths: lines(f.exclude_paths), max_pages: Number(f.max_pages),
      max_depth: Number(f.max_depth), timeout_s: Number(f.timeout_s), respect_robots: f.respect_robots };
    if (ov.can.change_policies) body.budget = { audits_per_day: Number(f.budget.audits_per_day), pages_per_month: Number(f.budget.pages_per_month), ai_credits_per_month: Number(f.budget.ai_credits_per_month) };
    await mio.seoConfig(projectId, body);
    reload();
  };
  return (
    <Section title="Scope and limits" sub={`Hard limits: ${c.limits.max_pages} pages and ${c.limits.timeout_s} s per audit.`}>
      <fieldset className={x.fieldset} disabled={!canEdit}>
        <div className={s.formGrid}>
          <label className={s.field} data-type="bool">
            <input type="checkbox" checked={f.enabled} onChange={set('enabled')} />
            <span>SEO audits on</span>
          </label>
          <label className={s.field} data-type="bool">
            <input type="checkbox" checked={f.respect_robots} onChange={set('respect_robots')} />
            <span>Respect robots.txt</span>
          </label>
          <label className={s.field}>
            <span>Start page</span>
            <input value={f.start_path} onChange={set('start_path')} />
          </label>
          <label className={s.field}>
            <span>Pages per audit</span>
            <input type="number" min={1} max={c.limits.max_pages} value={f.max_pages} onChange={set('max_pages')} />
          </label>
          <label className={s.field}>
            <span>Link depth</span>
            <input type="number" min={0} max={10} value={f.max_depth} onChange={set('max_depth')} />
          </label>
          <label className={s.field}>
            <span>Audit time limit (s)</span>
            <input type="number" min={20} max={c.limits.timeout_s} value={f.timeout_s} onChange={set('timeout_s')} />
          </label>
          <label className={s.field}>
            <span>Only these paths</span>
            <textarea rows={3} placeholder={'/blog\n/products'} value={f.include_paths} onChange={set('include_paths')} />
            <small>One prefix per line. Empty = the whole site.</small>
          </label>
          <label className={s.field}>
            <span>Never these paths</span>
            <textarea rows={3} placeholder={'/admin\n/cart'} value={f.exclude_paths} onChange={set('exclude_paths')} />
          </label>
        </div>
      </fieldset>
      <fieldset className={x.fieldset} disabled={!ov.can.change_policies}>
        <legend>Budgets {ov.can.change_policies ? '' : '(admins)'}</legend>
        <div className={s.formGrid}>
          <label className={s.field}>
            <span>Audits per 24 h</span>
            <input type="number" min={1} max={48} value={f.budget.audits_per_day} onChange={setB('audits_per_day')} />
          </label>
          <label className={s.field}>
            <span>Pages per month</span>
            <input type="number" min={10} max={100000} value={f.budget.pages_per_month} onChange={setB('pages_per_month')} />
          </label>
          <label className={s.field}>
            <span>AI credits per month</span>
            <input type="number" min={0} max={100000} value={f.budget.ai_credits_per_month} onChange={setB('ai_credits_per_month')} />
            <small>Audits use none today; reserved for AI diagnosis.</small>
          </label>
        </div>
      </fieldset>
      {canEdit && (
        <div className={s.rowActions}>
          <ActionButton className={s.btnPrimary} onError={onError} onClick={save}>
            Save settings
          </ActionButton>
        </div>
      )}
    </Section>
  );
}

// ── the module ─────────────────────────────────────────────────────────────
export default function SeoModule({ projectId, hasUrl, onOpenTask }) {
  const [tab, setTab] = useState('overview');
  const [auditId, setAuditId] = useState(null);
  const [actionError, setActionError] = useState(null);
  const { data: ov, error, loading, reload } = useLoad(() => mio.seo(projectId), [projectId], { poll: 8000 });
  if (!hasUrl) return <Empty icon={Search} title="Add the website address first" text="SEO audits read the site’s public pages. Set the address in Settings." />;
  if (error && !ov) return <ErrorBox error={error} onRetry={reload} />;
  if (!ov) return <Skeleton lines={8} label={loading ? 'Loading SEO…' : 'Loading…'} />;
  const shown = auditId || ov.last_audit?.id || null;
  const after = async () => {
    setActionError(null);
    await reload();
  };
  return (
    <div className={s.stack}>
      <nav className={x.tabs} aria-label="SEO sections">
        {TABS.map(([id, label, Icon]) => (
          <button key={id} type="button" aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)}>
            <Icon size={13} aria-hidden="true" /> {label}
            {id === 'findings' && ov.open.critical + ov.open.warning > 0 && <span className={s.count}>{ov.open.critical + ov.open.warning}</span>}
          </button>
        ))}
      </nav>
      <ErrorBox error={actionError} />
      {tab === 'overview' && <Overview projectId={projectId} ov={ov} reload={after} onError={setActionError} go={setTab} />}
      {tab === 'audit' && <AuditView projectId={projectId} auditId={shown} ov={ov} reload={after} onError={setActionError} />}
      {tab === 'rules' && <Rules projectId={projectId} ov={ov} reload={after} onError={setActionError} />}
      {tab === 'findings' && <Findings projectId={projectId} ov={ov} onError={setActionError} onOpenTask={onOpenTask} />}
      {tab === 'history' && (
        <div className={s.stack}>
          <HistoryView projectId={projectId} ov={ov} onOpen={(id) => { setAuditId(id); setTab('audit'); }} />
          <SettingsView key={ov.config.updated_at || 'cfg'} projectId={projectId} ov={ov} reload={after} onError={setActionError} />
        </div>
      )}
      <p className={x.foot}>
        <Settings2 size={12} aria-hidden="true" /> Audits read public pages only and never change the site.
      </p>
    </div>
  );
}
