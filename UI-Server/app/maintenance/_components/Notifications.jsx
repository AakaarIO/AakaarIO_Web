'use client';

// NotificationSettings — channels (email to members, Slack, Teams, signed webhooks),
// test sends, delivery status, quiet hours and escalation.

import { useState } from 'react';
import { Mail, MessageSquare, Send, Trash2, Webhook } from 'lucide-react';
import { can, mio } from '@/lib/maintenance';
import { timeAgo } from '@/lib/sitehost';
import s from '../maintenance.module.css';
import { ActionButton, ErrorBox, Section, Skeleton, useLoad } from './ui';
import { confirmAction } from '@/components/kit/store';

const ICON = { email: Mail, slack: MessageSquare, teams: MessageSquare, webhook: Webhook };
const URL_LABEL = { slack: 'Slack incoming-webhook URL', teams: 'Microsoft Teams webhook / Workflows URL', webhook: 'Webhook URL (https)' };
const URL_HINT = { slack: 'https://hooks.slack.com/services/…', teams: 'https://….webhook.office.com/… or https://….logic.azure.com/…', webhook: 'https://example.com/hooks/aakaar' };

export default function NotificationSettings({ projectId, role, project, onProjectChange }) {
  const ch = useLoad(() => mio.channels(projectId), [projectId]);
  const dl = useLoad(() => mio.deliveries(projectId), [projectId], { poll: 30000 });
  const mem = useLoad(() => mio.members(projectId), [projectId]);
  const [form, setForm] = useState({ kind: 'email', url: '', recipients: [], min_severity: 'warning', label: '' });
  const [err, setErr] = useState(null);
  const [secret, setSecret] = useState(null);
  const [testResult, setTestResult] = useState(null);
  const admin = can(role, 'connect_integrations');
  const al = project?.alerting || {};
  const [quiet, setQuiet] = useState({ quiet_start: al.quiet_start ?? '', quiet_end: al.quiet_end ?? '', tz_offset_min: al.tz_offset_min ?? -new Date().getTimezoneOffset(), escalate_after_min: al.escalate_after_min ?? 60, max_reminders: al.max_reminders ?? 3 });
  return (
    <div className={s.stack}>
      <ErrorBox error={err || ch.error} />
      <Section title="Channels" sub="Everyone on the project gets in-app notifications. Add email, Slack, Microsoft Teams or a webhook for the rest.">
        {ch.loading && !ch.data ? <Skeleton lines={2} /> : (
          <ul className={s.channelList}>
            <li><span className={s.channelIcon}>🔔</span><div><b>In-app</b><small>All members · always on (approvals go to admins)</small></div></li>
            {(ch.data?.channels || []).map((c) => {
              const Icon = ICON[c.kind];
              return (
                <li key={c.id}>
                  <span className={s.channelIcon}><Icon size={15} /></span>
                  <div>
                    <b>{c.label}</b>
                    <small>{c.kind === 'email' ? (c.recipients.length ? c.recipients.join(', ') : 'all members') : c.target}{c.signed ? ' · signed' : ''} · {c.min_severity}+</small>
                  </div>
                  {admin && (
                    <>
                      <select value={c.min_severity} onChange={async (e) => { try { await mio.updateChannel(projectId, c.id, { min_severity: e.target.value }); ch.reload(); } catch (x) { setErr(x); } }} aria-label="Minimum severity">
                        {['info', 'warning', 'critical'].map((v) => <option key={v}>{v}</option>)}
                      </select>
                      <ActionButton className={s.btnGhost} onError={setErr} onClick={async () => { setTestResult(await mio.testChannel(projectId, c.id)); dl.reload(); }}><Send size={13} /> Test</ActionButton>
                      <ActionButton className={s.iconDanger} aria-label="Remove channel" onError={setErr} onClick={async () => { if (await confirmAction({ title: 'Remove this channel?', text: 'Alerts stop going to it.', confirmLabel: 'Remove channel' })) { await mio.removeChannel(projectId, c.id); ch.reload(); } }}><Trash2 size={13} /></ActionButton>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {testResult && <p className={s.hint}>Test to {testResult.channel}: {testResult.results.map((r) => `${r.recipient}: ${r.status}${r.detail ? ` (${r.detail})` : ''}`).join(' · ') || 'nothing sent'}</p>}
        {secret && <div className={s.callout}><span>Webhook signing secret (shown once): <code>{secret}</code> — verify the X-Aakaar-Signature header (HMAC-SHA256 of the body).</span></div>}
        {admin ? (
          <form className={s.formGrid} onSubmit={async (e) => {
            e.preventDefault();
            setErr(null);
            try {
              const out = await mio.addChannel(projectId, form);
              if (out.secret) setSecret(out.secret);
              setForm({ ...form, url: '', label: '' });
              ch.reload();
            } catch (x) { setErr(x); }
          }}>
            <label className={s.field}><span>Type</span>
              <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
                <option value="email">Email</option><option value="slack">Slack</option><option value="teams">Microsoft Teams</option><option value="webhook">Webhook</option>
              </select>
            </label>
            {form.kind === 'email' ? (
              <label className={`${s.field} ${s.wide}`}><span>Recipients (project members)</span>
                <select multiple value={form.recipients} onChange={(e) => setForm({ ...form, recipients: [...e.target.selectedOptions].map((o) => o.value) })}>
                  {(mem.data?.members || []).map((m) => <option key={m.email} value={m.email}>{m.email} ({m.role})</option>)}
                </select>
                <small>None selected = all members. Needs SMTP configured on the server.</small>
              </label>
            ) : (
              <label className={`${s.field} ${s.wide}`}><span>{URL_LABEL[form.kind]}</span>
                <input value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder={URL_HINT[form.kind]} />
                <small>Stored encrypted.</small>
              </label>
            )}
            <label className={s.field}><span>Minimum severity</span>
              <select value={form.min_severity} onChange={(e) => setForm({ ...form, min_severity: e.target.value })}>{['info', 'warning', 'critical'].map((v) => <option key={v}>{v}</option>)}</select>
            </label>
            <label className={s.field}><span>Label</span><input value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} placeholder="On-call" /></label>
            <div className={s.dialogActions}><button type="submit" className={s.btnPrimary}>Add channel</button></div>
          </form>
        ) : <p className={s.hint}>Only admins can change notification channels.</p>}
      </Section>

      <Section title="Quiet hours & escalation" sub="During quiet hours only critical alerts go to email / Slack / webhooks (in-app still records everything).">
        <form className={s.formGrid} onSubmit={async (e) => {
          e.preventDefault();
          try { onProjectChange(await mio.updateProject(projectId, { alerting: { ...quiet, quiet_start: quiet.quiet_start === '' ? null : Number(quiet.quiet_start), quiet_end: quiet.quiet_end === '' ? null : Number(quiet.quiet_end) } })); } catch (x) { setErr(x); }
        }}>
          <label className={s.field}><span>Quiet from (hour)</span><input type="number" min="0" max="23" value={quiet.quiet_start} onChange={(e) => setQuiet({ ...quiet, quiet_start: e.target.value })} placeholder="22" disabled={!can(role, 'change_policies')} /></label>
          <label className={s.field}><span>Until (hour)</span><input type="number" min="0" max="23" value={quiet.quiet_end} onChange={(e) => setQuiet({ ...quiet, quiet_end: e.target.value })} placeholder="7" disabled={!can(role, 'change_policies')} /></label>
          <label className={s.field}><span>Remind about unresolved critical incidents after (min)</span><input type="number" min="10" max="1440" value={quiet.escalate_after_min} onChange={(e) => setQuiet({ ...quiet, escalate_after_min: Number(e.target.value) })} disabled={!can(role, 'change_policies')} /></label>
          <label className={s.field}><span>Maximum reminders</span><input type="number" min="0" max="10" value={quiet.max_reminders} onChange={(e) => setQuiet({ ...quiet, max_reminders: Number(e.target.value) })} disabled={!can(role, 'change_policies')} /></label>
          <small className={s.hint}>Hours are in your browser’s time zone (UTC{quiet.tz_offset_min >= 0 ? '+' : ''}{quiet.tz_offset_min / 60}).</small>
          {can(role, 'change_policies') && <div className={s.dialogActions}><button type="submit" className={s.btnPrimary}>Save</button></div>}
        </form>
      </Section>

      <Section title="Delivery status" sub="Every email, Slack / Teams message and webhook — sent, failed or skipped, and why">
        {!dl.data?.deliveries?.length ? <p className={s.hint}>Nothing delivered yet.</p> : (
          <div className={s.tableWrap}>
            <table className={s.table}>
              <thead><tr><th>When</th><th>Channel</th><th>To</th><th>Message</th><th>Status</th></tr></thead>
              <tbody>{dl.data.deliveries.map((d, i) => <tr key={i}><td className={s.dim}>{timeAgo(d.at)}</td><td>{d.channel}</td><td>{d.recipient}</td><td>{d.title}</td><td data-st={d.status} className={d.status === 'sent' ? s.okText : d.status === 'failed' ? s.badText : s.dim} title={d.detail}>{d.status}{d.detail ? ` — ${d.detail.slice(0, 60)}` : ''}</td></tr>)}</tbody>
            </table>
          </div>
        )}
      </Section>
    </div>
  );
}
