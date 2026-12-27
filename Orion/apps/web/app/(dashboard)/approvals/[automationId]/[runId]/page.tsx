import { ApprovalRequest } from "@/features/automations/components/approval-request";

export default async function ApprovalPage({ params }: { params: Promise<{ automationId: string; runId: string }> }) {
  const { automationId, runId } = await params;
  return <ApprovalRequest automationId={automationId} runId={runId} />;
}
