"use client";

import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CircleDot, X } from "lucide-react";
import { toast } from "sonner";

import { useMe } from "@/features/access/api";
import { useAssignable, useWorkMutations } from "@/features/tasks/api";
import { PRIORITIES } from "@/features/tasks/priority";
import { friendlyError } from "@/shared/lib/friendly-error";
import type { TrackedRepo } from "../api";

const field = "orion-glass-control mt-1.5 h-10 w-full rounded-lg px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-primary";

/** Report an issue straight into the repository's Issues on GitHub. It is also an
 *  ORION task: closing the issue on GitHub moves the task, and the other way round. */
export function ReportIssue({ repo, onClose, onSent }: { repo: TrackedRepo; onClose: () => void; onSent: () => void }) {
  const me = useMe().data;
  const people = useAssignable().data ?? [];
  const client = useQueryClient();
  const { create } = useWorkMutations();
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [kind, setKind] = useState<"bug" | "task">("bug");
  const [priority, setPriority] = useState<(typeof PRIORITIES)[number]["id"]>("medium");
  const [who, setWho] = useState("");

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!title.trim()) return;
    create.mutate(
      {
        title: title.trim(), description: details.trim() || null, kind, priority, assigned_to: who || null,
        due_date: null, session_id: null, team_id: null, size: "M", github_repo_id: repo.id,
      },
      {
        onSuccess: () => {
          toast.success(`Sent to ${repo.name}. It shows in Issues in a moment.`);
          // ORION opens it on GitHub right after saving; refresh the lists when it has.
          for (const wait of [1500, 4000, 9000]) setTimeout(() => void client.invalidateQueries({ queryKey: ["orion", "github-items", repo.id] }), wait);
          void client.invalidateQueries({ queryKey: ["orion", "github-repos"] });
          onSent();
        },
      },
    );
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4" role="dialog" aria-modal="true" aria-labelledby="report-issue-title" onKeyDown={(e) => { if (e.key === "Escape") onClose(); }}>
      <button type="button" aria-label="Close" tabIndex={-1} onClick={onClose} className="absolute inset-0 bg-black/70 backdrop-blur-sm" />
      <form onSubmit={submit} className="neon-panel relative z-10 max-h-[calc(100dvh-2rem)] w-full max-w-xl overflow-y-auto rounded-2xl p-5 shadow-floating">
        <header className="flex items-start justify-between gap-3">
          <div>
            <h2 id="report-issue-title" className="flex items-center gap-2 text-base font-semibold text-foreground"><CircleDot className="h-4 w-4 text-primary" aria-hidden="true" />Report an issue</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">Opens in <span className="font-medium text-foreground">{repo.name}</span> on GitHub, and as a task in ORION. Closing one closes the other.</p>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="grid h-8 w-8 place-items-center text-muted-foreground"><X className="h-4 w-4" /></button>
        </header>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="text-xs text-muted-foreground sm:col-span-2">Title
            <input autoFocus required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Checkout button does nothing on Android" className={field} />
          </label>
          <label className="text-xs text-muted-foreground">Type
            <select value={kind} onChange={(e) => setKind(e.target.value as "bug" | "task")} className={field}><option value="bug">Bug (labelled “bug”)</option><option value="task">Task</option></select>
          </label>
          <label className="text-xs text-muted-foreground">Priority
            <select value={priority} onChange={(e) => setPriority(e.target.value as typeof priority)} className={field}>{PRIORITIES.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.label}</option>)}</select>
          </label>
          <label className="text-xs text-muted-foreground sm:col-span-2">Who fixes it
            <select value={who} onChange={(e) => setWho(e.target.value)} className={field}>
              <option value="">Nobody yet</option>
              {people.map((p) => <option key={p.id} value={p.id}>{p.name}{p.id === me?.user_id ? " (you)" : ""}</option>)}
            </select>
          </label>
          <label className="text-xs text-muted-foreground sm:col-span-2">Details
            <textarea value={details} maxLength={5000} onChange={(e) => setDetails(e.target.value)} rows={6} placeholder={"Steps to see it:\n1. \n\nWhat should happen:\n\nWhat happens instead:"} className="orion-glass-control mt-1.5 w-full resize-y rounded-lg p-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-primary" />
          </label>
        </div>
        {repo.private ? null : <p className="mt-3 text-xs text-amber-500">{repo.name} is public. Anyone can read the title and details.</p>}
        {create.error ? <p role="alert" className="mt-3 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">{friendlyError(create.error)}</p> : null}
        <footer className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg border border-border px-4 py-2 text-xs text-muted-foreground">Cancel</button>
          <button type="submit" disabled={create.isPending || !title.trim()} className="orion-add-widget rounded-lg px-4 py-2 text-xs font-semibold disabled:opacity-60">{create.isPending ? "Sending…" : "Open the issue on GitHub"}</button>
        </footer>
      </form>
    </div>
  );
}
