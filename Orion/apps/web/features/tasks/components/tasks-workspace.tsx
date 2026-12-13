"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { useSearchParams } from "next/navigation";
import {
  Activity,
  Bell,
  Check,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  Clock3,
  Download,
  EllipsisVertical,
  FileText,
  Filter,
  LayoutGrid,
  List,
  Pin,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Avatar, AvatarFallback } from "@/shared/components/ui/avatar";
import { KpiCard } from "@/shared/components/ui/kpi-card";
import { cn, formatDate, getInitials } from "@/shared/lib/utils";
import { fullName, useLeads, useTaskMutations, useTasks } from "@/features/crm/api";
import type { WorkspaceTask, WorkspaceTaskDraft, WorkspaceTaskPriority, WorkspaceTaskStatus } from "../types";
import { useDebouncedValue } from "@/shared/hooks/use-debounced-value";
import { BulkButton, DataTable, type DataTableColumn } from "@/shared/components/data-table";
import { useUndoDelete } from "@/shared/components/data-table/use-undo-delete";
import { FieldError } from "@/shared/components/ui/field-error";
import { useFormValidation } from "@/shared/hooks/use-form-validation";
import { maxLength, required, rules } from "@/shared/lib/validators";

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

const TASK_RULES = {
  title: rules(required("a title for the task"), maxLength(200, "The title")),
  summary: maxLength(200, "The summary"),
};

function TaskDialog({ task, onClose, onSave }: { task?: WorkspaceTask; onClose: () => void; onSave: (draft: WorkspaceTaskDraft) => void }) {
  const [draft, setDraft] = useState<WorkspaceTaskDraft>({ title: task?.title ?? "", summary: task?.summary ?? "", status: task?.status ?? "todo", priority: task?.priority ?? "medium", assignee: task?.assignee ?? assignees[0], dueDate: task?.dueDate ?? new Date().toISOString().slice(0, 10), relatedTo: task?.relatedTo ?? "", description: task?.description ?? "" });
  const v = useFormValidation(draft, TASK_RULES, "task");
  function submit(event: FormEvent) { event.preventDefault(); if (!v.validateAll()) return; onSave({ ...draft, title: draft.title.trim(), summary: draft.summary.trim() || "New task", description: draft.description.trim() || "No description provided." }); }
  const field = "orion-glass-control mt-1.5 h-10 w-full rounded-lg px-3 text-sm text-foreground outline-none aria-[invalid]:border-destructive/60";
  return <div className="fixed inset-0 z-50 grid place-items-center p-4" role="dialog" aria-modal="true" aria-labelledby="task-dialog-title"><button type="button" aria-label="Close task dialog" onClick={onClose} className="absolute inset-0 bg-black/70 backdrop-blur-sm" /><form onSubmit={submit} noValidate className="neon-panel relative z-10 w-full max-w-2xl rounded-2xl p-5 shadow-floating"><header className="flex justify-between"><div><h2 id="task-dialog-title" className="text-base font-semibold text-foreground">{task ? "Edit task" : "Create new task"}</h2><p className="mt-1 text-xs text-muted-foreground">Capture ownership, timing, and CRM context.</p></div><button type="button" aria-label="Close" onClick={onClose} className="h-8 w-8 text-muted-foreground"><X className="h-4 w-4" /></button></header><div className="mt-5 grid gap-4 sm:grid-cols-2"><label className="text-xs text-muted-foreground">Task title<input autoFocus value={draft.title} onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))} {...v.field("title")} className={field} /><FieldError id={v.errorId("title")} message={v.error("title")} /></label><label className="text-xs text-muted-foreground">Short summary<input value={draft.summary} onChange={(e) => setDraft((d) => ({ ...d, summary: e.target.value }))} {...v.field("summary")} className={field} /><FieldError id={v.errorId("summary")} message={v.error("summary")} /></label><label className="text-xs text-muted-foreground">Status<select value={draft.status} onChange={(e) => setDraft((d) => ({ ...d, status: e.target.value as WorkspaceTaskStatus }))} className={field}>{statusOrder.map((status) => <option key={status} value={status}>{statusMeta[status].label}</option>)}</select></label><label className="text-xs text-muted-foreground">Priority<select value={draft.priority} onChange={(e) => setDraft((d) => ({ ...d, priority: e.target.value as WorkspaceTaskPriority }))} className={field}>{(["low", "medium", "high"] as const).map((priority) => <option key={priority}>{priority}</option>)}</select></label><label className="text-xs text-muted-foreground">Assignee<select value={draft.assignee} onChange={(e) => setDraft((d) => ({ ...d, assignee: e.target.value }))} className={field}>{assignees.map((name) => <option key={name}>{name}</option>)}</select></label><label className="text-xs text-muted-foreground">Due date<input type="date" value={draft.dueDate} onChange={(e) => setDraft((d) => ({ ...d, dueDate: e.target.value }))} className={field} /></label><label className="text-xs text-muted-foreground sm:col-span-2">Related CRM record<input value={draft.relatedTo} onChange={(e) => setDraft((d) => ({ ...d, relatedTo: e.target.value }))} placeholder="Company, contact, or deal" className={field} /></label><label className="text-xs text-muted-foreground sm:col-span-2">Description<textarea value={draft.description} onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))} className="orion-glass-control mt-1.5 min-h-24 w-full resize-none rounded-lg p-3 text-sm text-foreground outline-none" /></label></div><footer className="mt-6 flex justify-end gap-2"><button type="button" onClick={onClose} className="rounded-lg border border-border px-4 py-2 text-xs text-muted-foreground">Cancel</button><button type="submit" className="orion-add-widget rounded-lg px-4 py-2 text-xs font-semibold">{task ? "Save changes" : "Create task"}</button></footer></form></div>;
}

