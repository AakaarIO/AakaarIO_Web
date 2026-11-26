'use client';

// The selected project's workspace on DeployerIO — everything beyond "deploy
// these files", each tab backed by the Site Host engine's API:
//
//   Domains      custom domains, DNS records, Cloudflare automation, domain search
//   Git          connect a GitHub repo: deploy a branch or commit, push-to-deploy
//                webhook (production branch → production, others → preview)
//   Environment  variables & encrypted secrets per environment (build-time)
//   Build        root directory, install / build command, output directory
//   Monitoring   uptime + response time per environment, account usage & limits
//   Activity     the project's audit trail (deploys, rollbacks, outages)

import { useCallback, useEffect, useState } from 'react';
import {
  Activity, AlertTriangle, Check, Copy, Eye, EyeOff, GitBranch, Github, Globe, HardDrive, KeyRound, Loader2, Lock, Plus, RefreshCw, Rocket, Save, Settings2, Trash2, Unlink, Zap,
} from 'lucide-react';
import { api, apiUrl, formatBytes, timeAgo } from '@/lib/sitehost';
import { ConnectAccount, useAccounts } from './Accounts';
import DomainsPanel from './Domains';
import d from './domains.module.css';
import { DotGridLines } from '@/components/common/DotGridSkeleton';
import w from './workspace.module.css';
import { confirmAction } from '@/components/kit/store';
import { friendlyError } from '@/lib/friendlyError';

const TABS = [
  { id: 'domains', label: 'Domains', Icon: Globe },
  { id: 'git', label: 'Git', Icon: GitBranch },
  { id: 'env', label: 'Environment', Icon: KeyRound },
  { id: 'build', label: 'Build', Icon: Settings2 },
  { id: 'monitor', label: 'Monitoring', Icon: Activity },
  { id: 'activity', label: 'Activity', Icon: Zap },
];
const SCOPES = [
  { id: 'all', label: 'All environments' },
  { id: 'production', label: 'Production' },
  { id: 'staging', label: 'Staging' },
  { id: 'preview', label: 'Preview' },
];
const PUBLIC_PREFIXES = ['VITE_', 'NEXT_PUBLIC_', 'REACT_APP_', 'PUBLIC_', 'NUXT_PUBLIC_', 'GATSBY_'];

function Err({ text }) {
  if (!text) return null;
  return (
    <p className={d.lastError} role="alert">
      <AlertTriangle size={12} aria-hidden="true" /> {text}
    </p>
  );
}

function CopyText({ text, label }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className={d.copy}
      aria-label={`Copy ${label || text}`}
      title="Copy"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1400);
        } catch {
          /* clipboard blocked */
        }
      }}
    >
      {done ? <Check size={12} /> : <Copy size={12} />}
    </button>
  );
}

