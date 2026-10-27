"use client";

import { Sparkles } from "lucide-react";
import { useState } from "react";
import { planName, usePlan } from "@/features/crm/api";
import { aakaarioUrl } from "@/shared/lib/aakaario";

/** The workspace's ORION plan, with the way to upgrade (managed in AakaarIO). */
export function PlanBadge({ compact = false }: { compact?: boolean }) {
  const { data } = usePlan();
  const [now] = useState(() => Date.now());
  const name = planName(data?.plan);
  if (!name) return null;
  const isPro = data?.plan === "orion_pro" || data?.plan === "premium";
  const ends = data?.plan_expires_at ? new Date(data.plan_expires_at) : null;
  const trialDays = data?.plan === "orion_trial" && ends ? Math.max(0, Math.ceil((ends.getTime() - now) / 86_400_000)) : null;
  return (
    <a
      href={aakaarioUrl("/pricing")}
      title={isPro ? "Manage your plan" : "Upgrade your plan"}
      className="flex items-center gap-2 rounded-xl border border-primary/25 bg-primary/[0.07] px-2.5 py-2 text-[11px] text-foreground transition hover:bg-primary/[0.12]"
    >
      <Sparkles className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
      {!compact && (
        <span className="min-w-0 flex-1 leading-tight">
          <span className="block font-medium">{name}</span>
          <span className="block text-[10px] text-muted-foreground">
            {trialDays !== null ? `${trialDays} day${trialDays === 1 ? "" : "s"} left · upgrade` : isPro ? "Manage plan" : "Upgrade to Pro"}
          </span>
        </span>
      )}
    </a>
  );
}
