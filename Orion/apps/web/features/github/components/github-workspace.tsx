"use client";

import { useState } from "react";
import Link from "next/link";
import { Activity, CheckSquare, ExternalLink, GitBranch, GitCommitHorizontal, GitMerge, GitPullRequest, CircleDot, Lock, Plus, Shield, Sparkles, Upload } from "lucide-react";

import { EmptyState } from "@/shared/components/ui/empty-state";
import { cn } from "@/shared/lib/utils";
import { useCan } from "@/features/access/api";
import { useTrackedRepos, useRepoItems, type Branch, type Commit, type Pull, type RepoEvent, type RepoIssue, type RepoTab } from "../api";
import { ReportIssue } from "./report-issue";

const PER_PAGE = 30;

const TABS: { id: RepoTab; label: string; icon: typeof GitBranch }[] = [
  { id: "activity", label: "Activity", icon: Activity },
  { id: "commits", label: "Commits", icon: GitCommitHorizontal },
  { id: "branches", label: "Branches", icon: GitBranch },
  { id: "pulls", label: "Pull requests", icon: GitPullRequest },
  { id: "issues", label: "Issues", icon: CircleDot },
];

const STATE_STYLE: Record<string, string> = {
  open: "border-success/20 bg-success/12 text-success",
  merged: "border-primary/20 bg-primary/10 text-primary",
  closed: "border-destructive/20 bg-destructive/12 text-destructive",
  draft: "border-border bg-foreground/[0.04] text-muted-foreground",
};

