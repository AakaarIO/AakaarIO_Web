'use client';

// Bolt & Remy — the engineering tasks behind maintenance fixes.
//
//   Remy (Maintenance Specialist) diagnoses and hands findings to Bolt; she
//   never changes code or production. Bolt (Lead Developer) reviews them
//   himself, proposes an approach, builds it on a preview, runs his quality
//   gate (retrying within limits), and publishes only with an admin's
//   approval. Then Remy checks the live app recovered. Two separate gates:
//   Bolt's on the change, Remy's on the live app.
//
// Every check shows passed / failed / not run — never a pass that didn't run.

import { useState } from 'react';
import { ArrowLeft, Bot, CheckCircle2, Circle, ExternalLink, HelpCircle, Rocket, ShieldCheck, XCircle } from 'lucide-react';
import { can, mio, needs } from '@/lib/maintenance';
import { timeAgo } from '@/lib/sitehost';
import s from '../maintenance.module.css';
import { explain } from './crewExplain';
import { ActionButton, Empty, ErrorBox, Section, Skeleton, useLoad } from './ui';
import { confirmAction } from '@/components/kit/store';

export const TASK_STATUS = {
  NEW: 'New', ANALYZING: 'Bolt is reviewing', APPROACH_PROPOSED: 'Approach proposed', AWAITING_APPROVAL: 'Awaiting approval',
  IMPLEMENTING: 'Implementing', VALIDATING: 'Quality gate', RETRYING: 'Retrying', COMPLETE: 'Complete', BLOCKED: 'Blocked', PARTIALLY_COMPLETE: 'Partially complete',
};
const TONE = { COMPLETE: 'ok', BLOCKED: 'bad', PARTIALLY_COMPLETE: 'warn', AWAITING_APPROVAL: 'warn', APPROACH_PROPOSED: 'warn' };
const AGENT = { bolt: 'Bolt · Boss · Lead Developer', miso: 'Remy · Maintenance Specialist', user: 'You', system: 'System' };
const HEALTH = { pending: 'Watching the live app…', recovered: 'Recovered', still_failing: 'Still failing — follow-up sent to Bolt', unknown: 'Can’t confirm from telemetry' };

function StatusChip({ status }) {
  return <span className={s.taskStatus} data-tone={TONE[status] || 'busy'}>{TASK_STATUS[status] || status}</span>;
}

function CheckIcon({ status }) {
  if (status === 'passed') return <CheckCircle2 size={14} className={s.okText} aria-label="passed" />;
  if (status === 'failed') return <XCircle size={14} className={s.badText} aria-label="failed" />;
  return <Circle size={14} className={s.dim} aria-label="not run" />;
}

function Checks({ checks }) {
  if (!checks?.length) return <p className={s.hint}>No checks yet.</p>;
  return (
    <ul className={s.checkList}>
      {checks.map((c) => (
        <li key={c.key} data-status={c.status}>
          <CheckIcon status={c.status} />
          <b>{c.label}</b>
          <span className={s.dim}>{c.status === 'not_run' ? 'not run' : c.status}</span>
          <small>{c.detail}</small>
        </li>
      ))}
    </ul>
  );
}