// ── Git ──────────────────────────────────────────────────────────────────────
function GitTab({ projectId, projectName, onDeployed }) {
  const { accounts, reload } = useAccounts();
  const gh = accounts.filter((a) => a.provider === 'github');
  const [link, setLink] = useState(null);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState({ repo: '', production_branch: 'main', preview_branches: true, subdir: '', account_id: '' });
  const [branches, setBranches] = useState([]);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [secret, setSecret] = useState('');
  const [ref, setRef] = useState('');

  useEffect(() => {
    let off = false;
    const t = setTimeout(async () => {
      try {
        const res = await api.gitLink(projectId);
        if (off) return;
        setLink(res.link);
        if (res.link) setForm({ repo: res.link.repo, production_branch: res.link.production_branch, preview_branches: res.link.preview_branches, subdir: res.link.subdir, account_id: res.link.account_id || '' });
      } catch (error) {
        if (!off) setErr(friendlyError(error));
      } finally {
        if (!off) setLoading(false);
      }
    }, 0);
    return () => {
      off = true;
      clearTimeout(t);
    };
  }, [projectId]);

  const loadBranches = async (repo = form.repo) => {
    if (!repo.trim()) return;
    setBusy('branches');
    setErr('');
    try {
      const res = await api.gitBranches(repo.trim(), form.account_id || undefined);
      setBranches(res.branches);
      const def = res.branches.find((b) => b.default);
      if (def && !link) setForm((f) => ({ ...f, production_branch: def.name }));
    } catch (error) {
      setErr(friendlyError(error));
    } finally {
      setBusy('');
    }
  };

  const save = async (e) => {
    e.preventDefault();
    setBusy('save');
    setErr('');
    try {
      const res = await api.saveGitLink(projectId, { ...form, account_id: form.account_id || null, project_name: projectName || '' });
      setLink(res);
      if (res.webhook_secret) setSecret(res.webhook_secret);
    } catch (error) {
      setErr(friendlyError(error));
    } finally {
      setBusy('');
    }
  };

  const deployNow = async () => {
    setBusy('deploy');
    setErr('');
    try {
      const dep = await api.gitDeploy(projectId, ref ? { ref } : {});
      onDeployed?.(dep);
    } catch (error) {
      setErr(friendlyError(error));
    } finally {
      setBusy('');
    }
  };

  if (loading) return <DotGridLines lines={3} label="Loading the repository link…" />;
  const hook = link ? apiUrl(link.webhook_path) : '';

  return (
    <div className={w.stack}>
      {link && (
        <div className={w.card}>
          <div className={w.cardHead}>
            <Github size={16} aria-hidden="true" />
            <b>{link.repo}</b>
            {link.subdir && <code>/{link.subdir}</code>}
            {link.last_commit && <span className={w.badge}>last deploy {link.last_commit.slice(0, 7)}</span>}
            <button
              type="button"
              className={w.iconDanger}
              title="Disconnect the repository"
              aria-label="Disconnect the repository"
              onClick={async () => {
                if (!(await confirmAction({ title: `Disconnect ${link.repo}?`, text: 'Pushes to the repository will stop deploying.', confirmLabel: 'Disconnect' }))) return;
                try {
                  await api.removeGitLink(projectId);
                  setLink(null);
                  setSecret('');
                } catch (error) {
                  setErr(friendlyError(error));
                }
              }}
            >
              <Unlink size={13} />
            </button>
          </div>
          <div className={w.row}>
            <select value={ref} onChange={(e) => setRef(e.target.value)} aria-label="Branch to deploy" className={w.select} onFocus={() => !branches.length && loadBranches(link.repo)}>
              <option value="">{link.production_branch} → production</option>
              {branches.filter((b) => b.name !== link.production_branch).map((b) => (
                <option key={b.name} value={b.name}>
                  {b.name} → preview
                </option>
              ))}
            </select>
            <button type="button" className={d.primary} onClick={deployNow} disabled={!!busy}>
              {busy === 'deploy' ? <Loader2 size={14} className={d.spin} /> : <Rocket size={14} />} Deploy now
            </button>
          </div>
          <div className={w.hookBox}>
            <b>Deploy on every push</b>
            <small>
              In GitHub: repository → Settings → Webhooks → Add webhook. Payload URL below, content type <code>application/json</code>, the secret, “Just the push event”.
              {link.preview_branches ? ` Pushes to ${link.production_branch} deploy to production; other branches to preview.` : ` Only pushes to ${link.production_branch} deploy.`}
            </small>
            <div className={w.kv}>
              <span>Payload URL</span>
              <code>{hook}</code>
              <CopyText text={hook} label="webhook URL" />
            </div>
            {secret ? (
              <div className={w.kv}>
                <span>Secret</span>
                <code>{secret}</code>
                <CopyText text={secret} label="webhook secret" />
                <small className={w.warn}>Shown once — copy it now.</small>
              </div>
            ) : (
              <small className={w.dim}>The webhook secret was shown when you connected the repository. Disconnect and reconnect to get a new one.</small>
            )}
            {hook.includes('localhost') && <small className={w.warn}>This API runs on localhost, which GitHub can’t reach — push-to-deploy works once the API has a public address. “Deploy now” works today.</small>}
          </div>
        </div>
      )}

      <form className={w.card} onSubmit={save}>
        <b>{link ? 'Repository settings' : 'Connect a GitHub repository'}</b>
        <label className={w.field}>
          <span>Repository</span>
          <div className={d.searchRow}>
            <Github size={14} aria-hidden="true" />
            <input value={form.repo} onChange={(e) => setForm({ ...form, repo: e.target.value })} onBlur={() => form.repo && !branches.length && loadBranches()} placeholder="owner/name or https://github.com/owner/name" spellCheck={false} />
            <button type="button" className={d.ghost} onClick={() => loadBranches()} disabled={!form.repo || busy === 'branches'}>
              {busy === 'branches' ? <Loader2 size={13} className={d.spin} /> : <RefreshCw size={13} />} Branches
            </button>
          </div>
        </label>
        <div className={w.grid2}>
          <label className={w.field}>
            <span>Production branch</span>
            {branches.length ? (
              <select className={w.select} value={form.production_branch} onChange={(e) => setForm({ ...form, production_branch: e.target.value })}>
                {branches.map((b) => (
                  <option key={b.name} value={b.name}>
                    {b.name}
                    {b.default ? ' (default)' : ''}
                  </option>
                ))}
              </select>
            ) : (
              <input className={w.input} value={form.production_branch} onChange={(e) => setForm({ ...form, production_branch: e.target.value })} spellCheck={false} />
            )}
          </label>
          <label className={w.field}>
            <span>Folder in the repo (optional)</span>
            <input className={w.input} value={form.subdir} onChange={(e) => setForm({ ...form, subdir: e.target.value })} placeholder="e.g. apps/web" spellCheck={false} />
          </label>
        </div>
        <label className={w.check}>
          <input type="checkbox" checked={form.preview_branches} onChange={(e) => setForm({ ...form, preview_branches: e.target.checked })} /> Deploy other branches to preview
        </label>
        <label className={w.field}>
          <span>Access</span>
          <select className={w.select} value={form.account_id} onChange={(e) => setForm({ ...form, account_id: e.target.value })}>
            <option value="">Public repository (no token)</option>
            {gh.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label} {a.token_preview}
              </option>
            ))}
          </select>
        </label>
        <ConnectAccount provider="github" onAdded={(acc) => (reload(), setForm((f) => ({ ...f, account_id: acc.id })))} />
        <div className={w.row}>
          <button type="submit" className={d.primary} disabled={!form.repo.trim() || !!busy}>
            {busy === 'save' ? <Loader2 size={14} className={d.spin} /> : <Save size={14} />} {link ? 'Save' : 'Connect repository'}
          </button>
        </div>
        <Err text={err} />
      </form>
    </div>
  );
}

