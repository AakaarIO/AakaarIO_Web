'use client';

/**
 * SidePanels
 * ----------------------------------------
 * The left panel of the Code section, one view per activity-bar item:
 * Agents, Source control, Database, API, Environment, Services. (The
 * Explorer and Search panels have their own components: FileTree.jsx and
 * SearchPanel.jsx.)
 * All state lives in ../page.js; these only render and report actions.
 */

import { useState } from 'react';
import {
  Check,
  Eye,
  EyeOff,
  GitCommitHorizontal,
  Play,
  Plus,
  RotateCw,
  Send,
  Square,
  Table2,
  Trash2,
} from 'lucide-react';
import { ExternalLink, FileText, Rocket, Undo2 } from 'lucide-react';
import { DEPLOY_ENVS, PIPELINE } from './Views';
import styles from '../code.module.css';
import ide from '../ide.module.css';

export const StatusDot = ({ done, busy }) => (
  <span className={`${styles.status} ${done ? styles.statusDone : ''} ${busy ? styles.statusBusy : ''}`} aria-hidden="true">
    {done && <Check size={12} strokeWidth={3.5} />}
  </span>
);

function Head({ title, children }) {
  return (
    <div className={styles.sideHead}>
      <h2>{title}</h2>
      {children}
    </div>
  );
}

// ─── Agents ─────────────────────────────────────────────────────────
export function AgentsPanel({ ws, agentState, phase, deploy }) {
  const plan = ws.plan;
  return (
    <>
      <Head title={<>Builder <span className={styles.accent}>Agents</span></>} />
      <p className={styles.sideSub}>
        {plan.name} · {ws.mode === 'fullstack' ? 'Complete app' : ws.mode === 'backend' ? 'App backend' : 'Website'}
      </p>
      <ol className={styles.agentList}>
        {[
          ['Requirements understood', `Prompt + ${plan.answers.length} answers → ${plan.requirements.coreFeatures.length} features`],
          ['Architecture created', plan.system.services.map((s) => s.name).join(' · ')],
          ['Database schema planned', plan.dev.entities.map((e) => e.name).slice(0, 3).join(' · ')],
          ['Canvas design received', ws.canvas?.screens?.length ? `${ws.canvas.screens.length} screens from Canvas.io` : 'Screens from the plan'],
        ].map(([t, s]) => (
          <li key={t} className={styles.agent}>
            <StatusDot done />
            <div>
              <p className={styles.agentName}>{t}</p>
              <p className={styles.agentSub}>{s}</p>
            </div>
          </li>
        ))}
      </ol>
      <hr className={styles.rule} />
      <ol className={styles.agentList}>
        {ws.agents.map((a) => {
          const st = agentState[a.id] || 'waiting';
          return (
            <li key={a.id} className={`${styles.agent} ${st === 'waiting' ? styles.agentPending : ''}`}>
              <StatusDot done={st === 'done'} busy={st === 'working'} />
              <div>
                <p className={styles.agentName}>{a.title}</p>
                <p className={styles.agentSub}>{st === 'done' ? a.done : st === 'working' ? a.sub : 'Waiting…'}</p>
              </div>
            </li>
          );
        })}
        <li className={`${styles.agent} ${deploy.status === 'live' ? '' : styles.agentPending}`}>
          <StatusDot done={deploy.status === 'live'} busy={deploy.status === 'running'} />
          <div>
            <p className={styles.agentName}>Deployment</p>
            <p className={styles.agentSub}>
              {deploy.status === 'live' ? `Live on ${deploy.env}` : deploy.status === 'running' ? 'Deploying…' : phase === 'ready' ? 'Ready — open Deploy' : 'Waiting for build'}
            </p>
          </div>
        </li>
      </ol>
    </>
  );
}

