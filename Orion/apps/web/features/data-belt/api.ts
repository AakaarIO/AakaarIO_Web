import { DATABELT_API_URL, dataBeltApi, type Page } from "@/shared/lib/api-client";
import { useAuthStore } from "@/store/auth-store";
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

/** Upload a CSV to this workspace; the returned name is a CSV source's file_path. */
export async function uploadCsv(file: File): Promise<{ file_path: string; bytes: number }> {
  const body = new FormData();
  body.append("file", file);
  const token = useAuthStore.getState().accessToken;
  const res = await fetch(`${DATABELT_API_URL}/api/v1/sources/uploads`, {
    method: "POST",
    body,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  const data = (await res.json().catch(() => ({}))) as { detail?: unknown; file_path?: string; bytes?: number };
  if (!res.ok) throw new Error(typeof data.detail === "string" ? data.detail : `Upload failed (${res.status})`);
  return data as { file_path: string; bytes: number };
}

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

/* ── data quality, transforms, dbt (routers/quality.py, routers/transforms.py) ── */

export type QualityRuleType =
  | "NULL" | "DUPLICATE" | "TYPE" | "UNIQUENESS" | "RANGE" | "REGEX" | "FRESHNESS" | "REFERENTIAL_INTEGRITY" | "CUSTOM_SQL";
export type QualityPolicy = "WARN" | "FAIL" | "QUARANTINE" | "AUTO_FIX";

export interface QualityRuleTypeInfo {
  type: QualityRuleType;
  description: string;
  dimension: string;
  required: string[];
  optional: string[];
  policies: QualityPolicy[];
  dry_run: boolean;
}

export interface QualityRule {
  id: string;
  name: string;
  rule_type: QualityRuleType;
  policy: QualityPolicy;
  config: Record<string, unknown>;
  dag_node_id: string;
  node_key: string;
  pipeline_id: string;
  pipeline_name: string;
  dimension: string;
}

export interface QualityCheckResult {
  outcomes: {
    name: string;
    rule_type: QualityRuleType;
    policy: QualityPolicy;
    passed: number;
    failed: number;
    total: number;
    pass_rate: number;
    failed_rows: number[];
    consequence: string;
  }[];
  score: Record<string, number>;
  overall: number;
  rows_in: number;
  clean_rows: number;
  quarantined_rows: number;
  stops_pipeline: string | null;
  preview: Record<string, unknown>[];
}

export const fetchRuleTypes = () => dataBeltApi<QualityRuleTypeInfo[]>("/api/v1/quality/rule-types");
export const fetchQualityRules = () => dataBeltApi<QualityRule[]>("/api/v1/quality/rules");
export const createQualityRule = (input: { dag_node_id: string; name: string; rule_type: QualityRuleType; policy: QualityPolicy; config: Record<string, unknown> }) =>
  dataBeltApi<QualityRule>("/api/v1/quality/rules", { method: "POST", body: input });
export const updateQualityRule = (id: string, input: { name?: string; policy?: QualityPolicy; config?: Record<string, unknown> }) =>
  dataBeltApi<QualityRule>(`/api/v1/quality/rules/${id}`, { method: "PATCH", body: input });
export const deleteQualityRule = (id: string) => dataBeltApi<void>(`/api/v1/quality/rules/${id}`, { method: "DELETE" });
export const checkQuality = (input: { records: Record<string, unknown>[]; rule_ids?: string[] }) =>
  dataBeltApi<QualityCheckResult>("/api/v1/quality/check", { method: "POST", body: input });

export interface TransformEngine {
  label: string;
  required: string[];
  optional?: string[];
  hint: string;
}

export interface TransformStep {
  node_id: string;
  key: string;
  engine: string | null;
  config: Record<string, unknown>;
  pipeline_id: string;
  pipeline_name: string;
  updated_at: string | null;
}

export const fetchTransforms = () => dataBeltApi<{ engines: Record<string, TransformEngine>; items: TransformStep[] }>("/api/v1/transforms");
export const updateTransform = (nodeId: string, config: Record<string, unknown>) =>
  dataBeltApi<TransformStep>(`/api/v1/transforms/${nodeId}`, { method: "PATCH", body: { config } });

export interface DbtStatus {
  installed: boolean;
  version: string | null;
  clickhouse_adapter: boolean;
  ready: boolean;
  install_hint: string;
  engine: TransformEngine;
  steps: TransformStep[];
}

export const fetchDbtStatus = () => dataBeltApi<DbtStatus>("/api/v1/dbt");

/* ── Schema Registry ─────────────────────────────────────────────────── */
export type ColumnType = "string" | "integer" | "float" | "boolean" | "datetime";
export type CompatibilityPolicy =
  | "BACKWARD" | "BACKWARD_TRANSITIVE" | "FORWARD" | "FORWARD_TRANSITIVE" | "FULL" | "FULL_TRANSITIVE" | "NONE";
export interface RegistryColumn { name: string; data_type: ColumnType; nullable: boolean }
export interface DataContract {
  required?: string[];
  unique?: string[];
  constraints?: Record<string, { min?: number; max?: number; enum?: unknown[]; pattern?: string }>;
  allow_extra_columns?: boolean;
}
export interface SchemaSummary {
  id: string; dataset_key: string; description: string | null; owner: string | null;
  compatibility: CompatibilityPolicy; contract: DataContract; latest_version: number | null;
  columns: RegistryColumn[]; versions: number; pending: number; consumers: number; updated_at: string | null;
}
export interface SchemaVersionInfo {
  version: number; status: "PUBLISHED" | "PENDING_APPROVAL" | "REJECTED"; columns: RegistryColumn[];
  change_note: string | null; breaking: boolean; created_by: string | null; created_at: string | null;
  reviewed_by: string | null; reviewed_at: string | null;
}
export interface LineageNode { id: string; kind: string; ref: string; label: string | null; root?: boolean }
export interface LineageEdgeInfo { from: string; to: string; relation: string; run_id: string | null }
export interface LineageGraph { root?: string; nodes: LineageNode[]; edges: LineageEdgeInfo[]; truncated: boolean }
export interface SchemaDetail extends SchemaSummary { history: SchemaVersionInfo[]; downstream: LineageNode[] }
export interface CompatAssessment {
  policy: CompatibilityPolicy; compatible: boolean; against_version: number | null; unchanged: boolean;
  violations: { rule: string; column: string; detail: string; version: number }[];
  changes: { kind: string; column: string; detail: string }[];
}
export interface ValidationResult { version: number; total: number; valid: number; rejected: number; errors: { row: number; errors: string[] }[] }

export const fetchSchemas = () => dataBeltApi<SchemaSummary[]>("/api/v1/schemas");
export const fetchSchema = (id: string) => dataBeltApi<SchemaDetail>(`/api/v1/schemas/${id}`);
export const fetchSchemaImpact = (id: string) => dataBeltApi<LineageGraph>(`/api/v1/schemas/${id}/impact`);
export const registerSchema = (input: { dataset_key: string; description?: string; owner?: string; compatibility: CompatibilityPolicy; columns: RegistryColumn[]; contract: DataContract }) =>
  dataBeltApi<SchemaSummary>("/api/v1/schemas", { method: "POST", body: input });
export const updateSchema = (id: string, input: { description?: string; owner?: string; compatibility?: CompatibilityPolicy; contract?: DataContract }) =>
  dataBeltApi<SchemaSummary>(`/api/v1/schemas/${id}`, { method: "PATCH", body: input });
export const checkSchemaVersion = (id: string, columns: RegistryColumn[]) =>
  dataBeltApi<CompatAssessment>(`/api/v1/schemas/${id}/check`, { method: "POST", body: { columns } });
export const publishSchemaVersion = (id: string, input: { columns: RegistryColumn[]; change_note?: string; request_approval?: boolean }) =>
  dataBeltApi<{ result: "published" | "pending_approval" | "unchanged"; version: SchemaVersionInfo; assessment: CompatAssessment }>(
    `/api/v1/schemas/${id}/versions`, { method: "POST", body: input });
export const reviewSchemaVersion = (id: string, version: number, decision: "approve" | "reject") =>
  dataBeltApi<SchemaVersionInfo>(`/api/v1/schemas/${id}/versions/${version}/${decision}`, { method: "POST" });
export const restoreSchemaVersion = (id: string, version: number) =>
  dataBeltApi<{ result: string; version: SchemaVersionInfo }>(`/api/v1/schemas/${id}/versions/${version}/restore`, { method: "POST" });
/** Check rows against a schema: JSON records, or CSV text the server reads
 *  exactly as Lakehouse ingest does (so Validate and ingest agree — BUG-004). */
export const validateSchemaRecords = (
  id: string,
  rows: { records: Record<string, unknown>[] } | { csv: string },
  version?: number,
) => dataBeltApi<ValidationResult>(`/api/v1/schemas/${id}/validate`, { method: "POST", body: { ...rows, version } });

/* ── Lakehouse ───────────────────────────────────────────────────────── */
export type Layer = "bronze" | "silver" | "gold";
export interface LakehouseTableInfo {
  id: string; namespace: string; name: string; fqn: string; layer: Layer; format: string; schema_id: string | null;
  description: string | null; row_count: number; table_version: number | null; last_commit_at: string | null;
  warehouse_relation: string | null; published_at: string | null; created_at: string | null;
}
export interface LakehouseCommitInfo {
  id: string; operation: string; idempotency_key: string; run_id: string | null; rows_written: number; rows_rejected: number;
  table_version: number | null; schema_version: number | null; created_at: string | null;
}
export interface LakehouseTableDetail extends LakehouseTableInfo {
  delta: { exists: boolean; version: number | null; files: number; row_count: number; columns: { name: string; data_type: string }[] };
  schema: { id: string; dataset_key: string; version: number; compatibility: string } | null;
  commits: LakehouseCommitInfo[];
  lineage: LineageGraph;
}
export interface DeltaHistoryEntry {
  version: number; operation: string; delta_operation: string; timestamp: string | null; idempotency_key: string | null;
  rows_added: number | null; files_added: number | null; files_removed: number | null;
}
export interface IngestResult {
  result: "committed" | "replayed"; run_id?: string; commit: LakehouseCommitInfo; table: LakehouseTableInfo;
  validation?: { total: number; valid: number; rejected: number; errors: { row: number; errors: string[] }[] };
}
export interface PromoteSpec {
  dedupe_on?: string[]; order_by?: string | null; drop_nulls?: string[]; group_by?: string[];
  metrics?: { fn: string; column?: string | null; as?: string | null }[]; target_name?: string | null;
}

/** One key per user action: a double-click or a retried request commits once. */
export const newIdempotencyKey = (prefix: string) =>
  `${prefix}-${typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;
export const fetchLakehouseTables = () => dataBeltApi<LakehouseTableInfo[]>("/api/v1/lakehouse/tables");
export const fetchLakehouseTable = (id: string) => dataBeltApi<LakehouseTableDetail>(`/api/v1/lakehouse/tables/${id}`);
export const createLakehouseTable = (input: { namespace: string; name: string; schema_id: string; description?: string }) =>
  dataBeltApi<LakehouseTableInfo>("/api/v1/lakehouse/tables", { method: "POST", body: input });
export const previewLakehouseTable = (id: string, version?: number | null) =>
  dataBeltApi<{ version: number | null; columns: string[]; rows: unknown[][]; row_count: number }>(
    `/api/v1/lakehouse/tables/${id}/preview?limit=100${version != null ? `&version=${version}` : ""}`);
export const fetchLakehouseHistory = (id: string) => dataBeltApi<DeltaHistoryEntry[]>(`/api/v1/lakehouse/tables/${id}/history`);
export const ingestLakehouse = (id: string, input: { idempotency_key: string; records?: Record<string, unknown>[]; csv?: string; mode: "append" | "overwrite"; source?: string }) =>
  dataBeltApi<IngestResult>(`/api/v1/lakehouse/tables/${id}/ingest`, { method: "POST", body: input });
export const promoteLakehouse = (id: string, input: PromoteSpec & { idempotency_key: string }) =>
  dataBeltApi<{ result: string; run_id?: string; rows_in?: number; rows_out?: number; table: LakehouseTableInfo }>(
    `/api/v1/lakehouse/tables/${id}/promote`, { method: "POST", body: input });
export const publishLakehouse = (id: string) =>
  dataBeltApi<{ result: string; run_id: string; relation: string; rows: number; table: LakehouseTableInfo }>(
    `/api/v1/lakehouse/tables/${id}/publish`, { method: "POST" });
export const optimizeLakehouse = (id: string) =>
  dataBeltApi<{ result: string; files_before: number; files_after: number; rows: number }>(`/api/v1/lakehouse/tables/${id}/optimize`, { method: "POST" });

/* ── Warehouse catalog / history ─────────────────────────────────────── */
export interface WarehouseRelation {
  database: string; schema: string; name: string; fqn: string; kind: "table" | "view";
  columns: { name: string; type: string }[];
  source_table: { id: string; fqn: string; layer: Layer; table_version: number | null; published_at: string | null } | null;
}
export interface WarehouseHistoryEntry {
  id: string; sql: string; status: "succeeded" | "failed"; row_count: number; truncated: boolean; duration_ms: number;
  error: string | null; created_at: string | null;
}
export const fetchWarehouseCatalog = () => dataBeltApi<{ relations: WarehouseRelation[]; error?: string }>("/api/v1/warehouse/catalog");
export const fetchWarehouseHistory = (limit = 30) => dataBeltApi<WarehouseHistoryEntry[]>(`/api/v1/warehouse/history?limit=${limit}`);

/* ── Storage & Optimize ──────────────────────────────────────────────── */
export interface StorageFootprint {
  exists: boolean; version: number | null; files: number; bytes: number; small_files: number; rows: number;
  needs_compaction: boolean; error?: string;
}
export interface StorageTable extends StorageFootprint {
  id: string; fqn: string; namespace: string; name: string; layer: Layer; format: string; owner: string | null;
  warehouse_relation: string | null; last_commit_at: string | null;
}
export interface StorageJob {
  id: string; type: string; state: string; target_id: string | null; output: Record<string, unknown> | null; error: string | null;
  created_at: string | null; started_at: string | null; finished_at: string | null; table?: string | null;
}
export interface StorageOverview {
  measured_at: string;
  lakehouse: { tables: number; bytes: number; files: number; rows: number; small_files: number; needs_compaction: number; errors: number };
  warehouse: { bytes: number | null; measurable: boolean };
  layers: Record<string, { tables: number; bytes: number; files: number; rows: number; small_files: number }>;
  growth: { day: string; rows_written: number; commits: number }[];
  quota: { bytes: number; used_bytes: number } | null;
  small_file_bytes: number;
}
export const fetchStorageOverview = () => dataBeltApi<StorageOverview>("/api/v1/storage/overview");
export const fetchStorageTables = (params: { layer?: string; q?: string; sort?: string; limit?: number; offset?: number } = {}) => {
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => [k, String(v)]));
  return dataBeltApi<{ total: number; items: StorageTable[]; measured_at: string }>(`/api/v1/storage/tables?${qs}`);
};
export const fetchStorageTable = (id: string) =>
  dataBeltApi<StorageTable & { columns: { name: string; data_type: string }[]; history: DeltaHistoryEntry[]; jobs: StorageJob[]; lineage: LineageGraph; measured_at: string }>(
    `/api/v1/storage/tables/${id}`);
export const compactTable = (id: string) =>
  dataBeltApi<{ run_id: string; files_before: number; files_after: number; rows: number }>(`/api/v1/storage/tables/${id}/compact`, { method: "POST" });
export const vacuumTable = (id: string, body: { dry_run: boolean; retention_hours: number; confirm?: string }) =>
  dataBeltApi<{ dry_run: boolean; files: number; bytes: number; run_id?: string }>(`/api/v1/storage/tables/${id}/vacuum`, { method: "POST", body });
export const retentionTable = (id: string, body: { dry_run: boolean; column: string; cutoff: string; confirm?: string }) =>
  dataBeltApi<{ dry_run: boolean; rows_matching?: number; rows_total?: number; rows_deleted?: number; rows_remaining?: number; run_id?: string }>(
    `/api/v1/storage/tables/${id}/retention`, { method: "POST", body });
export const fetchStorageJobs = (limit = 50, offset = 0) =>
  dataBeltApi<{ total: number; items: StorageJob[] }>(`/api/v1/storage/jobs?limit=${limit}&offset=${offset}`);

/* ── Semantic Layer ──────────────────────────────────────────────────── */
export type FilterOp = "=" | "!=" | "<" | "<=" | ">" | ">=" | "in" | "not in" | "is null" | "is not null";
export interface MetricFilterIn { column: string; op: FilterOp; value?: string | number | boolean | null | (string | number)[] }
export interface SemanticMetric {
  name: string; description: string; aggregation: string; dimensions: string[]; relation: string; measure_column: string;
  filters: string[]; owner: string | null; status: string; version: number; updated_at: string | null;
}
export interface SemanticMetricDetail extends SemanticMetric {
  served_by: string[];
  versions: { version: number; definition: Record<string, unknown>; change_note: string | null; created_by: string | null; created_at: string | null }[];
}
export interface MetricInput {
  name: string; description: string; owner?: string | null; database: string; schema: string; table: string;
  measure_column: string; aggregation: "SUM" | "COUNT" | "AVG" | "COUNT_DISTINCT"; dimensions: string[]; filters: MetricFilterIn[]; change_note?: string;
}
export interface MetricValidation {
  valid: boolean; errors: string[]; warnings: string[]; sql: string | null; preview: { columns: string[]; rows: unknown[][] } | null;
}
export const fetchSemanticMetrics = () => dataBeltApi<SemanticMetric[]>("/api/v1/semantic/metrics");
export const fetchSemanticMetric = (name: string) => dataBeltApi<SemanticMetricDetail>(`/api/v1/semantic/metrics/${encodeURIComponent(name)}`);
export const validateMetric = (body: MetricInput) => dataBeltApi<MetricValidation>("/api/v1/semantic/validate", { method: "POST", body });
export const createMetric = (body: MetricInput) =>
  dataBeltApi<{ result: string; metric: SemanticMetric; validation: MetricValidation }>("/api/v1/semantic/metrics", { method: "POST", body });
export const publishMetric = (name: string, body: MetricInput) =>
  dataBeltApi<{ result: string; metric: SemanticMetric; validation: MetricValidation }>(`/api/v1/semantic/metrics/${encodeURIComponent(name)}`, { method: "PUT", body });
export const restoreMetric = (name: string, version: number) =>
  dataBeltApi<{ result: string; metric: SemanticMetric }>(`/api/v1/semantic/metrics/${encodeURIComponent(name)}/versions/${version}/restore`, { method: "POST" });
export const deleteMetric = (name: string) =>
  dataBeltApi<{ result: string }>(`/api/v1/semantic/metrics/${encodeURIComponent(name)}?confirm=${encodeURIComponent(name)}`, { method: "DELETE" });
export const queryMetric = (name: string, body: { dimensions?: string[]; filters?: MetricFilterIn[] }) =>
  dataBeltApi<{ columns: string[]; rows: unknown[][]; row_count: number }>(`/api/v1/semantic/metrics/${encodeURIComponent(name)}/query`, { method: "POST", body });

/* ── APIs & Integrations ─────────────────────────────────────────────── */
export interface IntegrationConnectionInfo {
  id: string; provider: string; status: string; external_account: string | null; scopes: string[];
  connected_at: string | null; last_check_at: string | null; last_check_ok: boolean | null; last_error: string | null;
}
export interface IntegrationCatalogue {
  checked_at: string;
  providers: { id: string; name: string; kind: string; configured: boolean; scopes: string[]; connection: IntegrationConnectionInfo | null; docs: string }[];
  connectors: { type: string; sources: number; last_test_at: string | null; failing: number }[];
  webhooks: { subscriptions: number; active: number; failing_tests: number };
  api_keys: { active: number };
}
export type ApiKeyScope = "READ" | "WRITE" | "DELETE" | "ADMIN";
export interface ApiKeyInfo { id: string; name: string; key_prefix: string; scope: ApiKeyScope; is_active: boolean; rate_limit_per_minute: number; last_used_at: string | null }
export interface WebhookInfo {
  id: string; url: string; event_types: string[]; is_active: boolean;
  last_test: { ok: boolean; at: string; ms: number; error: string | null } | null;
}
export const fetchIntegrations = () => dataBeltApi<IntegrationCatalogue>("/api/v1/integrations");
export const startHubspot = (redirectUri: string) =>
  dataBeltApi<{ authorization_url: string }>(`/api/v1/integrations/hubspot/authorize?redirect_uri=${encodeURIComponent(redirectUri)}`);
export const finishHubspot = (body: { code: string; state: string; redirect_uri: string }) =>
  dataBeltApi<{ connection: IntegrationConnectionInfo }>("/api/v1/integrations/hubspot/callback", { method: "POST", body });
export const checkHubspot = () => dataBeltApi<{ connection: IntegrationConnectionInfo }>("/api/v1/integrations/hubspot/check", { method: "POST" });
export const disconnectHubspot = () => dataBeltApi<{ result: string }>("/api/v1/integrations/hubspot", { method: "DELETE" });
export const fetchApiKeys = () => dataBeltApi<ApiKeyInfo[]>("/api/v1/api-keys");
export const createApiKey = (body: { name: string; scope: ApiKeyScope; rate_limit_per_minute: number }) =>
  dataBeltApi<{ key: ApiKeyInfo; plaintext_key: string }>("/api/v1/api-keys", { method: "POST", body });
export const revokeApiKey = (id: string) => dataBeltApi<void>(`/api/v1/api-keys/${id}`, { method: "DELETE" });
export const fetchWebhooks = () => dataBeltApi<WebhookInfo[]>("/api/v1/webhooks");
export const createWebhook = (body: { url: string; event_types: string[] }) =>
  dataBeltApi<WebhookInfo & { secret: string }>("/api/v1/webhooks", { method: "POST", body });
export const testWebhook = (id: string) =>
  dataBeltApi<{ ok: boolean; at: string; ms: number; error: string | null }>(`/api/v1/webhooks/${id}/test`, { method: "POST" });
export const setWebhookActive = (id: string, is_active: boolean) =>
  dataBeltApi<WebhookInfo>(`/api/v1/webhooks/${id}`, { method: "PATCH", body: { is_active } });
export const deleteWebhook = (id: string) => dataBeltApi<void>(`/api/v1/webhooks/${id}`, { method: "DELETE" });

/* ── Monitoring ──────────────────────────────────────────────────────── */
export type CheckStatus = "ok" | "degraded" | "down" | "unconfigured" | "unknown";
export interface HealthCheck { name: string; kind: string; status: CheckStatus; latency_ms: number; detail: string; checked_at: string; version?: string }
export interface MonitoringMetrics {
  range_hours: number; since: string; measured_at: string; bucket: "hour" | "day";
  runs: {
    total: number;
    by_type: { type: string; total: number; success: number; failed: number; running: number; p50_ms: number | null; p95_ms: number | null; failure_rate: number }[];
    series: { at: string; success: number; failed: number; other: number }[];
  };
  warehouse_queries: { total: number; failed: number; p50_ms: number | null; p95_ms: number | null; mean_ms: number | null };
  lakehouse: { commits: number; rows_written: number; rows_rejected: number };
  api_requests: { scope: string; since: string; routes: { method: string; path: string; requests: number; errors_5xx: number; mean_ms: number | null }[] };
}
export interface MonitoringIssue {
  severity: "error" | "warning" | "info"; source: string; title: string; detail: string | null; target_id: string | null; last_seen: string | null; run_id?: string;
}
export interface LogEntry { id: string; level: string; message: string; source: string; run_id: string | null; context: Record<string, unknown>; created_at: string }
export const fetchHealth = () => dataBeltApi<{ overall: CheckStatus; checked_at: string; checks: HealthCheck[] }>("/api/v1/monitoring/health");
export const fetchMonitoringMetrics = (hours: number) => dataBeltApi<MonitoringMetrics>(`/api/v1/monitoring/metrics?hours=${hours}`);
export const fetchIssues = (hours: number) =>
  dataBeltApi<{ derived: boolean; note: string; checked_at: string; last_activity_at: string | null; issues: MonitoringIssue[] }>(`/api/v1/monitoring/issues?hours=${hours}`);
export const fetchLogs = (params: { level?: string; since?: string; limit?: number }) => {
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => [k, String(v)]));
  return dataBeltApi<LogEntry[]>(`/api/v1/logs?${qs}`);
};

/* ── Settings ────────────────────────────────────────────────────────── */
export interface WorkspaceInfo {
  id: string; name: string; slug: string; plan: string | null; plan_expires_at: string | null; entitlements: Record<string, unknown>;
  linked_to_aakaario: boolean; members: number; created_at: string | null;
  /** Whether this workspace may run automations, and its monthly run limit (null: none). */
  automation_included?: boolean; automation_runs?: number | null;
}
export interface RoleInfo { id: string; name: string; description: string | null; permissions: string[]; is_admin: boolean }
export interface MemberInfo {
  id: string; email: string; full_name: string; is_active: boolean; sso: boolean; is_you: boolean; roles: { id: string; name: string }[]; created_at: string | null;
}
export interface AuditEntry {
  id: string; action: string; entity_type: string; entity_id: string | null; actor: string | null;
  before: Record<string, unknown> | null; after: Record<string, unknown> | null; at: string | null;
}
export const fetchWorkspace = () => dataBeltApi<WorkspaceInfo>("/api/v1/workspace");
export const renameWorkspace = (name: string) => dataBeltApi<WorkspaceInfo>("/api/v1/workspace", { method: "PATCH", body: { name } });
export const fetchRoles = () => dataBeltApi<RoleInfo[]>("/api/v1/workspace/roles");
export const fetchMembers = () => dataBeltApi<MemberInfo[]>("/api/v1/workspace/members");
export const setMemberRoles = (userId: string, roleIds: string[]) =>
  dataBeltApi<{ id: string; roles: { id: string; name: string }[] }>(`/api/v1/workspace/members/${userId}/roles`, { method: "PUT", body: { role_ids: roleIds } });
export const signOutEverywhere = () => dataBeltApi<{ result: string }>("/api/v1/workspace/me/sign-out-everywhere", { method: "POST" });
export const fetchAudit = (params: { limit?: number; offset?: number; action?: string; entity_type?: string }) => {
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => [k, String(v)]));
  return dataBeltApi<{ total: number; items: AuditEntry[] }>(`/api/v1/workspace/audit?${qs}`);
};
