"use client";

import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AlarmClock, BarChart3, Bug, CheckCircle2, ClipboardCheck, Clock3, Eye, LayoutGrid, List, Plus, Search, UsersRound } from "lucide-react";
import { toast } from "sonner";

import { useMe } from "@/features/access/api";
import { fullName, useLeads, useTasks, type ApiTask } from "@/features/crm/api";
import { useSessions } from "@/features/sessions/api";
import { useTeams } from "@/features/team/api";
import { BulkButton, DataTable, type DataTableColumn } from "@/shared/components/data-table";
import { Avatar, AvatarFallback } from "@/shared/components/ui/avatar";
import { Gauge, InsightCard, monthOverMonth, StatCard, TargetBar, TrendCard } from "@/shared/components/insights";
import { readScoped, writeScoped } from "@/shared/lib/session-scope";
import { useDebouncedValue } from "@/shared/hooks/use-debounced-value";
import { friendlyError } from "@/shared/lib/friendly-error";
import { cn, getInitials } from "@/shared/lib/utils";
import { STAGES, isLate, shortDay, stageMeta, useWorkMutations } from "../api";
import { PriorityBadge, priorityRank } from "../priority";
import { TaskDialog } from "./task-dialog";
import { TeamGroups } from "./team-groups";
import { TaskDrawer } from "./task-drawer";

const countTasks = (n: number) => `${n.toLocaleString()} ${n === 1 ? "task" : "tasks"}`;
const plainNumber = (n: number) => n.toLocaleString();

const select = "orion-glass-control h-8 max-w-44 rounded-lg px-2 text-xs";

type Filter = "all" | "mine" | "late" | "bugs" | "approve";

