'use client';

// IncidentList · IncidentDetails · DiagnosisPanel
//
// The diagnosis keeps three things visibly apart: confirmed FACTS (observed),
// rule-based HYPOTHESES (with confidence and why), and the optional AI
// HYPOTHESIS (on request, clearly labelled). Buttons map to real endpoints;
// roles that can't act see why.

import { useMemo, useState } from 'react';
import { ArrowLeft, Bot, CheckCircle2, Clock, FlaskConical, Search, ShieldAlert, Sparkles, UserRound } from 'lucide-react';
import { can, INCIDENT_STATUS, mio, needs } from '@/lib/maintenance';
import { timeAgo } from '@/lib/sitehost';
import s from '../maintenance.module.css';
import { RepairCard } from './FixCenter';
import { explain } from './crewExplain';
import { ActionButton, Empty, ErrorBox, Section, SevPill, Skeleton, StatusPill, useLoad } from './ui';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';

export function IncidentList({ projectId, onOpen }) {
  const [status, setStatus] = useState('open');
  const [severity, setSeverity] = useState('');
  const [q, setQ] = useState('');
  const dq = useDebouncedValue(q, 200);
  const { data, error, loading, reload } = useLoad(() => mio.incidents(projectId, { status: status || undefined, severity: severity || undefined }), [projectId, status, severity], { poll: 20000 });
  const rows = useMemo(() => (data?.incidents || []).filter((i) => !dq || `${i.title} ${i.affected} ${i.category}`.toLowerCase().includes(dq.toLowerCase())), [data, dq]);
  return (
    <div className={s.stack}>
      <div className={s.filters}>
        <label className={s.searchBox}>
          <Search size={14} aria-hidden="true" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search incidents" aria-label="Search incidents" />
        </label>
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
          <option value="open">Open (all unresolved)</option>
          <option value="">All</option>
          {Object.entries(INCIDENT_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select value={severity} onChange={(e) => setSeverity(e.target.value)} aria-label="Severity">
          <option value="">Any severity</option>
          <option value="critical">Critical</option>
          <option value="warning">Warning</option>
        </select>
      </div>
      <ErrorBox error={error} onRetry={reload} />
      {loading && !data ? (
        <Skeleton lines={5} />
      ) : !rows.length ? (
        <Empty icon={ShieldAlert} title={status === 'open' ? 'No open incidents' : 'No incidents'} text="Incidents open when a check keeps failing — one per problem, never one per check." />
      ) : (
        <div className={s.tableWrap}>
          <table className={s.table}>
            <thead>
              <tr>
                <th>Severity</th>
                <th>Incident</th>
                <th>Status</th>
                <th>Started</th>
                <th>Last seen</th>
                <th>Next step</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((i) => (
                <tr key={i.id} onClick={() => onOpen(i.id)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && onOpen(i.id)} {...explain('miso', `inc-${i.id}`, `${i.title} — ${i.severity}, ${INCIDENT_STATUS[i.status] || i.status}.${i.diagnosis?.summary ? ` My best explanation: ${i.diagnosis.summary}` : ''} Click for the evidence.`)}>
                  <td><SevPill severity={i.severity} /></td>
                  <td>
                    <b>{i.title}</b>
                    <small className={s.dim}>{i.category} · {i.environment}{i.affected ? ` · ${i.affected}` : ''}{i.assignee ? ` · ${i.assignee}` : ''}</small>
                  </td>
                  <td><StatusPill status={i.status} /></td>
                  <td className={s.dim}>{timeAgo(i.first_seen)}</td>
                  <td className={s.dim}>{timeAgo(i.last_seen)}</td>
                  <td className={s.dim}>{i.status === 'awaiting_approval' ? 'Approve a repair' : i.status === 'resolved' ? '—' : i.diagnosis?.next_steps?.[0]?.slice(0, 60) || 'Review'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

const CONF = { high: 'High confidence', medium: 'Medium confidence', low: 'Low confidence' };

export function DiagnosisPanel({ incident, projectId, role, onUpdated, onOpen }) {
  const d = incident.diagnosis || {};
  const [err, setErr] = useState(null);
  return (
    <Section title="Diagnosis" sub="Facts are what was observed. Hypotheses are explanations — check them before acting.">
      <div className={s.diag}>
        <div className={s.diagBlock}>
          <h3><CheckCircle2 size={14} /> Confirmed facts</h3>
          <ul>{(d.facts || []).map((f, i) => <li key={i}>{f}</li>)}</ul>
          {d.correlation?.related_incidents?.length > 0 && (
            <>
              <h3>Related signals <small>(within {d.correlation.window_min} min)</small></h3>
              <ul className={s.miniList}>
                {d.correlation.related_incidents.map((r) => (
                  <li key={r.id}>
                    <button type="button" onClick={() => onOpen?.(r.id)}><SevPill severity={r.severity} /><span>{r.title}</span><StatusPill status={r.status} /></button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
        <div className={s.diagBlock}>
          <h3><FlaskConical size={14} /> Probable causes <small>(rules)</small></h3>
          <ul>
            {(d.hypotheses || []).map((h, i) => (
              <li key={i}>
                <b>{h.cause}</b> <span className={s.conf} data-c={h.confidence}>{CONF[h.confidence]}</span>
                <small>{h.why}</small>
              </li>
            ))}
          </ul>
        </div>
        {d.next_steps?.length > 0 && (
          <div className={s.diagBlock}>
            <h3>What to do next</h3>
            <ol>{d.next_steps.map((x, i) => <li key={i}>{x}</li>)}</ol>
          </div>
        )}
        {d.needs?.length > 0 && (
          <div className={s.diagBlock}>
            <h3>To be more certain</h3>
            <ul>{d.needs.map((x, i) => <li key={i}>{x}</li>)}</ul>
          </div>
        )}
        {d.ai ? (
          <div className={`${s.diagBlock} ${s.ai}`}>
            <h3><Sparkles size={14} /> AI hypothesis <small>({d.ai.model} · {timeAgo(d.ai.generated_at)}) — verify before acting</small></h3>
            <p>{d.ai.summary}</p>
            <ul>{d.ai.hypotheses.map((h, i) => <li key={i}><b>{h.cause}</b> <span className={s.conf} data-c={h.confidence}>{CONF[h.confidence]}</span><small>{h.why}</small></li>)}</ul>
            {d.ai.next_steps?.length > 0 && <ol>{d.ai.next_steps.map((x, i) => <li key={i}>{x}</li>)}</ol>}
          </div>
        ) : null}
        <div className={s.rowActions}>
          <ActionButton className={s.btnGhost} disabled={!can(role, 'propose_repair')} title={can(role, 'propose_repair') ? 'Ask the AI model for a second opinion on this evidence' : `Needs ${needs('propose_repair')} or higher`} onError={setErr} onClick={async () => onUpdated(await mio.diagnose(projectId, incident.id))}>
            <Bot size={13} /> {d.ai ? 'Analyze again with AI' : 'Analyze with AI'}
          </ActionButton>
          <ActionButton className={s.btnGhost} disabled={!can(role, 'manage_components') || incident.status === 'resolved'} title="Run the affected check now" onError={setErr} onClick={async () => onUpdated((await mio.verifyIncident(projectId, incident.id)).incident)}>
            <CheckCircle2 size={13} /> Run verification
          </ActionButton>
        </div>
        <ErrorBox error={err} />
      </div>
    </Section>
  );
}

export function IncidentDetails({ projectId, incidentId, role, members, onBack, onOpen, onOpenTask }) {
  const { data: inc, error, loading, reload, setData } = useLoad(() => mio.incident(projectId, incidentId), [projectId, incidentId], { poll: 15000 });
  const [err, setErr] = useState(null);
  if (loading && !inc) return <Skeleton lines={8} />;
  if (!inc) return <ErrorBox error={error} onRetry={reload} />;
  const refresh = async () => setData(await mio.incident(projectId, incidentId));
  return (
    <div className={s.stack}>
      <button type="button" className={s.backLink} onClick={onBack}><ArrowLeft size={13} /> All incidents</button>
      <header className={s.incHead}>
        <div>
          <div className={s.pills}><SevPill severity={inc.severity} /><StatusPill status={inc.status} /><span className={s.dim}>{inc.category} · {inc.environment}</span></div>
          <h2>{inc.title}</h2>
          <p className={s.dim}>
            <Clock size={12} /> Started {new Date(inc.first_seen).toLocaleString()} · last seen {timeAgo(inc.last_seen)} · {inc.occurrences} observation{inc.occurrences > 1 ? 's' : ''}
            {inc.resolved_at && <> · resolved {timeAgo(inc.resolved_at)}</>}
          </p>
        </div>
        <div className={s.incSide}>
          <label className={s.inlineField}>
            <UserRound size={13} />
            <select value={inc.assignee || ''} disabled={!can(role, 'propose_repair')} onChange={async (e) => { try { setData(await mio.updateIncident(projectId, inc.id, { assignee: e.target.value })); } catch (x) { setErr(x); } }} aria-label="Assignee">
              <option value="">Unassigned</option>
              {(members || []).map((m) => <option key={m.email} value={m.email}>{m.email}</option>)}
            </select>
          </label>
          {['open', 'reopened'].includes(inc.status) && can(role, 'propose_repair') && (
            <ActionButton className={s.btnGhost} onError={setErr} onClick={async () => setData(await mio.updateIncident(projectId, inc.id, { status: 'investigating' }))}>I’m investigating</ActionButton>
          )}
          {inc.status !== 'resolved' && can(role, 'propose_repair') && (
            <ActionButton className={s.btnPrimary} title="Remy sends her findings to Bolt, who reviews them and proposes a fix" onError={setErr} onClick={async () => { const t = await mio.handoff(projectId, inc.id); onOpenTask?.(t.id); }}>
              Send to Bolt
            </ActionButton>
          )}
        </div>
      </header>
      <ErrorBox error={err || error} onRetry={reload} />
      <div className={s.impact}>
        <b>Impact</b> <span>{inc.impact || '—'}</span>
        {inc.affected && <><b>Affected</b> <span>{inc.affected}</span></>}
        {inc.related_deployment && <><b>Related release</b> <span><code>{(inc.diagnosis?.release?.commit || inc.related_deployment).slice(0, 12)}</code> went live {inc.diagnosis?.release?.live_at ? timeAgo(inc.diagnosis.release.live_at) : ''} before this started</span></>}
        {inc.detail && <><b>Details</b> <span className={s.pre}>{inc.detail}</span></>}
      </div>
      <DiagnosisPanel incident={inc} projectId={projectId} role={role} onUpdated={(next) => setData({ ...inc, ...next })} onOpen={onOpen} />
      <Section title="Repairs" sub="Proposed fixes for this incident — a repair only counts when its verification passes.">
        {inc.repairs?.length ? (
          <div className={s.stack}>{inc.repairs.map((r) => <RepairCard key={r.id} r={r} projectId={projectId} role={role} onChanged={refresh} />)}</div>
        ) : (
          <p className={s.hint}>No repair proposals for this incident.</p>
        )}
      </Section>
      <div className={s.twoCol}>
        <Section title="Timeline">
          <ol className={s.timeline}>
            {(inc.events || []).map((e, i) => (
              <li key={i} data-kind={e.kind}>
                <span className={s.tlDot} />
                <div><span>{e.text}</span><small className={s.dim}>{e.actor !== 'system' ? `${e.actor} · ` : ''}{new Date(e.at).toLocaleString()}</small></div>
              </li>
            ))}
          </ol>
        </Section>
        <Section title="Evidence" sub="The latest results of the check that raised this incident">
          {inc.checks?.length ? (
            <ul className={s.history}>
              {inc.checks.map((c) => (
                <li key={c.id} data-ok={c.ok ? 'true' : 'false'}>
                  <i aria-hidden="true" />
                  <span>{c.summary}</span>
                  <small>{c.status_code ? `HTTP ${c.status_code} · ` : ''}{c.latency_ms != null ? `${c.latency_ms} ms · ` : ''}{timeAgo(c.checked_at)}</small>
                  {c.evidence && <details><summary>Raw evidence</summary><pre>{JSON.stringify(c.evidence, null, 2).slice(0, 4000)}</pre></details>}
                </li>
              ))}
            </ul>
          ) : (
            <p className={s.hint}>No check results available.</p>
          )}
        </Section>
      </div>
    </div>
  );
}
