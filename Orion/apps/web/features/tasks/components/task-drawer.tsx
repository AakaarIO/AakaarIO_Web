"use client";

import { useEffect } from "react";
import { Bug, Pencil, Trash2, X } from "lucide-react";
import { toast } from "sonner";

import type { ApiTask } from "@/features/crm/api";
import { TaskIssue } from "@/features/github/components/task-issue";
import { useConfirm } from "@/shared/components/ui/confirm-dialog";
import { friendlyError } from "@/shared/lib/friendly-error";
import { cn } from "@/shared/lib/utils";
import { priorityMeta } from "../priority";
import { SIZES, isLate, shortDay, stageMeta, useTaskEvents, useWorkMutations, type Stage, type TaskEvent } from "../api";

const TIMELINESS = { early: "Handed in early", on_time: "Handed in on time", late: "Handed in late" } as const;

/** The next steps this person can take, most likely first. */
function nextSteps(task: ApiTask): { stage: Stage; label: string; primary?: boolean }[] {
  if (!task.can_move) return [];
  const finish = task.can_approve ? { stage: "done" as Stage, label: "Mark done", primary: true } : { stage: "review" as Stage, label: "Send for review", primary: true };
  switch (task.stage) {
    case "todo": return [{ stage: "in_progress", label: "Start", primary: true }, { ...finish, primary: false }];
    case "in_progress": return [finish, { stage: "todo", label: "Back to To do" }];
    case "review":
      return task.can_approve
        ? [{ stage: "done", label: "Approve", primary: true }, { stage: "in_progress", label: "Send back" }]
        : [{ stage: "in_progress", label: "Take it back" }];
    case "done": return task.can_approve ? [{ stage: "in_progress", label: "Reopen" }] : [];
  }
}

function describe(e: TaskEvent): string {
  const stage = (value: string | null) => stageMeta((value ?? "todo") as Stage).label;
  switch (e.kind) {
    case "created": return "created this";
    case "stage": return `moved it from ${stage(e.before)} to ${stage(e.after)}`;
    case "assigned_to": return e.after ? `assigned it to ${e.after}` : `unassigned ${e.before}`;
    case "due_date": return !e.after ? "removed the due date" : e.before ? `moved the due date from ${shortDay(e.before)} to ${shortDay(e.after)}` : `set the due date to ${shortDay(e.after)}`;
    case "session_id": return e.after ? `planned it into ${e.after}` : `took it out of ${e.before}`;
    case "team_id": return e.after ? `moved it to the ${e.after} team` : `took it out of the ${e.before} team`;
    case "github": return `: the issue was ${e.after === "closed" ? "closed" : "reopened"}${e.before ? ` by ${e.before}` : ""}`;
    case "size": return `changed the size from ${e.before} to ${e.after}`;
  }
}

