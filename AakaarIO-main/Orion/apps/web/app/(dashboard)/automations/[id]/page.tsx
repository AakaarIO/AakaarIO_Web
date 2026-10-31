import { WorkflowBuilder } from "@/features/automations/components/workflow-builder";

export default async function AutomationBuilderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <WorkflowBuilder automationId={id} />;
}