// ── Environment variables ────────────────────────────────────────────────────
function EnvTab({ projectId }) {
  const [vars, setVars] = useState([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState({ key: '', value: '', env: 'all', secret: true, touched: false });
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    try {
      setVars((await api.envVars(projectId)).variables);
      setErr('');
    } catch (error) {
      setErr(friendlyError(error));
    } finally {
      setLoading(false);
    }
  }, [projectId]);
  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  const isPublic = (k) => PUBLIC_PREFIXES.some((p) => k.toUpperCase().startsWith(p));
  const add = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      await api.setEnvVar(projectId, { key: form.key.trim(), value: form.value, env: form.env, secret: form.secret });
      setForm({ key: '', value: '', env: form.env, secret: true, touched: false });
      await load();
    } catch (error) {
      setErr(friendlyError(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={w.stack}>
      <p className={d.hint}>
        Passed to your build. Browser code can only use values the framework inlines at build time — name those with a public prefix (VITE_, NEXT_PUBLIC_…). Secrets are encrypted, never shown again, hidden in build logs, and a deploy is stopped if a secret ends up in the public files.
      </p>
      <form className={w.card} onSubmit={add}>
        <div className={w.envForm}>
          <input
            className={w.input}
            value={form.key}
            onChange={(e) => {
              const key = e.target.value.replace(/\s/g, '_');
              setForm((f) => ({ ...f, key, secret: f.touched ? f.secret : !isPublic(key) }));
            }}
            placeholder="NAME"
            aria-label="Variable name"
            spellCheck={false}
            maxLength={64}
          />
          <div className={w.valueBox}>
            <input className={w.input} type={show ? 'text' : 'password'} value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} placeholder="value" aria-label="Value" autoComplete="off" spellCheck={false} />
            <button type="button" className={w.eye} onClick={() => setShow((v) => !v)} aria-label={show ? 'Hide value' : 'Show value'}>
              {show ? <EyeOff size={13} /> : <Eye size={13} />}
            </button>
          </div>
          <select className={w.select} value={form.env} onChange={(e) => setForm({ ...form, env: e.target.value })} aria-label="Environment">
            {SCOPES.map((sc) => (
              <option key={sc.id} value={sc.id}>
                {sc.label}
              </option>
            ))}
          </select>
          <label className={w.check} title="Secret values are never shown again and must not appear in the public site">
            <input type="checkbox" checked={form.secret} onChange={(e) => setForm({ ...form, secret: e.target.checked, touched: true })} /> Secret
          </label>
          <button type="submit" className={d.primary} disabled={busy || !form.key.trim()}>
            {busy ? <Loader2 size={14} className={d.spin} /> : <Plus size={14} />} Add
          </button>
        </div>
        {isPublic(form.key) && form.secret && <small className={w.warn}>Names starting with {PUBLIC_PREFIXES.find((p) => form.key.toUpperCase().startsWith(p))} end up in the browser — that’s normally not a secret.</small>}
        <Err text={err} />
      </form>
      {loading ? (
        <DotGridLines lines={3} label="Loading environment variables…" />
      ) : vars.length ? (
        <div className={d.tableWrap}>
          <table className={d.records}>
            <thead>
              <tr>
                <th>Name</th>
                <th>Value</th>
                <th>Environment</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {vars.map((v) => (
                <tr key={v.id}>
                  <td>
                    <code>{v.key}</code>
                  </td>
                  <td>{v.secret ? <span className={w.secret}><Lock size={11} /> {v.preview}</span> : <code>{v.value}</code>}</td>
                  <td className={w.dim}>{SCOPES.find((sc) => sc.id === v.env)?.label}</td>
                  <td>
                    <button
                      type="button"
                      className={w.iconDanger}
                      aria-label={`Delete ${v.key}`}
                      title="Delete"
                      onClick={async () => {
                        if (!(await confirmAction({ title: `Delete ${v.key}?`, text: 'The next deploy runs without it. This can’t be undone.', confirmLabel: 'Delete variable' }))) return;
                        let before = null;
                        setVars((list) => {
                          before = list;
                          return list.filter((x) => x.id !== v.id);
                        });
                        try {
                          await api.deleteEnvVar(projectId, v.id);
                        } catch (error) {
                          if (before) setVars(before);
                          setErr(friendlyError(error));
                        }
                      }}
                    >
                      <Trash2 size={13} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className={d.hint}>No variables yet. Changes apply to the next deployment.</p>
      )}
    </div>
  );
}

// ── Build settings ───────────────────────────────────────────────────────────
function BuildTab({ projectId, caps }) {
  const [form, setForm] = useState({ root_dir: '', install_command: '', build_command: '', output_dir: '' });
  const [saved, setSaved] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    let off = false;
    const t = setTimeout(async () => {
      try {
        const res = await api.settings(projectId);
        if (!off) {
          setForm({ root_dir: res.root_dir, install_command: res.install_command, build_command: res.build_command, output_dir: res.output_dir });
          setSaved(res.updated_at);
        }
      } catch (error) {
        if (!off) setErr(friendlyError(error));
      }
    }, 0);
    return () => {
      off = true;
      clearTimeout(t);
    };
  }, [projectId]);
  const fields = [
    ['root_dir', 'Root directory', 'apps/web', 'The folder your app lives in (monorepos). Empty = detected automatically.'],
    ['install_command', 'Install command', 'npm ci', 'Empty = the right install for your package manager (npm, pnpm, yarn).'],
    ['build_command', 'Build command', 'npm run build', 'Empty = the framework’s build. Must start with npm, pnpm, yarn, npx, node or bun.'],
    ['output_dir', 'Output directory', 'dist', 'Where the build writes the site. Empty = the framework’s default (dist, build, out…).'],
  ];
  return (
    <form
      className={w.stack}
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setErr('');
        try {
          const res = await api.saveSettings(projectId, form);
          setForm({ root_dir: res.root_dir, install_command: res.install_command, build_command: res.build_command, output_dir: res.output_dir });
          setSaved(res.updated_at);
        } catch (error) {
          setErr(friendlyError(error));
        } finally {
          setBusy(false);
        }
      }}
    >
      {caps && !caps.builds_enabled && (
        <p className={w.warnBox}>
          <AlertTriangle size={14} aria-hidden="true" /> Builds are turned off on this server (no isolated build environment), so only ready-made static sites deploy. Settings are saved and apply once builds are enabled.
        </p>
      )}
      <div className={w.grid2}>
        {fields.map(([key, label, ph, help]) => (
          <label key={key} className={w.field}>
            <span>{label}</span>
            <input className={w.input} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} placeholder={ph} spellCheck={false} />
            <small className={w.dim}>{help}</small>
          </label>
        ))}
      </div>
      <div className={w.row}>
        <button type="submit" className={d.primary} disabled={busy}>
          {busy ? <Loader2 size={14} className={d.spin} /> : <Save size={14} />} Save build settings
        </button>
        {saved && <small className={w.dim}>Saved {timeAgo(saved)} · applies to the next deployment</small>}
      </div>
      <Err text={err} />
    </form>
  );
}

