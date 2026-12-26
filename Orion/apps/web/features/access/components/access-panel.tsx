"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlarmClock, ArrowRight, CalendarClock, CheckCircle2, ClipboardList, CreditCard, MailPlus, ScrollText, Users, UsersRound } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/shared/components/ui/empty-state";
import { type BarPoint, Gauge, InsightCard, PillBars, PillTabs, StatCard, TargetBar } from "@/shared/components/insights";
import { friendlyError } from "@/shared/lib/friendly-error";
import { cn } from "@/shared/lib/utils";
import { ADMIN, AUDIT_PAGE, MANAGER, OWNER, TEAM_LEAD, useAccessMutations, useAudit, useOverview, type AuditRow, type Overview } from "../api";
import { LEVELS, LevelBadge } from "./level-badge";
import { PeopleSection } from "./people-section";
import { PerformanceProfile, PerformanceSection } from "@/features/sessions/components/performance-section";
import { useSessions } from "@/features/sessions/api";
import { OnLeaveCard } from "@/features/people/components/on-leave-card";
import { todayIn } from "@/shared/lib/timezone";

/**
 * One panel for every level. The server says who is asking and returns only
 * what that level may see; the sections below follow from it.
 */
const SECTIONS = [
  { id: "overview", label: "Overview", from: 1 },
  { id: "progress", label: "My progress", from: 1, to: TEAM_LEAD },
  { id: "performance", label: "Performance", from: MANAGER },
  { id: "people", label: "People & Access", from: MANAGER },
  { id: "audit", label: "Audit log", from: ADMIN },
  { id: "company", label: "Company", from: OWNER },
] as const;
type Section = (typeof SECTIONS)[number]["id"];

// ── audit wording ────────────────────────────────────────────────────────────
const text = (value: unknown) => (value === null || value === undefined ? "" : String(value));

function describe(row: AuditRow): string {
  const email = text(row.after?.email);
  const level = text(row.after?.level);
  const who = row.about ?? "someone";
  switch (row.action) {
    case "access.invited": return `invited ${email} as ${level}`;
    case "access.invite_renewed": return `made a new link for ${email}`;
    case "access.invite_revoked": return `cancelled the invitation for ${email}`;
    case "access.invite_accepted": return `joined as ${level}`;
    case "access.deactivated": return `deactivated ${who}`;
    case "access.reactivated": return `reactivated ${who}`;
    case "access.removed": return `removed ${text(row.before?.name) || "someone"} from the company`;
    case "access.person_changed":
      return row.before?.level !== row.after?.level
        ? `changed ${who} from ${text(row.before?.level)} to ${level}`
        : `changed who ${who} reports to`;
    case "performance.viewed": return `opened ${who}'s performance`;
    case "user.sso_signed_in":
    case "user.authenticated": return "signed in";
    default: {
      const words = row.action.replace(/[._]+/g, " ");
      const title = text(row.after?.title ?? row.after?.name);
      return title ? `${words}: ${title}` : words;
    }
  }
}

