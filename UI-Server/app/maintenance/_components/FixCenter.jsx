'use client';

// FixCenter · RepairCard · RepairApprovalDialog
//
// Approve / execute / mark done / reject call the API, which enforces roles
// and approval — a visible button is never the permission. The approval
// dialog shows the whole plan before anything runs.

import { useState } from 'react';
import { AlertTriangle, CheckCircle2, ClipboardCheck, Play, ShieldCheck, Wrench, X, XCircle } from 'lucide-react';
import { can, mio } from '@/lib/maintenance';
import { timeAgo } from '@/lib/sitehost';
import s from '../maintenance.module.css';
import { ActionButton, Empty, ErrorBox, Section, Skeleton, useLoad } from './ui';

const STATE = { proposed: 'Proposed', approved: 'Approved', executing: 'Executing', verifying: 'Verifying', succeeded: 'Verified fixed', failed: 'Failed', rejected: 'Rejected', rolled_back: 'Rolled back' };

export function RepairApprovalDialog({ r, onCancel, onConfirm }) {
  const p = r.plan || {};
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  return (
    <div className={s.backdrop} role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div className={s.dialog} role="alertdialog" aria-modal="true" aria-labelledby="approve-title">
        <header className={s.dialogHead}>
          <h2 id="approve-title"><ShieldCheck size={16} /> Approve and execute?</h2>
          <button type="button" className={s.iconBtn} onClick={onCancel} aria-label="Close"><X size={14} /></button>
        </header>
        <p><b>{r.title}</b> — <span className={s.risk} data-risk={r.risk}>{r.risk} risk</span></p>
        <dl className={s.plan}>
          <dt>Problem</dt><dd>{p.problem}</dd>
          <dt>What changes</dt><dd>{p.proposed}</dd>
          {p.steps?.length > 0 && <><dt>Steps</dt><dd><ol>{p.steps.map((x, i) => <li key={i}>{x}</li>)}</ol></dd></>}
          <dt>Side effects</dt><dd>{p.side_effects}</dd>
          <dt>Undo</dt><dd>{p.rollback}</dd>
          <dt>Verification</dt><dd>{p.verification}</dd>
        </dl>
        <p className={s.hint}>You’re recorded as the approver. It runs with Maintenance IO’s orchestrator identity, and it’s only marked fixed when the verification passes.</p>
        <ErrorBox error={err} />
        <div className={s.dialogActions}>
          <button type="button" className={s.btnGhost} onClick={onCancel}>Cancel</button>
          <button type="button" className={s.btnDanger} disabled={busy} onClick={async () => { setBusy(true); try { await onConfirm(); } catch (e) { setErr(e); setBusy(false); } }}>
            {busy ? 'Executing…' : 'Approve and execute'}
          </button>
        </div>
      </div>
    </div>
  );
}

