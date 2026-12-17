import { redirect } from "next/navigation";

// Leave lives on the Team page; older links still land there.
export default async function LeavePage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab } = await searchParams;
  redirect(tab === "team" ? "/team?view=leave&tab=team" : "/team?view=leave");
}
