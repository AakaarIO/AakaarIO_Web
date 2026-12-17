import { redirect } from "next/navigation";

// Attendance lives on the Team page; older links still land there.
export default async function AttendancePage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab } = await searchParams;
  redirect(tab === "team" ? "/team?view=attendance&tab=team" : "/team?view=attendance");
}
