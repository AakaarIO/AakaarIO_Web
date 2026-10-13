import { RunHistoryWorkspace } from "@/features/automations/components/run-history-workspace";

export default async function AutomationRunsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <RunHistoryWorkspace automationId={id} />;
}
