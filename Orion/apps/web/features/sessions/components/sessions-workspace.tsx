"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertTriangle, ArrowLeft, BarChart3, Building2, CalendarRange, CheckCircle2, ChevronLeft, ChevronRight, Flag, ListChecks, Plus, Trash2, UsersRound, X } from "lucide-react";
import { type BarPoint, Gauge, InsightCard, PillBars, StatCard, TargetBar } from "@/shared/components/insights";
import { readScoped, writeScoped } from "@/shared/lib/session-scope";
import { toast } from "sonner";

import { ADMIN, MANAGER, TEAM_LEAD, useMe } from "@/features/access/api";
import { TaskDialog } from "@/features/tasks/components/task-dialog";
import { shortDay, todayIso } from "@/features/tasks/api";
import { useTeams } from "@/features/team/api";
import { useConfirm } from "@/shared/components/ui/confirm-dialog";
import { EmptyState } from "@/shared/components/ui/empty-state";
import { friendlyError } from "@/shared/lib/friendly-error";
import { cn } from "@/shared/lib/utils";
import { useMonth, useSession, useSessionMutations, useSessions, type Progress, type Report, type SessionMember, type SessionTask, type WorkSession } from "../api";
import { FieldError } from "@/shared/components/ui/field-error";
import { SessionResources } from "./session-resources";
import { useFormValidation } from "@/shared/hooks/use-form-validation";
import { maxLength, required, rules } from "@/shared/lib/validators";

const percent = (n: number) => `${Math.round(n)}%`;

const field = "orion-glass-control mt-1.5 h-10 w-full rounded-lg px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-primary";
const HEALTH = {
  empty: { label: "No tasks yet", tone: "border-border text-muted-foreground" },
  on_track: { label: "On track", tone: "border-emerald-500/30 bg-emerald-500/10 text-emerald-500" },
  at_risk: { label: "At risk", tone: "border-red-500/30 bg-red-500/10 text-red-500" },
  complete: { label: "All done", tone: "border-emerald-500/30 bg-emerald-500/10 text-emerald-500" },
};
const STATE = { upcoming: "Starts soon", active: "Running", ended: "Ended, not closed", closed: "Closed" };
const KIND = { mid_week: "Mid-week check", week: "Week complete", final: "Session result" };
const addDays = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const reportName = (r: Pick<Report, "kind" | "week">) => (r.kind === "final" ? KIND.final : `Week ${r.week} · ${KIND[r.kind]}`);

export function Health({ progress }: { progress: Progress }) {
  const { label, tone } = HEALTH[progress.health];
  return <span className={cn("shrink-0 rounded-md border px-2 py-0.5 text-xs font-medium", tone)}>{label}</span>;
}

/** Whose session it is: a team's, or the whole company's by name. */
export function Owner({ session, link = false }: { session: WorkSession; link?: boolean }) {
  const company = useMe().data?.workspace_name;
  const look = "inline-flex items-center gap-1 rounded-md border border-border bg-foreground/[0.04] px-1.5 py-0.5 text-xs font-medium text-foreground";
  if (!session.team) return <span className={look}><Building2 className="h-3 w-3 text-primary" aria-hidden="true" />{company || "Whole company"}</span>;
  const body = <><UsersRound className="h-3 w-3 text-primary" aria-hidden="true" />{session.team.name} team</>;
  return link ? <Link href={`/team?id=${session.team.id}`} className={cn(look, "hover:border-primary/40")}>{body}</Link> : <span className={look}>{body}</span>;
}