function TaskDrawer({ task, onClose, onUpdate, onDelete }: { task: WorkspaceTask; onClose: () => void; onUpdate: (task: WorkspaceTask) => void; onDelete: () => void }) {
  const [tab, setTab] = useState<"details" | "subtasks" | "activity" | "files">("details");
  const [subtask, setSubtask] = useState("");
  const completed = task.subtasks.filter((item) => item.done).length;
  const pct = task.subtasks.length ? Math.round((completed / task.subtasks.length) * 100) : 0;
  function addSubtask(event: FormEvent) { event.preventDefault(); if (!subtask.trim()) return; onUpdate({ ...task, subtasks: [...task.subtasks, { id: `sub-${Date.now()}`, title: subtask.trim(), done: false, owner: task.assignee }] }); setSubtask(""); toast.success("Subtask added"); }
  return <div className="fixed inset-0 z-40 bg-black/45 backdrop-blur-[2px]" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><aside aria-label={`${task.title} details`} className="neon-panel absolute bottom-3 right-3 top-3 flex w-[430px] max-w-[calc(100vw-24px)] flex-col overflow-hidden rounded-2xl shadow-floating"><header className="p-5 pb-3"><div className="flex items-start gap-3"><button type="button" aria-label={task.status === "completed" ? "Reopen task" : "Complete task"} onClick={() => onUpdate({ ...task, status: task.status === "completed" ? "todo" : "completed" })} className={cn("mt-0.5 grid h-6 w-6 place-items-center rounded border", task.status === "completed" ? "border-success bg-success text-white" : "border-border")} >{task.status === "completed" ? <Check className="h-3.5 w-3.5" /> : null}</button><h2 className="min-w-0 flex-1 text-lg font-semibold leading-tight text-foreground">{task.title}</h2><button type="button" aria-label="Pin task" onClick={() => onUpdate({ ...task, pinned: !task.pinned })} className={cn("grid h-7 w-7 place-items-center", task.pinned ? "text-primary" : "text-muted-foreground")}><Pin className={cn("h-4 w-4", task.pinned && "fill-current")} /></button><button type="button" aria-label="Close" onClick={onClose} className="grid h-7 w-7 place-items-center text-muted-foreground"><X className="h-4 w-4" /></button></div><div className="mt-4 flex flex-wrap gap-2"><select aria-label="Task status" value={task.status} onChange={(e) => onUpdate({ ...task, status: e.target.value as WorkspaceTaskStatus })} className={cn("rounded-lg border px-3 py-2 text-xs outline-none", statusMeta[task.status].badge)}>{statusOrder.map((status) => <option key={status} value={status}>{statusMeta[status].label}</option>)}</select><select aria-label="Task priority" value={task.priority} onChange={(e) => onUpdate({ ...task, priority: e.target.value as WorkspaceTaskPriority })} className={cn("rounded-lg border px-3 py-2 text-xs capitalize outline-none", priorityStyle[task.priority])}>{(["low", "medium", "high"] as const).map((priority) => <option key={priority}>{priority}</option>)}</select><button type="button" onClick={() => toast.info("Tag manager opened")} className="px-2 text-xs text-muted-foreground">+ Add Tags</button></div></header><nav className="flex border-b border-border px-4">{(["details", "subtasks", "activity", "files"] as const).map((item) => <button key={item} type="button" onClick={() => setTab(item)} className={cn("border-b-2 px-3 py-3 text-xs capitalize", tab === item ? "border-primary text-foreground" : "border-transparent text-muted-foreground")}>{item}{item === "subtasks" && task.subtasks.length ? ` (${task.subtasks.length})` : ""}{item === "files" && task.files.length ? ` (${task.files.length})` : ""}</button>)}</nav><div className="min-h-0 flex-1 overflow-y-auto p-5">
    {tab === "details" ? <div className="space-y-5"><dl className="space-y-4 text-xs">{[["Assignee", task.assignee], ["Due Date", `${formatDate(task.dueDate)} · ${task.dueTime}`], ["Related To", task.relatedTo ?? "Not linked"], ["Task Type", task.taskType], ["Reminder", task.reminder]].map(([label, value]) => <div key={label} className="grid grid-cols-[110px_1fr] gap-3"><dt className="text-muted-foreground">{label}</dt><dd className="font-medium text-foreground">{value}</dd></div>)}</dl><section><h3 className="text-xs font-semibold text-foreground">Description</h3><p className="mt-2 text-xs leading-5 text-muted-foreground">{task.description}</p></section>{task.subtasks.length ? <section><div className="flex items-center justify-between"><h3 className="text-xs font-semibold text-foreground">Subtasks</h3><span className="text-xs text-primary">{completed}/{task.subtasks.length} completed</span></div><div className="mt-2 h-1.5 overflow-hidden rounded-full bg-foreground/10"><div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} /></div><div className="mt-3 space-y-2">{task.subtasks.map((item) => <button key={item.id} type="button" onClick={() => onUpdate({ ...task, subtasks: task.subtasks.map((sub) => sub.id === item.id ? { ...sub, done: !sub.done } : sub) })} className="flex w-full items-center gap-2 text-left text-xs"><span className={cn("grid h-4 w-4 place-items-center rounded-full border", item.done ? "border-success bg-success text-white" : "border-border")}>{item.done ? <Check className="h-2.5 w-2.5" /> : null}</span><span className={cn("flex-1 text-foreground", item.done && "text-muted-foreground line-through")}>{item.title}</span><Avatar className="h-5 w-5"><AvatarFallback className="text-xs">{getInitials(item.owner)}</AvatarFallback></Avatar></button>)}</div></section> : null}</div> : null}
    {tab === "subtasks" ? <div><form onSubmit={addSubtask} className="flex gap-2"><input value={subtask} onChange={(e) => setSubtask(e.target.value)} placeholder="Add a subtask…" className="orion-glass-control h-9 min-w-0 flex-1 rounded-lg px-3 text-xs text-foreground outline-none" /><button type="submit" className="rounded-lg bg-primary/15 px-3 text-xs text-primary">Add</button></form><div className="mt-4 space-y-2">{task.subtasks.map((item) => <button key={item.id} type="button" onClick={() => onUpdate({ ...task, subtasks: task.subtasks.map((sub) => sub.id === item.id ? { ...sub, done: !sub.done } : sub) })} className="orion-glass-control flex w-full items-center gap-3 rounded-xl p-3 text-left"><CheckCircle2 className={cn("h-4 w-4", item.done ? "text-success" : "text-muted-foreground")} /><span className="flex-1 text-xs text-foreground">{item.title}</span><span className="text-xs text-muted-foreground">{item.owner}</span></button>)}</div></div> : null}
    {tab === "activity" ? <div className="space-y-4">{task.activity.map((item) => <div key={item.id} className="flex gap-3"><span className="grid h-7 w-7 place-items-center rounded-full bg-primary/10 text-primary"><Activity className="h-3.5 w-3.5" /></span><div><p className="text-xs text-foreground">{item.label}</p><p className="mt-1 text-xs text-muted-foreground">{item.date} · {task.assignee}</p></div></div>)}</div> : null}
    {tab === "files" ? <div className="space-y-2">{task.files.length ? task.files.map((file) => <article key={file.id} className="orion-glass-control flex items-center gap-3 rounded-xl p-3"><span className="grid h-8 w-8 place-items-center rounded-lg bg-emerald-500/15 text-emerald-400"><FileText className="h-4 w-4" /></span><span className="flex-1"><span className="block text-xs text-foreground">{file.name}</span><span className="text-xs text-muted-foreground">{file.size}</span></span><button type="button" aria-label={`Download ${file.name}`} onClick={() => toast.success(`${file.name} download started`)} className="text-muted-foreground"><Download className="h-4 w-4" /></button></article>) : <p className="py-4 text-center text-xs text-muted-foreground">No files attached to this task.</p>}</div> : null}</div><footer className="flex justify-between border-t border-border p-4"><button type="button" onClick={onDelete} className="flex items-center gap-2 text-xs text-destructive"><Trash2 className="h-3.5 w-3.5" />Delete task</button><button type="button" onClick={() => toast.success("Task changes saved")} className="orion-add-widget rounded-lg px-4 py-2 text-xs font-semibold">Save changes</button></footer></aside></div>;
}

