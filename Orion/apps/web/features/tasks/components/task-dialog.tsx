"use client";

import { useState, type FormEvent } from "react";
import { X } from "lucide-react";
import { toast } from "sonner";

import type { ApiTask } from "@/features/crm/api";
import { useTargets } from "@/features/github/api";
import { useSessions } from "@/features/sessions/api";
import { useTeams } from "@/features/team/api";
import { PRIORITIES } from "../priority";
import { useMe, TEAM_LEAD } from "@/features/access/api";
import { FieldError } from "@/shared/components/ui/field-error";
import { useFormValidation } from "@/shared/hooks/use-form-validation";
import { friendlyError } from "@/shared/lib/friendly-error";
import { cn } from "@/shared/lib/utils";
import { maxLength, required, rules } from "@/shared/lib/validators";
import { SIZES, shortDay, todayIso, useAssignable, useWorkMutations, type TaskInput } from "../api";
import { useDiscardGuard } from "@/shared/hooks/use-discard-guard";

const field = "orion-glass-control mt-1.5 h-10 w-full rounded-lg px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-primary aria-[invalid]:border-destructive/60";
const RULES = { title: rules(required("a title"), maxLength(200, "The title")) };
const BUG_TEMPLATE = "Steps to see it:\n1. \n\nWhat should happen:\n\nWhat happens instead:\n";

