"use client";

import { useId, useState, type ReactNode } from "react";
import { Check, ClipboardCopy, Plus, Trash2, X } from "lucide-react";

import { withBase } from "@/shared/lib/base-path";
import { cn } from "@/shared/lib/utils";
import type { Catalog } from "../api";
import { conditionFields, DAY_NAMES, GITHUB_TRIGGERS, isReady, recordOf, scheduleParts, scheduleText, type ScheduleParts } from "../steps";
import type { AutomationNode, AutomationNodeConfig, ConditionRule } from "../types";

const field = "orion-glass-control h-9 w-full rounded-lg px-3 text-sm text-foreground outline-none focus:border-primary/45";
/** What the server sends in place of a stored secret, and takes back to mean "unchanged". */
const SAVED = "•••• saved";
const savedNote = <p className="mt-1 text-xs text-muted-foreground">Saved and encrypted. It is never shown again; type a new one to replace it.</p>;
const area = "orion-glass-control w-full resize-y rounded-lg px-3 py-2 text-sm text-foreground outline-none focus:border-primary/45";

const AUDIENCES = ["Owners and Admins", "Managers and above", "Team Leads and above", "Everyone"];
/** P0 to P3; the engine reads the word. */
const PRIORITY: [string, string][] = [["Urgent", "P0 · Urgent"], ["High", "P1 · High"], ["Medium", "P2 · Medium"], ["Low", "P3 · Low"]];
const QUESTIONS: [string, string][] = [
  ["Daily briefing", "Give today's briefing: overdue tasks and who has them, who is on leave or hasn't punched in today, sessions at risk, deals that need attention, and meetings today. Lead with what matters most."],
  ["Sales this week", "Sum up this week's sales: deals won and lost with amounts, the open pipeline by stage, new leads by source, and deals that have gone quiet."],
  ["Team workload", "Who has the most open and overdue work right now, who has room for more, and which sessions are behind?"],
  ["Attendance", "Who punched in today and when, who hasn't, and who is on leave this week?"],
];

