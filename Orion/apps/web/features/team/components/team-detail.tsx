"use client";

import { useState } from "react";
import Link from "next/link";
import { AlarmClock, ArrowLeft, CheckCircle2, ClipboardList, Eye, Flame, Plus, Star, UsersRound } from "lucide-react";

import { LevelBadge } from "@/features/access/components/level-badge";
import { useTasks, type ApiTask } from "@/features/crm/api";
import { useSession, useSessions, type WorkSession } from "@/features/sessions/api";
import { PerformanceProfile } from "@/features/sessions/components/performance-section";
import { Bar, Health, Owner, ReportCard } from "@/features/sessions/components/sessions-workspace";
import { isLate, shortDay, todayIso } from "@/features/tasks/api";
import { TaskDialog } from "@/features/tasks/components/task-dialog";
import { Counts, TaskList, byUrgency, workCounts } from "@/features/tasks/components/team-groups";
import { PriorityBadge, priorityMeta } from "@/features/tasks/priority";
import { ADMIN, useCan, useMe } from "@/features/access/api";
import { Avatar, AvatarFallback } from "@/shared/components/ui/avatar";
import { EmptyState } from "@/shared/components/ui/empty-state";
import { StatCard } from "@/shared/components/insights";
import { friendlyError } from "@/shared/lib/friendly-error";
import { cn, getInitials } from "@/shared/lib/utils";
import type { Team, TeamMember } from "../api";
import { TeamAccessPanel } from "./team-access";

const open = (t: ApiTask) => t.stage !== "done";

const plus = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/** Work along the calendar, each item coloured by its priority (P0 red to P3 green):
 *  what is coming up by due date, or what was delivered by when it was finished. */