export function TasksWorkspace() {
  const params = useSearchParams();
  const me = useMe().data;
  const tasksQuery = useTasks();
  const leads = useLeads().data;
  const sessions = useSessions().data;
  const { update } = useWorkMutations();
  const [selectedId, setSelectedId] = useState<string | null>(() => params.get("task"));
  // Opened by a link while already here (Nova opens the task it just made).
  const linked = params.get("task");
  const [lastLinked, setLastLinked] = useState(linked);
  if (linked !== lastLinked) {
    setLastLinked(linked);
    if (linked) setSelectedId(linked);
  }
  const [dialog, setDialog] = useState<{ task?: ApiTask; kind?: ApiTask["kind"] } | null>(() => (params.get("report") === "bug" ? { kind: "bug" } : null));
  const [view, setView] = useState<"list" | "board" | "teams">(() => (params.get("view") === "teams" ? "teams" : "list"));
  const [teamFilter, setTeamFilter] = useState(() => params.get("team") ?? "all");
  const teams = useTeams().data;
  const [query, setQuery] = useState("");
  const text = useDebouncedValue(query).trim().toLowerCase();
  const [filter, setFilter] = useState<Filter>("all");
  const [person, setPerson] = useState("all");
  const [session, setSession] = useState(() => params.get("session") ?? "all");

  const tasks = useMemo(() => tasksQuery.data ?? [], [tasksQuery.data]);
  const leadNames = useMemo(() => new Map((leads ?? []).map((l) => [l.id, fullName(l.first_name, l.last_name)])), [leads]);
  const sessionNames = useMemo(() => new Map((sessions ?? []).map((s) => [s.id, s.name])), [sessions]);
  const people = useMemo(() => [...new Map(tasks.filter((t) => t.assigned_to).map((t) => [t.assigned_to!, t.assignee_name ?? "Unknown"]))].sort((a, b) => a[1].localeCompare(b[1])), [tasks]);
  const toApprove = (t: ApiTask) => t.stage === "review" && t.can_approve;
  const tests: Record<Filter, (t: ApiTask) => boolean> = {
    all: () => true, mine: (t) => t.assigned_to === me?.user_id, late: isLate, bugs: (t) => t.kind === "bug" && t.stage !== "done", approve: toApprove,
  };
  const shown = tasks
    .filter(tests[filter])
    .filter((t) => person === "all" || (person === "none" ? !t.assigned_to : t.assigned_to === person))
    .filter((t) => session === "all" || (session === "none" ? !t.session_id : t.session_id === session))
    .filter((t) => teamFilter === "all" || (teamFilter === "none" ? !t.team_id : t.team_id === teamFilter))
    .filter((t) => !text || `${t.title} ${t.description ?? ""} ${t.assignee_name ?? ""} ${t.team_name ?? ""}`.toLowerCase().includes(text));
  const selected = tasks.find((t) => t.id === selectedId);
  const count = (test: (t: ApiTask) => boolean) => tasks.filter(test).length;
  const pick = (next: Filter) => setFilter((current) => (current === next ? "all" : next));
  // Until the tasks arrive a card says "…", not a 0 that reads as "none".
  const shownCount = (value: string) => (tasksQuery.isLoading ? "…" : value);
  const openCount = count((t) => t.stage !== "done");
  const lateCount = count(isLate);
  const doneCount = tasks.length - openCount;
  const created = monthOverMonth(tasks.map((t) => t.created_at));
  const doneDates = useMemo(() => tasks.filter((t) => t.completed_at).map((t) => ({ at: t.completed_at, value: 1 })), [tasks]);
  // The charts can be put away: this is a working list first.
  const [showInsights, setShowInsights] = useState(() => readScoped("tasks-insights", true));
  function toggleInsights() {
    setShowInsights((shown) => {
      writeScoped("tasks-insights", !shown);
      return !shown;
    });
  }

  async function finish(rows: ApiTask[]) {
    const results = await Promise.allSettled(rows.map((t) => update.mutateAsync({ id: t.id, stage: "done" })));
    const saved = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
    const review = saved.filter((t) => t.stage === "review").length;
    if (saved.length) toast.success(review === saved.length ? `${review} sent for review` : `${saved.length - review} done${review ? `, ${review} sent for review` : ""}`);
    const failed = results.find((r) => r.status === "rejected");
    if (failed) toast.error(friendlyError(failed.reason));
  }

  const columns = useMemo<Array<DataTableColumn<ApiTask>>>(() => [
    {
      id: "title", header: "Task", headerClassName: "min-w-64", sortValue: (t) => t.title.toLowerCase(),
      cell: (t) => (
        <span className={cn("flex items-center gap-2 font-medium text-foreground", t.stage === "done" && "opacity-60")}>
          {t.kind === "bug" ? <Bug className="h-3.5 w-3.5 shrink-0 text-destructive" aria-label="Bug" /> : null}{t.title}
        </span>
      ),
    },
    {
      id: "stage", header: "Stage", sortValue: (t) => STAGES.findIndex((s) => s.id === t.stage),
      filter: { value: (t) => t.stage, options: STAGES.map((s) => ({ value: s.id, label: s.label })) },
      cell: (t) => <span className={cn("whitespace-nowrap rounded border px-2 py-1 text-xs", stageMeta(t.stage).badge)}>{stageMeta(t.stage).label}</span>,
    },
    {
      id: "assignee", header: "Assigned to", sortValue: (t) => t.assignee_name ?? "~",
      cell: (t) => t.assignee_name
        ? <span className="flex items-center gap-2 text-muted-foreground"><Avatar className="h-6 w-6"><AvatarFallback className="text-xs">{getInitials(t.assignee_name)}</AvatarFallback></Avatar>{t.assignee_name}</span>
        : <span className="text-muted-foreground">Nobody yet</span>,
    },
    { id: "priority", header: "Priority", sortValue: (t) => priorityRank(t.priority), cell: (t) => <PriorityBadge priority={t.priority} full /> },
    { id: "team", header: "Team", sortValue: (t) => t.team_name ?? "~", cell: (t) => <span className="whitespace-nowrap text-muted-foreground">{t.team_name ?? "—"}</span> },
    { id: "due", header: "Due", sortValue: (t) => t.due_date ?? "9999", cell: (t) => <span className={cn("whitespace-nowrap text-muted-foreground", isLate(t) && "font-medium text-destructive")}>{t.due_date ? `${shortDay(t.due_date)}${isLate(t) ? " · late" : ""}` : "—"}</span> },
    { id: "session", header: "Session", sortValue: (t) => (t.session_id && sessionNames.get(t.session_id)) ?? "~", cell: (t) => <span className="text-muted-foreground">{(t.session_id && sessionNames.get(t.session_id)) ?? "—"}</span> },
  ], [sessionNames]);

  const newButtons = (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" onClick={toggleInsights} aria-pressed={showInsights} title={showInsights ? "Hide the charts" : "Show the charts"} className="orion-glass-control flex h-10 items-center gap-2 rounded-xl px-3.5 text-sm font-medium text-foreground"><BarChart3 className="h-4 w-4 text-muted-foreground" />{showInsights ? "Hide insights" : "Show insights"}</button>
      <button type="button" onClick={() => setDialog({ kind: "bug" })} className="orion-glass-control flex h-10 items-center gap-2 rounded-xl px-3.5 text-sm font-medium text-foreground"><Bug className="h-4 w-4 text-muted-foreground" />Report bug</button>
      <button type="button" onClick={() => setDialog({})} className="orion-add-widget flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold text-primary-foreground transition hover:brightness-110 active:scale-[0.98]"><Plus className="h-4 w-4" />New task</button>
    </div>
  );

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">Tasks</h1>
          <p className="mt-1 text-sm text-muted-foreground">Work and bugs: who has them, when they&apos;re due and where they stand.</p>
        </div>
        {newButtons}
      </header>

      <section className="fill-row [--fill-min:200px]" aria-label="Task numbers">
        <StatCard icon={ClipboardCheck} label="Open" value={shownCount(count((t) => t.stage !== "done").toLocaleString())} delta={tasksQuery.isLoading ? null : created.change} caption={tasksQuery.isLoading ? "Loading…" : `${created.current.toLocaleString()} added this month`} info="Tasks and bugs that aren't done, among those you can see. The change compares tasks added this month so far with the same days of last month." />
        <StatCard icon={Clock3} label="Mine" value={shownCount(count((t) => tests.mine(t) && t.stage !== "done").toLocaleString())} caption="Open and assigned to you" info="Open tasks assigned to you. Click to show only these." active={filter === "mine"} onClick={() => pick("mine")} />
        <StatCard icon={AlarmClock} label="Late" value={shownCount(count(isLate).toLocaleString())} caption="Past their due date" info="Open tasks whose due date has passed. Click to show only these." active={filter === "late"} onClick={() => pick("late")} />
        <StatCard icon={Eye} label="To approve" value={shownCount(count(toApprove).toLocaleString())} caption="Waiting for you" info="Tasks handed in that are waiting for your approval. Click to show only these." active={filter === "approve"} onClick={() => pick("approve")} />
        <StatCard icon={Bug} label="Open bugs" value={shownCount(count(tests.bugs).toLocaleString())} caption="Not fixed yet" info="Bugs that aren't fixed yet. Click to show only these." active={filter === "bugs"} onClick={() => pick("bugs")} />
      </section>

      {showInsights && !tasksQuery.isLoading ? (
        <section className="grid gap-4 xl:grid-cols-[minmax(0,2.2fr)_minmax(300px,1fr)]" aria-label="Task insights">
          <TrendCard title="Task insights" items={doneDates} asOf={tasksQuery.dataUpdatedAt} format={countTasks} tickFormat={plainNumber} what="tasks completed" />
          <InsightCard title="On track" subtitle="Open tasks you can see" bodyClassName="flex flex-col justify-between gap-5 px-5 pb-5 pt-2">
            <Gauge share={openCount ? (openCount - lateCount) / openCount : null} value={openCount ? `${Math.round((100 * (openCount - lateCount)) / openCount)}%` : "—"} label={openCount ? "Open tasks not late" : "No open tasks"} />
            <TargetBar label="Completed" value={countTasks(doneCount)} targetLabel="All tasks" target={tasks.length.toLocaleString()} share={tasks.length ? doneCount / tasks.length : null} />
          </InsightCard>
        </section>
      ) : null}

      <section className="orion-panel overflow-visible">
        <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
          <label className="orion-glass-control flex h-8 w-52 items-center gap-2 rounded-lg px-3">
            <Search className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
            <input aria-label="Search tasks" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search tasks…" className="min-w-0 flex-1 bg-transparent text-xs text-foreground outline-none" />
          </label>
          <select aria-label="Person" value={person} onChange={(e) => setPerson(e.target.value)} className={select}>
            <option value="all">Everyone</option><option value="none">Nobody yet</option>
            {people.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
          <select aria-label="Session" value={session} onChange={(e) => setSession(e.target.value)} className={select}>
            <option value="all">All sessions</option><option value="none">Not in a session</option>
            {(sessions ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <select aria-label="Team" value={teamFilter} onChange={(e) => setTeamFilter(e.target.value)} className={select}>
            <option value="all">All teams</option><option value="none">No team</option>
            {(teams ?? []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          {filter !== "all" || person !== "all" || session !== "all" || teamFilter !== "all" || query ? (
            <button type="button" onClick={() => { setFilter("all"); setPerson("all"); setSession("all"); setTeamFilter("all"); setQuery(""); }} className="text-xs text-primary">Clear filters</button>
          ) : null}
          <div className="ml-auto flex items-center gap-1 rounded-full border border-border/70 bg-foreground/[0.03] p-1" role="group" aria-label="View">
            {([["list", "List", List], ["board", "Board", LayoutGrid], ["teams", "Teams", UsersRound]] as const).map(([id, label, Icon]) => (
              <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)} className={cn("flex h-7 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition", view === id ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground")}><Icon className="h-3.5 w-3.5" />{label}</button>
            ))}
          </div>
        </div>

        {view === "list" ? (
          <DataTable
          urlState="tasks"
            label="Tasks" rows={shown} columns={columns} getRowId={(t) => t.id} getRowLabel={(t) => t.title} search={false}
            loading={tasksQuery.isLoading} error={tasksQuery.error} onRetry={() => void tasksQuery.refetch()} onOpen={(t) => setSelectedId(t.id)}
            initialSort={{ id: "due", direction: "asc" }} pageSize={10} pageSizeOptions={[10, 25, 50]}
            empty={{ title: tasks.length ? "Nothing matches" : "No tasks yet", body: tasks.length ? "Change or clear the filters." : "Create a task, or report a bug.", action: tasks.length ? undefined : newButtons }}
            bulkActions={(rows, clear) => {
              const movable = rows.filter((t) => t.can_move && t.stage !== "done" && !(t.stage === "review" && !t.can_approve));
              return <BulkButton disabled={!movable.length} onClick={() => { clear(); void finish(movable); }}><CheckCircle2 className="h-4 w-4" />Mark finished</BulkButton>;
            }}
          />
        ) : view === "teams" ? (
          <TeamGroups tasks={shown} teams={(teams ?? []).filter((t) => teamFilter === "all" || t.id === teamFilter)} onOpen={(t) => setSelectedId(t.id)} />
        ) : (
          <div className="grid gap-3 p-3 sm:grid-cols-2 xl:grid-cols-4">
            {STAGES.map((stage) => {
              const rows = shown.filter((t) => t.stage === stage.id).sort((a, b) => (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999"));
              return (
                <section key={stage.id} aria-label={stage.label} className="min-w-0 rounded-xl border border-border bg-foreground/[0.02] p-2">
                  <header className="flex items-center justify-between px-1 py-2"><h2 className="text-xs font-semibold" style={{ color: stage.color }}>{stage.label}</h2><span className="text-xs text-muted-foreground tabular-nums">{rows.length}</span></header>
                  <div className="space-y-2">
                    {rows.slice(0, 50).map((t) => (
                      <button key={t.id} type="button" onClick={() => setSelectedId(t.id)} className="orion-glass-control w-full rounded-xl p-3 text-left">
                        <span className="block break-words text-xs font-medium text-foreground">{t.kind === "bug" ? <Bug className="mr-1 inline h-3 w-3 text-destructive" aria-label="Bug" /> : null}{t.title}</span>
                        <span className="mt-2 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                          <span className="truncate">{t.assignee_name ?? "Nobody yet"}</span>
                          <span className={cn("shrink-0", isLate(t) && "font-medium text-destructive")}>{t.due_date ? shortDay(t.due_date) : ""}</span>
                        </span>
                      </button>
                    ))}
                    {rows.length > 50 ? <p className="px-1 text-xs text-muted-foreground">{rows.length - 50} more. Use the list to see them all.</p> : null}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </section>

      {selected ? (
        <TaskDrawer task={selected} sessionName={selected.session_id ? sessionNames.get(selected.session_id) : undefined} related={selected.lead_id ? leadNames.get(selected.lead_id) : undefined}
          onClose={() => setSelectedId(null)} onEdit={() => setDialog({ task: selected })} />
      ) : null}
      {dialog ? <TaskDialog task={dialog.task} kind={dialog.kind} sessionId={session !== "all" && session !== "none" ? session : null} teamId={teamFilter !== "all" && teamFilter !== "none" ? teamFilter : null} onClose={() => setDialog(null)} onSaved={(t) => setSelectedId(t.id)} /> : null}
    </div>
  );
}