/** Create or edit a task, or report a bug. */
export function TaskDialog({ task, kind = "task", sessionId = null, teamId: startTeam = null, onClose, onSaved }: {
  task?: ApiTask;
  kind?: ApiTask["kind"];
  sessionId?: string | null;
  /** A new task starts in this team (from a team's page). */
  teamId?: string | null;
  onClose: () => void;
  onSaved?: (task: ApiTask) => void;
}) {
  const me = useMe().data;
  const targets = useTargets().data ?? [];
  // undefined until chosen: a bug goes to the usual repository unless they say otherwise
  const [picked, setPicked] = useState<number | null | undefined>(undefined);
  const allSessions = useSessions().data ?? [];
  const sessions = allSessions.filter((s) => s.state !== "closed");
  const { create, update } = useWorkMutations();
  const [draft, setDraft] = useState<TaskInput>({
    title: task?.title ?? "",
    description: task?.description ?? (kind === "bug" ? BUG_TEMPLATE : null),
    due_date: task?.due_date ?? null,
    assigned_to: task ? task.assigned_to : kind === "task" ? me?.user_id ?? null : null,
    session_id: task?.session_id ?? sessionId,
    team_id: task ? task.team_id : startTeam,
    priority: task?.priority ?? "medium",
    kind: task?.kind ?? kind,
    size: task?.size ?? "M",
  });
  const set = <K extends keyof TaskInput>(key: K, value: TaskInput[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const requestClose = useDiscardGuard(draft, onClose);
  const v = useFormValidation(draft, RULES, "task");
  const saving = create.isPending || update.isPending;
  const error = create.error ?? update.error;
  const bug = draft.kind === "bug";
  const repoId = picked === undefined ? (bug ? targets[0]?.id ?? null : null) : picked;
  const repo = targets.find((t) => t.id === repoId);
  const heading = task ? (bug ? "Edit bug" : "Edit task") : bug ? "Report a bug" : "New task";
  // Work goes only to people in its team; a team's session decides the team.
  const teams = useTeams().data ?? [];
  const sessionTeam = allSessions.find((s) => s.id === draft.session_id)?.team ?? null;
  const teamId = sessionTeam?.id ?? draft.team_id;
  const assignable = useAssignable(draft.session_id, teamId);
  const people = assignable.data ?? [];
  const team = sessionTeam ?? teams.find((t) => t.id === teamId) ?? null;
  const listed = people.some((p) => p.id === draft.assigned_to);
  const outsider = Boolean(draft.assigned_to) && assignable.isSuccess && !listed;
  // A new task drops a choice the session's team doesn't include (by default
  // that's you). An existing one keeps showing who has it, with a warning.
  const assignedTo = !task && outsider ? null : draft.assigned_to;
  // A new task can go to several people, or the whole team: each gets their own
  // copy, so each one's progress, due date and approval are their own.
  // null: nothing picked by hand yet, so whoever the form started with.
  const [several, setSeveral] = useState<string[] | null>(null);
  const [making, setMaking] = useState(false);
  const chosen = (several ?? (assignedTo ? [assignedTo] : [])).filter((id) => people.some((p) => p.id === id));
  const everyone = people.length > 1 && chosen.length === people.length;
  const toggle = (id: string) => setSeveral(chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id]);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!v.validateAll()) return;
    const body = { ...draft, team_id: teamId, assigned_to: assignedTo, title: draft.title.trim(), description: draft.description?.trim() || null };
    const onSuccess = (saved: ApiTask) => {
      toast.success(task ? "Changes saved" : bug ? "Bug reported" : "Task created");
      onSaved?.(saved);
      onClose();
    };
    if (!task && chosen.length > 1) return void createForEach(body);
    if (!task) return create.mutate({ ...body, assigned_to: chosen[0] ?? null, github_repo_id: repoId }, { onSuccess });
    const changed = Object.fromEntries(Object.entries(body).filter(([key, value]) => task[key as Exclude<keyof TaskInput, "github_repo_id">] !== value));
    if (!Object.keys(changed).length) return onClose();
    update.mutate({ id: task.id, ...changed }, { onSuccess });
  }

  /** One task per person, one after another, so a failure says exactly who is still without one. */
  async function createForEach(body: TaskInput) {
    setMaking(true);
    let last: ApiTask | null = null;
    const missed: string[] = [];
    for (const id of chosen) {
      try {
        last = await create.mutateAsync({ ...body, assigned_to: id, github_repo_id: repoId });
      } catch {
        missed.push(people.find((p) => p.id === id)?.name ?? "someone");
      }
    }
    setMaking(false);
    const made = chosen.length - missed.length;
    if (missed.length) toast.error(`${made} of ${chosen.length} created. Not created for ${missed.join(", ")}: try those again.`);
    else toast.success(`${made} tasks created, one for each person`);
    if (last) { onSaved?.(last); if (!missed.length) onClose(); else setSeveral(chosen.filter((id) => missed.includes(people.find((p) => p.id === id)?.name ?? ""))); }
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4" role="dialog" aria-modal="true" aria-labelledby="task-dialog-title"
      onKeyDown={(event) => { if (event.key === "Escape") void requestClose(); }}>
      <button type="button" aria-label="Close" tabIndex={-1} onClick={() => void requestClose()} className="absolute inset-0 bg-black/70 backdrop-blur-sm" />
      <form onSubmit={submit} noValidate className="neon-panel relative z-10 max-h-[calc(100dvh-2rem)] w-full max-w-2xl overflow-y-auto rounded-2xl p-5 shadow-floating">
        <header className="flex items-start justify-between gap-3">
          <h2 id="task-dialog-title" className="text-base font-semibold text-foreground">{heading}</h2>
          <button type="button" aria-label="Close" onClick={() => void requestClose()} className="grid h-8 w-8 place-items-center text-muted-foreground"><X className="h-4 w-4" /></button>
        </header>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="text-xs text-muted-foreground sm:col-span-2">
            {bug ? "What's wrong?" : "Title"}
            <input autoFocus value={draft.title} onChange={(e) => set("title", e.target.value)} {...v.field("title")} className={field} />
            <FieldError id={v.errorId("title")} message={v.error("title")} />
          </label>
          <label className="text-xs text-muted-foreground">
            Team
            <select value={teamId ?? ""} disabled={Boolean(sessionTeam)} onChange={(e) => set("team_id", e.target.value || null)} className={cn(field, "disabled:opacity-70")}>
              <option value="">No team</option>
              {teamId && !teams.some((t) => t.id === teamId) ? <option value={teamId}>{task?.team_name ?? sessionTeam?.name ?? "Current team"}</option> : null}
              {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
            <span className="mt-1 block">{sessionTeam ? `Set by the session: it is for ${sessionTeam.name}.` : teamId ? "Only its members can be given this." : task ? "Not in a team." : "Left empty, it goes in the person's team if they're in only one."}</span>
          </label>
          {!task ? (
            <fieldset className="min-w-0 text-xs text-muted-foreground">
              <legend>Assigned to{chosen.length > 1 ? ` · ${chosen.length} people` : ""}</legend>
              <div className="orion-glass-control mt-1.5 rounded-lg p-2">
                <div className="flex flex-wrap gap-1.5">
                  {people.length > 1 ? (
                    <button type="button" aria-pressed={everyone} onClick={() => setSeveral(everyone ? [] : people.map((p) => p.id))}
                      className={cn("min-h-7 rounded-full border px-2.5 text-xs transition", everyone ? "border-primary bg-primary/15 font-semibold text-foreground" : "border-border text-foreground hover:border-primary/50")}>
                      {team ? `Whole ${team.name} team` : "Everyone"} · {people.length}
                    </button>
                  ) : null}
                  <button type="button" aria-pressed={chosen.length === 0} onClick={() => setSeveral([])}
                    className={cn("min-h-7 rounded-full border px-2.5 text-xs transition", chosen.length === 0 ? "border-primary bg-primary/15 font-semibold text-foreground" : "border-border text-foreground hover:border-primary/50")}>
                    Nobody yet
                  </button>
                </div>
                <div className="mt-2 max-h-32 space-y-0.5 overflow-y-auto pr-1" role="group" aria-label="People">
                  {people.length === 0 ? <p className="px-1 py-1">{assignable.isLoading ? "Loading people…" : "Nobody can be given this."}</p> : people.map((p) => (
                    <label key={p.id} className="flex min-h-7 cursor-pointer items-center gap-2 rounded-md px-1.5 text-sm text-foreground hover:bg-foreground/[0.05]">
                      <input type="checkbox" checked={chosen.includes(p.id)} onChange={() => toggle(p.id)} />
                      <span className="min-w-0 truncate">{p.name}{p.id === me?.user_id ? " (you)" : ""}</span>
                    </label>
                  ))}
                </div>
              </div>
              <span className="mt-1 block">
                {chosen.length > 1 ? `Each of the ${chosen.length} gets their own copy of this task, tracked separately.` : team ? `Only people in the ${team.name} team.` : "Tick more than one to give each person their own copy."}
              </span>
            </fieldset>
          ) : (
          <label className="text-xs text-muted-foreground">
            Assigned to
            <select value={assignedTo ?? ""} onChange={(e) => set("assigned_to", e.target.value || null)} className={field}>
              <option value="">Nobody yet</option>
              {assignedTo && !listed ? <option value={assignedTo}>{task?.assignee_name ?? "Current person"}</option> : null}
              {people.map((p) => <option key={p.id} value={p.id}>{p.name}{p.id === me?.user_id ? " (you)" : ""}</option>)}
            </select>
            {team ? (
              <span className={cn("mt-1 block", task && outsider ? "text-warning" : "")}>
                {task && outsider ? `Not in the ${team.name} team. Pick someone from the team.` : `Only people in the ${team.name} team.`}
              </span>
            ) : null}
          </label>
          )}
          <label className="text-xs text-muted-foreground">
            Due date
            <input type="date" value={draft.due_date ?? ""} onChange={(e) => set("due_date", e.target.value || null)} className={field} />
            {draft.due_date && draft.due_date !== task?.due_date && draft.due_date < todayIso() ? (
              <span className="mt-1 block text-warning">That date has already passed ({shortDay(draft.due_date)}). The task will show as late.</span>
            ) : null}
            {task?.original_due_date && draft.due_date !== task.original_due_date ? (
              <span className="mt-1 block">On time is still judged by the first due date, {new Date(`${task.original_due_date}T00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}.</span>
            ) : null}
          </label>
          <label className="text-xs text-muted-foreground">
            {bug ? "Severity" : "Priority"}
            <select value={draft.priority} onChange={(e) => set("priority", e.target.value as TaskInput["priority"])} className={field}>
              {PRIORITIES.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.label}</option>)}
            </select>
          </label>
          <label className="text-xs text-muted-foreground">
            Size
            <select value={draft.size} onChange={(e) => set("size", e.target.value as TaskInput["size"])} className={field}>
              {Object.entries(SIZES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="text-xs text-muted-foreground">
            Type
            <select value={draft.kind} onChange={(e) => set("kind", e.target.value as TaskInput["kind"])} className={field}>
              <option value="task">Task</option><option value="bug">Bug</option>
            </select>
          </label>
          {(me?.level ?? 1) >= TEAM_LEAD ? (
            <label className="text-xs text-muted-foreground">
              Session
              <select value={draft.session_id ?? ""} onChange={(e) => set("session_id", e.target.value || null)} className={field}>
                <option value="">Not in a session</option>
                {sessions.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
          ) : null}
          {!task && targets.length ? (
            <label className="text-xs text-muted-foreground sm:col-span-2">
              GitHub
              <select value={repoId ?? ""} onChange={(e) => setPicked(Number(e.target.value) || null)} className={field}>
                <option value="">Only in ORION</option>
                {targets.map((t) => <option key={t.id} value={t.id}>Also create an issue in {t.name}{t.board ? ` · ${t.board} board` : ""}</option>)}
              </select>
              {repo && !repo.private ? <span className="mt-1 block text-amber-500">{repo.name} is public. Anyone can read the title and details.</span> : null}
            </label>
          ) : null}
          <label className="text-xs text-muted-foreground sm:col-span-2">
            {bug ? "Details" : "Description"}
            <textarea value={draft.description ?? ""} maxLength={5000} onChange={(e) => set("description", e.target.value)} className="orion-glass-control mt-1.5 min-h-32 w-full resize-y rounded-lg p-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-primary" />
          </label>
        </div>
        {error ? <p role="alert" className="mt-4 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">{friendlyError(error)}</p> : null}
        <footer className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={() => void requestClose()} className="rounded-lg border border-border px-4 py-2 text-xs text-muted-foreground">Cancel</button>
          <button type="submit" disabled={saving || making} className="orion-add-widget rounded-lg px-4 py-2 text-xs font-semibold disabled:opacity-60">
            {saving || making ? "Saving…" : task ? "Save changes" : chosen.length > 1 ? `Create ${chosen.length} ${bug ? "bugs" : "tasks"}` : bug ? "Report bug" : "Create task"}
          </button>
        </footer>
      </form>
    </div>
  );
}