export function TasksWorkspace() {
  const searchParams = useSearchParams();
  // Real tasks from the CRM API — including the Maintenance Agent's alerts
  // (app down, failed deploys, escalations), which arrive through ingestion.
  const tasksQuery = useTasks();
  const leadsQuery = useLeads();
  const mutations = useTaskMutations();
  const { hidden, remove } = useUndoDelete();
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
  const debouncedQuery = useDebouncedValue(query);
  const [assignee, setAssignee] = useState("all");
  const [priority, setPriority] = useState<WorkspaceTaskPriority | "all">("all");
  const [related, setRelated] = useState("all");
  const [dueFilter, setDueFilter] = useState<"all" | "overdue" | "upcoming">("all");
  const [advancedFilter, setAdvancedFilter] = useState<"all" | "with_files" | "pinned">("all");
  const [filterOpen, setFilterOpen] = useState(false);
  const selected = tasks.find((task) => task.id === selectedId) ?? null;
  const relatedRecords = useMemo(() => [...new Set(tasks.flatMap((task) => task.relatedTo ? [task.relatedTo] : []))], [tasks]);
  const filtered = useMemo(() => { const normalized = debouncedQuery.trim().toLowerCase(); return tasks.filter((task) => assignee === "all" || task.assignee === assignee).filter((task) => priority === "all" || task.priority === priority).filter((task) => related === "all" || task.relatedTo === related).filter((task) => dueFilter === "all" || (dueFilter === "overdue" ? task.status === "overdue" : task.dueDate >= "2026-08-20" && task.dueDate <= "2026-08-27")).filter((task) => advancedFilter === "all" || (advancedFilter === "with_files" ? task.files.length > 0 : Boolean(task.pinned))).filter((task) => !normalized || `${task.title} ${task.summary} ${task.relatedTo ?? ""}`.toLowerCase().includes(normalized)); }, [advancedFilter, assignee, dueFilter, priority, debouncedQuery, related, tasks]);
  const count = (status: WorkspaceTaskStatus) => tasks.filter((task) => task.status === status).length;
  const metrics = [{ label: "All Tasks", value: tasks.length, icon: ClipboardCheck, tone: "#22d3c5" }, { label: "To Do", value: count("todo"), icon: List, tone: "#3b82f6" }, { label: "In Progress", value: count("in_progress"), icon: Clock3, tone: "#f59e0b" }, { label: "Completed", value: count("completed"), icon: CheckCircle2, tone: "#22c55e" }, { label: "Overdue", value: count("overdue"), icon: Bell, tone: "#ef4444" }];
  const updateTaskRef = useRef<(task: WorkspaceTask) => void>(() => {});
  async function updateTask(next: WorkspaceTask) {
    const current = tasks.find((task) => task.id === next.id);
    if (!current) return;
    // completes at once; a failed save rolls back with its own toast
    if (next.status === "completed" && current.status !== "completed") {
      mutations.complete.mutate(next.id, { onSuccess: () => toast.success("Task completed") });
    } else if (next.status !== "completed" && current.status === "completed") {
      toast.info("Completed tasks stay closed; create a follow-up task instead");
    }
    setOverlay((all) => ({ ...all, [next.id]: { pinned: next.pinned, subtasks: next.subtasks } }));
  }
  useEffect(() => { updateTaskRef.current = updateTask; });
  // saves show at once; a failed save rolls back with its own toast
  function saveTask(draft: WorkspaceTaskDraft) {
    const body = { title: draft.title, description: draft.description, due_date: draft.dueDate || null };
    if (dialogTask) {
      mutations.update.mutate({ id: dialogTask.id, ...body }, { onSuccess: () => toast.success("Task updated") });
    } else {
      mutations.create.mutate(body, {
        onSuccess: (created) => { setSelectedId(created.id); toast.success("Task created"); },
      });
    }
    setDialogTask(undefined);
   
  }
  function deleteTasks(ids: string[]) {
    setSelectedId(null);
    // rows hide at once; the delete is sent when the Undo toast closes
    remove(ids, {
      noun: ["task", "tasks"],
      commit: (list) => Promise.allSettled(list.map((id) => mutations.remove.mutateAsync(id))),
    });
  }
  function deleteTask(id: string) { deleteTasks([id]); }
  async function completeMany(ids: string[]) {
    const results = await Promise.allSettled(ids.map((id) => mutations.complete.mutateAsync(id)));
    if (results.every((r) => r.status === "fulfilled")) toast.success(`${ids.length} task${ids.length === 1 ? "" : "s"} completed`);
  }
  const listRows = useMemo(() => filtered.filter((task) => !hidden.has(task.id)), [filtered, hidden]);
  const columns = useMemo<Array<DataTableColumn<WorkspaceTask>>>(() => [
    {
      id: "done", header: "Done", headerClassName: "w-14",
      cell: (task) => <button type="button" aria-label={task.status === "completed" ? `Reopen ${task.title}` : `Complete ${task.title}`} onClick={() => updateTaskRef.current({ ...task, status: task.status === "completed" ? "todo" : "completed" })} className={cn("grid h-6 w-6 place-items-center rounded border", task.status === "completed" ? "border-success bg-success text-white" : "border-border hover:border-primary/50")}>{task.status === "completed" ? <Check className="h-3.5 w-3.5" /> : null}</button>,
    },
    {
      id: "title", header: "Task", headerClassName: "min-w-64", sortValue: (task) => task.title.toLowerCase(),
      cell: (task) => <span><span className={cn("block font-medium text-foreground", task.status === "completed" && "line-through opacity-60")}>{task.title}</span><span className="text-xs text-muted-foreground">{task.summary}</span></span>,
    },
    {
      id: "status", header: "Status", sortValue: (task) => statusOrder.indexOf(task.status),
      filter: { value: (task) => task.status, options: statusOrder.map((status) => ({ value: status, label: statusMeta[status].label })) },
      cell: (task) => <span className={cn("rounded border px-2 py-1 text-xs", statusMeta[task.status].badge)}>{statusMeta[task.status].label}</span>,
    },
    { id: "assignee", header: "Assignee", sortValue: (task) => task.assignee, cell: (task) => <span className="flex items-center gap-2 text-muted-foreground"><Avatar className="h-6 w-6"><AvatarFallback className="text-xs">{getInitials(task.assignee)}</AvatarFallback></Avatar>{task.assignee}</span> },
    { id: "priority", header: "Priority", sortValue: (task) => ["high", "medium", "low"].indexOf(task.priority), cell: (task) => <span className={cn("rounded border px-2 py-1 text-xs capitalize", priorityStyle[task.priority])}>{task.priority}</span> },
    { id: "due", header: "Due date", sortValue: (task) => task.dueDate, cell: (task) => <span className={cn(task.status === "overdue" ? "text-red-400" : task.status === "completed" ? "text-success" : "text-muted-foreground")}>{formatDate(task.dueDate)}</span> },
    { id: "related", header: "Related to", sortValue: (task) => task.relatedTo ?? "", cell: (task) => task.relatedTo ? <span className="text-foreground">{task.relatedTo}</span> : <span className="text-muted-foreground">—</span> },
  ], []);

  return <div className="space-y-3"><header className="flex flex-wrap items-start justify-between gap-3"><div><h1 className="text-xl font-semibold tracking-tight text-foreground">Tasks</h1><p className="mt-0.5 text-xs text-muted-foreground">Organize, prioritize, and complete tasks that drive your deals forward.</p></div><div className="flex gap-2"><button type="button" onClick={() => setView((current) => current === "list" ? "board" : "list")} className="orion-glass-control flex h-8 items-center gap-2 rounded-lg px-3 text-xs">{view === "list" ? <List className="h-3.5 w-3.5" /> : <LayoutGrid className="h-3.5 w-3.5" />}{view === "list" ? "List View" : "Board View"}<ChevronDown className="h-3 w-3" /></button><button type="button" onClick={() => setFilterOpen((open) => !open)} className="orion-glass-control flex h-8 items-center gap-2 rounded-lg px-3 text-xs"><Filter className="h-3.5 w-3.5" />Filter</button><button type="button" onClick={() => setDialogTask(null)} className="orion-add-widget flex h-8 items-center gap-2 rounded-lg px-4 text-xs font-semibold"><Plus className="h-3.5 w-3.5" />New Task</button></div></header>
  <section className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">{metrics.map((metric) => <Metric key={metric.label} {...metric} total={tasks.length} />)}</section>
  <section className="orion-panel overflow-visible"><div className="relative flex flex-wrap items-center gap-2 border-b border-border p-3"><label className="orion-glass-control flex h-8 w-52 items-center gap-2 rounded-lg px-3"><Search className="h-3.5 w-3.5 text-muted-foreground" /><input aria-label="Search tasks" value={query} onChange={(e) => { setQuery(e.target.value); }} placeholder="Search tasks…" className="min-w-0 flex-1 bg-transparent text-xs text-foreground outline-none" /></label><select aria-label="Assignee filter" value={assignee} onChange={(e) => { setAssignee(e.target.value); }} className="orion-glass-control h-8 w-32 rounded-lg px-2 text-xs"><option value="all">All Assignees</option>{assignees.map((name) => <option key={name}>{name}</option>)}</select><select aria-label="Due date filter" value={dueFilter} onChange={(e) => { setDueFilter(e.target.value as "all" | "overdue" | "upcoming"); }} className="orion-glass-control h-8 w-32 rounded-lg px-2 text-xs"><option value="all">All Due Dates</option><option value="overdue">Overdue</option><option value="upcoming">Next 7 Days</option></select><select aria-label="Priority filter" value={priority} onChange={(e) => { setPriority(e.target.value as WorkspaceTaskPriority | "all"); }} className="orion-glass-control h-8 w-28 rounded-lg px-2 text-xs"><option value="all">All Priority</option>{(["low", "medium", "high"] as const).map((item) => <option key={item}>{item}</option>)}</select><select aria-label="Related record filter" value={related} onChange={(e) => { setRelated(e.target.value); }} className="orion-glass-control h-8 w-36 rounded-lg px-2 text-xs"><option value="all">All Related To</option>{relatedRecords.map((item) => <option key={item}>{item}</option>)}</select><button type="button" onClick={() => setFilterOpen((open) => !open)} aria-expanded={filterOpen} className="orion-glass-control flex h-8 items-center gap-2 rounded-lg px-3 text-xs"><Filter className="h-3.5 w-3.5" />More Filters<ChevronDown className="h-3 w-3" /></button><button type="button" aria-label="Task table settings" onClick={() => toast.info("Task table preferences opened")} className="orion-glass-control grid h-8 w-8 place-items-center rounded-lg text-muted-foreground"><SlidersHorizontal className="h-3.5 w-3.5" /></button>{filterOpen ? <div className="absolute right-12 top-12 z-30 w-44 rounded-xl border border-border bg-popover/95 p-2 shadow-floating backdrop-blur-xl"><p className="px-2 py-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">Advanced filters</p>{[["all", "All tasks"], ["with_files", "Has attachments"], ["pinned", "Pinned tasks"]].map(([value, label]) => <button key={value} type="button" onClick={() => { setAdvancedFilter(value as "all" | "with_files" | "pinned"); setFilterOpen(false); }} className={cn("block w-full rounded-lg px-2 py-2 text-left text-xs", advancedFilter === value ? "bg-primary/10 text-primary" : "text-foreground hover:bg-foreground/[0.05]")}>{label}</button>)}<button type="button" onClick={() => { setAssignee("all"); setDueFilter("all"); setPriority("all"); setRelated("all"); setAdvancedFilter("all"); setQuery(""); setFilterOpen(false); }} className="mt-1 w-full border-t border-border px-2 pt-2 text-left text-xs text-primary">Reset all filters</button></div> : null}</div>
  {view === "list" ? <DataTable
    label="Tasks"
    rows={listRows}
    columns={columns}
    getRowId={(task) => task.id}
    getRowLabel={(task) => task.title}
    search={false}
    loading={tasksQuery.isLoading}
    error={tasksQuery.error}
    onRetry={() => void tasksQuery.refetch()}
    onOpen={(task) => setSelectedId(task.id)}
    initialSort={{ id: "status", direction: "asc" }}
    pageSize={10}
    pageSizeOptions={[10, 25, 50]}
    empty={{
      title: "No tasks yet",
      body: "Create a task to track the next step on a lead or deal.",
      action: <button type="button" onClick={() => setDialogTask(null)} className="orion-add-widget flex h-10 items-center gap-2 rounded-lg px-4 text-sm font-semibold active:scale-[0.98]"><Plus className="h-4 w-4" />New task</button>,
    }}
    bulkActions={(selectedTasks, clear) => {
      const open = selectedTasks.filter((task) => task.status !== "completed").map((task) => task.id);
      const ids = selectedTasks.map((task) => task.id);
      return <>
        <BulkButton disabled={!open.length} onClick={() => { clear(); void completeMany(open); }}><CheckCircle2 className="h-4 w-4" />Mark completed</BulkButton>
        <BulkButton tone="danger" onClick={() => { clear(); deleteTasks(ids); }}><Trash2 className="h-4 w-4" />Delete</BulkButton>
      </>;
    }}
    rowActions={(task) => <button type="button" aria-label={`Edit ${task.title}`} onClick={() => { setSelectedId(task.id); setDialogTask(task); }} className="grid h-9 w-9 place-items-center rounded-lg text-muted-foreground hover:bg-foreground/[0.07] hover:text-foreground"><EllipsisVertical className="h-4 w-4" /></button>}
  /> : <div className="grid gap-3 p-3 lg:grid-cols-4">{statusOrder.map((status) => <section key={status} className="rounded-xl border border-border bg-black/10 p-2"><header className="flex items-center justify-between px-1 py-2"><span className="text-xs font-semibold" style={{ color: statusMeta[status].color }}>{statusMeta[status].label}</span><span className="rounded-full bg-foreground/5 px-2 text-xs text-muted-foreground">{filtered.filter((task) => task.status === status).length}</span></header><div className="space-y-2">{filtered.filter((task) => task.status === status).map((task) => <button key={task.id} type="button" onClick={() => setSelectedId(task.id)} className="orion-glass-control w-full rounded-xl p-3 text-left"><span className="block text-xs font-medium text-foreground">{task.title}</span><span className="mt-1 block text-xs text-muted-foreground">{task.relatedTo ?? task.summary}</span><span className="mt-3 flex items-center justify-between"><span className={cn("rounded border px-2 py-1 text-xs capitalize", priorityStyle[task.priority])}>{task.priority}</span><span className="text-xs text-muted-foreground">{formatDate(task.dueDate)}</span></span></button>)}</div></section>)}</div>}
</section>
  {selected ? <TaskDrawer task={selected} onClose={() => setSelectedId(null)} onUpdate={updateTask} onDelete={() => deleteTask(selected.id)} /> : null}{dialogTask !== undefined ? <TaskDialog task={dialogTask ?? undefined} onClose={() => setDialogTask(undefined)} onSave={saveTask} /> : null}</div>;
}
