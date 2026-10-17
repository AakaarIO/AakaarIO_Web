'use client';

// ProjectSelector (the left panel), ProjectSetup (create / connect dialog) and
// the notifications inbox.

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Bell, CheckCircle2, Globe, Plus, Rocket, X } from 'lucide-react';
import { mio } from '@/lib/maintenance';
import { loadProject } from '@/lib/project';
import { api as siteApi, timeAgo } from '@/lib/sitehost';
import s from '../maintenance.module.css';
import { explain, projectText } from './crewExplain';
import { ActionButton, ErrorBox, HealthBadge, Skeleton } from './ui';

// Every project you have, in one list:
//   monitored   -> health + an Active / Paused switch
//   deployed    -> "Activate" (connects it with default monitoring)
//   not live    -> "Deploy to monitor" (Deployer.io)
// Deployed projects come from Deployer.io (Site Host); projects you have only
// built so far come from this browser (the same list Deployer.io shows).
function localProjects() {
  const read = (k) => {
    try {
      const v = JSON.parse(localStorage.getItem(k) || '[]');
      return Array.isArray(v) ? v : [];
    } catch {
      return [];
    }
  };
  const out = new Map();
  for (const p of read('aakaario:deployer:projects')) if (p?.id) out.set(p.id, { id: p.id, name: p.name || 'Untitled project' });
  for (const p of read('aakaario:team:projects')) if (p?.id && !out.has(p.id)) out.set(p.id, { id: p.id, name: p.title || 'Untitled design' });
  const cur = loadProject();
  if (cur?.id && !out.has(cur.id)) out.set(cur.id, { id: cur.id, name: cur.title || cur.plan?.name || 'Current project' });
  return [...out.values()];
}

export function useAllProjects(projects, maintAvailable) {
  const [deployed, setDeployed] = useState(null);
  const [local, setLocal] = useState([]);
  useEffect(() => {
    let off = false;
    const t = setTimeout(async () => {
      setLocal(localProjects());
      try {
        const rows = maintAvailable
          ? (await mio.deployable()).projects
          : (await siteApi.projects()).projects.map((p) => ({ project_id: p.project_id, name: p.name, live: p.live, latest: p.latest, production_url: p.live?.production, connected: false }));
        if (!off) setDeployed(rows);
      } catch {
        if (!off) setDeployed([]);
      }
    }, 0);
    return () => {
      off = true;
      clearTimeout(t);
    };
  }, [maintAvailable, projects?.length]);
  const monitoredSites = new Set((projects || []).map((p) => p.site_project_id).filter(Boolean));
  const others = [];
  for (const d of deployed || []) {
    if (d.connected || monitoredSites.has(d.project_id)) continue;
    others.push({ key: `site:${d.project_id}`, name: d.name, kind: d.production_url ? 'deployed' : 'staged', siteProjectId: d.project_id, url: d.production_url });
  }
  const known = new Set([...(deployed || []).map((d) => d.project_id), ...monitoredSites]);
  for (const l of local) if (!known.has(l.id)) others.push({ key: `local:${l.id}`, name: l.name, kind: 'local' });
  return { others, loading: deployed === null };
}