export function TaskDrawer({ task, sessionName, related, onClose, onEdit }: {
  task: ApiTask;
  sessionName?: string;
  related?: string;
  onClose: () => void;
  onEdit: () => void;
}) {
  const { update, remove } = useWorkMutations();
  const events = useTaskEvents(task.id);
  const confirm = useConfirm();
  const meta = stageMeta(task.stage);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  function move(stage: Stage) {
    update.mutate({ id: task.id, stage }, {
      onSuccess: (saved) => toast.success(saved.stage === "review" ? "Sent for review" : `Moved to ${stageMeta(saved.stage).label}`),
      onError: (error) => toast.error(friendlyError(error)),
    });
  }
  async function onDelete() {
    if (!(await confirm({ title: `Delete “${task.title}”?`, description: `Its history goes too.${task.github ? " The GitHub issue stays." : ""} This can't be undone.`, confirmLabel: "Delete" }))) return;
    // A promise, not mutate's callbacks: this panel is gone by the time the list has refreshed.
    remove.mutateAsync(task.id).then(() => { toast.success("Task deleted"); onClose(); }, (error: unknown) => toast.error(friendlyError(error)));
  }

  const facts: [string, string][] = [
    ["Assigned to", task.assignee_name ?? "Nobody yet"],
    ["Due", task.due_date ? `${shortDay(task.due_date)}${isLate(task) ? " · late" : ""}` : "No due date"],
    ...(task.original_due_date && task.original_due_date !== task.due_date ? [["First due date", shortDay(task.original_due_date)] as [string, string]] : []),
    ["Priority", `${priorityMeta(task.priority).code} · ${priorityMeta(task.priority).label}`],
    ["Team", task.team_name ?? "No team"],
    ["Size", SIZES[task.size]],
    ["Session", sessionName ?? "Not in a session"],
    ...(related ? [["Related to", related] as [string, string]] : []),
    ...(task.timeliness ? [["Timing", TIMELINESS[task.timeliness]] as [string, string]] : []),
    ...(task.sent_back ? [["Sent back", task.sent_back === 1 ? "Once" : `${task.sent_back} times`] as [string, string]] : []),
  ];

  return (
    <div className="fixed inset-0 z-40 bg-black/45 backdrop-blur-[2px]" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <aside role="dialog" aria-label={task.title} data-nova-id={task.id} className="neon-panel absolute bottom-3 right-3 top-3 flex w-[430px] max-w-[calc(100vw-24px)] flex-col overflow-hidden rounded-2xl shadow-floating">
        <header className="border-b border-border p-5 pb-4">
          <div className="flex items-start gap-3">
            <h2 className="min-w-0 flex-1 break-words text-lg font-semibold leading-tight text-foreground">
              {task.kind === "bug" ? <Bug className="mr-1.5 inline h-4 w-4 text-destructive" aria-label="Bug" /> : null}{task.title}
            </h2>
            <button type="button" aria-label="Close" onClick={onClose} className="grid h-7 w-7 shrink-0 place-items-center text-muted-foreground"><X className="h-4 w-4" /></button>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className={cn("rounded border px-2 py-1 text-xs", meta.badge)}>{meta.label}</span>
            {nextSteps(task).map((step) => (
              <button key={step.stage} type="button" disabled={update.isPending} onClick={() => move(step.stage)}
                className={cn("h-8 rounded-lg px-3 text-xs font-medium disabled:opacity-60", step.primary ? "orion-add-widget" : "border border-border text-foreground hover:bg-foreground/5")}>
                {step.label}
              </button>
            ))}
          </div>
          {task.stage === "review" && !task.can_approve ? <p className="mt-2 text-xs text-muted-foreground">Waiting for approval. This wait never counts as late.</p> : null}
        </header>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
          <dl className="space-y-3 text-xs">
            {facts.map(([label, value]) => <div key={label} className="grid grid-cols-[110px_1fr] gap-3"><dt className="text-muted-foreground">{label}</dt><dd className={cn("font-medium text-foreground", label === "Due" && isLate(task) && "text-destructive")}>{value}</dd></div>)}
          </dl>
          <section><h3 className="text-xs font-semibold text-foreground">{task.kind === "bug" ? "Details" : "Description"}</h3>
            <p className="mt-2 whitespace-pre-wrap break-words text-xs leading-5 text-muted-foreground">{task.description || "None added."}</p></section>
          <TaskIssue task={task} />
          <section><h3 className="text-xs font-semibold text-foreground">History</h3>
            <ul className="mt-2 space-y-2.5">
              {(events.data ?? []).map((e) => (
                <li key={e.id} className="text-xs text-muted-foreground"><span className="font-medium text-foreground">{e.by}</span>{e.kind === "github" ? "" : " "}{describe(e)}
                  <span className="block tabular-nums opacity-80">{new Date(e.at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</span></li>
              ))}
              {events.data && !events.data.length ? <li className="text-xs text-muted-foreground">Nothing recorded before this feature was added.</li> : null}
            </ul>
          </section>
        </div>
        {task.can_edit ? (
          <footer className="flex justify-between border-t border-border p-4 pr-20">
            <button type="button" onClick={onDelete} className="flex items-center gap-2 text-xs text-destructive"><Trash2 className="h-3.5 w-3.5" />Delete</button>
            <button type="button" onClick={onEdit} className="flex items-center gap-2 rounded-lg border border-border px-4 py-2 text-xs font-medium text-foreground hover:bg-foreground/5"><Pencil className="h-3.5 w-3.5" />Edit</button>
          </footer>
        ) : null}
      </aside>
    </div>
  );
}
