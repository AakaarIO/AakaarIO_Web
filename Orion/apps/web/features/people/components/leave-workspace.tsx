"use client";

import { useEffect, useState } from "react";
import { CalendarPlus, Check, Palmtree, X } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/shared/components/ui/card";
import { Button } from "@/shared/components/ui/button";
import { Badge } from "@/shared/components/ui/badge";
import { Input } from "@/shared/components/ui/input";
import { EmptyState } from "@/shared/components/ui/empty-state";
import { friendlyError } from "@/shared/lib/friendly-error";
import { cn } from "@/shared/lib/utils";
import {
  LEAVE_KINDS,
  useLeaveActions,
  useLeaveApprovers,
  useMyLeave,
  useTeamLeave,
  type Leave,
  type LeaveKind,
  type LeaveState,
} from "../api";

const STATE_TONE: Record<LeaveState, "warning" | "success" | "destructive" | "secondary"> = {
  pending: "warning",
  approved: "success",
  rejected: "destructive",
  cancelled: "secondary",
};

function localDay(offset = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function span(l: Leave) {
  const f = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
  if (l.starts_on === l.ends_on) return f(l.starts_on) + (l.half_day ? " · half day" : "");
  return `${f(l.starts_on)} – ${f(l.ends_on)}`;
}

export function LeaveWorkspace() {
  const [tab, setTab] = useState<"mine" | "team">("mine");
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("tab") === "team") queueMicrotask(() => setTab("team"));
  }, []);
  const team = useTeamLeave("pending");
  const manages = team.data?.manages ?? false;
  const waiting = team.data?.requests.filter((r) => r.can_decide).length ?? 0;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold tracking-tight">Leave</h2>
        <p className="text-sm text-muted-foreground">
          Ask for time off and follow its approval. Whoever manages you is told straight away, and you get an email when it’s decided.
        </p>
      </div>
      {manages ? (
        <nav className="flex gap-1 border-b border-border" role="tablist" aria-label="Leave">
          {(["mine", "team"] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={cn(
                "relative px-3 py-2.5 text-sm text-muted-foreground transition hover:text-foreground",
                tab === t && "text-primary after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-primary",
              )}
            >
              {t === "mine" ? "My leave" : "Team requests"}
              {t === "team" && waiting ? <Badge className="ml-2" variant="warning">{waiting}</Badge> : null}
            </button>
          ))}
        </nav>
      ) : null}
      {tab === "team" && manages ? <TeamRequests /> : <MyLeave />}
    </div>
  );
}