export function RepairCard({ r, projectId, role, onChanged, showIncident, onOpenIncident }) {
  const [confirm, setConfirm] = useState(false);
  const [err, setErr] = useState(null);
  const p = r.plan || {};
  const pending = ['proposed', 'approved'].includes(r.status);
  const roleOk = can(role, r.required_role === 'admin' ? 'approve_repair' : 'propose_repair');
  return (
    <article className={s.repair} data-status={r.status}>
      <header>
        <Wrench size={15} aria-hidden="true" />
        <div>
          <b>{r.title}</b>
          <small className={s.dim}>
            {r.action === 'manual' ? 'Manual fix (you make the change)' : r.requires_approval ? 'Needs approval' : 'Low-risk action'} · proposed by {r.proposed_by} {timeAgo(r.created_at)}
          </small>
        </div>
        <span className={s.risk} data-risk={r.risk}>{r.risk} risk</span>
        <span className={s.repairState} data-status={r.status}>{STATE[r.status] || r.status}</span>
      </header>
      {showIncident && r.incident_id && <button type="button" className={s.linkBtn} onClick={() => onOpenIncident(r.incident_id)}>For: {p.problem}</button>}
      <div className={s.planGrid}>
        <div><small>Expected</small><span>{p.expected}</span></div>
        <div><small>What changes</small><span>{p.proposed}</span></div>
        <div><small>Permissions</small><span>{p.permissions}</span></div>
        <div><small>Verification</small><span>{p.verification}</span></div>
      </div>
      {p.steps?.length > 0 && <ol className={s.steps}>{p.steps.map((x, i) => <li key={i}>{x}</li>)}</ol>}
      {r.result?.verification && (
        <ul className={s.history}>
          {r.result.verification.map((v, i) => <li key={i} data-ok={v.ok ? 'true' : 'false'}><i aria-hidden="true" /><span>{v.summary}</span><small>{timeAgo(v.at)}</small></li>)}
        </ul>
      )}
      {r.result?.error && <p className={s.badText}><XCircle size={13} /> {r.result.error}</p>}
      {r.result?.reason && <p className={s.dim}>{r.result.reason}</p>}
      {(r.approved_by || r.executed_by) && <p className={s.dim}>{r.approved_by && <>Approved by {r.approved_by} {timeAgo(r.approved_at)}. </>}{r.executed_by && <>Executed by {r.executed_by}.</>}</p>}
      <ErrorBox error={err} />
      {pending && (
        <div className={s.rowActions}>
          {r.action === 'manual' ? (
            <ActionButton className={s.btnPrimary} disabled={!can(role, 'propose_repair')} onError={setErr} onClick={async () => { await mio.markDone(projectId, r.id); onChanged(); }}>
              <ClipboardCheck size={13} /> Mark done & verify
            </ActionButton>
          ) : r.requires_approval ? (
            <button type="button" className={s.btnDanger} disabled={!roleOk} title={roleOk ? undefined : `Needs ${r.required_role} — ask an admin`} onClick={() => setConfirm(true)}>
              <ShieldCheck size={13} /> Review & approve
            </button>
          ) : (
            <ActionButton className={s.btnPrimary} disabled={!roleOk} onError={setErr} onClick={async () => { await mio.execute(projectId, r.id); onChanged(); }}>
              <Play size={13} /> Execute
            </ActionButton>
          )}
          <ActionButton className={s.btnGhost} disabled={!can(role, r.requires_approval ? 'approve_repair' : 'propose_repair')} onError={setErr} onClick={async () => { await mio.reject(projectId, r.id, window.prompt('Why reject it? (optional)') || ''); onChanged(); }}>
            Reject
          </ActionButton>
          {!roleOk && <small className={s.dim}><AlertTriangle size={12} /> Your role ({role}) can’t run this.</small>}
        </div>
      )}
      {confirm && <RepairApprovalDialog r={r} onCancel={() => setConfirm(false)} onConfirm={async () => { await mio.approve(projectId, r.id); setConfirm(false); onChanged(); }} />}
    </article>
  );
}

export default function FixCenter({ projectId, role, onOpenIncident }) {
  const [tab, setTab] = useState('pending');
  const { data, error, loading, reload } = useLoad(() => mio.repairs(projectId, tab === 'pending' ? 'pending' : undefined), [projectId, tab], { poll: 10000 });
  const rows = data?.repairs || [];
  return (
    <div className={s.stack}>
      <div className={s.rangeTabs} role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'pending'} onClick={() => setTab('pending')}>Needs attention</button>
        <button type="button" role="tab" aria-selected={tab === 'all'} onClick={() => setTab('all')}>History</button>
      </div>
      <p className={s.hint}>
        Maintenance IO can explain, propose and — with approval — roll back a Deployer.io release, re-run checks or snooze a noisy component. It doesn’t edit your code, database or inventory.
      </p>
      <ErrorBox error={error} onRetry={reload} />
      {loading && !data ? (
        <Skeleton lines={4} />
      ) : !rows.length ? (
        <Empty icon={CheckCircle2} title={tab === 'pending' ? 'Nothing waiting' : 'No repairs yet'} text="Repairs are proposed from incident diagnoses." />
      ) : (
        <Section>
          <div className={s.stack}>{rows.map((r) => <RepairCard key={r.id} r={r} projectId={projectId} role={role} onChanged={reload} showIncident onOpenIncident={onOpenIncident} />)}</div>
        </Section>
      )}
    </div>
  );
}