function Timeline({ tasks, who = true }: { tasks: ApiTask[]; who?: boolean }) {
  const [side, setSide] = useState<"next" | "done">("next");
  const today = todayIso();
  const week = plus(today, 7), fortnight = plus(today, 14);
  const groups = side === "next"
    ? [
        { label: "Late", rows: tasks.filter(isLate) },
        { label: "Due this week", rows: tasks.filter((t) => open(t) && !isLate(t) && t.due_date && t.due_date <= week) },
        { label: "Due next week", rows: tasks.filter((t) => open(t) && t.due_date && t.due_date > week && t.due_date <= fortnight) },
        { label: "Later", rows: tasks.filter((t) => open(t) && t.due_date && t.due_date > fortnight) },
        { label: "No due date", rows: tasks.filter((t) => open(t) && !t.due_date) },
      ].map((g) => ({ ...g, rows: g.rows.sort((x, y) => (x.due_date ?? "9999").localeCompare(y.due_date ?? "9999") || byUrgency(x, y)) }))
    : [
        { label: "Last 7 days", rows: tasks.filter((t) => !open(t) && (t.completed_at ?? "").slice(0, 10) > plus(today, -7)) },
        { label: "Last 30 days", rows: tasks.filter((t) => !open(t) && (t.completed_at ?? "").slice(0, 10) <= plus(today, -7) && (t.completed_at ?? "").slice(0, 10) > plus(today, -30)) },
        { label: "Earlier", rows: tasks.filter((t) => !open(t) && (t.completed_at ?? "").slice(0, 10) <= plus(today, -30)) },
      ].map((g) => ({ ...g, rows: g.rows.sort((x, y) => (y.completed_at ?? "").localeCompare(x.completed_at ?? "")) }));
  const shown = groups.filter((g) => g.rows.length);
  return (
    <section className="orion-panel p-4" aria-label="Timeline">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div><h2 className="text-sm font-semibold text-foreground">Timeline</h2><p className="text-xs text-muted-foreground">Colour shows priority: P0 red, P1 orange, P2 amber, P3 green.</p></div>
        <div className="flex items-center gap-1 rounded-full border border-border/70 bg-foreground/[0.03] p-1" role="group" aria-label="Show">
          {([["next", "Coming up"], ["done", "Delivered"]] as const).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={side === id} onClick={() => setSide(id)} className={cn("flex h-7 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition", side === id ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground")}>{side === id ? <span className="h-1 w-1 rounded-full bg-current" aria-hidden="true" /> : null}{label}</button>
          ))}
        </div>
      </header>
      {shown.length ? (
        <ol className="mt-3 space-y-4">
          {shown.map((g) => (
            <li key={g.label}>
              <h3 className={cn("mb-1.5 text-xs font-semibold", g.label === "Late" ? "text-destructive" : "text-muted-foreground")}>{g.label} · {g.rows.length}</h3>
              <ol className="relative ml-1.5 space-y-2 border-l border-border pl-4">
                {g.rows.slice(0, 12).map((t) => (
                  <li key={t.id} className="relative">
                    <span aria-hidden="true" className="absolute -left-[1.3rem] top-1.5 h-2.5 w-2.5 rounded-full ring-2 ring-background" style={{ background: priorityMeta(t.priority).color }} />
                    <Link href={`/tasks?task=${t.id}`} className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm hover:text-primary">
                      <span className="w-16 shrink-0 text-xs tabular-nums text-muted-foreground">{side === "next" ? (t.due_date ? shortDay(t.due_date) : "—") : t.completed_at ? shortDay(t.completed_at.slice(0, 10)) : "—"}</span>
                      <PriorityBadge priority={t.priority} />
                      <span className="min-w-0 flex-1 basis-40 truncate text-foreground">{t.title}</span>
                      {who ? <span className="text-xs text-muted-foreground">{t.assignee_name ?? "Nobody yet"}</span> : null}
                      {side === "done" && t.timeliness ? <span className={cn("text-xs", t.timeliness === "late" ? "text-destructive" : "text-success")}>{t.timeliness === "late" ? "Late" : t.timeliness === "early" ? "Early" : "On time"}</span> : null}
                    </Link>
                  </li>
                ))}
                {g.rows.length > 12 ? <li className="text-xs text-muted-foreground">{g.rows.length - 12} more</li> : null}
              </ol>
            </li>
          ))}
        </ol>
      ) : <p className="py-3 text-xs text-muted-foreground">{side === "next" ? "Nothing open." : "Nothing delivered yet."}</p>}
    </section>
  );
}

