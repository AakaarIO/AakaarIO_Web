"use client";

import Link from "next/link";
import {
  AlertTriangle,
  Database,
  GitBranch,
  Loader2,
  LogIn,
  PlayCircle,
  XCircle,
} from "lucide-react";

import { cn } from "@/shared/lib/utils";
import { dataBeltHref } from "../../constants/sections";
import { useBackendSession, useBeltOverview } from "../../hooks";

/**
 * The one row on the overview that is live.
 *
 * It counts what the workspace actually contains, from the Data Belt API's
 * own list endpoints, and says "Live" so it is not confused with the
 * illustrative charts below it.
 */
export function WorkspaceStatusStrip() {
  const { hydrated, signedIn } = useBackendSession();
  const overview = useBeltOverview();

  if (!hydrated) return null;

  if (!signedIn) {
    return (
      <Shell>
        <LogIn className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <p className="min-w-0 flex-1 text-[11px] text-muted-foreground">
          Sign in to see this workspace&apos;s real sources, pipelines and runs.
        </p>
        <Link href="/login" className="text-[11px] font-medium text-primary hover:text-primary/80">
          Sign in
        </Link>
      </Shell>
    );
  }

  if (overview.error) {
    return (
      <Shell tone="warn">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-warning" />
        <p className="min-w-0 flex-1 truncate text-[11px] text-foreground">
          {overview.error.message}
        </p>
      </Shell>
    );
  }

  if (overview.isPending || !overview.data) {
    return (
      <Shell>
        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-muted-foreground" />
        <p className="text-[11px] text-muted-foreground">Loading workspace status…</p>
      </Shell>
    );
  }

  const data = overview.data;
  const stats = [
    {
      icon: Database,
      label: "Sources",
      value: data.sources,
      detail: `${data.sourcesHealthy} tested ok`,
      href: dataBeltHref("data-sources"),
    },
    {
      icon: GitBranch,
      label: "Pipelines",
      value: data.pipelines,
      detail: `${data.pipelinesActive} active`,
      href: dataBeltHref("pipelines"),
    },
    {
      icon: PlayCircle,
      label: "Runs · 24h",
      value: data.runsLast24h,
      detail: `${data.runsTotal} all time`,
      href: dataBeltHref("monitoring"),
    },
    {
      icon: XCircle,
      label: "Failed · 24h",
      value: data.failedLast24h,
      detail: data.failedLast24h > 0 ? "needs attention" : "all clear",
      href: dataBeltHref("monitoring"),
      alert: data.failedLast24h > 0,
    },
  ];

  return (
    <Shell>
      <span className="flex shrink-0 items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-success">
        <span className="h-1.5 w-1.5 rounded-full bg-success" />
        Live
      </span>
      <div className="grid min-w-0 flex-1 grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-4">
        {stats.map((stat) => {
          const Icon = stat.icon;
          return (
            <Link
              key={stat.label}
              href={stat.href}
              className="flex min-w-0 items-center gap-2 rounded-md px-1 py-0.5 transition hover:bg-foreground/[0.05]"
            >
              <Icon
                className={cn(
                  "h-3.5 w-3.5 shrink-0",
                  stat.alert ? "text-destructive" : "text-muted-foreground",
                )}
              />
              <span className="min-w-0">
                <span className="block text-[13px] font-semibold leading-tight text-foreground">
                  {stat.value}
                </span>
                <span className="block truncate text-[10px] text-muted-foreground">
                  {stat.label} · {stat.detail}
                </span>
              </span>
            </Link>
          );
        })}
      </div>
    </Shell>
  );
}

function Shell({ tone, children }: { tone?: "warn"; children: React.ReactNode }) {
  return (
    <section
      className={cn(
        "orion-panel flex flex-wrap items-center gap-3 px-3 py-2",
        tone === "warn" && "border-warning/40",
      )}
    >
      {children}
    </section>
  );
}
