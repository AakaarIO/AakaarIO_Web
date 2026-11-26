'use client';

// MonitoringComponentRegistry · MonitoringComponentCard · ComponentConfigurationPanel
//
// The configuration form is generated from each component's schema (the API's
// registry), so what can be configured here is exactly what the server
// validates. Secret fields are write-only: the API says whether one is set,
// never its value.

import { useEffect, useState } from 'react';
import { Activity, Check, Copy, Pause, Play, Plus, RefreshCw, Settings2, ThumbsUp, Trash2, X } from 'lucide-react';
import { can, mio, needs } from '@/lib/maintenance';
import { timeAgo } from '@/lib/sitehost';
import s from '../maintenance.module.css';
import { CATEGORY } from './ComponentRail';
import { componentText, definitionText, explain } from './crewExplain';
import { ActionButton, Empty, ErrorBox, Section, Skeleton, fmtInterval, fmtMs, useLoad } from './ui';
import { confirmAction } from '@/components/kit/store';


function CopyBtn({ text }) {
  const [ok, setOk] = useState(false);
  return (
    <button type="button" className={s.iconBtn} title="Copy" aria-label="Copy" onClick={async () => { try { await navigator.clipboard.writeText(text); setOk(true); setTimeout(() => setOk(false), 1300); } catch { /* blocked */ } }}>
      {ok ? <Check size={13} /> : <Copy size={13} />}
    </button>
  );
}

function EndpointsEditor({ value, onChange }) {
  const rows = value?.length ? value : [];
  const set = (i, patch) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <div className={s.endpoints}>
      {rows.map((r, i) => (
        <div key={i} className={s.endpointRow}>
          <select value={r.method || 'GET'} onChange={(e) => set(i, { method: e.target.value })} aria-label="Method">
            {['GET', 'HEAD', 'POST'].map((m) => <option key={m}>{m}</option>)}
          </select>
          <input value={r.url || r.path || ''} onChange={(e) => set(i, { url: e.target.value, path: undefined })} placeholder="/api/health or https://…" aria-label="Path or URL" />
          <input value={r.expected_status || '200-299'} onChange={(e) => set(i, { expected_status: e.target.value })} aria-label="Expected status" className={s.narrow} title="Expected status" />
          <input type="number" value={r.max_latency_ms || 2000} onChange={(e) => set(i, { max_latency_ms: Number(e.target.value) })} aria-label="Max latency ms" className={s.narrow} title="Max latency (ms)" />
          <input value={(r.required_fields || []).join(', ')} onChange={(e) => set(i, { required_fields: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} placeholder="required JSON fields" aria-label="Required JSON fields" />
          <button type="button" className={s.iconBtn} onClick={() => onChange(rows.filter((_, j) => j !== i))} aria-label="Remove endpoint">
            <X size={13} />
          </button>
        </div>
      ))}
      <button type="button" className={s.btnGhost} onClick={() => onChange([...rows, { method: 'GET', url: '', expected_status: '200-299', max_latency_ms: 2000 }])}>
        <Plus size={13} /> Add endpoint
      </button>
    </div>
  );
}

function FieldInput({ f, value, onChange, secretSet }) {
  if (f.type === 'bool') return <input type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked)} />;
  if (f.type === 'select')
    return (
      <select value={value ?? f.default} onChange={(e) => onChange(e.target.value)}>
        {f.options.map((o) => <option key={o} value={o}>{o.replace('_', ' ')}</option>)}
      </select>
    );
  if (f.type === 'list') return <textarea rows={3} value={(value ?? f.default ?? []).join('\n')} onChange={(e) => onChange(e.target.value.split('\n'))} />;
  if (f.type === 'endpoints') return <EndpointsEditor value={value} onChange={onChange} />;
  if (f.type === 'secret')
    return <input type="password" autoComplete="off" value={value || ''} onChange={(e) => onChange(e.target.value)} placeholder={secretSet ? '•••••••• saved — type to replace' : 'not set'} />;
  return <input type={f.type === 'int' || f.type === 'float' ? 'number' : 'text'} step={f.type === 'float' ? '0.1' : undefined} value={value ?? f.default ?? ''} onChange={(e) => onChange(f.type === 'int' ? Number(e.target.value) : f.type === 'float' ? Number(e.target.value) : e.target.value)} />;
}