export function TaskList({ projectId, onOpen, version }) {
  const { data, error, loading, reload } = useLoad(() => mio.tasks(projectId), [projectId, version], { poll: 15000 });
  const roles = useLoad(() => mio.agents(), []);
  if (loading && !data) return <Skeleton lines={5} />;
  if (!data) return <ErrorBox error={error} onRetry={reload} />;
  return (
    <div className={s.stack}>
      <div className={s.crewRoles}>
        {['miso', 'bolt'].map((k) => {
          const r = roles.data?.[k];
          return (
            <div key={k} className={s.crewRole} data-agent={k}>
              <b>{r ? `${r.name} — ${r.title}` : AGENT[k]}</b>
              <small>{r?.summary}</small>
              {r && <small className={s.dim}>Tools: {r.tools.map((t) => t.name.replace(/_/g, ' ')).join(', ')}</small>}
            </div>
          );
        })}
      </div>
      <Section title="Tasks" sub="Remy hands findings to Bolt from an incident (“Send to Bolt”). Bolt proposes, builds on a preview, checks, and publishes only with approval.">
        {!data.tasks.length ? (
          <Empty icon={Bot} title="No tasks yet" text="Open an incident and choose “Send to Bolt” when it needs a change to the app." />
        ) : (
          <ul className={s.taskList}>
            {data.tasks.map((t) => (
              <li key={t.id} {...explain('bolt', `task-${t.id}`, `${TASK_STATUS[t.status] || t.status}: ${t.title}.${t.last_message ? ` Latest — ${AGENT[t.last_message.agent]?.split(' ·')[0]}: ${t.last_message.text.slice(0, 160)}` : ''}`)}>
                <button type="button" onClick={() => onOpen(t.id)}>
                  <StatusChip status={t.status} />
                  <span className={s.grow}>
                    <b>{t.title}</b>
                    {t.last_message && <small>{AGENT[t.last_message.agent]?.split(' ·')[0]}: {t.last_message.text.slice(0, 140)}</small>}
                  </span>
                  <span className={s.dim}>{timeAgo(t.updated_at)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}

export function TaskDetail({ projectId, taskId, role, onBack, onOpenIncident, onOpenTask }) {
  const { data: t, error, loading, reload, setData } = useLoad(() => mio.task(projectId, taskId), [projectId, taskId], { poll: 5000 });
  const [err, setErr] = useState(null);
  const [reason, setReason] = useState('');
  if (loading && !t) return <Skeleton lines={8} />;
  if (!t) return <ErrorBox error={error} onRetry={reload} />;
  const h = t.handoff || {};
  const dev = can(role, 'propose_repair');
  const admin = can(role, 'approve_repair');
  const last = t.attempts?.[t.attempts.length - 1];
  const act = async (fn) => { setErr(null); setData(await fn()); };
  return (
    <div className={s.stack}>
      <button type="button" className={s.backLink} onClick={onBack}><ArrowLeft size={13} /> All tasks</button>
      <header className={s.incHead}>
        <div>
          <div className={s.pills}><StatusChip status={t.status} /><span className={s.dim}>next: {t.owner === 'user' ? 'you' : t.owner === 'bolt' ? 'Bolt' : 'Remy'} · {t.attempts.length} attempt{t.attempts.length === 1 ? '' : 's'} · retries {t.retry_count}/{t.max_retries}</span></div>
          <h2>{t.title}</h2>
          <p className={s.dim}>
            Opened {timeAgo(t.created_at)} by {t.created_by}
            {t.incident_id && <> · <button type="button" className={s.linkBtn} onClick={() => onOpenIncident(t.incident_id)}>incident</button></>}
            {t.parent_task_id && <> · <button type="button" className={s.linkBtn} onClick={() => onOpenTask(t.parent_task_id)}>previous task</button></>}
          </p>
        </div>
        <div className={s.incSide}>
          {t.status === 'APPROACH_PROPOSED' && (
            <>
              <ActionButton className={s.btnPrimary} disabled={!dev} title={dev ? 'Bolt builds it on a preview — nothing public changes' : `Needs ${needs('propose_repair')}`} onError={setErr} onClick={() => act(() => mio.approveApproach(projectId, t.id))}>Approve approach</ActionButton>
              <ActionButton className={s.btnGhost} disabled={!dev} onError={setErr} onClick={() => act(() => mio.rejectApproach(projectId, t.id, reason))}>Reject</ActionButton>
            </>
          )}
          {t.status === 'AWAITING_APPROVAL' && (
            <>
              <ActionButton className={s.btnPrimary} disabled={!admin} title={admin ? 'Publish the quality-gated change to production' : `Publishing needs ${needs('approve_repair')}`} onError={setErr}
                onClick={async () => (await confirmAction({ title: 'Publish Bolt’s change to production?', text: 'The live site changes for every visitor.', confirmLabel: 'Publish', destructive: false })) && act(() => mio.publishTask(projectId, t.id))}>
                <Rocket size={13} /> Publish to production
              </ActionButton>
              <ActionButton className={s.btnGhost} disabled={!admin} onError={setErr} onClick={() => act(() => mio.declineTask(projectId, t.id))}>Keep on preview</ActionButton>
            </>
          )}
          {!['COMPLETE', 'BLOCKED', 'PARTIALLY_COMPLETE', 'AWAITING_APPROVAL'].includes(t.status) && dev && (
            <ActionButton className={s.btnGhost} onError={setErr} onClick={async () => (await confirmAction({ title: 'Cancel this task?', text: 'Work in progress on it stops.', confirmLabel: 'Cancel task', cancelLabel: 'Keep it' })) && act(() => mio.cancelTask(projectId, t.id))}>Cancel</ActionButton>
          )}
        </div>
      </header>
      <ErrorBox error={err || error} onRetry={reload} />
      {t.status === 'APPROACH_PROPOSED' && dev && (
        <input className={s.reasonInput} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Optional note if you reject the approach" maxLength={300} />
      )}

      <div className={s.twoCol}>
        <Section title="Bolt’s quality gate" sub="Checks on the change, run against the preview">
          <p className={s.gateLine} data-status={t.quality_gate?.status || 'none'}>
            {t.quality_gate?.status === 'passed' ? <><ShieldCheck size={14} /> Passed on attempt {t.quality_gate.attempt}</> : t.quality_gate?.status === 'failed' ? <><XCircle size={14} /> Failed on attempt {t.quality_gate.attempt}</> : <><HelpCircle size={14} /> Not run yet</>}
          </p>
          <Checks checks={t.quality_gate?.checks || last?.checks} />
        </Section>
        <Section title="Remy’s health gate" sub="Does the live app recover? (read-only monitoring)">
          <p className={s.gateLine} data-status={t.health_gate?.status || 'none'}>{t.health_gate?.status ? HEALTH[t.health_gate.status] : 'Starts after Bolt’s change is published.'}</p>
          {t.health_gate?.runs?.length > 0 && (
            <ul className={s.miniList}>{t.health_gate.runs.map((r, i) => <li key={i}>{r.ok ? <CheckCircle2 size={13} className={s.okText} /> : <XCircle size={13} className={s.badText} />} <span className={s.dim}>{timeAgo(r.at)}</span> <span>{r.summaries.filter(Boolean).join(' · ')}</span></li>)}</ul>
          )}
        </Section>
      </div>

      <Section title="Conversation" sub="Who said what — Bolt, Remy and you">
        <ol className={s.thread}>
          {(t.messages || []).map((m, i) => (
            <li key={i} data-agent={m.agent}>
              <span className={s.threadWho}>{AGENT[m.agent] || m.agent}</span>
              <p className={s.pre}>{m.text}</p>
              <time className={s.dim}>{timeAgo(m.at)}</time>
            </li>
          ))}
        </ol>
      </Section>

      <Section title="Remy’s handoff" sub={`${h.severity || ''} · ${h.environment || ''} · correlation ${h.correlation_id || '—'}`}>
        <div className={s.factCols}>
          <div className={s.factCol} data-kind="confirmed"><h3>Confirmed facts</h3><ul>{(h.facts || []).map((f, i) => <li key={i}>{f}</li>)}</ul></div>
          <div className={s.factCol} data-kind="inferred"><h3>Likely causes</h3><ul>{(h.likely_causes || []).map((c, i) => <li key={i}>{c.cause} <small className={s.dim}>({c.confidence})</small></li>)}</ul></div>
          <div className={s.factCol} data-kind="unknown"><h3>Unknowns</h3><ul>{(h.unknowns || []).length ? h.unknowns.map((u, i) => <li key={i}>{u}</li>) : <li>None listed</li>}</ul></div>
        </div>
        <p className={s.hint}><b>Recommended:</b> {h.recommended_action}</p>
        <p className={s.hint}><b>Success criteria:</b> {(h.success_criteria || []).join(' · ')}</p>
        {h.evidence?.length > 0 && <p className={s.hint}><b>Evidence:</b> {h.evidence.map((e) => `${e.type} ${String(e.ref).slice(0, 10)}`).join(', ')}</p>}
      </Section>

      {(t.review?.summary || t.approach?.summary) && (
        <Section title="Bolt’s review & approach">
          {t.review?.summary && <p className={s.hint}><b>Review ({t.review.decision}):</b> {t.review.summary}</p>}
          {t.approach?.summary && (
            <>
              <p className={s.hint}><b>Approach:</b> {t.approach.summary}</p>
              <ol className={s.stepList}>{t.approach.steps.map((x, i) => <li key={i}>{x}</li>)}</ol>
              {t.approach.risks?.length > 0 && <p className={s.hint}><b>Risks:</b> {t.approach.risks.join(' · ')}</p>}
            </>
          )}
        </Section>
      )}

      {t.attempts?.length > 0 && (
        <Section title="Attempts">
          <div className={s.stack}>
            {t.attempts.map((a) => (
              <div key={a.n} className={s.attempt} data-gate={a.gate || 'running'}>
                <div className={s.attemptHead}>
                  <b>Attempt {a.n}</b>
                  <span className={s.dim}>{a.gate ? `gate ${a.gate}` : 'running'} · {timeAgo(a.at)}</span>
                  {a.preview_url && <a className={s.linkBtn} href={a.preview_url} target="_blank" rel="noopener noreferrer">Preview <ExternalLink size={11} /></a>}
                </div>
                <p className={s.hint}>{a.summary} {a.changed_files?.length ? `— ${a.changed_files.map((c) => `${c.path}${c.new ? ' (new)' : ''}`).join(', ')}` : ''}</p>
                <Checks checks={a.checks} />
              </div>
            ))}
          </div>
        </Section>
      )}

      {t.final_report?.outcome && (
        <Section title="Final report">
          <p className={s.hint}><b>{TASK_STATUS[t.final_report.outcome] || t.final_report.outcome}</b>{t.final_report.reason ? ` — ${t.final_report.reason}` : ''}{t.final_report.published_by ? ` · published by ${t.final_report.published_by}` : ''}</p>
          {t.final_report.limitations?.length > 0 && <p className={s.hint}><b>Limitations:</b> {t.final_report.limitations.join(' ')}</p>}
        </Section>
      )}
    </div>
  );
}
