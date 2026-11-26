'use client';

// ComponentRail — the right-hand panel: the project's monitoring components at
// a glance (status, on/off, check now, configure) and a searchable library of
// every component to add. Adding / configuring opens the full settings form in
// the Monitoring section (ComponentConfigurationPanel), so there's one form.

import { useMemo, useState } from 'react';
import { Check, Copy, Plus, RefreshCw, Search, Settings2, ThumbsUp } from 'lucide-react';
import { can, mio, needs } from '@/lib/maintenance';
import { timeAgo } from '@/lib/sitehost';
import s from '../maintenance.module.css';
import { componentText, definitionText, explain } from './crewExplain';
import { ErrorBox, Skeleton, useLoad } from './ui';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';

export const CATEGORY = {
  availability: 'Website & availability', api: 'Backend & API', performance: 'Performance', security: 'Security',
  frontend: 'Frontend', jobs: 'Jobs & cron', deployment: 'Deployments', commerce: 'E-commerce', cost: 'API usage & cost', database: 'Database',
};
const ORDER = Object.keys(CATEGORY);

function CopyUrl({ url, label = 'Copy ping URL' }) {
  const [ok, setOk] = useState(false);
  return (
    <button type="button" className={s.railIcon} title={label} aria-label={label} onClick={async () => { try { await navigator.clipboard.writeText(url); setOk(true); setTimeout(() => setOk(false), 1300); } catch { /* blocked */ } }}>
      {ok ? <Check size={12} /> : <Copy size={12} />}
    </button>
  );
}

export default function ComponentRail({ projectId, role, version, onChanged, onAdd, onEdit }) {
  const { data, error, loading, reload } = useLoad(() => mio.components(projectId), [projectId, version], { poll: 20000 });
  const [q, setQ] = useState('');
  const dq = useDebouncedValue(q, 200);
  const [busy, setBusy] = useState(null);
  const [err, setErr] = useState(null);
  const manage = can(role, 'manage_components');
  const groups = useMemo(() => {
    const out = {};
    for (const d of data?.registry || []) {
      if (dq && !`${d.name} ${d.purpose} ${CATEGORY[d.category]}`.toLowerCase().includes(dq.toLowerCase())) continue;
      (out[d.category] ||= []).push(d);
    }
    return ORDER.filter((k) => out[k]).map((k) => [k, out[k].sort((a, b) => Number(b.available) - Number(a.available))]);
  }, [data, dq]);
  const act = async (key, fn) => {
    setBusy(key);
    setErr(null);
    try {
      await fn();
      await reload();
      onChanged();
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(null);
    }
  };
  if (loading && !data) return <div className={s.sideInner}><Skeleton lines={6} /></div>;
  const comps = data?.components || [];
  const defsByKey = Object.fromEntries((data?.registry || []).map((d) => [d.key, d]));
  return (
    <div className={s.sideInner}>
      <div className={s.sideHead}>
        <span className={s.sideLabel}>Monitoring</span>
        <small className={s.dim}>{comps.filter((c) => c.enabled).length}/{comps.length} on</small>
      </div>
      <ErrorBox error={err || error} />
      {!comps.length ? (
        <p className={s.sideEmpty}>Nothing monitored yet — add a component below.</p>
      ) : (
        <ul className={s.railList}>
          {comps.map((c) => (
            <li key={c.id} className={s.railComp} data-status={c.status} {...explain('miso', `comp-${c.id}`, componentText(c, defsByKey[c.kind]))}>
              <div className={s.railTop}>
                <span className={s.compDot} data-status={c.status} aria-hidden="true" />
                <b title={c.name}>{c.name}</b>
                {manage && (
                  <label className={s.switchSm} title={c.enabled ? 'Pause' : 'Activate'}>
                    <input type="checkbox" checked={c.enabled} disabled={busy === c.id} aria-label={`${c.enabled ? 'Pause' : 'Activate'} ${c.name}`}
                      onChange={(e) => { const on = e.target.checked; act(c.id, () => mio.updateComponent(projectId, c.id, { enabled: on })); }} />
                    <i aria-hidden="true" />
                  </label>
                )}
              </div>
              <small className={s.railSummary}>{c.enabled ? c.last?.summary || c.status_detail || 'Waiting for the first check' : 'Paused'}</small>
              <div className={s.railActions}>
                <small className={s.dim}>{c.last_checked_at ? timeAgo(c.last_checked_at) : 'never checked'}</small>
                {c.ping_url && <CopyUrl url={c.ping_url} />}
                {c.report_url && c.config?.mode !== 'pull' && <CopyUrl url={c.report_url} label="Copy report URL" />}
                {manage && c.kind === 'content' && c.status === 'failing' && (
                  <button type="button" className={s.railIcon} title="Accept the new content as the baseline" aria-label="Accept change" disabled={busy === c.id} onClick={() => act(c.id, () => mio.acceptContent(projectId, c.id))}>
                    <ThumbsUp size={12} />
                  </button>
                )}
                {manage && c.enabled && (
                  <button type="button" className={s.railIcon} title="Check now" aria-label={`Check ${c.name} now`} disabled={busy === c.id} onClick={() => act(c.id, () => mio.runComponent(projectId, c.id))}>
                    <RefreshCw size={12} className={busy === c.id ? s.spinIcon : undefined} />
                  </button>
                )}
                {manage && (
                  <button type="button" className={s.railIcon} title="Configure" aria-label={`Configure ${c.name}`} onClick={() => onEdit(c)}>
                    <Settings2 size={12} />
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <span className={s.groupLabel}>Add monitoring</span>
      <label className={s.railSearch}>
        <Search size={13} aria-hidden="true" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search components" aria-label="Search components" />
      </label>
      {!manage && <small className={s.dim}>Adding components needs {needs('manage_components')} access.</small>}
      {groups.map(([cat, defs]) => (
        <div key={cat} className={s.railGroup}>
          <span className={s.railCat}>{CATEGORY[cat]}</span>
          {defs.map((d) => {
            const count = comps.filter((c) => c.kind === d.key).length;
            return (
              <div key={d.key} className={s.railDef} data-available={d.available ? 'true' : 'false'} {...explain('miso', `def-${d.key}`, definitionText(d, count))}>
                <div>
                  <b>{d.name}{count > 0 && <small className={s.okText}> · {count} on</small>}</b>
                  <small>{d.available ? d.purpose : d.reason}</small>
                </div>
                {d.available ? (
                  <button type="button" className={s.railAdd} disabled={!manage} title={manage ? `Add ${d.name}` : `Needs ${needs('manage_components')} or higher`} onClick={() => onAdd(d)} aria-label={`Add ${d.name}`}>
                    <Plus size={13} />
                  </button>
                ) : (
                  <span className={s.railNa}>n/a</span>
                )}
              </div>
            );
          })}
        </div>
      ))}
      {!groups.length && <p className={s.sideEmpty}>No component matches “{q}”.</p>}
    </div>
  );
}