export function ComponentConfigurationPanel({ projectId, def, component, onSaved, onCancel, role }) {
  const editing = !!component;
  const [cfg, setCfg] = useState(() => ({ ...(component?.config || {}) }));
  const [every, setEvery] = useState(component?.interval_s || def.interval);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const fields = def.fields.filter((f) => !(def.key === 'commerce' && cfg.platform && ((f.name === 'consumer_key' || f.name === 'consumer_secret') && cfg.platform !== 'woocommerce' || f.name === 'auth_header_name' && cfg.platform !== 'custom_json' || f.name === 'token' && cfg.platform === 'woocommerce')));
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    const clean = Object.fromEntries(Object.entries(cfg).filter(([k, v]) => !(def.fields.find((f) => f.name === k)?.type === 'secret' && !v)));
    try {
      const out = editing
        ? await mio.updateComponent(projectId, component.id, { config: clean, interval_s: every })
        : await mio.addComponent(projectId, { kind: def.key, config: clean, interval_s: every });
      onSaved(out);
    } catch (e2) {
      setErr(e2);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className={s.configPanel} onSubmit={save}>
      <header>
        <b>{editing ? `Configure ${component.name}` : `Add ${def.name}`}</b>
        <button type="button" className={s.iconBtn} onClick={onCancel} aria-label="Close">
          <X size={14} />
        </button>
      </header>
      <p className={s.hint}>{def.purpose}</p>
      <div className={s.formGrid}>
        {fields.map((f) => (
          <label key={f.name} className={f.type === 'endpoints' || f.type === 'list' ? `${s.field} ${s.wide}` : s.field} data-type={f.type}>
            <span>{f.label}</span>
            <FieldInput f={f} value={cfg[f.name]} onChange={(v) => setCfg((c) => ({ ...c, [f.name]: v }))} secretSet={component?.secrets_set?.[f.name]} />
            {f.help && <small>{f.help}</small>}
          </label>
        ))}
        <label className={s.field}>
          <span>Check every</span>
          <select value={every} onChange={(e) => setEvery(Number(e.target.value))}>
            {[60, 120, 300, 600, 900, 1800, 3600, 21600, 86400].filter((v) => v >= def.min_interval).map((v) => <option key={v} value={v}>{fmtInterval(v)}</option>)}
          </select>
          <small>Checked on a schedule — not continuously.</small>
        </label>
      </div>
      <ErrorBox error={err} />
      <div className={s.dialogActions}>
        <button type="button" className={s.btnGhost} onClick={onCancel}>Cancel</button>
        <button type="submit" className={s.btnPrimary} disabled={busy || !can(role, 'manage_components')} title={can(role, 'manage_components') ? undefined : `Needs ${needs('manage_components')} or higher`}>
          {editing ? 'Save' : 'Add component'}
        </button>
      </div>
    </form>
  );
}

function History({ projectId, componentId, role }) {
  const { data, loading } = useLoad(() => mio.checks(projectId, componentId, 20), [projectId, componentId]);
  if (loading && !data) return <Skeleton lines={2} />;
  const rows = data?.checks || [];
  if (!rows.length) return <p className={s.hint}>No results yet.</p>;
  return (
    <ul className={s.history}>
      {rows.map((c) => (
        <li key={c.id} data-ok={c.ok ? 'true' : 'false'}>
          <i aria-hidden="true" />
          <span>{c.summary}</span>
          <small>{c.latency_ms != null ? fmtMs(c.latency_ms) + ' · ' : ''}{timeAgo(c.checked_at)}{c.attempts > 1 ? ' · retried' : ''}</small>
          {c.findings?.length > 0 && (
            <ul className={s.findings}>
              {c.findings.slice(0, 4).map((f) => <li key={f.key} data-sev={f.severity}>{f.title}</li>)}
            </ul>
          )}
          {!can(role, 'read_logs') && <small className={s.dim}>Evidence details need developer access.</small>}
        </li>
      ))}
    </ul>
  );
}

