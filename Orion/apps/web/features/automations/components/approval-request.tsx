"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, CheckCircle2, Clock3, ThumbsDown, ThumbsUp } from "lucide-react";
import { toast } from "sonner";

import { friendlyError } from "@/shared/lib/friendly-error";
import { decideRun, fetchApproval } from "../api";

const at = (iso: string) => new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** The page an approval notification opens: the question, and Approve or Reject. */
export function ApprovalRequest({ automationId, runId }: { automationId: string; runId: string }) {
  const client = useQueryClient();
  const key = ["orion", "automation-approval", automationId, runId];
  const asked = useQuery({ queryKey: key, queryFn: () => fetchApproval(automationId, runId), retry: false });
  const [note, setNote] = useState("");
  const answer = useMutation({
    mutationFn: (approve: boolean) => decideRun(automationId, runId, approve, note),
    onSuccess: (_, approve) => { toast.success(approve ? "Approved. The run goes on" : "Rejected. The run was cancelled"); void client.invalidateQueries({ queryKey: key }); },
    onError: (error) => { toast.error(friendlyError(error)); void client.invalidateQueries({ queryKey: key }); },
  });
  if (asked.error) return <div role="alert" className="orion-panel mx-auto max-w-xl p-6 text-center text-sm text-muted-foreground">This approval isn’t yours to answer, or it no longer exists.</div>;
  if (!asked.data) return <div className="orion-panel mx-auto h-56 max-w-xl animate-pulse" aria-busy="true" aria-label="Loading" />;
  const a = asked.data;
  return (
    <section className="orion-panel mx-auto max-w-xl p-6" aria-label="Approval">
      <p className="text-xs uppercase tracking-[.14em] text-muted-foreground">{a.automation}</p>
      <h1 className="mt-1 text-lg font-semibold text-foreground">{a.title}</h1>
      {a.about ? <p className="mt-1 text-sm text-muted-foreground">About: {a.about}</p> : null}
      <p className="mt-4 whitespace-pre-wrap rounded-xl border border-border bg-foreground/[0.03] px-4 py-3 text-sm text-foreground">{a.question || "A run is waiting for your yes or no before it goes on."}</p>
      {a.state === "pending" ? (
        <>
          {a.answerBy ? <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground"><Clock3 className="h-3.5 w-3.5" aria-hidden="true" />With no answer by {at(a.answerBy)}, it is cancelled.</p> : null}
          <label className="mt-4 block text-xs text-muted-foreground">
            A note (optional)
            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} className="orion-glass-control mt-1.5 h-9 w-full rounded-lg px-3 text-sm text-foreground outline-none focus:border-primary/45" />
          </label>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" disabled={answer.isPending} onClick={() => answer.mutate(true)} className="orion-add-widget inline-flex h-10 items-center gap-2 rounded-lg px-4 text-sm font-semibold disabled:opacity-60"><ThumbsUp className="h-4 w-4" aria-hidden="true" />Approve</button>
            <button type="button" disabled={answer.isPending} onClick={() => answer.mutate(false)} className="orion-glass-control inline-flex h-10 items-center gap-2 rounded-lg px-4 text-sm text-foreground disabled:opacity-60"><ThumbsDown className="h-4 w-4" aria-hidden="true" />Reject</button>
          </div>
        </>
      ) : (
        <p role="status" className="mt-4 flex items-start gap-2 text-sm text-foreground">
          {a.state === "approved" ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" /> : <Ban className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
          <span>{a.state === "approved" ? `Approved by ${a.by}. The run went on.` : a.state === "rejected" ? `Rejected by ${a.by}. The run was cancelled.` : "Nobody answered in time, so the run was cancelled."}{a.note ? ` Note: ${a.note}` : ""}</span>
        </p>
      )}
    </section>
  );
}
