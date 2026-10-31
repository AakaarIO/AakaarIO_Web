"use client";

import { useMemo, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import {
  Activity,
  Bell,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Circle,
  ClipboardCheck,
  Clock3,
  Download,
  EllipsisVertical,
  FileText,
  Filter,
  LayoutGrid,
  List,
  Paperclip,
  Pin,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  UserRound,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Avatar, AvatarFallback } from "@/shared/components/ui/avatar";
import { crmApi } from "@/shared/lib/api-client";
import { KpiCard } from "@/shared/components/ui/kpi-card";
import { cn, formatDate, getInitials } from "@/shared/lib/utils";
import { fullName, useLeads, useTaskMutations, useTasks } from "@/features/crm/api";
import type { WorkspaceTask, WorkspaceTaskDraft, WorkspaceTaskPriority, WorkspaceTaskStatus } from "../types";

const assignees = ["Unassigned"];
const HIGH_PRIORITY = /app down|escalat|deploy failed/i;
const statusOrder: WorkspaceTaskStatus[] = ["overdue", "in_progress", "todo", "completed"];
const statusMeta: Record<WorkspaceTaskStatus, { label: string; color: string; badge: string }> = {
  overdue: { label: "Overdue", color: "#ef4444", badge: "border-red-500/25 bg-red-500/10 text-red-400" },
  in_progress: { label: "In Progress", color: "#f59e0b", badge: "border-amber-500/25 bg-amber-500/10 text-amber-400" },
  todo: { label: "To Do", color: "#3b82f6", badge: "border-blue-500/25 bg-blue-500/10 text-blue-400" },
  completed: { label: "Completed", color: "#22c55e", badge: "border-emerald-500/25 bg-emerald-500/10 text-emerald-400" },
};
const priorityStyle: Record<WorkspaceTaskPriority, string> = {
  low: "border-emerald-500/20 bg-emerald-500/10 text-emerald-400",
  medium: "border-amber-500/20 bg-amber-500/10 text-amber-400",
  high: "border-red-500/20 bg-red-500/10 text-red-400",
};

function Metric({ label, value, total, icon, tone }: { label: string; value: number; total: number; icon: typeof Check; tone: string }) {
  const note = label === "All Tasks" ? (total ? "Across every status" : "No tasks yet") : `${total ? Math.round((value / total) * 100) : 0}% of all tasks`;
  return <KpiCard label={label} value={value.toLocaleString()} note={note} icon={icon} color={tone} />;
}

function TaskDialog({ task, onClose, onSave }: { task?: WorkspaceTask; onClose: () => void; onSave: (draft: WorkspaceTaskDraft) => void }) {
  const [draft, setDraft] = useState<WorkspaceTaskDraft>({ title: task?.title ?? "", summary: task?.summary ?? "", status: task?.status ?? "todo", priority: task?.priority ?? "medium", assignee: task?.assignee ?? assignees[0], dueDate: task?.dueDate ?? new Date().toISOString().slice(0, 10), relatedTo: task?.relatedTo ?? "", description: task?.description ?? "" });
  function submit(event: FormEvent) { event.preventDefault(); if (!draft.title.trim()) return toast.error("Task title is required"); onSave({ ...draft, title: draft.title.trim(), summary: draft.summary.trim() || "New task", description: draft.description.trim() || "No description provided." }); }
  const field = "orion-glass-control mt-1.5 h-10 w-full rounded-lg px-3 text-sm text-foreground outline-none";
  return <div className="fixed inset-0 z-50 grid place-items-center p-4" role="dialog" aria-modal="true" aria-labelledby="task-dialog-title"><button type="button" aria-label="Close task dialog" onClick={onClose} className="absolute inset-0 bg-black/70 backdrop-blur-sm" /><form onSubmit={submit} className="neon-panel relative z-10 w-full max-w-2xl rounded-2xl p-5 shadow-floating"><header className="flex justify-between"><div><h2 id="task-dialog-title" className="text-base font-semibold text-foreground">{task ? "Edit task" : "Create new task"}</h2><p className="mt-1 text-xs text-muted-foreground">Capture ownership, timing, and CRM context.</p></div><button type="button" aria-label="Close" onClick={onClose} className="h-8 w-8 text-muted-foreground"><X className="h-4 w-4" /></button></header><div className="mt-5 grid gap-4 sm:grid-cols-2"><label className="text-[10px] text-muted-foreground">Task title<input autoFocus value={draft.title} onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))} className={field} /></label><label className="text-[10px] text-muted-foreground">Short summary<input value={draft.summary} onChange={(e) => setDraft((d) => ({ ...d, summary: e.target.value }))} className={field} /></label><label className="text-[10px] text-muted-foreground">Status<select value={draft.status} onChange={(e) => setDraft((d) => ({ ...d, status: e.target.value as WorkspaceTaskStatus }))} className={field}>{statusOrder.map((status) => <option key={status} value={status}>{statusMeta[status].label}</option>)}</select></label><label className="text-[10px] text-muted-foreground">Priority<select value={draft.priority} onChange={(e) => setDraft((d) => ({ ...d, priority: e.target.value as WorkspaceTaskPriority }))} className={field}>{(["low", "medium", "high"] as const).map((priority) => <option key={priority}>{priority}</option>)}</select></label><label className="text-[10px] text-muted-foreground">Assignee<select value={draft.assignee} onChange={(e) => setDraft((d) => ({ ...d, assignee: e.target.value }))} className={field}>{assignees.map((name) => <option key={name}>{name}</option>)}</select></label><label className="text-[10px] text-muted-foreground">Due date<input type="date" value={draft.dueDate} onChange={(e) => setDraft((d) => ({ ...d, dueDate: e.target.value }))} className={field} /></label><label className="text-[10px] text-muted-foreground sm:col-span-2">Related CRM record<input value={draft.relatedTo} onChange={(e) => setDraft((d) => ({ ...d, relatedTo: e.target.value }))} placeholder="Company, contact, or deal" className={field} /></label><label className="text-[10px] text-muted-foreground sm:col-span-2">Description<textarea value={draft.description} onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))} className="orion-glass-control mt-1.5 min-h-24 w-full resize-none rounded-lg p-3 text-sm text-foreground outline-none" /></label></div><footer className="mt-6 flex justify-end gap-2"><button type="button" onClick={onClose} className="rounded-lg border border-border px-4 py-2 text-xs text-muted-foreground">Cancel</button><button type="submit" className="orion-add-widget rounded-lg px-4 py-2 text-xs font-semibold">{task ? "Save changes" : "Create task"}</button></footer></form></div>;
}