export function ProjectSelector({ projects, loading, selected, onSelect, onCreate, maintAvailable, onChanged, onError }) {
  const { others, loading: loadingOthers } = useAllProjects(projects, maintAvailable);
  const [busy, setBusy] = useState(null);
  const run = async (key, fn) => {
    setBusy(key);
    try {
      await fn();
    } catch (e) {
      onError?.(e);
    } finally {
      setBusy(null);
    }
  };
  const mine = projects || [];
  return (
    <div className={s.sideInner}>
      <div className={s.sideHead}>
        <span className={s.sideLabel}>Your projects</span>
        <button type="button" className={s.iconBtn} onClick={onCreate} disabled={!maintAvailable} title="Add an external website" aria-label="Add an external website">
          <Plus size={15} />
        </button>
      </div>

      {mine.length > 0 && <span className={s.groupLabel}>Monitored</span>}
      {loading && !projects ? (
        <Skeleton lines={3} />
      ) : (
        <ul className={s.projectList}>
          {mine.map((p) => (
            <li key={p.id} className={s.projectRow} {...explain('bolt', `proj-${p.id}`, projectText(p))}>
              <button type="button" className={s.projectItem} aria-current={p.id === selected ? 'true' : undefined} onClick={() => onSelect(p.id)}>
                <span className={s.projectTop}>
                  <span className={s.projectName}>{p.name}</span>
                  {p.source === 'deployer' && <Rocket size={12} aria-label="Deployed with Deployer.io" />}
                </span>
                <span className={s.projectMeta}>
                  <HealthBadge health={p.active === false && p.components > 0 ? 'paused' : p.health} size="sm" />
                  {p.open_incidents > 0 && <small>{p.open_incidents} open</small>}
                  {p.approvals_pending > 0 && <small className={s.warnText}>{p.approvals_pending} to approve</small>}
                </span>
                <small className={s.projectUrl}>{(p.url || 'no address yet').replace(/^https?:\/\//, '')}</small>
              </button>
              {p.components > 0 && ['owner', 'admin', 'developer'].includes(p.role) && (
                <label className={s.switch} title={p.active ? 'Pause monitoring' : 'Activate monitoring'}>
                  <input
                    type="checkbox"
                    checked={!!p.active}
                    disabled={busy === p.id}
                    onChange={(e) => {
                      const on = e.target.checked;
                      run(p.id, async () => {
                        await mio.setMonitoring(p.id, on);
                        await onChanged();
                      });
                    }}
                    aria-label={`Monitoring for ${p.name}`}
                  />
                  <i aria-hidden="true" />
                </label>
              )}
            </li>
          ))}
        </ul>
      )}

      {(others.length > 0 || loadingOthers) && <span className={s.groupLabel}>Not monitored yet</span>}
      {loadingOthers ? (
        <Skeleton lines={2} />
      ) : (
        <ul className={s.projectList}>
          {others.map((o) => (
            <li key={o.key} className={s.otherItem} {...explain('bolt', `other-${o.key}`, o.kind === 'deployed' ? `${o.name} is live but not monitored. Press Activate and Remy starts uptime, performance, release and SSL checks right away.` : `${o.name} isn’t in production yet — deploy it with Deployer.io, and it can be monitored.`)}>
              <div>
                <span className={s.projectName}>{o.name}</span>
                <small className={s.projectUrl}>{o.kind === 'deployed' ? o.url.replace(/^https?:\/\//, '') : o.kind === 'staged' ? 'deployed, not in production yet' : 'not deployed yet'}</small>
              </div>
              {o.kind === 'deployed' ? (
                <button
                  type="button"
                  className={s.activateBtn}
                  disabled={!maintAvailable || busy === o.key}
                  title={maintAvailable ? 'Start monitoring: uptime, performance, releases, SSL' : 'Restart the API server to enable Maintenance IO'}
                  onClick={() =>
                    run(o.key, async () => {
                      const p = await mio.connectDeployed(o.siteProjectId);
                      await onChanged(p.id);
                    })
                  }
                >
                  {busy === o.key ? 'Activating…' : 'Activate'}
                </button>
              ) : (
                <Link href="/deployer" className={s.deployLink} title="Monitoring starts once it is live in production">
                  Deploy to monitor
                </Link>
              )}
            </li>
          ))}
        </ul>
      )}
      {!loading && !loadingOthers && !mine.length && !others.length && <p className={s.sideEmpty}>No projects yet. Build one in Build.io, deploy it with Deployer.io, or add any website with +.</p>}
      <p className={s.sideNote}>
        Production releases from <Link href="/deployer">Deployer.io</Link> are monitored automatically.
      </p>
    </div>
  );
}

const TYPES = [
  ['ecommerce', 'E-commerce'],
  ['saas', 'SaaS'],
  ['business', 'Business website'],
  ['api', 'API'],
  ['fullstack', 'Full-stack app'],
  ['custom', 'Other'],
];
const STARTERS = [
  ['uptime', 'Website uptime'],
  ['ssl', 'SSL certificates'],
  ['security', 'Security headers'],
  ['performance', 'Performance'],
];

export function ProjectSetup({ onClose, onCreated }) {
  const [tab, setTab] = useState('deployer');
  const [deployable, setDeployable] = useState(null);
  const [err, setErr] = useState(null);
  const [form, setForm] = useState({ name: '', url: '', environment: 'production', project_type: 'business', description: '', components: ['uptime', 'ssl', 'performance'] });

  useEffect(() => {
    let off = false;
    mio
      .deployable()
      .then((r) => !off && setDeployable(r.projects))
      .catch((e) => !off && setErr(e));
    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => {
      off = true;
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const create = async () => {
    setErr(null);
    try {
      const comps = form.url.startsWith('https://') ? form.components : form.components.filter((c) => c !== 'ssl');
      const p = await mio.createProject({ ...form, components: comps });
      onCreated(p);
    } catch (e) {
      setErr(e);
    }
  };

  return (
    <div className={s.backdrop} role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={s.dialog} role="dialog" aria-modal="true" aria-labelledby="setup-title">
        <header className={s.dialogHead}>
          <h2 id="setup-title">Add a project to monitor</h2>
          <button type="button" className={s.iconBtn} onClick={onClose} aria-label="Close">
            <X size={15} />
          </button>
        </header>
        <div className={s.segmented} role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'deployer'} onClick={() => setTab('deployer')}>
            <Rocket size={14} /> Deployed with Deployer.io
          </button>
          <button type="button" role="tab" aria-selected={tab === 'external'} onClick={() => setTab('external')}>
            <Globe size={14} /> Existing website
          </button>
        </div>
        <ErrorBox error={err} />
        {tab === 'deployer' ? (
          !deployable ? (
            <Skeleton lines={3} />
          ) : !deployable.length ? (
            <p className={s.hint}>
              You haven’t deployed anything yet. <Link href="/deployer">Deploy with Deployer.io</Link> — production releases are added here automatically.
            </p>
          ) : (
            <ul className={s.pickList}>
              {deployable.map((d) => (
                <li key={d.project_id}>
                  <div>
                    <b>{d.name}</b>
                    <small>{d.production_url ? d.production_url.replace(/^https?:\/\//, '') : 'not live in production yet'}</small>
                    {d.latest && <small className={s.dim}>last release {timeAgo(d.latest.created_at)} · {d.latest.status.toLowerCase()}</small>}
                  </div>
                  {d.connected ? (
                    <span className={s.okText}>
                      <CheckCircle2 size={13} /> Monitored
                    </span>
                  ) : (
                    <ActionButton className={s.btnPrimary} disabled={!d.production_url} onError={setErr} onClick={async () => onCreated(await mio.connectDeployed(d.project_id))}>
                      Connect
                    </ActionButton>
                  )}
                </li>
              ))}
            </ul>
          )
        ) : (
          <form
            className={s.formGrid}
            onSubmit={(e) => {
              e.preventDefault();
              create();
            }}
          >
            <label className={s.field}>
              <span>Name</span>
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required maxLength={80} placeholder="My store" />
            </label>
            <label className={s.field}>
              <span>Website address</span>
              <input value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="https://www.example.com" type="url" />
            </label>
            <label className={s.field}>
              <span>Type</span>
              <select value={form.project_type} onChange={(e) => setForm({ ...form, project_type: e.target.value })}>
                {TYPES.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <label className={s.field}>
              <span>Environment</span>
              <select value={form.environment} onChange={(e) => setForm({ ...form, environment: e.target.value })}>
                {['production', 'staging', 'preview', 'development'].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
            <fieldset className={s.checks}>
              <legend>Start monitoring</legend>
              {STARTERS.map(([k, l]) => (
                <label key={k}>
                  <input type="checkbox" checked={form.components.includes(k)} onChange={(e) => setForm({ ...form, components: e.target.checked ? [...form.components, k] : form.components.filter((x) => x !== k) })} /> {l}
                </label>
              ))}
            </fieldset>
            <p className={s.hint}>Public checks start right away. To store credentials (API keys, store tokens) you’ll verify that you own the site — the setup shows how.</p>
            <div className={s.dialogActions}>
              <button type="button" className={s.btnGhost} onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className={s.btnPrimary} disabled={!form.name.trim()}>
                Create project
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

export function Inbox({ onOpen }) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState(null);
  useEffect(() => {
    let off = false;
    const load = () =>
      mio
        .inbox()
        .then((r) => !off && setData(r))
        .catch(() => {});
    const first = setTimeout(load, 0);
    const t = setInterval(load, 30000);
    return () => {
      off = true;
      clearTimeout(first);
      clearInterval(t);
    };
  }, []);
  const unread = data?.unread || 0;
  return (
    <div className={s.inboxWrap}>
      <button type="button" className={s.iconBtn} onClick={() => setOpen((v) => !v)} aria-label={`Notifications${unread ? ` (${unread} unread)` : ''}`} aria-expanded={open}>
        <Bell size={15} />
        {unread > 0 && <span className={s.badgeDot}>{unread > 9 ? '9+' : unread}</span>}
      </button>
      {open && (
        <div className={s.inbox} role="dialog" aria-label="Notifications">
          <header>
            <b>Notifications</b>
            {unread > 0 && (
              <button
                type="button"
                className={s.linkBtn}
                onClick={async () => {
                  await mio.markRead();
                  setData((d) => ({ ...d, unread: 0, items: d.items.map((i) => ({ ...i, read: true })) }));
                }}
              >
                Mark all read
              </button>
            )}
          </header>
          {!data?.items?.length ? (
            <p className={s.hint}>Nothing yet. Incidents, approvals and recoveries show up here.</p>
          ) : (
            <ul>
              {data.items.map((n) => (
                <li key={n.id} data-read={n.read ? 'true' : undefined} data-sev={n.severity}>
                  <button
                    type="button"
                    onClick={() => {
                      mio.markRead([n.id]).catch(() => {});
                      setOpen(false);
                      onOpen(n);
                    }}
                  >
                    <b>{n.title}</b>
                    <small>
                      {n.project} · {timeAgo(n.at)}
                    </small>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
