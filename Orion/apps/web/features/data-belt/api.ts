import { dataBeltApi, type Page } from "@/shared/lib/api-client";
import type {
  ConnectionTestResult,
  DagEdge,
  DagNodeSpec,
  DataSource,
  DataSourceCreate,
  Pipeline,
  PipelineDetail,
  PipelineUpdate,
  Run,
  SchemaColumn,
} from "./types";

/* ── sources ─────────────────────────────────────────────────────────── */

export const fetchDataSources = () => dataBeltApi<Page<DataSource>>("/api/v1/sources?limit=200");

export const createDataSource = (input: DataSourceCreate) =>
  dataBeltApi<DataSource>("/api/v1/sources", { method: "POST", body: input });

export const deleteDataSource = (id: string) =>
  dataBeltApi<void>(`/api/v1/sources/${id}`, { method: "DELETE" });

export const testDataSource = (id: string) =>
  dataBeltApi<ConnectionTestResult>(`/api/v1/sources/${id}/test-connection`, {
    method: "POST",
    body: {},
  });

export const discoverSchema = (id: string) =>
  dataBeltApi<{ columns: SchemaColumn[] }>(`/api/v1/sources/${id}/discover-schema`, {
    method: "POST",
    body: {},
  });

/* ── pipelines ───────────────────────────────────────────────────────── */

export const fetchPipelines = () => dataBeltApi<Page<Pipeline>>("/api/v1/pipelines?limit=200");

export const fetchPipeline = (id: string) =>
  dataBeltApi<PipelineDetail>(`/api/v1/pipelines/${id}`);

export const createPipeline = (input: {
  name: string;
  description?: string | null;
  nodes: DagNodeSpec[];
  edges?: DagEdge[];
}) => dataBeltApi<PipelineDetail>("/api/v1/pipelines", { method: "POST", body: input });

export const updatePipeline = (id: string, input: PipelineUpdate) =>
  dataBeltApi<PipelineDetail>(`/api/v1/pipelines/${id}`, { method: "PATCH", body: input });

export const deletePipeline = (id: string) =>
  dataBeltApi<void>(`/api/v1/pipelines/${id}`, { method: "DELETE" });

/** 202 Accepted — the Run comes back QUEUED and a worker picks it up. */
export const triggerPipeline = (id: string) =>
  dataBeltApi<Run>(`/api/v1/pipelines/${id}/trigger`, { method: "POST", body: {} });

/* ── runs ────────────────────────────────────────────────────────────── */

export const fetchRun = (id: string) => dataBeltApi<Run>(`/api/v1/runs/${id}`);

export const fetchRuns = (limit = 100) =>
  dataBeltApi<Page<Run>>(`/api/v1/runs?limit=${limit}`);
