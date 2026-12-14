"use client";

import { Sparkles } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { planName, usePlan } from "@/features/crm/api";

/** The workspace's ORION plan; opens ORION's own Plans page (/plan) to upgrade. */
export function PlanBadge({ compact = false }: { compact?: boolean }) {
  const { data } = usePlan();
  const [now] = useState(() => Date.now());
  const name = planName(data?.plan);
  if (!name) return null;
  const isPro = data?.plan === "orion_pro" || data?.plan === "premium";
  const ends = data?.plan_expires_at ? new Date(data.plan_expires_at) : null;
  const daysLeft = ends ? Math.max(0, Math.ceil((ends.getTime() - now) / 86_400_000)) : null;
  const trial = data?.plan === "orion_trial";
  // say when a paid plan is close to its end (a monthly plan: its last 7 days)
  const showDays = daysLeft !== null && (trial || daysLeft <= 7);
  return (
    <Link
      href="/plan"
      title={isPro ? "Manage your plan" : "Upgrade your plan"}
      className="flex items-center gap-2 rounded-xl border border-primary/25 bg-primary/[0.07] px-2.5 py-2 text-xs text-foreground transition hover:bg-primary/[0.12]"
    >
      <Sparkles className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
      {!compact && (
        <span className="min-w-0 flex-1 leading-tight">
          <span className="block font-medium">{name}</span>
          <span className="block text-xs text-muted-foreground">
            {showDays ? `${daysLeft} day${daysLeft === 1 ? "" : "s"} left · ${trial ? "upgrade" : "renew"}` : isPro ? "Manage plan" : "Upgrade to Pro"}
          </span>
        </span>
      )}
    </Link>
  );
}