function TaskDrawer({ task, onClose, onUpdate, onDelete }: { task: WorkspaceTask; onClose: () => void; onUpdate: (task: WorkspaceTask) => void; onDelete: () => void }) {
  const [tab, setTab] = useState<"details" | "subtasks" | "activity" | "files">("details");
  const [subtask, setSubtask] = useState("");
  const completed = task.subtasks.filter((item) => item.done).length;
  const pct = task.subtasks.length ? Math.round((completed / task.subtasks.length) * 100) : 0;
  function addSubtask(event: FormEvent) { event.preventDefault(); if (!subtask.trim()) return; onUpdate({ ...task, subtasks: [...task.subtasks, { id: `sub-${Date.now()}`, title: subtask.trim(), done: false, owner: task.assignee }] }); setSubtask(""); toast.success("Subtask added"); }
  return <div className="fixed inset-0 z-40 bg-black/45 backdrop-blur-[2px]" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><aside aria-label={`${task.title} details`} className="neon-panel absolute bottom-3 right-3 top-3 flex w-[430px] max-w-[calc(100vw-24px)] flex-col overflow-hidden rounded-2xl shadow-floating"><header className="p-5 pb-3"><div className="flex items-start gap-3"><button type="button" aria-label={task.status === "completed" ? "Reopen task" : "Complete task"} onClick={() => onUpdate({ ...task, status: task.status === "completed" ? "todo" : "completed" })} className={cn("mt-0.5 grid h-6 w-6 place-items-center rounded border", task.status === "completed" ? "border-success bg-success text-white" : "border-border")} >{task.status === "completed" ? <Check className="h-3.5 w-3.5" /> : null}</button><h2 className="min-w-0 flex-1 text-lg font-semibold leading-tight text-foreground">{task.title}</h2><button type="button" aria-label="Pin task" onClick={() => onUpdate({ ...task, pinned: !task.pinned })} className={cn("grid h-7 w-7 place-items-center", task.pinned ? "text-primary" : "text-muted-foreground")}><Pin className={cn("h-4 w-4", task.pinned && "fill-current")} /></button><button type="button" aria-label="Close" onClick={onClose} className="grid h-7 w-7 place-items-center text-muted-foreground"><X className="h-4 w-4" /></button></div><div className="mt-4 flex flex-wrap gap-2"><select aria-label="Task status" value={task.status} onChange={(e) => onUpdate({ ...task, status: e.target.value as WorkspaceTaskStatus })} className={cn("rounded-lg border px-3 py-2 text-[10px] outline-none", statusMeta[task.status].badge)}>{statusOrder.map((status) => <option key={status} value={status}>{statusMeta[status].label}</option>)}</select><select aria-label="Task priority" value={task.priority} onChange={(e) => onUpdate({ ...task, priority: e.target.value as WorkspaceTaskPriority })} className={cn("rounded-lg border px-3 py-2 text-[10px] capitalize outline-none", priorityStyle[task.priority])}>{(["low", "medium", "high"] as const).map((priority) => <option key={priority}>{priority}</option>)}</select><button type="button" onClick={() => toast.info("Tag manager opened")} className="px-2 text-[10px] text-muted-foreground">+ Add Tags</button></div></header><nav className="flex border-b border-border px-4">{(["details", "subtasks", "activity", "files"] as const).map((item) => <button key={item} type="button" onClick={() => setTab(item)} className={cn("border-b-2 px-3 py-3 text-[10px] capitalize", tab === item ? "border-primary text-foreground" : "border-transparent text-muted-foreground")}>{item}{item === "subtasks" && task.subtasks.length ? ` (${task.subtasks.length})` : ""}{item === "files" && task.files.length ? ` (${task.files.length})` : ""}</button>)}</nav><div className="min-h-0 flex-1 overflow-y-auto p-5">
    {tab === "details" ? <div className="space-y-5"><dl className="space-y-4 text-xs">{[["Assignee", task.assignee], ["Due Date", `${formatDate(task.dueDate)} · ${task.dueTime}`], ["Related To", task.relatedTo ?? "Not linked"], ["Task Type", task.taskType], ["Reminder", task.reminder]].map(([label, value]) => <div key={label} className="grid grid-cols-[110px_1fr] gap-3"><dt className="text-muted-foreground">{label}</dt><dd className="font-medium text-foreground">{value}</dd></div>)}</dl><section><h3 className="text-xs font-semibold text-foreground">Description</h3><p className="mt-2 text-xs leading-5 text-muted-foreground">{task.description}</p></section>{task.subtasks.length ? <section><div className="flex items-center justify-between"><h3 className="text-xs font-semibold text-foreground">Subtasks</h3><span className="text-[9px] text-primary">{completed}/{task.subtasks.length} completed</span></div><div className="mt-2 h-1.5 overflow-hidden rounded-full bg-foreground/10"><div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} /></div><div className="mt-3 space-y-2">{task.subtasks.map((item) => <button key={item.id} type="button" onClick={() => onUpdate({ ...task, subtasks: task.subtasks.map((sub) => sub.id === item.id ? { ...sub, done: !sub.done } : sub) })} className="flex w-full items-center gap-2 text-left text-xs"><span className={cn("grid h-4 w-4 place-items-center rounded-full border", item.done ? "border-success bg-success text-white" : "border-border")}>{item.done ? <Check className="h-2.5 w-2.5" /> : null}</span><span className={cn("flex-1 text-foreground", item.done && "text-muted-foreground line-through")}>{item.title}</span><Avatar className="h-5 w-5"><AvatarFallback className="text-[7px]">{getInitials(item.owner)}</AvatarFallback></Avatar></button>)}</div></section> : null}</div> : null}
    {tab === "subtasks" ? <div><form onSubmit={addSubtask} className="flex gap-2"><input value={subtask} onChange={(e) => setSubtask(e.target.value)} placeholder="Add a subtask…" className="orion-glass-control h-9 min-w-0 flex-1 rounded-lg px-3 text-xs text-foreground outline-none" /><button type="submit" className="rounded-lg bg-primary/15 px-3 text-xs text-primary">Add</button></form><div className="mt-4 space-y-2">{task.subtasks.map((item) => <button key={item.id} type="button" onClick={() => onUpdate({ ...task, subtasks: task.subtasks.map((sub) => sub.id === item.id ? { ...sub, done: !sub.done } : sub) })} className="orion-glass-control flex w-full items-center gap-3 rounded-xl p-3 text-left"><CheckCircle2 className={cn("h-4 w-4", item.done ? "text-success" : "text-muted-foreground")} /><span className="flex-1 text-xs text-foreground">{item.title}</span><span className="text-[9px] text-muted-foreground">{item.owner}</span></button>)}</div></div> : null}
    {tab === "activity" ? <div className="space-y-4">{task.activity.map((item) => <div key={item.id} className="flex gap-3"><span className="grid h-7 w-7 place-items-center rounded-full bg-primary/10 text-primary"><Activity className="h-3.5 w-3.5" /></span><div><p className="text-xs text-foreground">{item.label}</p><p className="mt-1 text-[9px] text-muted-foreground">{item.date} · {task.assignee}</p></div></div>)}</div> : null}
    {tab === "files" ? <div className="space-y-2">{task.files.length ? task.files.map((file) => <article key={file.id} className="orion-glass-control flex items-center gap-3 rounded-xl p-3"><span className="grid h-8 w-8 place-items-center rounded-lg bg-emerald-500/15 text-emerald-400"><FileText className="h-4 w-4" /></span><span className="flex-1"><span className="block text-xs text-foreground">{file.name}</span><span className="text-[9px] text-muted-foreground">{file.size}</span></span><button type="button" aria-label={`Download ${file.name}`} onClick={() => toast.success(`${file.name} download started`)} className="text-muted-foreground"><Download className="h-4 w-4" /></button></article>) : <p className="py-12 text-center text-xs text-muted-foreground">No files attached to this task.</p>}</div> : null}</div><footer className="flex justify-between border-t border-border p-4"><button type="button" onClick={onDelete} className="flex items-center gap-2 text-[10px] text-destructive"><Trash2 className="h-3.5 w-3.5" />Delete task</button><button type="button" onClick={() => toast.success("Task changes saved")} className="orion-add-widget rounded-lg px-4 py-2 text-[10px] font-semibold">Save changes</button></footer></aside></div>;
}

