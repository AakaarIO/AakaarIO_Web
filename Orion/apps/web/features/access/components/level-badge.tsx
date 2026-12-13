import { BarChart3, Compass, Crown, ShieldCheck, UserRound, type LucideIcon } from "lucide-react";

import { cn } from "@/shared/lib/utils";

/** How each level looks and what its panel is called. */
export const LEVELS: Record<number, { name: string; title: string; about: string; icon: LucideIcon; tone: string; color: string }> = {
  5: { name: "Owner", title: "Company control", about: "Everything in your company: people, work, access and plan.", icon: Crown, color: "#f5b84a", tone: "border-amber-500/30 bg-amber-500/10 text-amber-500" },
  4: { name: "Admin", title: "Operations", about: "People, teams and work across the company.", icon: ShieldCheck, color: "#ff8f36", tone: "border-primary/30 bg-primary/10 text-primary" },
  3: { name: "Manager", title: "My teams", about: "The people who report to you, and how their work is going.", icon: BarChart3, color: "#6aa9ff", tone: "border-blue-500/30 bg-blue-500/10 text-blue-500" },
  2: { name: "Team Lead", title: "My team's work", about: "Your own tasks and the teams you lead.", icon: Compass, color: "#9b6cff", tone: "border-violet-500/30 bg-violet-500/10 text-violet-500" },
  1: { name: "Employee", title: "My work", about: "Your tasks and what's due this week.", icon: UserRound, color: "#22c55e", tone: "border-emerald-500/30 bg-emerald-500/10 text-emerald-500" },
};

export function LevelBadge({ level, className }: { level: number; className?: string }) {
  const { name, icon: Icon, tone } = LEVELS[level] ?? LEVELS[1];
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs font-medium", tone, className)}>
      <Icon className="h-3 w-3" aria-hidden="true" />
      {name}
    </span>
  );
}
