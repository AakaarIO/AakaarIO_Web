"use client";

import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Clock3, MinusCircle, XCircle } from "lucide-react";
import { ApiError, crmApi } from "@/shared/lib/api-client";
import { cn } from "@/shared/lib/utils";

interface InviteRow {
  email: string;
  name: string | null;
  /** sent · pending · failed · skipped (email off) · none (not an ORION user) */
  status: "sent" | "pending" | "failed" | "skipped" | "none";
  sent_at: string | null;
  reason: string | null;
}

const LOOK: Record<InviteRow["status"], { label: string; icon: typeof CheckCircle2; className: string }> = {
  sent: { label: "Sent", icon: CheckCircle2, className: "text-emerald-400" },
  pending: { label: "Sending", icon: Clock3, className: "text-amber-400" },
  failed: { label: "Failed", icon: XCircle, className: "text-destructive" },
  skipped: { label: "Email off", icon: MinusCircle, className: "text-muted-foreground" },
  none: { label: "No ORION email", icon: MinusCircle, className: "text-muted-foreground" },
};

/** Who a meeting's invite reached, for the organiser and managers. Shows nothing to anyone else. */
export function InviteStatus({ eventId, className }: { eventId: string; className?: string }) {
  const query = useQuery({
    queryKey: ["calendar", "invites", eventId],
    queryFn: () => crmApi<InviteRow[]>(`/api/v1/calendar/events/${eventId}/invites`),
    retry: (count, error) => !(error instanceof ApiError && [403, 404].includes(error.status)) && count < 2,
    // keep checking while an email is still on its way
    refetchInterval: (q) => (q.state.data?.some((row) => row.status === "pending") ? 10_000 : false),
  });
  if (query.isError || !query.data?.length) return null;
  const sent = query.data.filter((row) => row.status === "sent").length;
  const failed = query.data.filter((row) => row.status === "failed").length;
  return (
    <section className={cn("orion-glass-control rounded-xl p-3", className)} aria-label="Invites">
      <p className="text-xs font-medium text-foreground">
        Invites · {sent} of {query.data.length} emailed{failed ? ` · ${failed} failed` : ""}
      </p>
      <ul className="mt-2 space-y-1.5">
        {query.data.map((row) => {
          const look = LOOK[row.status] ?? LOOK.none;
          const Icon = look.icon;
          return (
            <li key={row.email} className="flex items-start justify-between gap-3 text-xs">
              <span className="min-w-0">
                <span className="block truncate text-foreground">{row.name ?? row.email}</span>
                {row.name ? <span className="block truncate text-muted-foreground">{row.email}</span> : null}
                {row.reason ? <span className="block text-muted-foreground">{row.reason}</span> : null}
              </span>
              <span className={cn("flex shrink-0 items-center gap-1 font-medium", look.className)}>
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                {look.label}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