// ─── Source control ─────────────────────────────────────────────────
export function GitPanel({ changes, commits, onCommit, onOpen, onDiff, onRevert, branch }) {
  const [msg, setMsg] = useState('');
  return (
    <>
      <Head title="Source control">
        <span className={styles.branch}>
          <GitCommitHorizontal size={12} /> {branch}
        </span>
      </Head>
      <form
        className={styles.commitForm}
        onSubmit={(e) => {
          e.preventDefault();
          if (!changes.length) return;
          onCommit(msg.trim() || `Update ${changes.length} file${changes.length === 1 ? '' : 's'}`);
          setMsg('');
        }}
      >
        <label htmlFor="commit-msg" className={styles.srOnly}>
          Commit message
        </label>
        <input id="commit-msg" value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="Commit message" />
        <button type="submit" className={styles.smallBtnAccent} disabled={!changes.length}>
          <Check size={13} /> Commit {changes.length ? `(${changes.length})` : ''}
        </button>
      </form>
      <p className={styles.sideLabel}>Changes</p>
      {changes.length ? (
        <ul className={styles.changes}>
          {changes.map((c) => (
            <li key={c.path} className={ide.changeRow}>
              <button type="button" onClick={() => onDiff(c.path)} title={`Compare ${c.path} with the last commit`}>
                <span>{c.path.split('/').pop()}</span>
                <small>{c.path.split('/').slice(0, -1).join('/')}</small>
                <b data-kind={c.kind}>{c.kind}</b>
              </button>
              <span className={ide.rowActions}>
                {c.kind !== 'D' && (
                  <button type="button" className={ide.rowAction} onClick={() => onOpen(c.path)} aria-label={`Open ${c.path}`} title="Open file">
                    <FileText size={13} />
                  </button>
                )}
                <button type="button" className={ide.rowAction} onClick={() => onRevert(c.path)} aria-label={`Revert ${c.path}`} title={c.kind === 'A' ? 'Delete this new file' : 'Discard changes'}>
                  <Undo2 size={13} />
                </button>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className={styles.sideEmpty}>No changes since the last commit.</p>
      )}
      <p className={styles.sideLabel}>History</p>
      <ul className={styles.commits}>
        {commits.map((c) => (
          <li key={c.id}>
            <code>{c.id}</code>
            <span>{c.message}</span>
            <small>
              {c.files} files · {c.when}
            </small>
          </li>
        ))}
      </ul>
    </>
  );
}

// ─── Database (list; the tables open in the centre) ─────────────────
export function DatabasePanel({ plan, selected, onSelect, migrated }) {
  return (
    <>
      <Head title="Database">
        <span className={styles.count}>PostgreSQL</span>
      </Head>
      <p className={styles.sideSub}>{migrated ? 'Schema migrated' : 'Migration pending'}</p>
      <ul className={styles.dbList}>
        {plan.dev.entities.map((e) => (
          <li key={e.name}>
            <button type="button" data-active={selected === e.name ? 'true' : 'false'} onClick={() => onSelect(e.name)}>
              <Table2 size={13} />
              <span>{e.name}</span>
              <small>{e.fields.length} cols</small>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

// ─── Deploy ─────────────────────────────────────────────────────────
// The Deploy page's sidebar: where each environment stands, how the run in
// progress is going, and what was deployed recently.
export function DeployPanel({ plan, deploy, ready, onDeploy }) {
  const host = plan.system.infrastructure[0]?.replace(/ \(recommended\)/, '') || 'Aakaar Cloud';
  const running = ['queued', 'validating', 'building', 'deploying', 'verifying', 'activating'].includes(deploy.status);
  const pct = running ? Math.round(((deploy.step + 0.5) / PIPELINE.length) * 100) : deploy.status === 'live' ? 100 : 0;
  return (
    <>
      <Head title="Deploy">
        <span className={styles.count}>{host}</span>
      </Head>
      <p className={styles.sideSub}>
        {!ready ? 'Waiting for the build to finish' : running ? `Deploying to ${deploy.env}…` : deploy.status === 'live' ? `Live on ${deploy.env}` : 'Ready to deploy'}
      </p>
      {(running || deploy.status === 'live') && (
        <div className={ide.deployRun} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Deploy progress">
          <div className={ide.deployBar}>
            <i style={{ width: `${pct}%` }} data-done={deploy.status === 'live' ? 'true' : undefined} />
          </div>
          <small>{running ? `Step ${deploy.step + 1} of ${PIPELINE.length} · ${PIPELINE[deploy.step]}` : `Release verified`}</small>
        </div>
      )}

      <p className={styles.sideLabel}>Environments</p>
      <ul className={ide.envRows}>
        {DEPLOY_ENVS.map((e) => {
          const live = deploy.history.find((h) => h.env === e.id);
          return (
            <li key={e.id} data-live={live ? 'true' : 'false'}>
              <span className={styles.svcDot} data-on={live ? 'true' : 'false'} />
              <div>
                <b>{e.name}</b>
                {live ? (
                  <a href={live.url} target="_blank" rel="noopener noreferrer">
                    {live.url?.replace("https://", "")} <ExternalLink size={10} />
                  </a>
                ) : (
                  <small>Not deployed</small>
                )}
              </div>
              <button type="button" onClick={() => onDeploy(e.id)} disabled={!ready || running} title={`Deploy to ${e.name.toLowerCase()}`} aria-label={`Deploy to ${e.name.toLowerCase()}`}>
                <Rocket size={13} />
              </button>
            </li>
          );
        })}
      </ul>

      <p className={styles.sideLabel}>Recent deploys</p>
      {deploy.history.length ? (
        <ul className={styles.deployHistory}>
          {deploy.history.map((h) => (
            <li key={h.id}>
              <span className={styles.svcDot} data-on="true" />
              <b>{h.env}</b>
              <code>{h.commit}</code>
              <small>{h.when}</small>
            </li>
          ))}
        </ul>
      ) : (
        <p className={styles.sideEmpty}>Nothing deployed yet.</p>
      )}
    </>
  );
}

// ─── API ────────────────────────────────────────────────────────────
function mockResponse(ep, plan) {
  if (ep.method === 'DELETE') return { ok: true };
  if (/auth\/login|auth\/register/.test(ep.path)) return { token: 'eyJhbGciOiJIUzI1NiJ9…', user: { id: 'u_1', email: 'ava@northwind.com', role: 'admin' } };
  if (/auth\/me/.test(ep.path)) return { id: 'u_1', email: 'ava@northwind.com', role: 'admin' };
  if (/analytics/.test(ep.path)) return { kpis: { revenue: 84210, customers: 2318, openDeals: 146, churn: 0.018 }, series: [18, 22, 20, 28, 26, 34] };
  const seg = ep.path.split('/')[2];
  const entity = plan.dev.entities.find((e) => e.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') === seg);
  const row = Object.fromEntries((entity?.fields || ['id', 'name']).slice(0, 5).map((f, i) => [f, f === 'id' ? 'c_1024' : i === 1 ? 'Northwind Labs' : f === 'status' ? 'active' : '…']));
  return ep.method === 'GET' && !ep.path.includes(':id') ? { data: [row], page: 1, total: 128 } : row;
}

export function ApiPanel({ plan, running, onLog }) {
  const [sel, setSel] = useState(null);
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false);
  const send = async (ep) => {
    setBusy(true);
    setRes(null);
    await new Promise((r) => setTimeout(r, 420));
    const out = running ? { status: ep.method === 'POST' ? 201 : 200, ms: 18 + ((ep.path.length * 7) % 40), body: mockResponse(ep, plan) } : { status: 0, ms: 0, body: { error: 'Backend service is stopped' } };
    setRes(out);
    setBusy(false);
    onLog(`${ep.method} ${ep.path} → ${out.status || 'refused'}${out.ms ? ` · ${out.ms}ms` : ''}`);
  };
  return (
    <>
      <Head title="API">
        <span className={styles.count}>{plan.dev.endpoints.length} routes</span>
      </Head>
      <ul className={styles.apiList}>
        {plan.dev.endpoints.map((ep) => {
          const key = `${ep.method} ${ep.path}`;
          return (
            <li key={key}>
              <button type="button" data-active={sel === key ? 'true' : 'false'} onClick={() => (setSel(key), setRes(null))} title={ep.description}>
                <span className={styles.method} data-method={ep.method}>
                  {ep.method}
                </span>
                <code>{ep.path}</code>
              </button>
              {sel === key && (
                <div className={styles.apiTry}>
                  <p>{ep.description}</p>
                  <button type="button" className={styles.smallBtnAccent} onClick={() => send(ep)} disabled={busy}>
                    <Send size={12} /> {busy ? 'Sending…' : 'Send request'}
                  </button>
                  {res && (
                    <pre className={styles.apiRes}>
                      <span data-ok={res.status >= 200 && res.status < 300 ? 'true' : 'false'}>{res.status ? `${res.status} · ${res.ms}ms` : 'Connection refused'}</span>
                      {'\n'}
                      {JSON.stringify(res.body, null, 2)}
                    </pre>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}

// ─── Environment ────────────────────────────────────────────────────
export function EnvPanel({ env, onChange }) {
  const [shown, setShown] = useState(() => new Set());
  const [key, setKey] = useState('');
  const toggle = (k) =>
    setShown((s) => {
      const n = new Set(s);
      n.has(k) ? n.delete(k) : n.add(k);
      return n;
    });
  return (
    <>
      <Head title="Environment">
        <span className={styles.count}>.env</span>
      </Head>
      <p className={styles.sideSub}>Used by every service. Secrets stay hidden.</p>
      <ul className={styles.envList}>
        {env.map((v, i) => (
          <li key={v.key}>
            <code>{v.key}</code>
            <div className={styles.envRow}>
              <input
                type={v.secret && !shown.has(v.key) ? 'password' : 'text'}
                value={v.value}
                onChange={(e) => onChange(env.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))}
                aria-label={`Value of ${v.key}`}
                spellCheck={false}
              />
              {v.secret && (
                <button type="button" onClick={() => toggle(v.key)} aria-label={shown.has(v.key) ? 'Hide value' : 'Show value'}>
                  {shown.has(v.key) ? <EyeOff size={13} /> : <Eye size={13} />}
                </button>
              )}
              <button type="button" onClick={() => onChange(env.filter((_, j) => j !== i))} aria-label={`Remove ${v.key}`}>
                <Trash2 size={13} />
              </button>
            </div>
          </li>
        ))}
      </ul>
      <form
        className={styles.commitForm}
        onSubmit={(e) => {
          e.preventDefault();
          const k = key.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
          if (!k || env.some((v) => v.key === k)) return;
          onChange([...env, { key: k, value: '', secret: /KEY|SECRET|TOKEN|PASSWORD/.test(k) }]);
          setKey('');
        }}
      >
        <label htmlFor="env-key" className={styles.srOnly}>
          New variable name
        </label>
        <input id="env-key" value={key} onChange={(e) => setKey(e.target.value)} placeholder="NEW_VARIABLE" />
        <button type="submit" className={styles.smallBtn}>
          <Plus size={13} /> Add
        </button>
      </form>
    </>
  );
}

// ─── Services (frontend / backend controls) ─────────────────────────
export function ServicesPanel({ services, onToggle, onRestart }) {
  return (
    <>
      <Head title="Services">
        <span className={styles.count}>{services.filter((s) => s.running).length} running</span>
      </Head>
      <ul className={styles.services}>
        {services.map((s) => (
          <li key={s.id}>
            <span className={styles.svcDot} data-on={s.running ? 'true' : 'false'} />
            <div>
              <b>{s.name}</b>
              <small>
                {s.detail}
                {s.port ? ` · :${s.port}` : ''}
              </small>
            </div>
            <button type="button" onClick={() => onRestart(s.id)} aria-label={`Restart ${s.name}`} disabled={!s.running}>
              <RotateCw size={13} />
            </button>
            <button type="button" onClick={() => onToggle(s.id)} aria-label={s.running ? `Stop ${s.name}` : `Start ${s.name}`}>
              {s.running ? <Square size={12} /> : <Play size={12} />}
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
