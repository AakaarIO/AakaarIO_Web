"use client";

import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { toast } from "sonner";

import { friendlyError } from "@/shared/lib/friendly-error";
import { decideRun, fetchAutomation, fetchRuns, testAutomation } from "../api";
import { RunResults } from "./run-results";

export function RunHistoryWorkspace({ automationId }: { automationId: string }) {
  const client = useQueryClient();
  const automation = useQuery({ queryKey: ["orion", "automation", automationId], queryFn: () => fetchAutomation(automationId) });
  const runs = useQuery({ queryKey: ["orion", "automation-runs", automationId], queryFn: () => fetchRuns(automationId), refetchInterval: 5000 });
  const problem = automation.error ?? runs.error;
  if (problem) return <div role="alert" className="orion-panel p-6 text-center text-sm text-muted-foreground">{friendlyError(problem)} <button type="button" onClick={() => { void automation.refetch(); void runs.refetch(); }} className="text-primary">Try again</button></div>;
  if (!automation.data || !runs.data) return <div className="orion-panel h-72 animate-pulse" aria-busy="true" aria-label="Loading results" />;
  const item = automation.data.automation;
  return (
    <div className="space-y-4">
      <header>
        <Link href={`/automations/${item.id}`} className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"><ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />Back to the workflow</Link>
        <h1 className="mt-1 text-xl font-semibold text-foreground">{item.name}</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">Every run, and what each step did.</p>
      </header>
      <RunResults runs={runs.data} active={item.status === "Active"} waitingFor={item.trigger} onTest={() => void testAutomation(automationId).then(() => client.invalidateQueries({ queryKey: ["orion", "automation-runs", automationId] })).catch((error) => toast.error(friendlyError(error)))}
        onDecide={async (run, approve) => {
          try {
            await decideRun(automationId, run.id, approve);
            toast.success(approve ? "Approved. The run goes on" : "Rejected. The run was cancelled");
            await client.invalidateQueries({ queryKey: ["orion", "automation-runs", automationId] });
          } catch (error) {
            toast.error(friendlyError(error));
          }
        }}
      />
    </div>
  );
}