export function TasksWorkspace() {
  const searchParams = useSearchParams();
  // Real tasks from the CRM API — including the Maintenance Agent's alerts
  // (app down, failed deploys, escalations), which arrive through ingestion.
  const tasksQuery = useTasks();
  const leadsQuery = useLeads();
  const mutations = useTaskMutations();
  // Pin and subtasks have no API field yet: kept for this session only.
  const [overlay, setOverlay] = useState<Record<string, Partial<WorkspaceTask>>>({});
  const tasks = useMemo<WorkspaceTask[]>(() => {
    const leadNames = new Map((leadsQuery.data ?? []).map((lead) => [lead.id, fullName(lead.first_name, lead.last_name)]));
    const today = new Date().toISOString().slice(0, 10);
    return (tasksQuery.data ?? []).map((row) => {
      const due = row.due_date ?? row.created_at.slice(0, 10);
      const status: WorkspaceTaskStatus = row.status === "COMPLETED" ? "completed" : due < today ? "overdue" : "todo";
      const base: WorkspaceTask = {
        id: row.id,
        title: row.title,
        summary: row.description?.split("\n")[0]?.slice(0, 80) || (status === "overdue" ? "Overdue" : "Open"),
        status,
        priority: HIGH_PRIORITY.test(row.title) ? "high" : "medium",
        assignee: "Unassigned",
        dueDate: due,
        dueTime: "",
        relatedTo: row.lead_id ? leadNames.get(row.lead_id) : undefined,
        taskType: HIGH_PRIORITY.test(row.title) ? "Maintenance" : "General",
        reminder: "",
        description: row.description ?? "No description provided.",
        tags: HIGH_PRIORITY.test(row.title) ? ["Maintenance Agent"] : [],
        subtasks: [],
        activity: [{ id: "created", label: "Task created", date: row.created_at.slice(0, 10) }],
        files: [],
      };
      return { ...base, ...overlay[row.id] };
    });
  }, [tasksQuery.data, leadsQuery.data, overlay]);
  const [selectedId, setSelectedId] = useState<string | null>(() => searchParams.get("task") ?? null);
  const [dialogTask, setDialogTask] = useState<WorkspaceTask | null | undefined>(undefined);
  const [view, setView] = useState<"list" | "board">("list");
  const [query, setQuery] = useState("");
  const [assignee, setAssignee] = useState("all");
  const [priority, setPriority] = useState<WorkspaceTaskPriority | "all">("all");
  const [related, setRelated] = useState("all");
  const [dueFilter, setDueFilter] = useState<"all" | "overdue" | "upcoming">("all");
  const [advancedFilter, setAdvancedFilter] = useState<"all" | "with_files" | "pinned">("all");
  const [filterOpen, setFilterOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<WorkspaceTaskStatus>>(() => new Set(["completed"]));
  const [page, setPage] = useState(1);
  const selected = tasks.find((task) => task.id === selectedId) ?? null;
  const relatedRecords = useMemo(() => [...new Set(tasks.flatMap((task) => task.relatedTo ? [task.relatedTo] : []))], [tasks]);
  const filtered = useMemo(() => { const normalized = query.trim().toLowerCase(); return tasks.filter((task) => assignee === "all" || task.assignee === assignee).filter((task) => priority === "all" || task.priority === priority).filter((task) => related === "all" || task.relatedTo === related).filter((task) => dueFilter === "all" || (dueFilter === "overdue" ? task.status === "overdue" : task.dueDate >= "2026-08-20" && task.dueDate <= "2026-08-27")).filter((task) => advancedFilter === "all" || (advancedFilter === "with_files" ? task.files.length > 0 : Boolean(task.pinned))).filter((task) => !normalized || `${task.title} ${task.summary} ${task.relatedTo ?? ""}`.toLowerCase().includes(normalized)); }, [advancedFilter, assignee, dueFilter, priority, query, related, tasks]);
  const pageSize = 10; const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize)); const currentPage = Math.min(page, pageCount); const pageTasks = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const count = (status: WorkspaceTaskStatus) => tasks.filter((task) => task.status === status).length;
  const metrics = [{ label: "All Tasks", value: tasks.length, icon: ClipboardCheck, tone: "#22d3c5" }, { label: "To Do", value: count("todo"), icon: List, tone: "#3b82f6" }, { label: "In Progress", value: count("in_progress"), icon: Clock3, tone: "#f59e0b" }, { label: "Completed", value: count("completed"), icon: CheckCircle2, tone: "#22c55e" }, { label: "Overdue", value: count("overdue"), icon: Bell, tone: "#ef4444" }];
  async function updateTask(next: WorkspaceTask) {
    const current = tasks.find((task) => task.id === next.id);
    if (!current) return;
    try {
      if (next.status === "completed" && current.status !== "completed") {
        await mutations.complete.mutateAsync(next.id);
        toast.success("Task completed");
      } else if (next.status !== "completed" && current.status === "completed") {
        toast.info("Completed tasks stay closed; create a follow-up task instead");
      }
      setOverlay((all) => ({ ...all, [next.id]: { pinned: next.pinned, subtasks: next.subtasks } }));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update the task");
    }
  }
  async function saveTask(draft: WorkspaceTaskDraft) {
    try {
      if (dialogTask) {
        await crmPatchTask(dialogTask.id, draft);
        toast.success("Task updated");
      } else {
        const created = await mutations.create.mutateAsync({ title: draft.title, description: draft.description, due_date: draft.dueDate || null });
        setSelectedId(created.id);
        toast.success("Task created");
      }
      setDialogTask(undefined);
      setPage(1);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save the task");
    }
  }
  async function deleteTask(id: string) {
    try {
      await mutations.remove.mutateAsync(id);
      setSelectedId(null);
      toast.success("Task deleted");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not delete the task");
    }
  }
  async function crmPatchTask(id: string, draft: WorkspaceTaskDraft) {
    await crmApi(`/api/v1/tasks/${id}`, { method: "PATCH", body: { title: draft.title, description: draft.description, due_date: draft.dueDate || null } });
    await tasksQuery.refetch();
  }
  function toggleCollapse(status: WorkspaceTaskStatus) { setCollapsed((current) => { const next = new Set(current); if (next.has(status)) next.delete(status); else next.add(status); return next; }); }

  return <div className="space-y-3"><header className="flex flex-wrap items-start justify-between gap-3"><div><h1 className="text-xl font-semibold tracking-tight text-foreground">Tasks</h1><p className="mt-0.5 text-[11px] text-muted-foreground">Organize, prioritize, and complete tasks that drive your deals forward.</p></div><div className="flex gap-2"><button type="button" onClick={() => setView((current) => current === "list" ? "board" : "list")} className="orion-glass-control flex h-8 items-center gap-2 rounded-lg px-3 text-[10px]">{view === "list" ? <List className="h-3.5 w-3.5" /> : <LayoutGrid className="h-3.5 w-3.5" />}{view === "list" ? "List View" : "Board View"}<ChevronDown className="h-3 w-3" /></button><button type="button" onClick={() => setFilterOpen((open) => !open)} className="orion-glass-control flex h-8 items-center gap-2 rounded-lg px-3 text-[10px]"><Filter className="h-3.5 w-3.5" />Filter</button><button type="button" onClick={() => setDialogTask(null)} className="orion-add-widget flex h-8 items-center gap-2 rounded-lg px-4 text-[10px] font-semibold"><Plus className="h-3.5 w-3.5" />New Task</button></div></header>
  <section className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">{metrics.map((metric) => <Metric key={metric.label} {...metric} total={tasks.length} />)}</section>
  <section className="orion-panel overflow-visible"><div className="relative flex flex-wrap items-center gap-2 border-b border-border p-3"><label className="orion-glass-control flex h-8 w-52 items-center gap-2 rounded-lg px-3"><Search className="h-3.5 w-3.5 text-muted-foreground" /><input aria-label="Search tasks" value={query} onChange={(e) => { setQuery(e.target.value); setPage(1); }} placeholder="Search tasks…" className="min-w-0 flex-1 bg-transparent text-[10px] text-foreground outline-none" /></label><select aria-label="Assignee filter" value={assignee} onChange={(e) => { setAssignee(e.target.value); setPage(1); }} className="orion-glass-control h-8 w-32 rounded-lg px-2 text-[9px]"><option value="all">All Assignees</option>{assignees.map((name) => <option key={name}>{name}</option>)}</select><select aria-label="Due date filter" value={dueFilter} onChange={(e) => { setDueFilter(e.target.value as "all" | "overdue" | "upcoming"); setPage(1); }} className="orion-glass-control h-8 w-32 rounded-lg px-2 text-[9px]"><option value="all">All Due Dates</option><option value="overdue">Overdue</option><option value="upcoming">Next 7 Days</option></select><select aria-label="Priority filter" value={priority} onChange={(e) => { setPriority(e.target.value as WorkspaceTaskPriority | "all"); setPage(1); }} className="orion-glass-control h-8 w-28 rounded-lg px-2 text-[9px]"><option value="all">All Priority</option>{(["low", "medium", "high"] as const).map((item) => <option key={item}>{item}</option>)}</select><select aria-label="Related record filter" value={related} onChange={(e) => { setRelated(e.target.value); setPage(1); }} className="orion-glass-control h-8 w-36 rounded-lg px-2 text-[9px]"><option value="all">All Related To</option>{relatedRecords.map((item) => <option key={item}>{item}</option>)}</select><button type="button" onClick={() => setFilterOpen((open) => !open)} aria-expanded={filterOpen} className="orion-glass-control flex h-8 items-center gap-2 rounded-lg px-3 text-[9px]"><Filter className="h-3.5 w-3.5" />More Filters<ChevronDown className="h-3 w-3" /></button><button type="button" aria-label="Task table settings" onClick={() => toast.info("Task table preferences opened")} className="orion-glass-control grid h-8 w-8 place-items-center rounded-lg text-muted-foreground"><SlidersHorizontal className="h-3.5 w-3.5" /></button>{filterOpen ? <div className="absolute right-12 top-12 z-30 w-44 rounded-xl border border-border bg-popover/95 p-2 shadow-floating backdrop-blur-xl"><p className="px-2 py-1 text-[8px] font-medium uppercase tracking-wider text-muted-foreground">Advanced filters</p>{[["all", "All tasks"], ["with_files", "Has attachments"], ["pinned", "Pinned tasks"]].map(([value, label]) => <button key={value} type="button" onClick={() => { setAdvancedFilter(value as "all" | "with_files" | "pinned"); setFilterOpen(false); setPage(1); }} className={cn("block w-full rounded-lg px-2 py-2 text-left text-[9px]", advancedFilter === value ? "bg-primary/10 text-primary" : "text-foreground hover:bg-foreground/[0.05]")}>{label}</button>)}<button type="button" onClick={() => { setAssignee("all"); setDueFilter("all"); setPriority("all"); setRelated("all"); setAdvancedFilter("all"); setQuery(""); setPage(1); setFilterOpen(false); }} className="mt-1 w-full border-t border-border px-2 pt-2 text-left text-[9px] text-primary">Reset all filters</button></div> : null}</div>
  {view === "list" ? <div>{statusOrder.map((status) => { const items = pageTasks.filter((task) => task.status === status); if (!items.length) return null; const meta = statusMeta[status]; return <section key={status}><button type="button" onClick={() => toggleCollapse(status)} className="flex w-full items-center gap-2 border-b border-border bg-foreground/[0.02] px-4 py-2 text-left"><ChevronDown className={cn("h-3.5 w-3.5 transition", collapsed.has(status) && "-rotate-90")} /><span className="text-xs font-medium" style={{ color: meta.color }}>{meta.label} ({items.length})</span></button>{collapsed.has(status) ? null : <div className="overflow-x-auto"><table className="w-full min-w-[900px] text-left"><thead><tr className="border-b border-border text-[9px] text-muted-foreground"><th className="w-10 px-4 py-2" /><th>Task</th><th>Assignee</th><th>Priority</th><th>Due Date</th><th>Related To</th><th className="w-12" /></tr></thead><tbody>{items.map((task) => <tr key={task.id} className="border-b border-border/60 text-[10px] hover:bg-foreground/[0.025]"><td className="px-4 py-2.5"><button type="button" aria-label={task.status === "completed" ? `Reopen ${task.title}` : `Complete ${task.title}`} onClick={() => updateTask({ ...task, status: task.status === "completed" ? "todo" : "completed" })} className={cn("grid h-5 w-5 place-items-center rounded border", task.status === "completed" ? "border-success bg-success text-white" : "border-border")}>{task.status === "completed" ? <Check className="h-3 w-3" /> : null}</button></td><td><button type="button" onClick={() => setSelectedId(task.id)} className="text-left"><span className={cn("block font-medium text-foreground", task.status === "completed" && "line-through opacity-60")}>{task.title}</span><span className="text-[8px] text-muted-foreground">{task.summary}</span></button></td><td><span className="flex items-center gap-2"><Avatar className="h-6 w-6"><AvatarFallback className="text-[7px]">{getInitials(task.assignee)}</AvatarFallback></Avatar>{task.assignee}</span></td><td><span className={cn("rounded border px-2 py-1 text-[8px] capitalize", priorityStyle[task.priority])}>{task.priority}</span></td><td className={cn(status === "overdue" ? "text-red-400" : status === "completed" ? "text-success" : "text-muted-foreground")}>{formatDate(task.dueDate)}</td><td>{task.relatedTo ? <span className="flex items-center gap-2 text-foreground"><span className="grid h-5 w-5 place-items-center rounded bg-primary/10 text-[8px] text-primary">{task.relatedTo[0]}</span>{task.relatedTo}</span> : <span className="text-muted-foreground">—</span>}</td><td><button type="button" aria-label={`Actions for ${task.title}`} onClick={() => { setSelectedId(task.id); setDialogTask(task); }} className="text-muted-foreground"><EllipsisVertical className="h-4 w-4" /></button></td></tr>)}</tbody></table></div>}</section>; })}</div> : <div className="grid gap-3 p-3 lg:grid-cols-4">{statusOrder.map((status) => <section key={status} className="rounded-xl border border-border bg-black/10 p-2"><header className="flex items-center justify-between px-1 py-2"><span className="text-[10px] font-semibold" style={{ color: statusMeta[status].color }}>{statusMeta[status].label}</span><span className="rounded-full bg-foreground/5 px-2 text-[9px] text-muted-foreground">{filtered.filter((task) => task.status === status).length}</span></header><div className="space-y-2">{filtered.filter((task) => task.status === status).map((task) => <button key={task.id} type="button" onClick={() => setSelectedId(task.id)} className="orion-glass-control w-full rounded-xl p-3 text-left"><span className="block text-[10px] font-medium text-foreground">{task.title}</span><span className="mt-1 block text-[8px] text-muted-foreground">{task.relatedTo ?? task.summary}</span><span className="mt-3 flex items-center justify-between"><span className={cn("rounded border px-2 py-1 text-[7px] capitalize", priorityStyle[task.priority])}>{task.priority}</span><span className="text-[8px] text-muted-foreground">{formatDate(task.dueDate)}</span></span></button>)}</div></section>)}</div>}
  <footer className="flex items-center justify-between px-4 py-3 text-[9px] text-muted-foreground"><span>Showing {filtered.length ? (currentPage - 1) * pageSize + 1 : 0} to {Math.min(currentPage * pageSize, filtered.length)} of {filtered.length} tasks</span><div className="flex items-center gap-1"><button type="button" aria-label="Previous page" disabled={currentPage === 1} onClick={() => setPage((value) => Math.max(1, value - 1))} className="grid h-7 w-7 place-items-center rounded-lg border border-border disabled:opacity-40"><ChevronLeft className="h-3.5 w-3.5" /></button>{Array.from({ length: pageCount }, (_, index) => index + 1).map((value) => <button key={value} type="button" aria-current={value === currentPage ? "page" : undefined} onClick={() => setPage(value)} className={cn("h-7 min-w-7 rounded-lg", value === currentPage ? "border border-primary/30 bg-primary/10 text-primary" : "text-muted-foreground")}>{value}</button>)}<button type="button" aria-label="Next page" disabled={currentPage === pageCount} onClick={() => setPage((value) => Math.min(pageCount, value + 1))} className="grid h-7 w-7 place-items-center rounded-lg border border-border disabled:opacity-40"><ChevronRight className="h-3.5 w-3.5" /></button></div></footer></section>
  {selected ? <TaskDrawer task={selected} onClose={() => setSelectedId(null)} onUpdate={updateTask} onDelete={() => deleteTask(selected.id)} /> : null}{dialogTask !== undefined ? <TaskDialog task={dialogTask ?? undefined} onClose={() => setDialogTask(undefined)} onSave={saveTask} /> : null}</div>;
}
