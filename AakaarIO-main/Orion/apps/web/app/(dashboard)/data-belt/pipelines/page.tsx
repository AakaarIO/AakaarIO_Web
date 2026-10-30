import { PipelineDetail } from "@/features/data-belt/components/pipeline/pipeline-detail";

/**
 * The belt has one authored pipeline, so /data-belt/pipelines is the canvas
 * itself rather than an index of one card. /data-belt/pipelines/[id] renders
 * the same surface, so deep links keep working.
 */
export default function Page() {
  return <PipelineDetail />;
}