function AuditList({ rows }: { rows: AuditRow[] }) {
  return (
    <ul className="divide-y divide-border">
      {rows.map((row) => (
        <li key={row.id} className="flex flex-wrap items-baseline justify-between gap-x-4 py-2.5 text-sm">
          <span className="min-w-0 break-words text-muted-foreground"><span className="font-medium text-foreground">{row.actor}</span> {describe(row)}</span>
          <time dateTime={row.at} className="text-xs text-muted-foreground tabular-nums">
            {new Date(row.at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}
          </time>
        </li>
      ))}
    </ul>
  );
}

// ── sections ─────────────────────────────────────────────────────────────────
function Card({ title, action, children }: { title: string; action?: { label: string; href?: string; onClick?: () => void }; children: React.ReactNode }) {
  const link = "flex items-center gap-1 text-xs font-medium text-primary hover:underline";
  return (
    <InsightCard
      title={title}
      bodyClassName="px-5 pb-4 pt-2"
      action={action?.href ? <Link href={action.href} className={link}>{action.label} <ArrowRight className="h-3 w-3" /></Link>
        : action ? <button type="button" onClick={action.onClick} className={link}>{action.label} <ArrowRight className="h-3 w-3" /></button> : undefined}
    >
      {children}
    </InsightCard>
  );
}

const countTasks = (n: number) => `${n.toLocaleString()} ${n === 1 ? "task" : "tasks"}`;
const countPeople = (n: number) => `${n.toLocaleString()} ${n === 1 ? "person" : "people"}`;
const plainNumber = (n: number) => n.toLocaleString();

function OverviewSection({ data, open }: { data: Overview; open: (section: Section) => void }) {
  const { level, tasks } = data;
  const running = (useSessions().data ?? []).filter((s) => s.state === "active");
  const scope = level >= ADMIN ? "Across the company" : level === MANAGER ? "You and your reporting line" : level === TEAM_LEAD ? "You and the teams you lead" : "Assigned to you";
  const today = todayIn();
  // The busiest teams first; a chart of more than twelve would be unreadable.
  const teams = (data.teams ?? []).toSorted((a, b) => b.open - a.open).slice(0, 12);
  return (
    <div className="space-y-4">
      <div className="fill-row [--fill-min:240px]">
        <StatCard icon={ClipboardList} label="Open tasks" value={tasks.open.toLocaleString()} caption={scope} info="Tasks that aren't finished, for the people this panel covers." />
        <StatCard icon={AlarmClock} label="Late" value={tasks.overdue.toLocaleString()} caption={tasks.overdue ? "Past their due date" : "Nothing is late"} info="Open tasks whose due date has passed." />
        <StatCard icon={CalendarClock} label="Due this week" value={tasks.due_this_week.toLocaleString()} caption={`${tasks.due_today} due today${tasks.in_review ? `, ${tasks.in_review} in review` : ""}`} info="Open tasks due between Monday and Sunday of this week." />
        <StatCard icon={CheckCircle2} label="Done this week" value={tasks.completed_this_week.toLocaleString()} caption="Since Monday" info="Tasks completed since Monday." />
        {data.seats ? <StatCard icon={Users} label="Active people" value={data.seats.limit ? `${data.seats.used} / ${data.seats.limit}` : data.seats.used.toLocaleString()} caption={data.seats.limit ? "Seats used on your plan" : "In this workspace"} info="People who can sign in, against the seats on your plan." onClick={() => open("people")} /> : null}
        {data.teams ? <StatCard icon={UsersRound} label="Teams" value={data.teams.length.toLocaleString()} caption="In this workspace" info="Teams in your company." /> : null}
        {data.pending_invites !== undefined ? <StatCard icon={MailPlus} label="Waiting to join" value={data.pending_invites.toLocaleString()} caption={level >= ADMIN ? "Open invitations" : "Invited by you"} info="Invitations sent that haven't been accepted yet." onClick={() => open("people")} /> : null}
      </div>

      <OnLeaveCard />

      <div className={cn("grid gap-4", teams.length ? "xl:grid-cols-[minmax(0,2.2fr)_minmax(300px,1fr)]" : "")}>
        {teams.length ? (
          <InsightCard title="Open work by team" subtitle={`${countTasks(tasks.open)} open · ${scope.toLowerCase()}`} action={<Link href="/team" className="text-xs font-medium text-primary hover:underline">Manage teams</Link>}>
            <PillBars
              data={teams.map<BarPoint>((team) => ({ label: team.name, title: team.name, value: team.open, note: `${team.overdue} late · ${countPeople(team.members)}` }))}
              format={countTasks}
              tickFormat={plainNumber}
              height={236}
              ariaLabel="Open tasks in each team"
              empty="No team has open work right now."
            />
          </InsightCard>
        ) : null}
        <InsightCard title="On track" subtitle={scope} bodyClassName="flex flex-col justify-between gap-5 px-5 pb-5 pt-2">
          <Gauge share={tasks.open ? (tasks.open - tasks.overdue) / tasks.open : null} value={tasks.open ? `${Math.round((100 * (tasks.open - tasks.overdue)) / tasks.open)}%` : "—"} label={tasks.open ? "Open tasks not late" : "No open tasks"} />
          <TargetBar label="Done this week" value={countTasks(tasks.completed_this_week)} targetLabel="Done + still due this week" target={(tasks.completed_this_week + tasks.due_this_week).toLocaleString()} share={tasks.completed_this_week + tasks.due_this_week ? tasks.completed_this_week / (tasks.completed_this_week + tasks.due_this_week) : null} />
        </InsightCard>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="My open tasks" action={{ label: "All tasks", href: "/tasks" }}>
          {data.my_tasks.length ? (
            <ul className="divide-y divide-border">
              {data.my_tasks.map((task) => (
                <li key={task.id}>
                  <Link href={`/tasks?task=${task.id}`} className="flex items-baseline justify-between gap-4 py-2.5 text-sm text-foreground hover:text-primary">
                    <span className="min-w-0 truncate">{task.title}</span>
                    <span className={cn("shrink-0 text-xs text-muted-foreground", task.due_date && task.due_date < today && "text-destructive")}>
                      {task.due_date ? `${task.due_date < today ? "Late · " : ""}${new Date(`${task.due_date}T00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}` : "No due date"}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : <p className="py-3 text-xs text-muted-foreground">Nothing is assigned to you right now.</p>}
        </Card>

        <Card title="Running sessions" action={{ label: "All sessions", href: "/sessions" }}>
          {running.length ? (
            <ul className="divide-y divide-border">
              {running.slice(0, 5).map((s) => (
                <li key={s.id}>
                  <Link href={`/sessions?id=${s.id}`} className="block py-2.5 text-sm text-foreground hover:text-primary">
                    <span className="flex justify-between gap-4"><span className="min-w-0 truncate">{s.name}</span><span className={cn("shrink-0 text-xs text-muted-foreground tabular-nums", s.progress.health === "at_risk" && "text-destructive")}>{s.progress.health === "at_risk" ? "At risk · " : ""}{s.progress.percent}%</span></span>
                    <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-foreground/10"><span className="block h-full bg-emerald-500" style={{ width: `${s.progress.percent}%` }} /></span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : <p className="py-3 text-xs text-muted-foreground">No session is running{level >= MANAGER ? ". Create one from Sessions." : " for your team."}</p>}
        </Card>

        {data.by_level ? (
          <InsightCard title={level >= ADMIN ? "People by level" : "Your reporting line"} action={<button type="button" onClick={() => open("people")} className="flex items-center gap-1 text-xs font-medium text-primary hover:underline">People &amp; Access <ArrowRight className="h-3 w-3" /></button>}>
            <PillBars
              data={data.by_level.map<BarPoint>((row) => ({ label: row.name, title: row.name, value: row.count }))}
              format={countPeople}
              tickFormat={plainNumber}
              height={236}
              ariaLabel="People at each level"
              onSelect={() => open("people")}
              empty="Nobody yet."
            />
          </InsightCard>
        ) : null}

        {data.teams ? (
          <Card title="Teams" action={{ label: "Manage teams", href: "/team" }}>
            {data.teams.length ? (
              <table className="w-full text-sm">
                <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1.5 font-medium">Team</th><th className="py-1.5 text-right font-medium">People</th><th className="py-1.5 text-right font-medium">Open</th><th className="py-1.5 text-right font-medium">Late</th></tr></thead>
                <tbody className="divide-y divide-border">
                  {data.teams.map((team) => (
                    <tr key={team.id} className="tabular-nums">
                      <td className="max-w-40 truncate py-2 text-foreground">{team.name}</td>
                      <td className="py-2 text-right text-muted-foreground">{team.members}</td>
                      <td className="py-2 text-right text-muted-foreground">{team.open}</td>
                      <td className={cn("py-2 text-right text-muted-foreground", team.overdue > 0 && "font-medium text-destructive")}>{team.overdue}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : <p className="py-3 text-xs text-muted-foreground">No teams yet. Create one to compare how work is going.</p>}
          </Card>
        ) : null}

        {data.recent_changes ? (
          <Card title="Recent access changes" action={{ label: "Audit log", onClick: () => open("audit") }}>
            {data.recent_changes.length ? <AuditList rows={data.recent_changes} /> : <p className="py-3 text-xs text-muted-foreground">Nobody&apos;s access has changed yet.</p>}
          </Card>
        ) : null}
      </div>
    </div>
  );
}

function AuditSection() {
  const [accessOnly, setAccessOnly] = useState(true);
  const [page, setPage] = useState(0);
  const { data, isLoading, isError, error } = useAudit(accessOnly, page);
  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / AUDIT_PAGE));
  const pager = "rounded-lg border border-border px-3 py-1.5 text-xs text-foreground disabled:opacity-40";
  return (
    <section className="orion-panel p-4">
      <header className="mb-2 flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">Who did what in this workspace, newest first.</p>
        <label className="flex items-center gap-2 text-xs text-foreground">
          <input type="checkbox" checked={accessOnly} onChange={(event) => { setAccessOnly(event.target.checked); setPage(0); }} className="h-4 w-4 accent-primary" /> Only sign-ins and access changes
        </label>
      </header>
      {isLoading ? <div className="h-40 animate-pulse rounded-lg bg-foreground/5" aria-busy="true" />
        : isError ? <p role="alert" className="py-4 text-xs text-destructive">{friendlyError(error)}</p>
        : data?.items.length ? <AuditList rows={data.items} />
        : <EmptyState icon={ScrollText} title="Nothing recorded yet" description="Sign-ins and changes appear here as they happen." />}
      {pages > 1 ? (
        <footer className="mt-3 flex items-center justify-end gap-3 text-xs text-muted-foreground">
          <button type="button" className={pager} disabled={page === 0} onClick={() => setPage(page - 1)}>Newer</button>
          Page {page + 1} of {pages}
          <button type="button" className={pager} disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Older</button>
        </footer>
      ) : null}
    </section>
  );
}

function CompanySection({ workspace }: { workspace: string }) {
  const { rename } = useAccessMutations();
  const [name, setName] = useState(workspace);
  function submit(event: FormEvent) {
    event.preventDefault();
    rename.mutate(name.trim(), { onSuccess: () => toast.success("Company name saved"), onError: (error) => toast.error(friendlyError(error)) });
  }
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <Card title="Company name">
        <form onSubmit={submit} className="flex gap-2">
          <input value={name} onChange={(event) => setName(event.target.value)} required maxLength={200} aria-label="Company name" className="orion-glass-control h-10 min-w-0 flex-1 rounded-lg px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-primary" />
          <button type="submit" disabled={rename.isPending || !name.trim() || name.trim() === workspace} className="orion-add-widget rounded-lg px-4 text-xs font-semibold disabled:opacity-50">{rename.isPending ? "Saving…" : "Save"}</button>
        </form>
        <p className="mt-2 text-xs text-muted-foreground">Everyone in the workspace sees this name, and so do people you invite.</p>
      </Card>
      <Card title="Plan & billing">
        <p className="text-xs text-muted-foreground">Your ORION plan, how many people it includes, and upgrades.</p>
        <Link href="/plan" className="orion-glass-control mt-3 inline-flex h-9 items-center gap-2 rounded-lg px-4 text-xs font-medium text-foreground"><CreditCard className="h-3.5 w-3.5" /> Open plan</Link>
      </Card>
    </div>
  );
}

// ── the panel ────────────────────────────────────────────────────────────────
export function AccessPanel() {
  const wanted = useSearchParams().get("section");
  const { data, isLoading, isError, error, refetch } = useOverview();
  const [picked, setPicked] = useState<Section | null>(null);

  if (isLoading) return <div className="space-y-3" aria-busy="true"><div className="h-12 w-64 animate-pulse rounded-lg bg-foreground/5" /><div className="orion-panel h-72 animate-pulse" /></div>;
  if (isError || !data) {
    return (
      <div role="alert" className="orion-panel p-6 text-center text-sm text-muted-foreground">
        {friendlyError(error)} <button type="button" onClick={() => refetch()} className="text-primary">Try again</button>
      </div>
    );
  }

  const look = LEVELS[data.level] ?? LEVELS[1];
  const sections = SECTIONS.filter((s) => data.level >= s.from && !("to" in s && data.level > s.to));
  const section = sections.find((s) => s.id === (picked ?? wanted))?.id ?? "overview";

  return (
    <div className="space-y-4">
      <header>
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">{look.title}</h1>
          <LevelBadge level={data.level} />
          <span className="truncate text-xs text-muted-foreground">{data.workspace}</span>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">{look.about}</p>
      </header>

      {sections.length > 1 ? (
        <PillTabs tabs={sections.map((item) => ({ label: item.label, value: item.id }))} value={section} onChange={setPicked} label="Panel sections" />
      ) : null}

      {section === "overview" ? <OverviewSection data={data} open={setPicked} />
        : section === "progress" ? <PerformanceProfile id="me" />
        : section === "performance" ? <PerformanceSection />
        : section === "people" ? <PeopleSection level={data.level} grantable={data.grantable} />
        : section === "audit" ? <AuditSection />
        : <CompanySection key={data.workspace} workspace={data.workspace} />}
    </div>
  );
}