export function ago(iso: string | null, now = Date.now()) {
  if (!iso) return "—";
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  if (s < 30 * 86400) return `${Math.round(s / 86400)} d ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function Badge({ state }: { state: string }) {
  return <span className={cn("inline-flex rounded-full border px-2 py-0.5 text-xs font-medium capitalize", STATE_STYLE[state] ?? STATE_STYLE.draft)}>{state}</span>;
}

function Out({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="inline-flex min-w-0 items-center gap-1 font-medium text-foreground hover:text-primary">
      <span className="truncate">{children}</span>
      <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
    </a>
  );
}

function TaskLink({ id }: { id: string | null }) {
  if (!id) return null;
  return (
    <Link href={`/tasks?task=${id}`} className="inline-flex items-center gap-1 rounded border border-primary/20 bg-primary/10 px-1.5 text-xs text-primary hover:bg-primary/15" title="Linked ORION task">
      <CheckSquare className="h-3 w-3" aria-hidden="true" />Task
    </Link>
  );
}

const th = "px-3 py-2 text-left text-xs font-medium text-muted-foreground";
const td = "px-3 py-2.5 align-top text-xs text-muted-foreground";

function Table({ head, children }: { head: string[]; children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] border-collapse">
        <thead className="border-b border-border"><tr>{head.map((h) => <th key={h} className={th}>{h}</th>)}</tr></thead>
        <tbody className="divide-y divide-border">{children}</tbody>
      </table>
    </div>
  );
}

function Commits({ rows }: { rows: Commit[] }) {
  return (
    <Table head={["Message", "Author", "Branch", "When"]}>
      {rows.map((c) => (
        <tr key={c.sha}>
          <td className={cn(td, "max-w-md")}>
            <div className="flex min-w-0 items-center gap-2"><Out href={c.url}>{c.title || "(no message)"}</Out><TaskLink id={c.task_id} /></div>
            <code className="text-[11px] text-muted-foreground">{c.sha.slice(0, 7)}</code>
          </td>
          <td className={td}>{c.author_login ?? c.author_name ?? "—"}</td>
          <td className={td}>{c.branch ?? "—"}</td>
          <td className={td} title={c.committed_at ?? undefined}>{ago(c.committed_at)}</td>
        </tr>
      ))}
    </Table>
  );
}

function Branches({ rows }: { rows: Branch[] }) {
  return (
    <Table head={["Branch", "Head", "Last push"]}>
      {rows.map((b) => (
        <tr key={b.name}>
          <td className={td}>
            <div className="flex items-center gap-2">
              <span className={cn("font-medium text-foreground", b.deleted && "line-through opacity-60")}>{b.name}</span>
              {b.protected ? <Shield className="h-3.5 w-3.5 text-muted-foreground" aria-label="Protected" /> : null}
              {b.deleted ? <Badge state="deleted" /> : null}
              <TaskLink id={b.task_id} />
            </div>
          </td>
          <td className={td}><code className="text-[11px]">{b.head_sha ? b.head_sha.slice(0, 7) : "—"}</code></td>
          <td className={td} title={b.pushed_at ?? undefined}>{ago(b.pushed_at)}</td>
        </tr>
      ))}
    </Table>
  );
}

function Pulls({ rows }: { rows: Pull[] }) {
  return (
    <Table head={["Pull request", "State", "Author", "Branches", "Updated"]}>
      {rows.map((p) => (
        <tr key={p.number}>
          <td className={cn(td, "max-w-md")}><div className="flex min-w-0 items-center gap-2"><Out href={p.url}>#{p.number} {p.title}</Out><TaskLink id={p.task_id} /></div></td>
          <td className={td}><div className="flex gap-1"><Badge state={p.state} />{p.draft && p.state === "open" ? <Badge state="draft" /> : null}</div></td>
          <td className={td}>{p.author ?? "—"}</td>
          <td className={td}><code className="text-[11px]">{p.head ?? "?"} → {p.base ?? "?"}</code></td>
          <td className={td} title={p.updated_at}>{ago(p.updated_at)}</td>
        </tr>
      ))}
    </Table>
  );
}

function Issues({ rows }: { rows: RepoIssue[] }) {
  return (
    <Table head={["Issue", "State", "Author", "Assignees", "Updated"]}>
      {rows.map((i) => (
        <tr key={i.number}>
          <td className={cn(td, "max-w-md")}>
            <div className="flex min-w-0 items-center gap-2"><Out href={i.url}>#{i.number} {i.title}</Out><TaskLink id={i.task_id} /></div>
            {i.labels.length ? <div className="mt-1 flex flex-wrap gap-1">{i.labels.map((l) => <span key={l} className="rounded border border-border px-1.5 text-[11px]">{l}</span>)}</div> : null}
          </td>
          <td className={td}><Badge state={i.state} /></td>
          <td className={td}>{i.author ?? "—"}</td>
          <td className={td}>{i.assignees.join(", ") || "—"}</td>
          <td className={td} title={i.updated_at}>{ago(i.updated_at)}</td>
        </tr>
      ))}
    </Table>
  );
}

const KIND: Record<RepoEvent["kind"], { icon: typeof GitBranch; label: string }> = {
  push: { icon: Upload, label: "Push" },
  pull_request: { icon: GitPullRequest, label: "Pull request" },
  issues: { icon: CircleDot, label: "Issue" },
  create: { icon: GitBranch, label: "Branch" },
  delete: { icon: GitBranch, label: "Branch" },
  orion: { icon: Sparkles, label: "From ORION" },
};
const ACTION_TONE: Record<string, string> = { merged: "text-primary", opened: "text-success", closed: "text-destructive", deleted: "text-destructive", reopened: "text-success" };

/** Everything that happened, newest first. Kept for good, so nothing is lost. */
function Log({ rows }: { rows: RepoEvent[] }) {
  return (
    <ol className="divide-y divide-border">
      {rows.map((e) => {
        const k = KIND[e.kind] ?? KIND.push;
        const Icon = e.kind === "pull_request" && e.action === "merged" ? GitMerge : k.icon;
        return (
          <li key={e.id} className="flex items-start gap-3 px-3 py-2.5">
            <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full bg-foreground/[0.05]"><Icon className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" /></span>
            <div className="min-w-0 flex-1">
              <p className="text-xs text-muted-foreground">
                <span className="font-medium text-foreground">{e.actor ?? "Someone"}</span>{" "}
                <span className={cn("font-medium", ACTION_TONE[e.action])}>{e.action}</span>{" "}
                {k.label.toLowerCase()}{e.ref && e.kind !== "push" && e.kind !== "create" && e.kind !== "delete" ? <> from <code className="text-[11px]">{e.ref}</code></> : null}
              </p>
              <div className="mt-0.5 text-sm">{e.url ? <Out href={e.url}>{e.title}</Out> : <span className="text-foreground">{e.title}</span>}</div>
            </div>
            <span className="shrink-0 text-xs text-muted-foreground" title={new Date(e.at).toLocaleString()}>{ago(e.at)}</span>
          </li>
        );
      })}
    </ol>
  );
}

const STATES: Partial<Record<RepoTab, string[]>> = { pulls: ["all", "open", "merged", "closed"], issues: ["all", "open", "closed"] };
const KINDS: [string, string][] = [["", "Everything"], ["push", "Pushes"], ["pull_request", "Pull requests"], ["issues", "Issues"], ["branch", "Branches"], ["orion", "From ORION"]];

function Items({ repo, tab }: { repo: number; tab: RepoTab }) {
  const [page, setPage] = useState(1);
  const [state, setState] = useState("all");
  const [branch, setBranch] = useState("");
  const [deleted, setDeleted] = useState(false);
  const [kind, setKind] = useState("");
  const params = {
    kind: tab === "activity" ? kind : undefined,
    page,
    per_page: PER_PAGE,
    state: STATES[tab] ? state : undefined,
    branch: tab === "commits" ? branch.trim() : undefined,
    deleted: tab === "branches" && deleted ? "true" : undefined,
  };
  const { data, isLoading, isError } = useRepoItems<Commit | Branch | Pull | RepoIssue | RepoEvent>(repo, tab, params);
  const pages = data ? Math.max(1, Math.ceil(data.total / PER_PAGE)) : 1;
  const control = "orion-glass-control h-8 rounded-lg px-2 text-xs";
  const label = TABS.find((t) => t.id === tab)!.label.toLowerCase();

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
        {STATES[tab] ? <select aria-label="State" value={state} onChange={(e) => { setState(e.target.value); setPage(1); }} className={control}>{STATES[tab]!.map((s) => <option key={s} value={s}>{s === "all" ? "All states" : s[0].toUpperCase() + s.slice(1)}</option>)}</select> : null}
        {tab === "activity" ? <select aria-label="Show" value={kind} onChange={(e) => { setKind(e.target.value); setPage(1); }} className={control}>{KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select> : null}
        {tab === "commits" ? <input aria-label="Branch" placeholder="Filter by branch" value={branch} onChange={(e) => { setBranch(e.target.value); setPage(1); }} className={cn(control, "w-48")} /> : null}
        {tab === "branches" ? <label className="flex items-center gap-2 text-xs text-muted-foreground"><input type="checkbox" checked={deleted} onChange={(e) => { setDeleted(e.target.checked); setPage(1); }} className="h-4 w-4 accent-primary" />Show deleted</label> : null}
        <span className="ml-auto text-xs text-muted-foreground">{data ? `${data.total} ${label}` : ""}</span>
      </div>
      {isLoading ? <p className="p-6 text-center text-xs text-muted-foreground">Loading…</p>
        : isError ? <p role="alert" className="p-6 text-center text-xs text-destructive">Couldn&apos;t load {label}. Try again in a moment.</p>
        : !data?.items.length ? <EmptyState variant="inline" icon={TABS.find((t) => t.id === tab)!.icon} title={tab === "activity" ? "Nothing logged yet" : `No ${label} yet`} description={tab === "activity" ? "Each push, pull request, issue and branch GitHub tells ORION about is kept here, with the issues ORION opens." : "They appear as GitHub reports them, and ORION catches up every 15 minutes."} />
        : tab === "activity" ? <Log rows={data.items as RepoEvent[]} />
        : tab === "commits" ? <Commits rows={data.items as Commit[]} />
        : tab === "branches" ? <Branches rows={data.items as Branch[]} />
        : tab === "pulls" ? <Pulls rows={data.items as Pull[]} />
        : <Issues rows={data.items as RepoIssue[]} />}
      {data && pages > 1 ? (
        <div className="flex items-center justify-end gap-2 border-t border-border px-3 py-2 text-xs text-muted-foreground">
          <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} className="orion-glass-control h-8 rounded-lg px-3 disabled:opacity-50">Previous</button>
          <span>Page {page} of {pages}</span>
          <button type="button" disabled={page >= pages} onClick={() => setPage(page + 1)} className="orion-glass-control h-8 rounded-lg px-3 disabled:opacity-50">Next</button>
        </div>
      ) : null}
    </div>
  );
}

/** Commits, branches, pull requests and issues of the repositories ORION follows. */
export function GithubWorkspace() {
  const repos = useTrackedRepos();
  const [picked, setPicked] = useState<number | null>(null);
  const [tab, setTab] = useState<RepoTab>("activity");
  const [reporting, setReporting] = useState(false);
  const canReport = useCan()("github:report");
  const list = repos.data ?? [];
  const repo = list.find((r) => r.id === picked) ?? list[0];

  return (
    <div className="flex min-h-full flex-col gap-4 p-4 md:p-6">
      <header className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-lg font-semibold text-foreground">GitHub</h1>
          <p className="text-xs text-muted-foreground">Commits, branches, pull requests and issues from the repositories your company connected.</p>
        </div>
        {list.length > 1 ? (
          <select aria-label="Repository" value={repo?.id} onChange={(e) => setPicked(Number(e.target.value))} className="orion-glass-control h-9 max-w-72 rounded-lg px-2 text-sm">
            {list.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        ) : repo ? <span className="flex items-center gap-1.5 text-sm text-foreground">{repo.private ? <Lock className="h-3.5 w-3.5 text-muted-foreground" aria-label="Private" /> : null}{repo.name}</span> : null}
        {repo && canReport ? (
          <button type="button" disabled={!repo.can_report} onClick={() => setReporting(true)}
            title={repo.can_report ? `Open an issue in ${repo.name}` : "An Admin ticks “Report bugs” for this repository in Connectors → GitHub first"}
            className="orion-add-widget flex h-9 items-center gap-2 rounded-lg px-4 text-xs font-semibold disabled:opacity-50">
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />Report an issue
          </button>
        ) : null}
      </header>
      {repo && canReport && !repo.can_report ? <p className="-mt-2 text-xs text-muted-foreground">To report issues into {repo.name}, an Admin ticks <span className="text-foreground">Report bugs</span> for it in <Link href="/connectors/github" className="text-primary">Connectors → GitHub</Link>.</p> : null}
      {reporting && repo ? <ReportIssue repo={repo} onClose={() => setReporting(false)} onSent={() => { setReporting(false); setTab("issues"); }} /> : null}
      {repos.isLoading ? <p className="text-xs text-muted-foreground">Loading…</p>
        : repos.isError ? <p role="alert" className="text-xs text-destructive">Couldn&apos;t load GitHub. Try again in a moment.</p>
        : !repo ? (
          <EmptyState
            icon={GitBranch}
            title="GitHub isn't connected yet"
            description="An admin connects GitHub and chooses repositories in Connectors. Their commits, branches, pull requests and issues then show here."
            action={{ label: "Open GitHub settings", href: "/connectors/github", icon: ExternalLink }}
          />
        ) : (
          <section className="orion-panel flex flex-col">
            <div role="tablist" aria-label="GitHub" className="flex flex-wrap gap-1 border-b border-border p-2">
              {TABS.map((t) => {
                const count = t.id === "activity" ? null : t.id === "commits" ? repo.commits : t.id === "branches" ? repo.branches : t.id === "pulls" ? repo.open_pulls : repo.open_issues;
                return (
                  <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className={cn("flex h-8 items-center gap-2 rounded-lg px-3 text-xs", tab === t.id ? "bg-primary/10 font-semibold text-primary" : "text-muted-foreground hover:bg-foreground/5 hover:text-foreground")}>
                    <t.icon className="h-3.5 w-3.5" aria-hidden="true" />{t.label}
                    {count === null ? null : <span className="rounded-full bg-foreground/[0.06] px-1.5 text-[11px]" title={t.id === "pulls" || t.id === "issues" ? "Open" : undefined}>{count}</span>}
                  </button>
                );
              })}
            </div>
            <Items key={`${repo.id}-${tab}`} repo={repo.id} tab={tab} />
          </section>
        )}
    </div>
  );
}