/** When a scheduled automation runs, picked in plain words. */
function SchedulePicker({ value, presets, onChange }: { value?: string; presets: string[]; onChange: (text: string) => void }) {
  const [parts, setParts] = useState<ScheduleParts>(() => scheduleParts(value));
  const change = (patch: Partial<ScheduleParts>) => { const next = { ...parts, ...patch }; setParts(next); onChange(scheduleText(next)); };
  const usesTime = ["day", "weekday", "days", "month"].includes(parts.every);
  return (
    <div className="space-y-2">
      <select aria-label="How often" value={parts.every} onChange={(e) => change({ every: e.target.value as ScheduleParts["every"] })} className={field}>
        <option value="15 minutes">Every 15 minutes</option>
        <option value="30 minutes">Every 30 minutes</option>
        <option value="hours">Every few hours</option>
        <option value="day">Every day</option>
        <option value="weekday">Every weekday (Mon to Fri)</option>
        <option value="days">On chosen days</option>
        <option value="month">Once a month</option>
      </select>
      {parts.every === "hours" ? (
        <select aria-label="How many hours" value={parts.hours} onChange={(e) => change({ hours: Number(e.target.value) })} className={field}>
          {[1, 2, 3, 4, 6, 8, 12].map((n) => <option key={n} value={n}>{n === 1 ? "Every hour" : `Every ${n} hours`}</option>)}
        </select>
      ) : null}
      {parts.every === "days" ? (
        <div role="group" aria-label="Days" className="flex gap-1">
          {DAY_NAMES.map((d, i) => {
            const on = parts.days.includes(i);
            return <button key={d} type="button" aria-pressed={on} aria-label={d} onClick={() => change({ days: on ? (parts.days.length > 1 ? parts.days.filter((x) => x !== i) : parts.days) : [...parts.days, i] })} className={cn("h-8 flex-1 rounded-lg border text-xs font-medium", on ? "border-primary bg-primary/15 text-foreground" : "border-border text-muted-foreground hover:text-foreground")}>{d.slice(0, 2)}</button>;
          })}
        </div>
      ) : null}
      {parts.every === "month" ? (
        <select aria-label="Day of the month" value={parts.date} onChange={(e) => change({ date: Number(e.target.value) })} className={field}>
          {Array.from({ length: 28 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n === 1 ? "On the 1st" : `On day ${n}`}</option>)}
        </select>
      ) : null}
      {usesTime ? <input type="time" aria-label="Time" value={parts.time} onChange={(e) => e.target.value && change({ time: e.target.value })} className={field} /> : null}
      <p className="rounded-lg bg-foreground/5 px-3 py-2 text-xs text-foreground">{scheduleText(parts)}<span className="text-muted-foreground"> · India time</span></p>
      {presets.length ? (
        <div className="flex flex-wrap gap-1.5">
          {presets.map((p) => <button key={p} type="button" onClick={() => { setParts(scheduleParts(p)); onChange(p); }} className="rounded-md border border-border px-2 py-1 text-[11px] text-muted-foreground hover:border-primary/40 hover:text-foreground">{p}</button>)}
        </div>
      ) : null}
    </div>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return <label className="block text-xs text-muted-foreground"><span className="mb-1.5 block">{label}</span>{children}{hint ? <span className="mt-1 block leading-relaxed">{hint}</span> : null}</label>;
}

/** One step's settings. Only what the engine really uses (services/automation_steps.py). */
export function NodeConfigPanel({ node, trigger, catalog, automationId, onClose, onSave }: {
  node: AutomationNode;
  /** The workflow's trigger type: decides which values steps can use. */
  trigger: string;
  catalog?: Catalog;
  automationId?: string;
  onClose: () => void;
  onSave: (node: AutomationNode) => void;
}) {
  const [title, setTitle] = useState(node.title);
  const [config, setConfig] = useState<AutomationNodeConfig>(node.config);
  const [copied, setCopied] = useState(false);
  const fieldsId = useId();
  const set = <K extends keyof AutomationNodeConfig>(key: K, value: AutomationNodeConfig[K]) => setConfig((c) => ({ ...c, [key]: value }));
  const text = (key: "taskTitle" | "to" | "subject" | "url" | "stage" | "cardTitle" | "issueTitle", placeholder?: string) => <input value={config[key] ?? ""} onChange={(e) => set(key, e.target.value)} placeholder={placeholder} className={field} />;
  const pick = (key: keyof AutomationNodeConfig, options: readonly (string | [string, string])[], empty?: string) => (
    <select value={String(config[key] ?? "")} onChange={(e) => set(key, e.target.value as never)} className={field}>
      {empty !== undefined ? <option value="">{empty}</option> : null}
      {options.map((o) => (Array.isArray(o) ? <option key={o[0]} value={o[0]}>{o[1]}</option> : <option key={o}>{o}</option>))}
    </select>
  );
  const number = (key: "dueInDays" | "delayValue" | "hour", min: number, max: number) => <input type="number" min={min} max={max} value={config[key] ?? ""} onChange={(e) => set(key, e.target.value === "" ? undefined : Number(e.target.value))} className={field} />;

  const record = recordOf(trigger);
  const fields = conditionFields(trigger);
  const values = fields.slice(0, 4).map((f) => `{{${f.toLowerCase().replace(" ", ".").replaceAll(" ", "_")}}}`).join("  ");
  const later = "{{data.answer}} after Ask Your Data, {{nova.text}} after Nova, {{today}}";
  const hint = record ? `You can use: ${values}, and ${later}` : `You can use: ${later}`;
  const people: [string, string][] = [...(record && record !== "contact" ? [["Record owner", "Whoever owns the record"] as [string, string]] : []), ...(catalog?.people ?? []).map((p) => [p, p] as [string, string])];
  const rules = config.conditions ?? [];
  const setRule = (id: string, patch: Partial<ConditionRule>) => set("conditions", rules.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const ready = isReady(node.type, config) && Boolean(title.trim());
  const kind = node.type;

  return (
    <aside aria-label={`${node.title} settings`} className="absolute inset-y-0 right-0 z-40 flex w-[340px] max-w-full flex-col border-l border-border bg-popover/97 backdrop-blur-xl">
      <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div className="min-w-0"><p className="text-xs text-muted-foreground">{kind}</p><h2 className="truncate text-sm font-semibold text-foreground">{title || "Untitled step"}</h2></div>
        <button type="button" onClick={onClose} aria-label="Close settings" className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-foreground/5 hover:text-foreground"><X className="h-4 w-4" /></button>
      </header>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        <Row label="Name"><input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} className={field} /></Row>

        {kind === "Scheduled Trigger" ? <Row label="When it runs"><SchedulePicker value={config.schedule} presets={catalog?.schedules ?? []} onChange={(text) => set("schedule", text)} /></Row> : null}
        {kind === "MCP Server Trigger" ? (
          <>
            <Row label="Tool name"><input value={config.mcpTool ?? ""} onChange={(e) => set("mcpTool", e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, "_"))} placeholder="create_lead_task" className={`${field} font-mono`} /></Row>
            <Row label="Input schema (JSON)"><textarea value={config.mcpInput ?? "{}"} onChange={(e) => set("mcpInput", e.target.value)} rows={5} className={`${area} font-mono text-xs`} /></Row>
            {automationId ? <button type="button" onClick={async () => { await navigator.clipboard.writeText(`${window.location.origin}${withBase(`/api/mcp/automations/${automationId}`)}`); setCopied(true); setTimeout(() => setCopied(false), 1600); }} className="orion-glass-control flex h-9 w-full items-center justify-center gap-2 rounded-lg text-xs text-foreground">{copied ? <Check className="h-3.5 w-3.5" /> : <ClipboardCopy className="h-3.5 w-3.5" />}{copied ? "Copied" : "Copy its MCP address"}</button> : null}
          </>
        ) : null}
        {node.category === "trigger" && record && !GITHUB_TRIGGERS.includes(kind) ? <p className="text-sm text-muted-foreground">Starts the moment this happens in ORION. Nothing else to set.</p> : null}
        {GITHUB_TRIGGERS.includes(kind) ? (
          <>
            {catalog?.github && !catalog.github.connected ? <p className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-xs text-foreground">GitHub isn’t connected yet. An Admin connects it and chooses repositories on the GitHub page.</p> : null}
            <p className="text-sm text-muted-foreground">Starts the moment GitHub tells ORION, in any repository chosen on the GitHub page. Use a Condition on {kind === "Commits Pushed" ? "Commit Branch" : "Github Repo"} to narrow it.</p>
            <p className="text-xs text-muted-foreground">{hint}</p>
          </>
        ) : null}

        {kind === "Condition" || kind === "Filter" ? (
          <section>
            <p className="text-xs text-muted-foreground">{kind === "Condition" ? "If this is true, go to Yes. Otherwise go to No." : "Continue only if this is true."}</p>
            <datalist id={fieldsId}>{fields.map((f) => <option key={f} value={f} />)}</datalist>
            <div className="mt-2 space-y-2">
              {rules.map((r, i) => (
                <div key={r.id} className="rounded-xl border border-border p-2.5">
                  {i ? <select aria-label="Join" value={r.join} onChange={(e) => setRule(r.id, { join: e.target.value as ConditionRule["join"] })} className="orion-glass-control mb-2 h-8 rounded-lg px-2 text-xs"><option value="AND">and</option><option value="OR">or</option></select> : null}
                  <div className="grid grid-cols-2 gap-2">
                    <input aria-label="Field" list={fieldsId} value={r.field} onChange={(e) => setRule(r.id, { field: e.target.value })} className={field} />
                    <select aria-label="Comparison" value={r.operator} onChange={(e) => setRule(r.id, { operator: e.target.value as ConditionRule["operator"] })} className={field}><option value="equals">is</option><option value="not_equals">is not</option><option value="greater_than">is more than</option><option value="less_than">is less than</option><option value="contains">contains</option></select>
                  </div>
                  <div className="mt-2 flex gap-2"><input aria-label="Value" value={r.value} onChange={(e) => setRule(r.id, { value: e.target.value })} className={field} /><button type="button" aria-label="Remove condition" onClick={() => set("conditions", rules.filter((x) => x.id !== r.id))} className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-muted-foreground hover:text-destructive"><Trash2 className="h-4 w-4" /></button></div>
                </div>
              ))}
            </div>
            <button type="button" onClick={() => set("conditions", [...rules, { id: crypto.randomUUID(), field: fields[0] ?? "", operator: "equals", value: "", join: "AND" }])} className="orion-glass-control mt-2 flex h-9 w-full items-center justify-center gap-1.5 rounded-lg text-xs text-foreground"><Plus className="h-3.5 w-3.5" />Add a condition</button>
          </section>
        ) : null}
        {kind === "Wait for Approval" ? (
          <>
            <p className="rounded-lg border border-border bg-foreground/[0.03] px-3 py-2 text-xs text-muted-foreground">The run stops here. The person is told in ORION and by email, and answers on the automation’s Results. Nothing after this step happens until they approve.</p>
            <Row label="Who decides">{pick("assignee", (catalog?.people ?? []), "Any Admin or Owner")}</Row>
            <Row label="What they are asked" hint={hint}><textarea value={config.message ?? ""} onChange={(e) => set("message", e.target.value)} rows={3} placeholder="Send the offer to {{lead.name}}?" className={area} /></Row>
            <Row label="Wait for an answer for" hint="With no answer by then, the run is cancelled.">{pick("approvalHours", [["24", "1 day"], ["72", "3 days"], ["168", "1 week"], ["720", "30 days"]])}</Row>
          </>
        ) : null}
        {kind === "Wait / Delay" ? <div className="grid grid-cols-2 gap-2"><Row label="Wait for">{number("delayValue", 1, 365)}</Row><Row label="Unit">{pick("delayUnit", [["minutes", "Minutes"], ["hours", "Hours"], ["days", "Days"]], "Choose")}</Row></div> : null}

        {kind === "Create Task" ? (
          <>
            <Row label="Task title" hint={hint}>{text("taskTitle", "Call {{lead.name}}")}</Row>
            <Row label="Details"><textarea value={config.message ?? ""} onChange={(e) => set("message", e.target.value)} rows={3} className={area} /></Row>
            <Row label="Give it to">{pick("assignee", people, "Nobody yet")}</Row>
            <div className="grid grid-cols-2 gap-2"><Row label="Due in (days)">{number("dueInDays", 0, 365)}</Row><Row label="Priority">{pick("priority", PRIORITY)}</Row></div>
          </>
        ) : null}
        {kind === "Create GitHub Issue" ? (
          <>
            {catalog?.github && !catalog.github.connected ? <p className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-xs text-foreground">GitHub isn’t connected yet. You can build and test this; an Admin connects GitHub on the GitHub page before it can run.</p> : null}
            <Row label="Repository" hint="Only repositories an Admin opened for issues on the GitHub page.">{pick("repo", catalog?.github?.repos ?? [], (catalog?.github?.repos.length ?? 0) === 1 ? "The only one open" : "Choose")}</Row>
            <Row label="Issue title" hint={hint}>{text("issueTitle", "Review #{{pull.number}}: {{pull.title}}")}</Row>
            <Row label="Details"><textarea value={config.message ?? ""} onChange={(e) => set("message", e.target.value)} rows={4} className={area} /></Row>
            <Row label="Give it to" hint="Also an ORION task, so it shows in Tasks and moves when the issue closes.">{pick("assignee", people, "Nobody yet")}</Row>
            <div className="grid grid-cols-2 gap-2"><Row label="Type">{pick("issueType", ["Task", "Bug"])}</Row><Row label="Priority">{pick("priority", PRIORITY)}</Row></div>
          </>
        ) : null}
        {kind === "Assign Lead" ? <Row label="Give the lead to">{pick("assignee", (catalog?.people ?? []), "Choose")}</Row> : null}
        {kind === "Update Lead" ? <Row label="New status">{pick("status", [["NEW", "New"], ["CONTACTED", "Contacted"], ["QUALIFIED", "Qualified"], ["DISQUALIFIED", "Disqualified"]], "Choose")}</Row> : null}
        {kind === "Change Deal Stage" ? <Row label="Move to">{pick("stage", catalog?.stages ?? [], "Choose")}</Row> : null}
        {kind === "Create Calendar Event" ? (
          <>
            <Row label="Title" hint={hint}>{text("subject", "Call {{lead.name}}")}</Row>
            <div className="grid grid-cols-2 gap-2"><Row label="In how many days">{number("dueInDays", 0, 365)}</Row><Row label="Hour (0 to 23)">{number("hour", 0, 23)}</Row></div>
          </>
        ) : null}
        {kind === "Send Email" ? (
          <>
            {catalog && !catalog.email_ready ? <p className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-xs text-foreground">Email isn’t set up on this server yet. You can build and test this, but not activate it.</p> : null}
            <Row label="Send from" hint={catalog?.mailbox ? "From the company mailbox, replies come back to the Inbox." : "To send from your company's own address, connect its mailbox on the Inbox page."}>
              {pick("sendFrom", [["orion", "ORION's address"], ...(catalog?.mailbox ? [["mailbox", `Company mailbox · ${catalog.mailbox}`] as [string, string]] : config.sendFrom === "mailbox" ? [["mailbox", "Company mailbox (not connected yet)"] as [string, string]] : [])])}
            </Row>
            <Row label="To" hint="An email address, or the name of someone here. For several, separate them with commas: each gets their own copy.">{text("to", "{{lead.email}}")}</Row>
            <Row label="Subject">{text("subject")}</Row>
            <Row label="Message" hint={hint}><textarea value={config.message ?? ""} onChange={(e) => set("message", e.target.value)} rows={7} className={area} /></Row>
          </>
        ) : null}
        {kind === "Send Slack Notification" ? (
          <>
            <Row label="Slack webhook address" hint="In Slack: Apps → Incoming Webhooks → choose the channel, then copy its address.">
              <input type="password" autoComplete="off" value={config.url === SAVED ? "" : config.url ?? ""} onChange={(e) => set("url", e.target.value)} placeholder={config.url === SAVED ? "Saved" : "https://hooks.slack.com/services/…"} className={field} />
              {config.url === SAVED ? savedNote : null}
            </Row>
            <Row label="Message" hint={hint}><textarea value={config.message ?? ""} onChange={(e) => set("message", e.target.value)} rows={4} className={area} /></Row>
          </>
        ) : null}
        {kind === "AI / Nova Action" ? (
          <>
            {catalog && !catalog.nova_ready ? <p className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-xs text-foreground">Nova isn’t set up on this server yet. You can build and test this, but not activate it.</p> : null}
            <Row label="What should Nova write?" hint="Later steps can use the result as {{nova.text}}."><textarea value={config.message ?? ""} onChange={(e) => set("message", e.target.value)} rows={5} placeholder="A short, friendly first email to this lead" className={area} /></Row>
          </>
        ) : null}
        {kind === "Ask Your Data" ? (
          <>
            {catalog && !catalog.nova_ready ? <p className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-xs text-foreground">Nova isn’t set up on this server yet. You can build this, but not run it.</p> : null}
            <Row label="What do you want to know?" hint="Nova looks it up in tasks, people, attendance, leave, sessions, sales, leads, contacts, the calendar and connected GitHub, with the access of the Admin who saves this automation. Later steps use the answer as {{data.answer}}.">
              <textarea value={config.question ?? ""} onChange={(e) => set("question", e.target.value)} rows={6} placeholder="What is overdue, who has it, and who is on leave today?" className={area} />
            </Row>
            <div className="flex flex-wrap gap-1.5">
              {QUESTIONS.map(([label, q]) => <button key={label} type="button" onClick={() => set("question", q)} className="rounded-md border border-border px-2 py-1 text-[11px] text-muted-foreground hover:border-primary/40 hover:text-foreground">{label}</button>)}
            </div>
          </>
        ) : null}
        {kind === "Post to Dashboard" ? (
          <>
            <Row label="Card title" hint="{{today}} becomes the date.">{text("cardTitle", "Report for {{today}}")}</Row>
            <Row label="Card text" hint={hint}><textarea value={config.message ?? ""} onChange={(e) => set("message", e.target.value)} rows={5} placeholder="{{data.answer}}" className={area} /></Row>
            <Row label="Who sees it" hint="It shows on their dashboard. Each run puts up a new card; earlier ones stay in its history.">{pick("audience", catalog?.audiences?.length ? catalog.audiences : AUDIENCES)}</Row>
          </>
        ) : null}
        {kind === "Mark Email" ? (
          <Row label="Mark the email as" hint="ORION's own note: the mailbox itself isn't changed, and anyone reading the inbox can undo it. Spam and dummy emails are set aside from the main list.">
            {pick("tag", [["spam", "Spam"], ["dummy", "Dummy or test message"], ["inbox", "A real email (keep in the inbox)"]])}
          </Row>
        ) : null}
        {kind === "Draft Email Reply" ? (
          <>
            <p className="rounded-lg border border-border bg-foreground/[0.03] px-3 py-2 text-xs text-muted-foreground">The reply is not sent. It waits in the Inbox until someone reads it and presses Send. Emails marked spam or dummy get no reply.</p>
            <Row label="What should the reply do?" hint="Nova writes the reply from the email, following this. Leave empty for a plain, polite answer.">
              <textarea value={config.guidance ?? ""} onChange={(e) => set("guidance", e.target.value)} rows={3} placeholder="Thank them, and say we will answer within one working day" className={area} />
            </Row>
            <Row label="Or use this exact text" hint={`Fill this in to skip Nova. ${hint}`}>
              <textarea value={config.message ?? ""} onChange={(e) => set("message", e.target.value)} rows={5} placeholder={"Hello {{email.name}},\n\nThanks for writing. We will get back to you shortly.\n\nRegards"} className={area} />
            </Row>
          </>
        ) : null}
        {kind === "HTTP Request" ? (
          <>
            <div className="grid grid-cols-[100px_1fr] gap-2"><Row label="Method">{pick("method", ["POST", "GET", "PUT", "PATCH", "DELETE"])}</Row><Row label="Address">{text("url", "https://…")}</Row></div>
            <Row label="Headers (JSON)" hint="Where API keys go. Stored encrypted and never shown again once saved.">
              <textarea value={config.headers === SAVED ? "" : config.headers ?? ""} onChange={(e) => set("headers", e.target.value)} rows={2} placeholder={config.headers === SAVED ? "Saved" : '{"Authorization": "Bearer …"}'} className={`${area} font-mono text-xs`} />
              {config.headers === SAVED ? savedNote : null}
            </Row>
            <Row label="Body (JSON)" hint={hint}><textarea value={config.body ?? ""} onChange={(e) => set("body", e.target.value)} rows={5} placeholder={'{"email": "{{lead.email}}"}'} className={`${area} font-mono text-xs`} /></Row>
          </>
        ) : null}
        {node.category === "action" ? (
          <Row label="If this step fails" hint="After its retries. A step that carries on is still shown as failed in the run.">
            {pick("onFail", [["stop", "Stop the run"], ["continue", "Carry on with the next step"]])}
          </Row>
        ) : null}
      </div>
      <footer className="flex items-center justify-between gap-2 border-t border-border p-3">
        <span className={cn("text-xs", ready ? "text-muted-foreground" : "text-warning")}>{ready ? "" : "Something is still missing"}</span>
        <button type="button" disabled={!title.trim()} onClick={() => onSave({ ...node, title: title.trim(), configured: ready, config })} className="orion-add-widget h-9 rounded-lg px-4 text-xs font-semibold disabled:opacity-50">Save step</button>
      </footer>
    </aside>
  );
}