function MyLeave() {
  const mine = useMyLeave();
  const { ask, cancel } = useLeaveActions();
  const [kind, setKind] = useState<LeaveKind>("casual");
  const [from, setFrom] = useState(localDay(1));
  const [to, setTo] = useState(localDay(1));
  const [half, setHalf] = useState(false);
  const [reason, setReason] = useState("");
  const approvers = useLeaveApprovers().data?.approvers ?? [];
  // "": not chosen yet, so whoever manages them (else the first on the list). "all": nobody in particular.
  const [sendTo, setSendTo] = useState("");
  const chosen = sendTo || (approvers.find((a) => a.manages_you) ?? approvers[0])?.id || "all";
  const single = from === to;
  const taken = mine.data?.taken_this_year ?? {};
  const today = localDay();

  function submit(event: React.FormEvent) {
    event.preventDefault();
    ask.mutate(
      { kind, starts_on: from, ends_on: to < from ? from : to, half_day: single && half, reason: reason.trim() || undefined, ...(chosen !== "all" ? { approver_id: chosen } : {}) },
      {
        onSuccess: (sent) => {
          toast.success(sent.approver ? `Leave request sent to ${sent.approver}` : "Leave request sent");
          setReason("");
          setHalf(false);
        },
        onError: (e) => toast.error(friendlyError(e)),
      },
    );
  }

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      <Card className="lg:col-span-5">
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><CalendarPlus className="h-4 w-4 text-primary" /> Ask for leave</CardTitle>
          <CardDescription>Up to 90 days at a time.</CardDescription>
        </CardHeader>
        <CardContent>
          <form className="space-y-3" onSubmit={submit}>
            <label className="block space-y-1 text-sm">
              <span className="text-xs text-muted-foreground">Type</span>
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value as LeaveKind)}
                className="h-9 w-full rounded-md border border-border bg-transparent px-3 text-sm"
              >
                {LEAVE_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1 text-sm">
                <span className="text-xs text-muted-foreground">First day</span>
                <Input type="date" value={from} onChange={(e) => { setFrom(e.target.value); if (to < e.target.value) setTo(e.target.value); }} required />
              </label>
              <label className="space-y-1 text-sm">
                <span className="text-xs text-muted-foreground">Last day</span>
                <Input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} required />
              </label>
            </div>
            <label className={cn("flex items-center gap-2 text-sm", !single && "opacity-50")}>
              <input type="checkbox" checked={single && half} disabled={!single} onChange={(e) => setHalf(e.target.checked)} />
              Half day
            </label>
            {approvers.length ? (
              <label className="block space-y-1 text-sm">
                <span className="text-xs text-muted-foreground">Send to</span>
                <select
                  value={chosen}
                  onChange={(e) => setSendTo(e.target.value)}
                  className="h-9 w-full rounded-md border border-border bg-transparent px-3 text-sm"
                >
                  {approvers.map((a) => <option key={a.id} value={a.id}>{a.name} · {a.manages_you ? "manages you" : a.level_name}</option>)}
                  <option value="all">Everyone who can approve</option>
                </select>
                <span className="block text-xs text-muted-foreground">
                  {chosen === "all"
                    ? "Everyone who can approve gets the email. The first to decide answers it."
                    : "They get the request by email. You get an email as soon as it's approved or rejected."}
                </span>
              </label>
            ) : null}
            <label className="block space-y-1 text-sm">
              <span className="text-xs text-muted-foreground">Reason (optional)</span>
              <textarea
                value={reason}
                maxLength={1000}
                onChange={(e) => setReason(e.target.value)}
                rows={3}
                className="w-full rounded-md border border-border bg-transparent px-3 py-2 text-sm"
                placeholder="Anything your manager should know"
              />
            </label>
            <Button type="submit" className="w-full" loading={ask.isPending}>Send request</Button>
          </form>
        </CardContent>
      </Card>

      <Card className="lg:col-span-7">
        <CardHeader>
          <CardTitle>My requests</CardTitle>
          <CardDescription>
            {Object.keys(taken).length
              ? "Taken this year: " + LEAVE_KINDS.filter((k) => taken[k.id]).map((k) => `${k.label} ${taken[k.id]}`).join(" · ")
              : "Nothing taken yet this year."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {mine.isLoading ? <p className="text-sm text-muted-foreground">Loading…</p> : null}
          {mine.data && !mine.data.requests.length ? (
            <EmptyState variant="inline" icon={Palmtree} title="No leave yet" description="Requests you send appear here with their status." />
          ) : null}
          {mine.data?.requests.map((l) => {
            const cancellable = l.status === "pending" || (l.status === "approved" && l.starts_on > today);
            return (
              <div key={l.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-border/60 p-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{l.kind_label} · {l.days} {l.days === 1 ? "day" : "days"}</p>
                  <p className="text-xs text-muted-foreground">{span(l)}{l.reason ? ` · ${l.reason}` : ""}</p>
                  {l.status === "pending" && l.approver ? <p className="text-xs text-muted-foreground">Sent to {l.approver}</p> : null}
                  {l.decided_by && l.status !== "pending" ? (
                    <p className="text-xs text-muted-foreground">
                      {l.status === "cancelled" ? "Cancelled" : l.status === "approved" ? "Approved" : "Rejected"} by {l.decided_by}
                      {l.decision_note ? `: “${l.decision_note}”` : ""}
                    </p>
                  ) : null}
                </div>
                <Badge variant={STATE_TONE[l.status]} className="capitalize">{l.status}</Badge>
                {cancellable ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={cancel.isPending}
                    onClick={() =>
                      cancel.mutate(l.id, {
                        onSuccess: () => toast.success("Leave cancelled"),
                        onError: (e) => toast.error(friendlyError(e)),
                      })
                    }
                  >
                    Cancel
                  </Button>
                ) : null}
              </div>
            );
          })}
        </CardContent>
      </Card>
    </div>
  );
}

