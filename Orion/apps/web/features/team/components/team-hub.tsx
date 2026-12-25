"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { AttendanceWorkspace } from "@/features/people/components/attendance-workspace";
import { LeaveWorkspace } from "@/features/people/components/leave-workspace";
import { MeetingAttendance } from "@/features/meetings/components/meeting-attendance";
import { useMe } from "@/features/access/api";
import { PillTabs } from "@/shared/components/insights";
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
      <PillTabs
        tabs={shown.map((v) => ({ label: v.label, value: v.id }))}
        value={view}
        onChange={(next) => router.replace(next === "teams" ? "/team" : `/team?view=${next}`, { scroll: false })}
        label="Team sections"
      />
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