/** Done, waiting for approval, and where the session should be by now. */
export function Bar({ progress, expected = true }: { progress: Progress; expected?: boolean }) {
  const review = progress.total ? (100 * progress.review) / progress.total : 0;
  return (
    <div>
      <div className="relative h-2.5 overflow-hidden rounded-full bg-foreground/10" role="img" aria-label={`${progress.percent}% done${progress.review ? `, ${progress.review} waiting for approval` : ""}${expected ? `, ${progress.expected}% expected by now` : ""}`}>
        <div className="absolute inset-y-0 left-0 bg-emerald-500" style={{ width: `${progress.percent}%` }} />
        <div className="absolute inset-y-0 bg-violet-500" style={{ left: `${progress.percent}%`, width: `${review}%` }} />
        {expected && progress.expected > 0 && progress.expected < 100 ? <div className="absolute inset-y-0 w-0.5 bg-foreground" style={{ left: `${progress.expected}%` }} /> : null}
      </div>
      <p className="mt-1.5 text-xs text-muted-foreground tabular-nums">
        <span className="font-medium text-foreground">{progress.done} of {progress.total} done</span>
        {progress.review ? ` · ${progress.review} in review` : ""}{progress.late ? <span className="text-destructive"> · {progress.late} overdue</span> : null}
        {expected && progress.total ? ` · ${progress.expected}% expected by now` : ""}
      </p>
    </div>
  );
}

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4" role="dialog" aria-modal="true" aria-label={title} onKeyDown={(e) => { if (e.key === "Escape") onClose(); }}>
      <button type="button" aria-label="Close" tabIndex={-1} onClick={onClose} className="absolute inset-0 bg-black/70 backdrop-blur-sm" />
      <div className="neon-panel relative z-10 max-h-[calc(100dvh-2rem)] w-full max-w-lg overflow-y-auto rounded-2xl p-5 shadow-floating">
        <header className="mb-4 flex items-start justify-between gap-3"><h2 className="text-base font-semibold text-foreground">{title}</h2>
          <button type="button" aria-label="Close" onClick={onClose} className="text-muted-foreground"><X className="h-4 w-4" /></button></header>
        {children}
      </div>
    </div>
  );
}

const LENGTHS = [[7, "1 week"], [14, "2 weeks"], [28, "4 weeks"]] as const;

function CreateDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (s: WorkSession) => void }) {
  const me = useMe().data;
  const teams = useTeams().data ?? [];
  const { create } = useSessionMutations();
  const [name, setName] = useState("");
  const [goal, setGoal] = useState("");
  const [team, setTeam] = useState("");
  const [start, setStart] = useState(todayIso());
  const [days, setDays] = useState(14);
  const [custom, setCustom] = useState(false);
  const end = addDays(start, Math.max(1, days) - 1);
  const weeks = Math.ceil(days / 7);
  // ORION's own red messages, like every other form (not the browser's pop-ups)
  const needsTeam = (me?.level ?? 0) < ADMIN;
  const v = useFormValidation({ name, team }, {
    name: rules(required("a name for the session"), maxLength(120, "The name")),
    team: (value: string) => (needsTeam && !value ? "Choose the team this session is for." : null),
  }, "session");
  const startsInPast = start < todayIso();
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!v.validateAll()) return;
    create.mutate({ name: name.trim(), goal: goal.trim() || null, team_id: team || null, starts_on: start, ends_on: end }, { onSuccess: (s) => { toast.success("Session created"); onCreated(s); } });
  }
  return (
    <Dialog title="New session" onClose={onClose}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <label className="block text-xs text-muted-foreground">Name<input autoFocus maxLength={120} value={name} onChange={(e) => setName(e.target.value)} {...v.field("name")} placeholder="e.g. Checkout improvements" className={cn(field, "aria-[invalid]:border-destructive/60")} /><FieldError id={v.errorId("name")} message={v.error("name")} /></label>
        <label className="block text-xs text-muted-foreground">Goal <span className="opacity-70">(optional)</span><input maxLength={2000} value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="What should be true at the end?" className={field} /></label>
        <label className="block text-xs text-muted-foreground">Team
          <select value={team} onChange={(e) => setTeam(e.target.value)} {...v.field("team")} className={cn(field, "aria-[invalid]:border-destructive/60")}>
            <option value="">{(me?.level ?? 0) >= ADMIN ? `${me?.workspace_name || "Whole company"} (everyone)` : "Choose a team"}</option>
            {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          <FieldError id={v.errorId("team")} message={v.error("team")} />
        </label>
        <fieldset>
          <legend className="text-xs text-muted-foreground">How long does it run?</legend>
          <div className="mt-1.5 flex flex-wrap gap-2">
            {LENGTHS.map(([n, label]) => <button key={n} type="button" aria-pressed={!custom && days === n} onClick={() => { setDays(n); setCustom(false); }} className={cn("h-9 rounded-lg border px-3 text-xs", !custom && days === n ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground")}>{label}</button>)}
            <button type="button" aria-pressed={custom} onClick={() => setCustom(true)} className={cn("h-9 rounded-lg border px-3 text-xs", custom ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground")}>Other</button>
            {custom ? <label className="flex items-center gap-2 text-xs text-muted-foreground"><input type="number" min={1} max={92} value={days} onChange={(e) => setDays(Math.min(92, Math.max(1, Number(e.target.value) || 1)))} aria-label="Number of days" className="orion-glass-control h-9 w-20 rounded-lg px-3 text-sm text-foreground" />days</label> : null}
          </div>
        </fieldset>
        <label className="block text-xs text-muted-foreground">Starts<input type="date" value={start} onChange={(e) => setStart(e.target.value || todayIso())} className={field} />
          {startsInPast ? <span className="mt-1 block text-warning">This start date has already passed ({shortDay(start)}). Check-ins for the weeks gone by won&apos;t be sent.</span> : null}
        </label>
        <p className="rounded-lg bg-foreground/5 px-3 py-2 text-xs text-muted-foreground">
          Runs {shortDay(start)} to {shortDay(end)}. You&apos;ll get {weeks === 1 ? (days > 3 ? "a mid-week check and a summary" : "a summary") : `a mid-week check and a summary for each of its ${weeks} weeks`}, then a final result.
        </p>
        {create.error ? <p role="alert" className="text-xs text-destructive">{friendlyError(create.error)}</p> : null}
        <footer className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg border border-border px-4 py-2 text-xs text-muted-foreground">Cancel</button>
          <button type="submit" disabled={create.isPending} className="orion-add-widget rounded-lg px-4 py-2 text-xs font-semibold disabled:opacity-60">{create.isPending ? "Creating…" : "Create session"}</button>
        </footer>
      </form>
    </Dialog>
  );
}

function CloseDialog({ session, others, onClose }: { session: WorkSession; others: WorkSession[]; onClose: () => void }) {
  const { close } = useSessionMutations();
  const [target, setTarget] = useState("");
  const left = session.progress.total - session.progress.done;
  return (
    <Dialog title={`Close ${session.name}?`} onClose={onClose}>
      <p className="text-sm text-muted-foreground">The result is saved as it stands now: {session.progress.percent}% done. You can&apos;t reopen a closed session.</p>
      {left ? (
        <label className="mt-4 block text-xs text-muted-foreground">{left} unfinished {left === 1 ? "task goes" : "tasks go"} to
          <select value={target} onChange={(e) => setTarget(e.target.value)} className={field}><option value="">The task list, without a session</option>{others.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        </label>
      ) : null}
      {close.error ? <p role="alert" className="mt-3 text-xs text-destructive">{friendlyError(close.error)}</p> : null}
      <footer className="mt-5 flex justify-end gap-2">
        <button type="button" onClick={onClose} className="rounded-lg border border-border px-4 py-2 text-xs text-muted-foreground">Keep it open</button>
        <button type="button" disabled={close.isPending} onClick={() => close.mutate({ id: session.id, carry_to: target || null }, { onSuccess: () => { toast.success("Session closed"); onClose(); } })} className="orion-add-widget rounded-lg px-4 py-2 text-xs font-semibold disabled:opacity-60">Close session</button>
      </footer>
    </Dialog>
  );
}

function TaskList({ title, tasks, tone }: { title: string; tasks: SessionTask[]; tone?: string }) {
  if (!tasks.length) return null;
  return (
    <div className="min-w-0"><h4 className={cn("text-xs font-semibold text-foreground", tone)}>{title}</h4>
      <ul className="mt-1.5 space-y-1">{tasks.map((t) => <li key={t.id} className="flex justify-between gap-3 text-xs text-muted-foreground"><span className="min-w-0 break-words">{t.title}</span><span className="shrink-0 opacity-80">{t.assignee ?? "Nobody"}</span></li>)}</ul>
    </div>
  );
}

export function ReportCard({ report, open }: { report: Report; open: boolean }) {
  return (
    <details open={open} className="orion-panel p-4">
      <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <span className="font-semibold text-foreground">{reportName(report)}</span>
        <span className="text-xs text-muted-foreground">as of {shortDay(report.as_of)}</span>
        <span className="ml-auto text-sm font-semibold text-foreground tabular-nums">{report.percent}%</span><Health progress={report} />
      </summary>
      <div className="mt-3 space-y-4">
        <p className="text-sm text-muted-foreground">{report.summary}</p>
        <Bar progress={report} />
        <div className="grid gap-4 md:grid-cols-3">
          <TaskList title={report.kind === "final" ? "Finished" : "Finished this week"} tasks={report.finished} />
          <TaskList title="Overdue" tasks={report.late_tasks} tone="text-destructive" />
          <TaskList title={report.kind === "final" ? "Not finished" : "Still to do"} tasks={report.next_tasks} />
        </div>
      </div>
    </details>
  );
}

const initials = (name: string) => name.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "?";
const SHOWN = 12;

/** The team running the session and the people in it, with what each one has. */
function TeamPanel({ session, members }: { session: WorkSession; members: SessionMember[] }) {
  const me = useMe().data;
  const teams = useTeams().data ?? [];
  const { update } = useSessionMutations();
  const confirm = useConfirm();
  const [all, setAll] = useState(false);
  const busy = members.filter((m) => m.tasks > 0).length;
  const canChoose = session.can_manage && session.state !== "closed";
  const company = me?.workspace_name || "Whole company";
  async function choose(teamId: string) {
    const next = teams.find((t) => t.id === teamId);
    const ok = await confirm(next
      ? { title: `Give this session to the ${next.name} team?`, description: `Only people in the ${next.name} team, and Owners and Admins, will be able to open it, its tasks and its documents.`, confirmLabel: "Change team" }
      : { title: "Open this session to the whole company?", description: "Everyone in the company will be able to open it, and work can go to anyone.", confirmLabel: "Open to everyone" });
    if (!ok) return;
    update.mutate({ id: session.id, team_id: teamId || null }, {
      onSuccess: () => toast.success(next ? `Only the ${next.name} team can open it now` : "Open to the whole company"),
      onError: (e) => toast.error(friendlyError(e)),
    });
  }
  const shown = all ? members : members.slice(0, SHOWN);
  return (
    <section className="orion-panel p-4" aria-labelledby="session-team-title">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h2 id="session-team-title" className="text-sm font-semibold text-foreground">{session.team ? "Team" : "Who's in it"}</h2>
          <Owner session={session} link />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-xs text-muted-foreground tabular-nums">
            {members.length} {members.length === 1 ? "person" : "people"}{busy ? ` · ${busy} with tasks` : ""}
          </p>
          {canChoose ? (
            <label className="flex items-center gap-2 text-xs text-muted-foreground">Who can open it
              <select value={session.team?.id ?? ""} disabled={update.isPending} onChange={(e) => choose(e.target.value)} className="orion-glass-control h-8 rounded-lg px-2 text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60">
                {(me?.level ?? 0) >= ADMIN || !session.team ? <option value="" disabled={(me?.level ?? 0) < ADMIN}>{company} (everyone)</option> : null}
                {teams.map((t) => <option key={t.id} value={t.id}>{t.name} team only</option>)}
              </select>
            </label>
          ) : null}
        </div>
      </header>
      <p className="mt-1 text-xs text-muted-foreground">
        {session.team
          ? `Only people in the ${session.team.name} team, and Owners and Admins, can open this session, its tasks and its documents.`
          : "A company-wide session: everyone can open it, and work can go to anyone."}
      </p>
      {members.length ? (
        <ul className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((m) => (
            <li key={m.id} className="flex min-w-0 items-center gap-2.5 rounded-xl border border-border bg-foreground/[0.02] px-3 py-2">
              <span aria-hidden="true" className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-full border text-xs font-semibold", m.role === "lead" ? "border-primary/40 bg-primary/15 text-primary" : "border-border bg-foreground/[0.05] text-foreground")}>{initials(m.name)}</span>
              <span className="min-w-0 flex-1">
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate text-sm text-foreground">{m.name}{m.id === me?.user_id ? <span className="text-muted-foreground"> (you)</span> : null}</span>
                  {m.role === "lead" ? <span className="shrink-0 rounded border border-primary/30 bg-primary/10 px-1.5 text-[10px] font-semibold uppercase tracking-wide text-primary">Lead</span> : null}
                </span>
                <span className="block text-xs text-muted-foreground tabular-nums">{m.tasks ? `${m.done} of ${m.tasks} ${m.tasks === 1 ? "task" : "tasks"} done` : "No tasks yet"}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : <p className="mt-3 text-xs text-muted-foreground">Nobody is in this team yet. Add people on the Team page.</p>}
      {members.length > SHOWN ? (
        <button type="button" onClick={() => setAll((v) => !v)} className="mt-3 text-xs text-primary hover:underline">{all ? "Show fewer" : `Show all ${members.length}`}</button>
      ) : null}
    </section>
  );
}

function Detail({ id, all, onBack }: { id: string; all: WorkSession[]; onBack: () => void }) {
  const { data: s, isLoading, isError, error, refetch } = useSession(id);
  const me = useMe().data;
  const { remove } = useSessionMutations();
  const confirm = useConfirm();
  const [adding, setAdding] = useState(false);
  const [closing, setClosing] = useState(false);
  const back = <button type="button" onClick={onBack} className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"><ArrowLeft className="h-3.5 w-3.5" />All sessions</button>;
  if (isLoading) return <div className="space-y-3">{back}<div className="orion-panel h-64 animate-pulse" aria-busy="true" /></div>;
  if (isError || !s) return <div className="space-y-3">{back}<div role="alert" className="orion-panel p-6 text-center text-sm text-muted-foreground">{friendlyError(error)} <button type="button" onClick={() => refetch()} className="text-primary">Try again</button></div></div>;
  const reports = [...(s.reports ?? [])].reverse();
  async function onDelete() {
    if (!s || !(await confirm({ title: `Delete ${s.name}?`, description: "Its tasks stay on the task list.", confirmLabel: "Delete" }))) return;
    remove.mutate(s.id, { onSuccess: () => { toast.success("Session deleted"); onBack(); }, onError: (e) => toast.error(friendlyError(e)) });
  }
  return (
    <div className="space-y-4">
      {back}
      <header data-nova-id={s.id} className="flex flex-wrap items-start justify-between gap-3 rounded-xl">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5"><h1 className="text-2xl font-semibold tracking-tight text-foreground">{s.name}</h1><Health progress={s.progress} /></div>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground"><Owner session={s} link /> {shortDay(s.starts_on)} to {shortDay(s.ends_on)} · {s.days} days · {STATE[s.state]}</p>
          {s.goal ? <p className="mt-2 max-w-prose text-sm text-foreground">{s.goal}</p> : null}
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={`/tasks?session=${s.id}`} className="orion-glass-control flex h-8 items-center rounded-lg px-3 text-xs">Open tasks</Link>
          {s.state !== "closed" && (me?.level ?? 1) >= TEAM_LEAD ? <button type="button" onClick={() => setAdding(true)} className="orion-add-widget flex h-8 items-center gap-2 rounded-lg px-3 text-xs font-semibold"><Plus className="h-3.5 w-3.5" />Add task</button> : null}
          {s.can_manage && (s.state === "active" || s.state === "ended") ? <button type="button" onClick={() => setClosing(true)} className="orion-glass-control flex h-8 items-center gap-2 rounded-lg px-3 text-xs"><Flag className="h-3.5 w-3.5" />Close session</button> : null}
          {s.can_manage && s.state === "upcoming" ? <button type="button" onClick={onDelete} className="orion-glass-control flex h-8 items-center gap-2 rounded-lg px-3 text-xs text-destructive"><Trash2 className="h-3.5 w-3.5" />Delete</button> : null}
        </div>
      </header>

      <div className={cn("grid gap-3", s.progress.people?.length && "xl:grid-cols-[3fr_2fr]")}>
        <section className="orion-panel p-4">
          <div className="mb-3 flex items-baseline justify-between"><h2 className="text-sm font-semibold text-foreground">{s.state === "closed" ? "Result" : "Right now"}</h2><span className="text-2xl font-semibold text-foreground tabular-nums">{s.progress.percent}%</span></div>
          <Bar progress={s.progress} expected={s.state === "active"} />
          {s.progress.added_later ? <p className="mt-2 text-xs text-muted-foreground">{s.progress.added_later} of these {s.progress.added_later === 1 ? "was" : "were"} added after the session started.</p> : null}
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <TaskList title="Overdue" tasks={s.progress.late_tasks} tone="text-destructive" />
            <TaskList title="Still to do" tasks={s.progress.next_tasks} />
          </div>
        </section>
        {s.progress.people?.length ? (
          <section className="orion-panel p-4"><h2 className="text-sm font-semibold text-foreground">By person</h2>
            <table className="mt-2 w-full text-sm">
              <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1.5 font-medium">Name</th><th className="py-1.5 text-right font-medium">Done</th><th className="py-1.5 text-right font-medium">Overdue</th></tr></thead>
              <tbody className="divide-y divide-border">{s.progress.people.map((p) => <tr key={p.id ?? "none"} className="tabular-nums"><td className="py-2 text-foreground">{p.name}</td><td className="py-2 text-right text-muted-foreground">{p.done} of {p.total}</td><td className={cn("py-2 text-right text-muted-foreground", p.late > 0 && "font-medium text-destructive")}>{p.late}</td></tr>)}</tbody>
            </table>
          </section>
        ) : null}
      </div>

      {s.members ? <TeamPanel session={s} members={s.members} /> : null}

      <SessionResources sessionId={s.id} />

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-foreground">Reports</h2>
        {s.next_report ? <p className="text-xs text-muted-foreground">Next: {reportName(s.next_report)}, saved after {shortDay(s.next_report.as_of)} ends.</p> : null}
        {reports.map((r, i) => <ReportCard key={`${r.kind}-${r.week}`} report={r} open={i === 0} />)}
        {!reports.length ? <p className="text-xs text-muted-foreground">None yet. Reports are saved automatically and never change afterwards.</p> : null}
      </section>
      {adding ? <TaskDialog sessionId={s.id} onClose={() => setAdding(false)} /> : null}
      {closing ? <CloseDialog session={s} others={all.filter((o) => o.id !== s.id && o.can_manage && o.state !== "closed")} onClose={() => setClosing(false)} /> : null}
    </div>
  );
}

function MonthView({ onOpen }: { onOpen: (id: string) => void }) {
  const [month, setMonth] = useState(todayIso().slice(0, 7));
  const { data, isLoading, isError, error } = useMonth(month);
  const shift = (n: number) => { const [y, m] = month.split("-").map(Number); setMonth(new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7)); };
  const total = (key: "due" | "done" | "on_time" | "late" | "missed") => (data?.weeks ?? []).reduce((sum, w) => sum + w[key], 0);
  const peak = Math.max(1, ...(data?.weeks ?? []).map((w) => Math.max(w.done, w.due)));
  return (
    <section className="orion-panel p-4">
      <header className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-foreground">{new Date(`${month}-01T00:00`).toLocaleDateString("en-IN", { month: "long", year: "numeric" })}</h2>
        <div className="flex gap-1"><button type="button" aria-label="Previous month" onClick={() => shift(-1)} className="grid h-8 w-8 place-items-center rounded-lg border border-border"><ChevronLeft className="h-4 w-4" /></button><button type="button" aria-label="Next month" onClick={() => shift(1)} className="grid h-8 w-8 place-items-center rounded-lg border border-border"><ChevronRight className="h-4 w-4" /></button></div>
      </header>
      {isLoading ? <div className="mt-3 h-40 animate-pulse rounded-lg bg-foreground/5" aria-busy="true" /> : isError ? <p role="alert" className="mt-3 text-xs text-destructive">{friendlyError(error)}</p> : data ? (
        <>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[34rem] text-sm">
              <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1.5 font-medium">Week</th><th className="w-2/5 py-1.5 font-medium">Finished</th><th className="py-1.5 text-right font-medium">Due</th><th className="py-1.5 text-right font-medium">In time</th><th className="py-1.5 text-right font-medium">Late</th><th className="py-1.5 text-right font-medium">Missed</th></tr></thead>
              <tbody className="divide-y divide-border tabular-nums">
                {data.weeks.map((w) => (
                  <tr key={w.starts_on}><td className="whitespace-nowrap py-2 text-foreground">{shortDay(w.starts_on)} – {shortDay(w.ends_on)}</td>
                    <td className="py-2"><span className="flex items-center gap-2"><span className="h-2 rounded-full bg-emerald-500" style={{ width: `${(75 * w.done) / peak}%` }} /><span className="text-xs text-foreground">{w.done}</span></span></td>
                    <td className="py-2 text-right text-muted-foreground">{w.due}</td><td className="py-2 text-right text-muted-foreground">{w.on_time}</td><td className="py-2 text-right text-muted-foreground">{w.late}</td><td className={cn("py-2 text-right text-muted-foreground", w.missed > 0 && "font-medium text-destructive")}>{w.missed}</td></tr>
                ))}
              </tbody>
              <tfoot><tr className="border-t border-border font-medium tabular-nums text-foreground"><td className="py-2">Month</td><td className="py-2 text-xs">{total("done")}</td><td className="py-2 text-right">{total("due")}</td><td className="py-2 text-right">{total("on_time")}</td><td className="py-2 text-right">{total("late")}</td><td className="py-2 text-right">{total("missed")}</td></tr></tfoot>
            </table>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">Missed: past the due date and not handed in.</p>
          {data.sessions.length ? <ul className="mt-3 divide-y divide-border border-t border-border">{data.sessions.map((s) => <li key={s.id}><button type="button" onClick={() => onOpen(s.id)} className="flex w-full items-center justify-between gap-3 py-2.5 text-left text-sm text-foreground hover:text-primary"><span className="min-w-0 truncate">{s.name}</span><span className="shrink-0 text-xs text-muted-foreground tabular-nums">{shortDay(s.starts_on)} – {shortDay(s.ends_on)} · {s.progress.percent}%</span></button></li>)}</ul> : null}
        </>
      ) : null}
    </section>
  );
}

export function SessionsWorkspace() {
  const router = useRouter();
  const id = useSearchParams().get("id");
  const me = useMe().data;
  const { data, isLoading, isError, error, refetch } = useSessions();
  const [creating, setCreating] = useState(false);
  // The charts can be put away: this is a working page first.
  const [showInsights, setShowInsights] = useState(() => readScoped("sessions-insights", true));
  function toggleInsights() {
    setShowInsights((shown) => {
      writeScoped("sessions-insights", !shown);
      return !shown;
    });
  }
  const open = (next: string | null) => router.push(next ? `/sessions?id=${next}` : "/sessions");
  const sessions = data ?? [];
  const canCreate = (me?.level ?? 1) >= MANAGER;
  if (id) return <Detail key={id} id={id} all={sessions} onBack={() => open(null)} />;
  const running = sessions.filter((s) => s.state !== "closed");
  const closed = sessions.filter((s) => s.state === "closed");
  // The page's numbers, from the sessions that are not closed.
  const atRisk = running.filter((s) => s.progress.health === "at_risk").length;
  const upcoming = running.filter((s) => s.state === "upcoming").length;
  const tasksTotal = running.reduce((sum, s) => sum + s.progress.total, 0);
  const tasksDone = running.reduce((sum, s) => sum + s.progress.done, 0);
  const tasksLate = running.reduce((sum, s) => sum + s.progress.late, 0);
  // Comparing progress needs at least two sessions; one is already shown by its own bar.
  const chartable = running.length >= 2;
  const charted = running.toSorted((a, b) => b.progress.percent - a.progress.percent).slice(0, 12);
  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-2xl font-semibold tracking-tight text-foreground">Sessions</h1><p className="mt-1 text-sm text-muted-foreground">Plan work for a set number of days, then see how it went at mid-week, each week and at the end.</p></div>
        <div className="flex flex-wrap items-center gap-2">
          {chartable ? <button type="button" onClick={toggleInsights} aria-pressed={showInsights} title={showInsights ? "Hide the charts" : "Show the charts"} className="orion-glass-control flex h-10 items-center gap-2 rounded-xl px-3.5 text-sm font-medium text-foreground"><BarChart3 className="h-4 w-4 text-muted-foreground" />{showInsights ? "Hide insights" : "Show insights"}</button> : null}
          {canCreate ? <button type="button" onClick={() => setCreating(true)} className="orion-add-widget flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold text-primary-foreground transition hover:brightness-110 active:scale-[0.98]"><Plus className="h-4 w-4" />New session</button> : null}
        </div>
      </header>
      {!isLoading && !isError && sessions.length ? (
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Session numbers">
          <StatCard icon={CalendarRange} label="Running" value={(running.length - upcoming).toLocaleString()} caption={upcoming ? `${upcoming} more starting soon` : "None waiting to start"} info="Sessions under way or ended and not yet closed." />
          <StatCard icon={AlertTriangle} label="At risk" value={atRisk.toLocaleString()} caption={atRisk ? "Behind where they should be" : "All on track"} info="Sessions whose finished work is behind the working days gone." />
          <StatCard icon={ListChecks} label="Tasks done" value={tasksTotal ? `${tasksDone.toLocaleString()} / ${tasksTotal.toLocaleString()}` : "—"} caption={tasksLate ? `${tasksLate.toLocaleString()} late` : "None late"} info="Finished tasks out of all tasks in the sessions that are not closed." />
          <StatCard icon={CheckCircle2} label="Closed" value={closed.length.toLocaleString()} caption="Finished and closed" info="Sessions that have been closed." />
        </section>
      ) : null}
      {chartable && showInsights && !isLoading && !isError ? (
        <section className="grid gap-4 xl:grid-cols-[minmax(0,2.2fr)_minmax(300px,1fr)]" aria-label="Session insights">
          <InsightCard title="Progress by session" subtitle={running.length > charted.length ? `The ${charted.length} furthest along of ${running.length}` : "Share of each session's tasks that are done"}>
            <PillBars
              data={charted.map<BarPoint>((s) => ({ label: s.name, title: s.name, value: s.progress.percent, note: `${s.progress.done} of ${s.progress.total} done${s.progress.late ? ` · ${s.progress.late} late` : ""}` }))}
              format={percent}
              max={100}
              height={236}
              ariaLabel="How far along each session is"
              onSelect={(_, index) => open(charted[index].id)}
            />
          </InsightCard>
          <InsightCard title="Overall" subtitle="Sessions that are not closed" bodyClassName="flex flex-col justify-between gap-5 px-5 pb-5 pt-2">
            <Gauge share={tasksTotal ? tasksDone / tasksTotal : null} value={tasksTotal ? `${Math.round((100 * tasksDone) / tasksTotal)}%` : "—"} label={tasksTotal ? "Tasks done" : "No tasks added yet"} />
            <TargetBar label="On track" value={(running.length - atRisk).toLocaleString()} targetLabel="Sessions" target={running.length.toLocaleString()} share={running.length ? (running.length - atRisk) / running.length : null} />
          </InsightCard>
        </section>
      ) : null}
      {isLoading ? <div className="orion-panel h-40 animate-pulse" aria-busy="true" />
        : isError ? <div role="alert" className="orion-panel p-6 text-center text-sm text-muted-foreground">{friendlyError(error)} <button type="button" onClick={() => refetch()} className="text-primary">Try again</button></div>
        : !running.length ? <EmptyState icon={CalendarRange} title="No session is running" description={canCreate ? "Create one, then add the tasks it should finish." : "Your manager hasn't started one for your team."} action={canCreate ? { label: "New session", onClick: () => setCreating(true) } : undefined} />
        : (
          <ul className="grid gap-4 lg:grid-cols-2">
            {running.map((s) => (
              <li key={s.id}><button type="button" onClick={() => open(s.id)} className="orion-panel orion-panel-hover w-full rounded-[20px] p-5 text-left transition">
                <span className="flex items-start justify-between gap-3"><span className="min-w-0"><span className="block truncate text-sm font-semibold text-foreground">{s.name}</span><span className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground"><Owner session={s} /> {shortDay(s.starts_on)} – {shortDay(s.ends_on)} · {STATE[s.state]}</span></span><Health progress={s.progress} /></span>
                <span className="mt-3 block"><Bar progress={s.progress} expected={s.state === "active"} /></span>
              </button></li>
            ))}
          </ul>
        )}
      <MonthView onOpen={open} />
      {closed.length ? (
        <section className="orion-panel rounded-[20px] p-5"><h2 className="text-[15px] font-semibold text-foreground">Closed sessions</h2>
          <ul className="mt-1 divide-y divide-border">{closed.map((s) => <li key={s.id}><button type="button" onClick={() => open(s.id)} className="flex w-full items-center justify-between gap-3 py-2.5 text-left text-sm text-foreground hover:text-primary"><span className="min-w-0 truncate">{s.name} <Owner session={s} /></span><span className="shrink-0 text-xs text-muted-foreground tabular-nums">{shortDay(s.ends_on)} · {s.progress.percent}% done</span></button></li>)}</ul>
        </section>
      ) : null}
      {creating ? <CreateDialog onClose={() => setCreating(false)} onCreated={(s) => { setCreating(false); open(s.id); }} /> : null}
    </div>
  );
}
