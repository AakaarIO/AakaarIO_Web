'use client';

// ActivityTimeline · MaintenanceProjectSettings (details, ownership
// verification, team & roles, automation policy, maintenance window, delete).

import { useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Copy, ExternalLink, ShieldCheck, Trash2, UserPlus } from 'lucide-react';
import { can, mio } from '@/lib/maintenance';
import { timeAgo } from '@/lib/sitehost';
import s from '../maintenance.module.css';
import { ActionButton, Empty, ErrorBox, Section, Skeleton, useLoad } from './ui';

const KIND_ICON = { incident: '⚠', repair: '🔧', verification: '✓', notified: '✉', component: '⚙', deployment: '🚀', member: '👤', policy: '⚡', settings: '⚙', check: '↻', verified: '✓', project: '★', channel: '✉', diagnosis: '✦' };

export function ActivityTimeline({ projectId }) {
  const { data, error, loading, reload } = useLoad(() => mio.activity(projectId, 200), [projectId], { poll: 20000 });
  const [kind, setKind] = useState('');
  if (loading && !data) return <Skeleton lines={6} />;
  const rows = (data?.activity || []).filter((a) => !kind || a.kind === kind);
  const kinds = [...new Set((data?.activity || []).map((a) => a.kind))];
  return (
    <div className={s.stack}>
      <ErrorBox error={error} onRetry={reload} />
      <div className={s.filters}>
        <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Filter by type">
          <option value="">Everything</option>
          {kinds.map((k) => <option key={k}>{k}</option>)}
        </select>
        <small className={s.dim}>Append-only. Approvals, executions and member changes are also in the platform’s immutable audit trail.</small>
      </div>
      {!rows.length ? <Empty title="No activity yet" /> : (
        <ol className={s.timeline}>
          {rows.map((a, i) => (
            <li key={i} data-kind={a.kind}>
              <span className={s.tlIcon} aria-hidden="true">{KIND_ICON[a.kind] || '•'}</span>
              <div><span>{a.text}</span><small className={s.dim}>{a.actor} · {new Date(a.at).toLocaleString()} ({timeAgo(a.at)})</small></div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function Verification({ projectId, overview, onVerified, role }) {
  const [err, setErr] = useState(null);
  const v = overview?.verification;
  if (!v) return <p className={s.okText}><ShieldCheck size={14} /> Deployed by you with Deployer.io — ownership is known.</p>;
  if (v.verified) return <p className={s.okText}><CheckCircle2 size={14} /> Ownership verified.</p>;
  return (
    <div className={s.stack}>
      <p className={s.hint}>Prove you control this site before storing credentials for it (store tokens, API keys). Use any one method:</p>
      <ul className={s.verifyList}>
        {v.methods.map((m) => (
          <li key={m.type}>
            <b>{m.type === 'file' ? 'File' : m.type === 'meta' ? 'Meta tag' : 'DNS TXT record'}</b>
            <small>{m.where}</small>
            <div className={s.codeRow}><code>{m.value}</code><button type="button" className={s.iconBtn} aria-label="Copy" onClick={() => navigator.clipboard?.writeText(m.value)}><Copy size={13} /></button></div>
          </li>
        ))}
      </ul>
      <ErrorBox error={err} />
      <ActionButton className={s.btnPrimary} disabled={!can(role, 'connect_integrations')} onError={setErr} onClick={async () => { await mio.verify(projectId); onVerified(); }}>Verify now</ActionButton>
    </div>
  );
}

export default function MaintenanceProjectSettings({ project, role, onChange, onDeleted }) {
  const pid = project.id;
  const ov = useLoad(() => mio.overview(pid, '24h'), [pid]);
  const mem = useLoad(() => mio.members(pid), [pid]);
  const [form, setForm] = useState({ name: project.name, url: project.url, description: project.description, environment: project.environment, project_type: project.project_type });
  const [invite, setInvite] = useState({ email: '', role: 'developer' });
  const [err, setErr] = useState(null);
  const [saved, setSaved] = useState(false);
  const pol = project.policy || {};
  return (
    <div className={s.stack}>
      <ErrorBox error={err} />
      <Section title="Project">
        <form className={s.formGrid} onSubmit={async (e) => { e.preventDefault(); setErr(null); try { onChange(await mio.updateProject(pid, form)); setSaved(true); setTimeout(() => setSaved(false), 2000); } catch (x) { setErr(x); } }}>
          <label className={s.field}><span>Name</span><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} disabled={!can(role, 'manage_components')} /></label>
          <label className={s.field}><span>Website address</span><input value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} disabled={!can(role, 'manage_components') || project.source === 'deployer'} /><small>{project.source === 'deployer' ? 'Comes from Deployer.io.' : 'Changing it requires verifying ownership again.'}</small></label>
          <label className={s.field}><span>Type</span><select value={form.project_type} onChange={(e) => setForm({ ...form, project_type: e.target.value })} disabled={!can(role, 'manage_components')}>{['ecommerce', 'saas', 'business', 'api', 'fullstack', 'custom'].map((v) => <option key={v}>{v}</option>)}</select></label>
          <label className={s.field}><span>Environment</span><select value={form.environment} onChange={(e) => setForm({ ...form, environment: e.target.value })} disabled={!can(role, 'manage_components')}>{['production', 'staging', 'preview', 'development'].map((v) => <option key={v}>{v}</option>)}</select></label>
          <label className={`${s.field} ${s.wide}`}><span>Description</span><input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} disabled={!can(role, 'manage_components')} /></label>
          {can(role, 'manage_components') && <div className={s.dialogActions}>{saved && <span className={s.okText}>Saved</span>}<button type="submit" className={s.btnPrimary}>Save</button></div>}
        </form>
        {project.source === 'deployer' && <p className={s.hint}>Deployments, domains and rollbacks live in <Link href="/deployer">Deployer.io <ExternalLink size={11} /></Link>.</p>}
      </Section>

      <Section title="Ownership">
        {ov.data ? <Verification projectId={pid} overview={ov.data} role={role} onVerified={() => { ov.reload(); onChange({ ...project, verified: true }); }} /> : <Skeleton lines={2} />}
      </Section>

      <Section title="Team & permissions" sub="Viewer: see everything · Developer: configure monitoring, propose & verify fixes · Admin: approve repairs, integrations, alerting, members · Owner: delete">
        <ul className={s.memberList}>
          {(mem.data?.members || []).map((m) => (
            <li key={m.id}>
              <span>{m.email}{!m.joined && <small className={s.dim}> · invited, hasn’t signed in yet</small>}</span>
              {m.role === 'owner' || !can(role, 'manage_members') ? <span className={s.rolePill}>{m.role}</span> : (
                <select value={m.role} onChange={async (e) => { try { await mio.setMember(pid, m.email, e.target.value); mem.reload(); } catch (x) { setErr(x); } }} aria-label={`Role of ${m.email}`}>
                  {['viewer', 'developer', 'admin'].map((r) => <option key={r}>{r}</option>)}
                </select>
              )}
              {m.role !== 'owner' && can(role, 'manage_members') && <ActionButton className={s.iconDanger} aria-label={`Remove ${m.email}`} onError={setErr} onClick={async () => { await mio.removeMember(pid, m.id); mem.reload(); }}><Trash2 size={13} /></ActionButton>}
            </li>
          ))}
        </ul>
        {can(role, 'manage_members') && (
          <form className={s.inviteRow} onSubmit={async (e) => { e.preventDefault(); setErr(null); try { await mio.setMember(pid, invite.email, invite.role); setInvite({ ...invite, email: '' }); mem.reload(); } catch (x) { setErr(x); } }}>
            <input type="email" value={invite.email} onChange={(e) => setInvite({ ...invite, email: e.target.value })} placeholder="teammate@company.com" required aria-label="Email" />
            <select value={invite.role} onChange={(e) => setInvite({ ...invite, role: e.target.value })} aria-label="Role">{['viewer', 'developer', 'admin'].map((r) => <option key={r}>{r}</option>)}</select>
            <button type="submit" className={s.btnPrimary}><UserPlus size={13} /> Add</button>
          </form>
        )}
        <p className={s.hint}>They get access when they sign in with that email.</p>
      </Section>

      <Section title="Automation policy" sub="Only low-risk actions can run without a person. Rollbacks, code, DNS and data changes always need approval.">
        <ul className={s.policyList}>
          <li>
            <label><input type="checkbox" checked={!!pol.auto_recheck} disabled={!can(role, 'change_policies')} onChange={async (e) => { try { onChange(await mio.updateProject(pid, { policy: { ...pol, auto_recheck: e.target.checked } })); } catch (x) { setErr(x); } }} /> Re-check automatically when an incident opens</label>
            <small>Runs a confirmation check 2 minutes later instead of waiting for the next interval. Read-only.</small>
          </li>
        </ul>
      </Section>

      <Section title="Maintenance window" sub="Pause all checks while you work on the site — no incidents or alerts in the meantime.">
        {project.paused_until ? (
          <div className={s.rowActions}><span>Paused until {new Date(project.paused_until).toLocaleString()}</span>{can(role, 'change_policies') && <ActionButton className={s.btnGhost} onError={setErr} onClick={async () => onChange(await mio.updateProject(pid, { paused_until: 0 }))}>End now</ActionButton>}</div>
        ) : can(role, 'change_policies') ? (
          <div className={s.rowActions}>{[30, 60, 240, 1440].map((m) => <ActionButton key={m} className={s.btnGhost} onError={setErr} onClick={async () => onChange(await mio.updateProject(pid, { paused_until: m }))}>{m < 60 ? `${m} min` : `${m / 60} h`}</ActionButton>)}</div>
        ) : <p className={s.hint}>Admins can start a maintenance window.</p>}
      </Section>

      {can(role, 'delete_project') && (
        <Section title="Delete project">
          <p className={s.hint}>Removes the project, its components, check history, incidents and stored credentials from Maintenance IO. Your site isn’t touched.</p>
          <ActionButton className={s.btnDanger} onError={setErr} onClick={async () => { if (window.prompt(`Type the project name (${project.name}) to delete it`) === project.name) { await mio.deleteProject(pid); onDeleted(); } }}>
            <Trash2 size={13} /> Delete project
          </ActionButton>
        </Section>
      )}
    </div>
  );
}