export function MonitoringComponentCard({ c, projectId, role, def, onChange, onEdit, onError }) {
  const [showHistory, setShowHistory] = useState(false);
  const manage = can(role, 'manage_components');
  return (
    <article className={s.compCard} data-status={c.status} {...explain('miso', `card-${c.id}`, componentText(c, def))}>
      <header>
        <span className={s.compDot} data-status={c.status} aria-hidden="true" />
        <div>
          <b>{c.name}</b>
          <small>{CATEGORY[def?.category] || def?.category} · every {fmtInterval(c.interval_s)}</small>
        </div>
        <span className={s.compStatus} data-status={c.status}>{c.status === 'pending' ? 'not yet checked' : c.status}</span>
      </header>
      <p className={s.compSummary}>{c.last?.summary || c.status_detail || 'Waiting for the first check.'}</p>
      {c.ping_url && (
        <div className={s.codeRow} title="Call this URL at the end of every run (GET or POST). Add ?status=fail&message=… to report a failed run.">
          <code>{c.ping_url}</code>
          <CopyBtn text={c.ping_url} />
        </div>
      )}
      {c.report_url && c.config?.mode !== 'pull' && (
        <>
          <div className={s.codeRow} title="POST a JSON report to this URL every few minutes (write-only; no password needed).">
            <code>{c.report_url}</code>
            <CopyBtn text={c.report_url} />
          </div>
          <div className={s.codeRow} title={c.kind === 'database' ? 'Run from your app (or a cron job) after a test query — fill in the numbers your database driver gives you.' : 'Linux cron line (every 5 min): memory, disk and load — add cpu_pct / queue_depth if you have them.'}>
            <code>{reportExample(c)}</code>
            <CopyBtn text={reportExample(c)} />
          </div>
        </>
      )}
      <div className={s.compMeta}>
        {c.last_checked_at ? <span>Last check {timeAgo(c.last_checked_at)}</span> : <span>Never checked</span>}
        {c.last?.latency_ms != null && <span>{fmtMs(c.last.latency_ms)}</span>}
        {c.consecutive_failures > 0 && <span className={s.badText}>{c.consecutive_failures} failing in a row</span>}
      </div>
      <div className={s.compActions}>
        {manage && c.enabled && (
          <ActionButton className={s.btnGhost} onError={onError} onClick={async () => { await mio.runComponent(projectId, c.id); onChange(); }}>
            <RefreshCw size={13} /> Check now
          </ActionButton>
        )}
        <button type="button" className={s.btnGhost} onClick={() => setShowHistory((v) => !v)}>
          <Activity size={13} /> {showHistory ? 'Hide results' : 'Results'}
        </button>
        {manage && c.kind === 'content' && c.status === 'failing' && (
          <ActionButton className={s.btnGhost} onError={onError} onClick={async () => { await mio.acceptContent(projectId, c.id); onChange(); }}>
            <ThumbsUp size={13} /> Accept change
          </ActionButton>
        )}
        {manage && (
          <>
            <button type="button" className={s.btnGhost} onClick={() => onEdit(c)}>
              <Settings2 size={13} /> Configure
            </button>
            <ActionButton className={s.btnGhost} onError={onError} onClick={async () => { await mio.updateComponent(projectId, c.id, { enabled: !c.enabled }); onChange(); }}>
              {c.enabled ? <><Pause size={13} /> Pause</> : <><Play size={13} /> Resume</>}
            </ActionButton>
            <ActionButton className={s.iconDanger} title="Remove" aria-label={`Remove ${c.name}`} onError={onError} onClick={async () => { if (await confirmAction({ title: `Remove ${c.name}?`, text: 'Its results and stored credentials are deleted.', confirmLabel: 'Remove' })) { await mio.removeComponent(projectId, c.id); onChange(); } }}>
              <Trash2 size={13} />
            </ActionButton>
          </>
        )}
      </div>
      {showHistory && <History projectId={projectId} componentId={c.id} role={role} />}
    </article>
  );
}

function Snippet({ projectId }) {
  const { data } = useLoad(() => mio.snippet(projectId), [projectId]);
  if (!data) return null;
  return (
    <div className={s.snippet}>
      <b>Install the browser snippet</b>
      <small>Paste it into the &lt;head&gt; of every page. It reports JavaScript errors, failed requests, missing assets and Core Web Vitals — no personal data, no cookies. Set data-release to your version to link errors to releases.</small>
      <div className={s.codeRow}><code>{data.script}</code><CopyBtn text={data.script} /></div>
      <small>Store order events (for checkout / payment failure rates): POST <code>{data.ingest_url}</code> with <code>{JSON.stringify(data.commerce_example)}</code></small>
    </div>
  );
}