function TeamRequests() {
  const [state, setState] = useState<LeaveState | "all">("pending");
  const team = useTeamLeave(state);
  const { decide, cancel } = useLeaveActions();
  const [notes, setNotes] = useState<Record<string, string>>({});
  const today = localDay();

  function act(id: string, verdict: "approve" | "reject") {
    decide.mutate(
      { id, verdict, note: notes[id] },
      {
        onSuccess: () => toast.success(verdict === "approve" ? "Approved" : "Rejected"),
        onError: (e) => toast.error(friendlyError(e)),
      },
    );
  }

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
        <div>
          <CardTitle>Team requests</CardTitle>
          <CardDescription>The person gets an email with your decision and note.</CardDescription>
        </div>
        <div className="flex gap-1.5">
          {(["pending", "approved", "rejected", "all"] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setState(s)}
              className={cn(
                "rounded-full border px-3 py-1 text-xs capitalize transition",
                state === s ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:text-foreground",
              )}
            >
              {s}
            </button>
          ))}
        </div>
      </CardHeader>
      <CardContent className="space-y-2">
        {team.data && !team.data.requests.length ? (
          <EmptyState variant="inline" icon={Palmtree} title="Nothing here" description={state === "pending" ? "No requests are waiting for you." : "No requests match."} />
        ) : null}
        {team.data?.requests.map((l) => (
          <div key={l.id} className="space-y-2 rounded-xl border border-border/60 p-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{l.person} · {l.kind_label} · {l.days} {l.days === 1 ? "day" : "days"}</p>
                <p className="text-xs text-muted-foreground">{span(l)}{l.reason ? ` · ${l.reason}` : ""}</p>
                {l.status === "pending" && l.approver ? <p className="text-xs text-muted-foreground">Sent to {l.approver}</p> : null}
                {l.status !== "pending" && l.decided_by ? (
                  <p className="text-xs text-muted-foreground">by {l.decided_by}{l.decision_note ? `: “${l.decision_note}”` : ""}</p>
                ) : null}
              </div>
              <Badge variant={STATE_TONE[l.status]} className="capitalize">{l.status}</Badge>
              {l.status === "approved" && l.ends_on >= today ? (
                <Button size="sm" variant="ghost" disabled={cancel.isPending}
                  onClick={() => cancel.mutate(l.id, { onSuccess: () => toast.success("Leave cancelled"), onError: (e) => toast.error(friendlyError(e)) })}>
                  Cancel
                </Button>
              ) : null}
            </div>
            {l.can_decide ? (
              <div className="flex flex-wrap gap-2">
                <Input
                  className="h-8 min-w-[200px] flex-1 text-xs"
                  placeholder="Note for them (optional)"
                  maxLength={1000}
                  value={notes[l.id] ?? ""}
                  onChange={(e) => setNotes((n) => ({ ...n, [l.id]: e.target.value }))}
                />
                <Button size="sm" disabled={decide.isPending} onClick={() => act(l.id, "approve")}><Check className="h-3.5 w-3.5" /> Approve</Button>
                <Button size="sm" variant="outline" disabled={decide.isPending} onClick={() => act(l.id, "reject")}><X className="h-3.5 w-3.5" /> Reject</Button>
              </div>
            ) : null}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
