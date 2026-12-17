"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { AttendanceWorkspace } from "@/features/people/components/attendance-workspace";
import { LeaveWorkspace } from "@/features/people/components/leave-workspace";
import { cn } from "@/shared/lib/utils";
import { TeamWorkspace } from "./team-workspace";

const VIEWS = [
  { id: "teams", label: "Teams" },
  { id: "attendance", label: "Attendance" },
  { id: "leave", label: "Leave" },
] as const;

type View = (typeof VIEWS)[number]["id"];

/** The Team page: teams, plus everyone's attendance and leave, in one place. */
export function TeamHub() {
  const params = useSearchParams();
  const router = useRouter();
  const wanted = params.get("view");
  const view: View = wanted === "attendance" || wanted === "leave" ? wanted : "teams";
  // A team opened from the list shows on its own, without the tabs.
  if (view === "teams" && params.get("id")) return <TeamWorkspace />;

  return (
    <div className="space-y-4">
      <nav className="flex gap-1 border-b border-border" role="tablist" aria-label="Team sections">
        {VIEWS.map((v) => (
          <button
            key={v.id}
            type="button"
            role="tab"
            aria-selected={view === v.id}
            onClick={() => router.replace(v.id === "teams" ? "/team" : `/team?view=${v.id}`, { scroll: false })}
            className={cn(
              "relative px-3 py-2.5 text-sm text-muted-foreground transition hover:text-foreground",
              view === v.id && "text-primary after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-primary",
            )}
          >
            {v.label}
          </button>
        ))}
      </nav>
      {view === "attendance" ? <AttendanceWorkspace /> : view === "leave" ? <LeaveWorkspace /> : <TeamWorkspace />}
    </div>
  );
}