// what to send to a database / server report URL
function reportExample(c) {
  if (c.kind === 'database') {
    return `curl -X POST ${c.report_url} -H 'Content-Type: application/json' -d '{"ok":true,"latency_ms":12,"connections":8,"max_connections":100,"replication_lag_s":0,"slow_queries":0,"disk_used_pct":41}'`;
  }
  return `*/5 * * * * python3 -c "import json,os,shutil,urllib.request as u;l=os.getloadavg();d=shutil.disk_usage('/');m=dict(x.split(':',1) for x in open('/proc/meminfo'));t=int(m['MemTotal'].split()[0]);a=int(m['MemAvailable'].split()[0]);u.urlopen(u.Request('${c.report_url}',json.dumps({'host':os.uname().nodename,'cpus':os.cpu_count(),'load1':l[0],'mem_pct':round(100*(t-a)/t,1),'disk_pct':round(100*d.used/d.total,1)}).encode(),{'Content-Type':'application/json'}))"`;
}

export default function MonitoringComponentRegistry({ projectId, role, filter, intent, version, onChanged }) {
  const { data, error, loading, reload } = useLoad(() => mio.components(projectId), [projectId, version], { poll: 20000 });
  const [adding, setAdding] = useState(null);
  const [editing, setEditing] = useState(null);
  const [err, setErr] = useState(null);
  // "Add" / "Configure" clicked in the right-hand panel
  useEffect(() => {
    if (!intent) return undefined;
    const t = setTimeout(() => {
      if (intent.mode === 'add') {
        setEditing(null);
        setAdding(intent.def);
      } else {
        setAdding(null);
        setEditing(intent.component);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }, 0);
    return () => clearTimeout(t);
  }, [intent]);
  const changed = () => {
    reload();
    onChanged?.();
  };
  if (loading && !data) return <Skeleton lines={5} />;
  if (!data) return <ErrorBox error={error} onRetry={reload} />;
  const defs = Object.fromEntries(data.registry.map((d) => [d.key, d]));
  const comps = data.components.filter((c) => !filter || defs[c.kind]?.category === filter);
  const hasFrontend = data.components.some((c) => c.kind === 'frontend' || c.kind === 'commerce');
  return (
    <div className={s.stack}>
      <ErrorBox error={err || error} onRetry={reload} />
      {(adding || editing) && (
        <ComponentConfigurationPanel
          key={editing?.id || adding?.key}
          projectId={projectId}
          role={role}
          def={editing ? defs[editing.kind] : adding}
          component={editing}
          onCancel={() => { setAdding(null); setEditing(null); }}
          onSaved={() => { setAdding(null); setEditing(null); changed(); }}
        />
      )}
      <Section title="Active components" sub="Each runs on its own schedule; nothing counts as monitored until it has been checked.">
        {comps.length ? (
          <div className={s.compGrid}>
            {comps.map((c) => <MonitoringComponentCard key={c.id} c={c} def={defs[c.kind]} projectId={projectId} role={role} onChange={changed} onEdit={setEditing} onError={setErr} />)}
          </div>
        ) : (
          <Empty icon={Activity} title="No components yet" text="Add one below — website uptime is a good first check." />
        )}
      </Section>
      {hasFrontend && <Snippet projectId={projectId} />}
      <Section title="Add a component" sub="Grouped by what they watch. Unavailable ones say why.">
        <div className={s.registryGrid}>
          {data.registry.filter((d) => !filter || d.category === filter).map((d) => {
            const count = data.components.filter((c) => c.kind === d.key).length;
            return (
              <div key={d.key} className={s.regCard} data-available={d.available ? 'true' : 'false'} {...explain('miso', `reg-${d.key}`, definitionText(d, count))}>
                <b>{d.name}</b>
                <small className={s.dim}>{CATEGORY[d.category]}</small>
                <p>{d.purpose}</p>
                {!d.available ? (
                  <small className={s.unavailable}>Unavailable: {d.reason}</small>
                ) : (
                  <button type="button" className={s.btnGhost} disabled={!can(role, 'manage_components')} title={can(role, 'manage_components') ? undefined : `Needs ${needs('manage_components')} or higher`} onClick={() => { setEditing(null); setAdding(d); }}>
                    <Plus size={13} /> {count ? 'Add another' : 'Add'}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </Section>
    </div>
  );
}
