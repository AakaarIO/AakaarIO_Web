import { PipelineDetail } from "@/features/data-belt/components/pipeline/pipeline-detail";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PipelineDetail key={id} id={id} />;
}
