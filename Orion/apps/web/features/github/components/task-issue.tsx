"use client";

import { useState } from "react";
import { ExternalLink, GitCommitHorizontal, Github, GitPullRequest, RefreshCw } from "lucide-react";
import { toast } from "sonner";

import type { ApiTask } from "@/features/crm/api";
import { friendlyError } from "@/shared/lib/friendly-error";
import { cn } from "@/shared/lib/utils";
import { useGithubMutations, useTargets } from "../api";

const failed = (error: unknown) => toast.error(friendlyError(error));

/** A task's GitHub issue, and the commits and pull requests that name it. */
export function TaskIssue({ task }: { task: ApiTask }) {
  const activity = task.github_activity ?? [];
  return (
    <>
      <IssuePart task={task} />
      {activity.length ? (
        <section>
          <h3 className="text-xs font-semibold text-foreground">Commits and pull requests</h3>
          <ul className="mt-2 space-y-1.5 text-xs">
            {activity.map((a) => (
              <li key={`${a.kind}-${a.repo}-${a.ref}`} className="flex min-w-0 items-center gap-2">
                {a.kind === "pull" ? <GitPullRequest className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-label="Pull request" /> : <GitCommitHorizontal className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-label="Commit" />}
                <a href={a.url} target="_blank" rel="noreferrer" className="min-w-0 truncate text-foreground hover:text-primary">{a.title || a.ref}</a>
                <span className="shrink-0 text-muted-foreground">{a.repo} {a.ref}{a.state ? ` · ${a.state}` : ""}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

/** Where the task's issue is, whether it's up to date, or a way to make one. */
function IssuePart({ task }: { task: ApiTask }) {
  const targets = useTargets().data ?? [];
  const { send, refresh } = useGithubMutations();
  const [repo, setRepo] = useState<number | null>(null);
  const issue = task.github;
  const target = targets.find((t) => t.id === repo) ?? targets[0];

  if (!issue) {
    if (!task.can_edit || !target) return null;
    return (
      <section>
        <h3 className="text-xs font-semibold text-foreground">GitHub</h3>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {targets.length > 1 ? <select aria-label="Repository" value={target.id} onChange={(e) => setRepo(Number(e.target.value))} className="orion-glass-control h-8 max-w-52 rounded-lg px-2 text-xs">{targets.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select> : null}
          <button type="button" disabled={send.isPending} onClick={() => send.mutate({ task: task.id, repo_id: target.id }, { onSuccess: () => toast.success("Sending to GitHub"), onError: failed })} className="orion-glass-control flex h-8 items-center gap-2 rounded-lg px-3 text-xs text-foreground disabled:opacity-60"><Github className="h-3.5 w-3.5" />Create an issue{targets.length > 1 ? "" : ` in ${target.name}`}</button>
        </div>
        {target.private ? null : <p className="mt-1.5 text-xs text-amber-500">{target.name} is public. Anyone can read the title and description.</p>}
      </section>
    );
  }
  const status = issue.status === "pending" ? (issue.error ? `${issue.error}. Trying again soon.` : "Sending to GitHub…") : issue.status === "failed" ? issue.error : issue.state === "closed" ? "Closed on GitHub" : "Open on GitHub";
  return (
    <section>
      <h3 className="text-xs font-semibold text-foreground">GitHub</h3>
      <div className="mt-2 flex items-center gap-2 text-xs">
        <Github className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          {issue.url ? <a href={issue.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-foreground hover:text-primary">{issue.repo} #{issue.number}<ExternalLink className="h-3 w-3" /></a> : <span className="font-medium text-foreground">{issue.repo}</span>}
          <p role="status" className={cn("text-muted-foreground", issue.status === "failed" && "text-destructive")}>{status}{issue.board === "added" ? " · on the board" : issue.board === "refused" ? " · GitHub didn't allow the board" : ""}</p>
        </div>
        <button type="button" disabled={refresh.isPending} onClick={() => refresh.mutate(task.id, { onError: failed })} aria-label={issue.status === "synced" ? "Check GitHub now" : "Try again now"} title={issue.status === "synced" ? "Check GitHub now" : "Try again now"} className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-foreground/5 hover:text-foreground disabled:opacity-50"><RefreshCw className={cn("h-3.5 w-3.5", refresh.isPending && "animate-spin")} /></button>
      </div>
    </section>
  );
}
