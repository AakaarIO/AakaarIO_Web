"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { AttendanceWorkspace } from "@/features/people/components/attendance-workspace";
import { LeaveWorkspace } from "@/features/people/components/leave-workspace";
import { MeetingAttendance } from "@/features/meetings/components/meeting-attendance";
import { useMe } from "@/features/access/api";
import { cn } from "@/shared/lib/utils";
import { TeamWorkspace } from "./team-workspace";

const VIEWS = [
  { id: "teams", label: "Teams" },
  { id: "attendance", label: "Attendance" },
  { id: "leave", label: "Leave" },
  { id: "meetings", label: "Meetings", managers: true },
] as const;

const MANAGER = 3;

type View = (typeof VIEWS)[number]["id"];

/** The Team page: teams, plus everyone's attendance and leave, in one place. */
export function TeamHub() {
  const params = useSearchParams();
  const router = useRouter();
  const wanted = params.get("view");
  const managesPeople = (useMe().data?.level ?? 0) >= MANAGER;
  const shown = VIEWS.filter((v) => !("managers" in v) || managesPeople);
  const view: View = shown.find((v) => v.id === wanted)?.id ?? "teams";
  // A team opened from the list shows on its own, without the tabs.
  if (view === "teams" && params.get("id")) return <TeamWorkspace />;

  return (
    <div className="space-y-4">
      <nav className="flex gap-1 border-b border-border" role="tablist" aria-label="Team sections">
        {shown.map((v) => (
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
      {view === "attendance" ? (
        <AttendanceWorkspace />
      ) : view === "leave" ? (
        <LeaveWorkspace />
      ) : view === "meetings" ? (
        <MeetingAttendance />
      ) : (
        <TeamWorkspace />
      )}
    </div>
  );
}