// ── Monitoring & usage ───────────────────────────────────────────────────────
function MonitorTab({ projectId }) {
  const [health, setHealth] = useState(null);
  const [usage, setUsage] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const load = useCallback(async () => {
    try {
      const [h, u] = await Promise.all([api.health(projectId), api.usage()]);
      setHealth(h);
      setUsage(u);
      setErr('');
    } catch (error) {
      setErr(friendlyError(error));
    }
  }, [projectId]);
  useEffect(() => {
    const first = setTimeout(load, 0);
    const timer = setInterval(load, 30000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [load]);
  const envs = Object.entries(health?.environments || {});
  const pct = (a, b) => (b ? Math.min(100, Math.round((100 * a) / b)) : 0);
  return (
    <div className={w.stack}>
      <p className={w.warnBox} style={{ borderColor: 'rgba(var(--accent-rgb), 0.35)', background: 'rgba(var(--accent-rgb), 0.05)' }}>
        <Activity size={14} aria-hidden="true" />
        <span>
          Production releases are monitored in <a href="/maintenance" style={{ color: 'inherit', textDecoration: 'underline' }}>MaintenanceIO</a> — incidents with diagnosis, alerts by email / Slack, and approved rollbacks.
        </span>
      </p>
      <div className={w.row}>
        <b className={w.sectionTitle}>Availability</b>
        <small className={w.dim}>checked every {health ? Math.round(health.interval_s) : 60} s through this server</small>
        <button
          type="button"
          className={d.ghost}
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              setHealth(await api.checkHealth(projectId));
            } catch (error) {
              setErr(friendlyError(error));
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? <Loader2 size={13} className={d.spin} /> : <RefreshCw size={13} />} Check now
        </button>
      </div>
      {envs.length ? (
        <div className={w.healthGrid}>
          {envs.map(([env, h]) => (
            <div key={env} className={w.card} data-state={h.status}>
              <div className={w.cardHead}>
                <span className={w.dot} data-state={h.status} />
                <b>{env}</b>
                <span className={w.badge} data-state={h.status}>{h.status === 'up' ? 'Up' : h.status === 'down' ? 'Down' : h.live ? 'Not checked yet' : 'Not live'}</span>
              </div>
              <div className={w.stats}>
                <span>
                  <b>{h.uptime_24h == null ? '—' : `${h.uptime_24h}%`}</b>
                  <small>uptime 24h</small>
                </span>
                <span>
                  <b>{h.avg_ms_24h == null ? '—' : `${h.avg_ms_24h} ms`}</b>
                  <small>avg response</small>
                </span>
                <span>
                  <b>{h.checks_24h}</b>
                  <small>checks</small>
                </span>
              </div>
              {h.recent.length > 0 && (
                <div className={w.bars} aria-label={`Last ${h.recent.length} checks`}>
                  {h.recent.map((c, i) => (
                    <i key={i} data-ok={c.ok ? 'true' : 'false'} title={`${c.ok ? 'OK' : c.error || 'down'} · ${c.ms} ms · ${timeAgo(c.checked_at)}`} style={{ height: `${Math.max(18, Math.min(100, c.ms / 4))}%` }} />
                  ))}
                </div>
              )}
              {h.last && !h.last.ok && <Err text={h.last.error} />}
            </div>
          ))}
        </div>
      ) : (
        <p className={d.hint}>Nothing live yet — monitoring starts with the first deployment.</p>
      )}

      {usage && (
        <>
          <b className={w.sectionTitle}>Usage — your account</b>
          <div className={w.usageGrid}>
            <div className={w.meter}>
              <span>Deployments (24 h)</span>
              <b>
                {usage.deployments_24h} <small>/ {usage.limits.deployments_per_day}</small>
              </b>
              <i style={{ '--p': `${pct(usage.deployments_24h, usage.limits.deployments_per_day)}%` }} />
            </div>
            <div className={w.meter}>
              <span>
                <HardDrive size={12} /> Stored releases
              </span>
              <b>
                {formatBytes(usage.storage_bytes)} <small>/ {usage.limits.storage_mb} MB</small>
              </b>
              <i style={{ '--p': `${pct(usage.storage_bytes, usage.limits.storage_mb * 1024 * 1024)}%` }} />
            </div>
            <div className={w.meter}>
              <span>Build minutes (30 d)</span>
              <b>{usage.build_minutes_30d}</b>
            </div>
            <div className={w.meter}>
              <span>Traffic (30 d)</span>
              <b>
                {usage.requests_30d.toLocaleString()} <small>requests · {formatBytes(usage.bytes_30d)}</small>
              </b>
            </div>
          </div>
        </>
      )}
      <Err text={err} />
    </div>
  );
}

// ── Activity ─────────────────────────────────────────────────────────────────
function ActivityTab({ projectId }) {
  const [events, setEvents] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let off = false;
    const load = async () => {
      try {
        const res = await api.activity(projectId);
        if (!off) setEvents(res.events);
      } catch (error) {
        if (!off) setErr(friendlyError(error));
      }
    };
    const first = setTimeout(load, 0);
    const timer = setInterval(load, 20000);
    return () => {
      off = true;
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [projectId]);
  if (!events) return err ? <Err text={err} /> : <DotGridLines lines={4} label="Loading activity…" />;
  if (!events.length) return <p className={d.hint}>No activity yet.</p>;
  const tone = (t) => (t.includes('DOWN') || t === 'SITEHOST_STATE' ? 'bad' : t.includes('ACTIVATED') || t.includes('UP') ? 'good' : 'neutral');
  return (
    <ol className={w.timeline}>
      {events.map((e, i) => (
        <li key={`${e.at}-${i}`} data-tone={tone(e.type)}>
          <span className={w.tlDot} />
          <div>
            <b>{e.label}</b>
            {e.env && <span className={w.badge}>{e.env}</span>}
            {e.actor && e.actor !== 'SYSTEM' && <span className={w.dim}>by {e.actor.toLowerCase()}</span>}
            {e.error_code && <code className={w.code}>{e.error_code}</code>}
            {e.detail && <small className={w.dim}>{e.detail}</small>}
          </div>
          <time dateTime={e.at}>{timeAgo(e.at)}</time>
        </li>
      ))}
    </ol>
  );
}

export default function ProjectWorkspace({ projectId, projectName, caps, productionLive, onDeployed }) {
  const [tab, setTab] = useState('domains');
  return (
    <section className={w.workspace} aria-label="Project settings">
      <div className={w.tabs} role="tablist" aria-label="Project">
        {TABS.map(({ id, label, Icon }) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={w.tab} onClick={() => setTab(id)}>
            <Icon size={14} aria-hidden="true" /> {label}
          </button>
        ))}
      </div>
      <div className={w.body}>
        {tab === 'domains' && <DomainsPanel projectId={projectId} caps={caps} productionLive={productionLive} embedded />}
        {tab === 'git' && <GitTab projectId={projectId} projectName={projectName} onDeployed={onDeployed} />}
        {tab === 'env' && <EnvTab projectId={projectId} />}
        {tab === 'build' && <BuildTab projectId={projectId} caps={caps} />}
        {tab === 'monitor' && <MonitorTab projectId={projectId} />}
        {tab === 'activity' && <ActivityTab projectId={projectId} />}
      </div>
    </section>
  );
}
