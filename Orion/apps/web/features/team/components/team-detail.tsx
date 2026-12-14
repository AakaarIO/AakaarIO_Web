"use client";

import { useState } from "react";
import Link from "next/link";
import { AlarmClock, ArrowLeft, Bug, CheckCircle2, ClipboardList, Eye, Star, UsersRound } from "lucide-react";

import { LevelBadge } from "@/features/access/components/level-badge";
import { useTasks, type ApiTask } from "@/features/crm/api";
import { useSession, useSessions, type WorkSession } from "@/features/sessions/api";
import { PerformanceProfile } from "@/features/sessions/components/performance-section";
import { Bar, Health, Owner, ReportCard } from "@/features/sessions/components/sessions-workspace";
import { isLate, shortDay, stageMeta } from "@/features/tasks/api";
import { useMe } from "@/features/access/api";
import { Avatar, AvatarFallback } from "@/shared/components/ui/avatar";
import { EmptyState } from "@/shared/components/ui/empty-state";
import { KpiCard } from "@/shared/components/ui/kpi-card";
import { friendlyError } from "@/shared/lib/friendly-error";
import { cn, getInitials } from "@/shared/lib/utils";
import type { Team, TeamMember } from "../api";

const open = (t: ApiTask) => t.stage !== "done";

function TaskRows({ tasks, who = false, limit = 8 }: { tasks: ApiTask[]; who?: boolean; limit?: number }) {
  const [all, setAll] = useState(false);
  if (!tasks.length) return <p className="py-3 text-xs text-muted-foreground">No tasks here yet.</p>;
  // Late first, then by due date, finished work last.
  const order = [...tasks].sort((a, b) => Number(!open(a)) - Number(!open(b)) || Number(isLate(b)) - Number(isLate(a)) || (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999"));
  return (
    <>
      <ul className="divide-y divide-border">
        {(all ? order : order.slice(0, limit)).map((t) => (
          <li key={t.id}>
            <Link href={`/tasks?task=${t.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-sm hover:text-primary">
              <span className={cn("min-w-0 flex-1 basis-44 truncate text-foreground", !open(t) && "opacity-60")}>{t.kind === "bug" ? <Bug className="mr-1.5 inline h-3.5 w-3.5 text-destructive" aria-label="Bug" /> : null}{t.title}</span>
              {who ? <span className="text-xs text-muted-foreground">{t.assignee_name ?? "Nobody yet"}</span> : null}
              <span className={cn("w-24 text-right text-xs text-muted-foreground", isLate(t) && "font-medium text-destructive")}>{t.due_date ? `${isLate(t) ? "Late · " : ""}${shortDay(t.due_date)}` : "No due date"}</span>
              <span className={cn("rounded border px-2 py-0.5 text-xs", stageMeta(t.stage).badge)}>{stageMeta(t.stage).label}</span>
            </Link>
          </li>
        ))}
      </ul>
      {order.length > limit ? <button type="button" onClick={() => setAll(!all)} className="mt-2 text-xs font-medium text-primary">{all ? "Show fewer" : `Show all ${order.length}`}</button> : null}
    </>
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
        <div className="min-w-0"><h1 className="flex flex-wrap items-center gap-2 text-xl font-semibold tracking-tight text-foreground">{member.name}<LevelBadge level={member.level} /></h1><p className="truncate text-xs text-muted-foreground">{member.email} · {member.role === "lead" ? "leads" : "member of"} {team.name}</p></div>
      </header>
      {team.can_see_work || member.id === me ? (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <KpiCard label="Open tasks" value={tasks.filter(open).length.toLocaleString()} note={`${inSession} in a session`} icon={ClipboardList} color="#6aa9ff" />
            <KpiCard label="Late" value={tasks.filter(isLate).length.toLocaleString()} note="Past the due date" icon={AlarmClock} color="#ef4444" />
            <KpiCard label="In review" value={tasks.filter((t) => t.stage === "review").length.toLocaleString()} note="Waiting for approval" icon={Eye} color="#9b6cff" />
            <KpiCard label="Finished" value={tasks.filter((t) => !open(t)).length.toLocaleString()} note="All time" icon={CheckCircle2} color="#22c55e" />
          </div>
          <section className="orion-panel p-4"><h2 className="text-sm font-semibold text-foreground">Tasks</h2><TaskRows tasks={tasks} /></section>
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
  const [person, setPerson] = useState<string | null>(null);
  const back = <Link href="/team" className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"><ArrowLeft className="h-3.5 w-3.5" />All teams</Link>;
  if (!team) return <div className="space-y-3">{back}<EmptyState icon={UsersRound} title="Team not found" description="It may have been deleted." /></div>;

  const ids = new Set(team.members.map((m) => m.id));
  const ours = (sessions.data ?? []).filter((s) => !s.team || s.team.id === team.id).sort((a, b) => Number(!a.team) - Number(!b.team)); // theirs, then the company's
  const teamSessions = new Set(ours.filter((s) => s.team).map((s) => s.id));
  const work = (tasks.data ?? []).filter((t) => (t.assigned_to && ids.has(t.assigned_to)) || (t.session_id && teamSessions.has(t.session_id)));
  const member = team.members.find((m) => m.id === person);
  if (member) return <Member member={member} team={team} tasks={work.filter((t) => t.assigned_to === member.id)} onBack={() => setPerson(null)} />;

  const leads = team.members.filter((m) => m.role === "lead");
  const running = ours.filter((s) => s.state === "active" || s.state === "ended");
  const closed = ours.filter((s) => s.state === "closed");
  const fact = (label: string, value: string) => <div className="min-w-0"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="truncate text-sm font-medium text-foreground">{value}</dd></div>;
  return (
    <div className="space-y-4">
      {back}
      <header><h1 className="text-xl font-semibold tracking-tight text-foreground">{team.name}</h1>{team.description ? <p className="mt-0.5 max-w-prose text-xs text-muted-foreground">{team.description}</p> : null}</header>
      <dl className="orion-panel grid grid-cols-2 gap-4 p-4 sm:grid-cols-4">
        {fact(leads.length === 1 ? "Team lead" : "Team leads", leads.map((l) => l.name).join(", ") || "Nobody yet")}
        {fact(team.managers.length === 1 ? "Manager" : "Managers", team.managers.map((m) => m.name).join(", ") || "Nobody yet")}
        {fact("People", team.members.length.toLocaleString())}
        {fact("Running sessions", team.can_see_work ? running.length.toLocaleString() : "—")}
      </dl>

      <section className="orion-panel p-4">
        <h2 className="text-sm font-semibold text-foreground">People</h2><p className="text-xs text-muted-foreground">Choose someone to see their work.</p>
        {team.members.length ? (
          <ul className="mt-2 divide-y divide-border">
            {team.members.map((m) => {
              const theirs = work.filter((t) => t.assigned_to === m.id), late = theirs.filter(isLate).length;
              return (
                <li key={m.id}>
                  <button type="button" onClick={() => setPerson(m.id)} className="flex w-full flex-wrap items-center gap-x-3 gap-y-1.5 py-2.5 text-left hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                    <Avatar className="h-8 w-8"><AvatarFallback className="text-xs">{getInitials(m.name)}</AvatarFallback></Avatar>
                    <span className="min-w-0 flex-1 basis-36 truncate text-sm font-medium text-foreground">{m.name}</span>
                    {m.role === "lead" ? <span className="flex items-center gap-1 rounded-md border border-amber-500/25 bg-amber-500/10 px-1.5 py-0.5 text-xs text-amber-400"><Star className="h-2.5 w-2.5 fill-current" aria-hidden="true" />Lead</span> : null}
                    <LevelBadge level={m.level} />
                    {team.can_see_work ? <span className="w-40 text-right text-xs text-muted-foreground tabular-nums">{theirs.filter(open).length} open · {theirs.filter((t) => !open(t)).length} done{late ? <span className="text-destructive"> · {late} late</span> : null}</span> : null}
                  </button>
                </li>
              );
            })}
          </ul>
        ) : <p className="py-3 text-xs text-muted-foreground">No members yet.</p>}
      </section>

      {!team.can_see_work ? <p className="orion-panel p-4 text-sm text-muted-foreground">You can see who is in this team, but not its work. Its members, their managers and Admins can.</p> : (
        <>
          <section className="space-y-3"><h2 className="text-sm font-semibold text-foreground">Sessions and reports</h2>
            {sessions.isLoading ? <div className="orion-panel h-32 animate-pulse" aria-busy="true" /> : running.length ? running.map((s) => <SessionBlock key={s.id} session={s} />) : <p className="orion-panel p-4 text-xs text-muted-foreground">No session is running for this team.</p>}
            {closed.length ? <details className="orion-panel p-4"><summary className="cursor-pointer text-sm font-medium text-foreground">Closed sessions ({closed.length})</summary><ul className="mt-2 divide-y divide-border">{closed.map((s) => <li key={s.id}><Link href={`/sessions?id=${s.id}`} className="flex items-center justify-between gap-3 py-2.5 text-sm text-foreground hover:text-primary"><span className="flex min-w-0 items-center gap-2"><span className="truncate">{s.name}</span><Owner session={s} /></span><span className="shrink-0 text-xs text-muted-foreground tabular-nums">{s.progress.percent}% done</span></Link></li>)}</ul></details> : null}
          </section>
          <section className="orion-panel p-4"><h2 className="text-sm font-semibold text-foreground">Team tasks</h2>
            {tasks.isLoading ? <div className="mt-2 h-32 animate-pulse rounded-lg bg-foreground/5" aria-busy="true" /> : tasks.isError ? <p role="alert" className="py-3 text-xs text-destructive">{friendlyError(tasks.error)}</p> : <TaskRows tasks={work} who limit={10} />}</section>
        </>
      )}
    </div>
  );
}