/** Open and delivered work, a tab each. */
function WorkTabs({ tasks, title, who = true, action }: { tasks: ApiTask[]; title: string; who?: boolean; action?: React.ReactNode }) {
  const [side, setSide] = useState<"open" | "done">("open");
  const live = tasks.filter(open), done = tasks.filter((t) => !open(t));
  return (
    <section className="orion-panel p-4" aria-label={title}>
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-foreground">{title}</h2>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 rounded-full border border-border/70 bg-foreground/[0.03] p-1" role="group" aria-label="Show">
            {([["open", `Assigned · ${live.length}`], ["done", `Delivered · ${done.length}`]] as const).map(([id, label]) => (
              <button key={id} type="button" aria-pressed={side === id} onClick={() => setSide(id)} className={cn("flex h-7 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition", side === id ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground")}>{side === id ? <span className="h-1 w-1 rounded-full bg-current" aria-hidden="true" /> : null}{label}</button>
            ))}
          </div>
          {action}
        </div>
      </header>
      <div className="mt-2">
        {side === "open" ? <TaskList tasks={live} who={who} limit={10} empty="Nothing open." /> : <TaskList tasks={done} who={who} delivered limit={10} empty="Nothing delivered yet." />}
      </div>
    </section>
  );
}

/** One member's work inside the team: what they have now and what they delivered. */
function MemberWork({ member, tasks, onOpen }: { member: TeamMember; tasks: ApiTask[]; onOpen: () => void }) {
  return (
    <article className="rounded-xl border border-border p-3">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 basis-48 items-center gap-2.5 text-left hover:text-primary">
          <Avatar className="h-8 w-8"><AvatarFallback className="text-xs">{getInitials(member.name)}</AvatarFallback></Avatar>
          <span className="min-w-0 truncate text-sm font-semibold text-foreground">{member.name}</span>
          {member.role === "lead" ? <span className="flex items-center gap-1 rounded-md border border-amber-500/25 bg-amber-500/10 px-1.5 py-0.5 text-xs text-amber-400"><Star className="h-2.5 w-2.5 fill-current" aria-hidden="true" />Lead</span> : null}
          <LevelBadge level={member.level} />
        </button>
        <Counts tasks={tasks} />
      </header>
      <div className="mt-2 grid gap-x-6 md:grid-cols-2">
        <div><h3 className="text-xs font-medium text-muted-foreground">Assigned</h3><TaskList tasks={tasks.filter(open)} who={false} limit={4} empty="Nothing open." /></div>
        <div><h3 className="text-xs font-medium text-muted-foreground">Delivered</h3><TaskList tasks={tasks.filter((t) => !open(t))} who={false} delivered limit={4} empty="Nothing delivered yet." /></div>
      </div>
    </article>
  );
}

/** A session's progress now, with its saved mid-week and weekly reports. */
function SessionBlock({ session }: { session: WorkSession }) {
  const { data, isLoading, isError, error } = useSession(session.id);
  const s = data ?? session;
  const reports = [...(data?.reports ?? [])].reverse();
  return (
    <section className="space-y-2" aria-label={s.name}>
      <div className="orion-panel p-4">
        <header className="mb-3 flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0"><Link href={`/sessions?id=${s.id}`} className="text-sm font-semibold text-foreground hover:text-primary">{s.name}</Link>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground"><Owner session={s} /> {shortDay(s.starts_on)} – {shortDay(s.ends_on)}</p></div>
          <div className="flex items-center gap-2"><span className="text-lg font-semibold text-foreground tabular-nums">{s.progress.percent}%</span><Health progress={s.progress} /></div>
        </header>
        <Bar progress={s.progress} expected={s.state === "active"} />
      </div>
      {isLoading ? <div className="orion-panel h-16 animate-pulse" aria-busy="true" /> : isError ? <p role="alert" className="text-xs text-destructive">{friendlyError(error)}</p>
        : reports.length ? reports.map((r, i) => <ReportCard key={`${r.kind}-${r.week}`} report={r} open={i === 0} />)
        : <p className="px-1 text-xs text-muted-foreground">No reports yet.{data?.next_report ? ` The first is saved after ${shortDay(data.next_report.as_of)} ends.` : ""}</p>}
    </section>
  );
}

function Member({ member, tasks, onBack, team }: { member: TeamMember; tasks: ApiTask[]; onBack: () => void; team: Team }) {
  const me = useMe().data?.user_id;
  const inSession = tasks.filter((t) => t.session_id && open(t)).length;
  return (
    <div className="space-y-3">
      <button type="button" onClick={onBack} className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"><ArrowLeft className="h-3.5 w-3.5" />{team.name}</button>
      <header className="flex items-center gap-3">
        <Avatar className="h-11 w-11"><AvatarFallback>{getInitials(member.name)}</AvatarFallback></Avatar>
        <div className="min-w-0"><h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold tracking-tight text-foreground">{member.name}<LevelBadge level={member.level} /></h1><p className="truncate text-xs text-muted-foreground">{member.email} · {member.role === "lead" ? "leads" : "member of"} {team.name}</p></div>
      </header>
      {team.can_see_work || member.id === me ? (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard icon={ClipboardList} label="Open tasks" value={tasks.filter(open).length.toLocaleString()} caption={`${inSession} in a session`} info="Tasks given to this person that aren't finished." />
            <StatCard icon={AlarmClock} label="Late" value={tasks.filter(isLate).length.toLocaleString()} caption="Past the due date" info="Open tasks whose due date has passed." />
            <StatCard icon={Eye} label="In review" value={tasks.filter((t) => t.stage === "review").length.toLocaleString()} caption="Waiting for approval" info="Tasks handed in and waiting for someone to approve them." />
            <StatCard icon={CheckCircle2} label="Finished" value={tasks.filter((t) => !open(t)).length.toLocaleString()} caption="All time" info="Tasks this person has completed, all time." />
          </div>
          <WorkTabs tasks={tasks} title="Their work" who={false} />
          <Timeline tasks={tasks} who={false} />
        </>
      ) : null}
      {member.performance ? <section className="space-y-2"><h2 className="pt-2 text-sm font-semibold text-foreground">Performance</h2><PerformanceProfile id={member.id === me ? "me" : member.id} /></section>
        : <p className="text-xs text-muted-foreground">Only this person and the people who manage them can see their performance.</p>}
    </div>
  );
}

/** Everything about one team: who's in it, who leads it, its work, sessions and reports. */
export function TeamDetail({ team }: { team: Team | undefined }) {
  const tasks = useTasks();
  const sessions = useSessions();
  const canAdd = useCan()("tasks:write");
  const isAdmin = (useMe().data?.level ?? 0) >= ADMIN;
  const [person, setPerson] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const back = <Link href="/team" className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"><ArrowLeft className="h-3.5 w-3.5" />All teams</Link>;
  if (!team) return <div className="space-y-3">{back}<EmptyState icon={UsersRound} title="Team not found" description="It may have been deleted." /></div>;

  const ids = new Set(team.members.map((m) => m.id));
  const ours = (sessions.data ?? []).filter((s) => !s.team || s.team.id === team.id).sort((a, b) => Number(!a.team) - Number(!b.team)); // theirs, then the company's
  const teamSessions = new Set(ours.filter((s) => s.team).map((s) => s.id));
  const work = (tasks.data ?? []).filter((t) => t.team_id === team.id || (!t.team_id && ((t.assigned_to && ids.has(t.assigned_to)) || (t.session_id && teamSessions.has(t.session_id)))));
  const counts = workCounts(work);
  const member = team.members.find((m) => m.id === person);
  if (member) return <Member member={member} team={team} tasks={work.filter((t) => t.assigned_to === member.id)} onBack={() => setPerson(null)} />;

  const leads = team.members.filter((m) => m.role === "lead");
  const running = ours.filter((s) => s.state === "active" || s.state === "ended");
  const closed = ours.filter((s) => s.state === "closed");
  const fact = (label: string, value: string) => <div className="min-w-0"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="truncate text-sm font-medium text-foreground">{value}</dd></div>;
  return (
    <div className="space-y-4">
      {back}
      <header data-nova-id={team.id} className="flex flex-wrap items-start justify-between gap-3 rounded-xl">
        <div><h1 className="text-2xl font-semibold tracking-tight text-foreground">{team.name}</h1>{team.description ? <p className="mt-1 max-w-prose text-sm text-muted-foreground">{team.description}</p> : null}</div>
        {canAdd && team.can_see_work ? <button type="button" onClick={() => setAdding(true)} className="orion-add-widget flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold text-primary-foreground transition hover:brightness-110 active:scale-[0.98]"><Plus className="h-4 w-4" />New task for {team.name}</button> : null}
      </header>
      <dl className="orion-panel grid grid-cols-2 gap-4 rounded-[20px] p-5 sm:grid-cols-4">
        {fact(leads.length === 1 ? "Team lead" : "Team leads", leads.map((l) => l.name).join(", ") || "Nobody yet")}
        {fact(team.managers.length === 1 ? "Manager" : "Managers", team.managers.map((m) => m.name).join(", ") || "Nobody yet")}
        {fact("People", team.members.length.toLocaleString())}
        {fact("Running sessions", team.can_see_work ? running.length.toLocaleString() : "—")}
      </dl>
      {team.can_see_work ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard icon={ClipboardList} label="Open" value={counts.open.toLocaleString()} caption="Assigned and not done" info="Tasks given to this team that aren't finished." />
          <StatCard icon={Flame} label="P0 and P1" value={counts.pressing.toLocaleString()} caption="Urgent and high, open" info="Open tasks marked Urgent (P0) or High (P1)." />
          <StatCard icon={AlarmClock} label="Late" value={counts.late.toLocaleString()} caption="Past the due date" info="Open tasks whose due date has passed." />
          <StatCard icon={CheckCircle2} label="Delivered" value={counts.done.toLocaleString()} caption={counts.onTime === null ? "None with a due date yet" : `${counts.onTime}% on time`} info="Tasks this team has completed, and how many met their due date." />
        </div>
      ) : null}

      <section className="orion-panel p-4" aria-label="Members and their work">
        <h2 className="text-sm font-semibold text-foreground">Members and their work</h2>
        <p className="text-xs text-muted-foreground">{team.can_see_work ? "What each person has now and what they delivered. Choose a name for everything about them." : "Choose someone to see more."}</p>
        {team.members.length ? (
          <div className="mt-3 space-y-2.5">
            {[...team.members].sort((a, b) => Number(b.role === "lead") - Number(a.role === "lead") || a.name.localeCompare(b.name)).map((m) => team.can_see_work
              ? <MemberWork key={m.id} member={m} tasks={work.filter((t) => t.assigned_to === m.id)} onOpen={() => setPerson(m.id)} />
              : (
                <button key={m.id} type="button" onClick={() => setPerson(m.id)} className="flex w-full items-center gap-3 rounded-xl border border-border p-3 text-left hover:text-primary">
                  <Avatar className="h-8 w-8"><AvatarFallback className="text-xs">{getInitials(m.name)}</AvatarFallback></Avatar>
                  <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">{m.name}</span>
                  <LevelBadge level={m.level} />
                </button>
              ))}
          </div>
        ) : <p className="py-3 text-xs text-muted-foreground">No members yet.</p>}
      </section>

      {isAdmin ? <TeamAccessPanel key={team.id} team={team} /> : null}

      {!team.can_see_work ? <p className="orion-panel p-4 text-sm text-muted-foreground">You can see who is in this team, but not its work. Its members, their managers and Admins can.</p> : (
        <>
          <section className="space-y-3"><h2 className="text-sm font-semibold text-foreground">Sessions and reports</h2>
            {sessions.isLoading ? <div className="orion-panel h-32 animate-pulse" aria-busy="true" /> : running.length ? running.map((s) => <SessionBlock key={s.id} session={s} />) : <p className="orion-panel p-4 text-xs text-muted-foreground">No session is running for this team.</p>}
            {closed.length ? <details className="orion-panel p-4"><summary className="cursor-pointer text-sm font-medium text-foreground">Closed sessions ({closed.length})</summary><ul className="mt-2 divide-y divide-border">{closed.map((s) => <li key={s.id}><Link href={`/sessions?id=${s.id}`} className="flex items-center justify-between gap-3 py-2.5 text-sm text-foreground hover:text-primary"><span className="flex min-w-0 items-center gap-2"><span className="truncate">{s.name}</span><Owner session={s} /></span><span className="shrink-0 text-xs text-muted-foreground tabular-nums">{s.progress.percent}% done</span></Link></li>)}</ul></details> : null}
          </section>
          {tasks.isLoading ? <div className="orion-panel h-40 animate-pulse" aria-busy="true" /> : tasks.isError ? <p role="alert" className="orion-panel p-4 text-xs text-destructive">{friendlyError(tasks.error)}</p> : (
            <>
              <Timeline tasks={work} />
              <WorkTabs tasks={work} title="Team tasks" action={<Link href={`/tasks?view=teams&team=${team.id}`} className="text-xs font-medium text-primary">Open in Tasks</Link>} />
            </>
          )}
        </>
      )}
      {adding ? <TaskDialog teamId={team.id} onClose={() => setAdding(false)} /> : null}
    </div>
  );
}
