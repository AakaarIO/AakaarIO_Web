/** Wire types for the Data Belt API (`apps/databelt_api`), in its own
 * snake_case. The mapping to canvas shapes lives in `hooks.ts`. */

export type ConnectorType = "CSV" | "POSTGRES" | "S3" | "KAGGLE" | "HTTP" | "API";

export interface DataSource {
  id: string;
  name: string;
  connector_type: ConnectorType;
  config: Record<string, unknown>;
  has_credential: boolean;
  last_test_at: string | null;
  last_test_ok: boolean | null;
  last_test_message: string | null;
  created_at: string;
  updated_at: string;
}

export interface DataSourceCreate {
  name: string;
  connector_type: ConnectorType;
  config?: Record<string, unknown>;
  credential?: string | null;
}

export interface ConnectionTestResult {
  ok: boolean;
  message: string;
}

export interface SchemaColumn {
  name: string;
  data_type: string;
  nullable: boolean;
}

/** The five node types the DAG executor understands. */
export type NodeType = "SOURCE" | "TRANSFORM" | "QUALITY_CHECK" | "WAREHOUSE_LOAD" | "CUSTOM";

export interface DagNode {
  id: string;
  key: string;
  node_type: NodeType;
  config: Record<string, unknown>;
}

export interface DagEdge {
  from_key: string;
  to_key: string;
}

export interface DagNodeSpec {
  key: string;
  node_type: NodeType;
  config?: Record<string, unknown>;
}

export interface Pipeline {
  id: string;
  name: string;
  description: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface PipelineDetail extends Pipeline {
  nodes: DagNode[];
  edges: DagEdge[];
}

export interface PipelineUpdate {
  name?: string;
  description?: string | null;
  is_active?: boolean;
  nodes?: DagNodeSpec[];
  edges?: DagEdge[];
}

export type RunState = "QUEUED" | "RUNNING" | "SUCCESS" | "FAILED" | "RETRYING";

/** What the pipeline worker writes into `Run.output`. */
/** What one pipeline node reported (the worker keeps it on the run). */
export interface RunNodeOutput {
  type?: string;
  rows_read?: number;
  table?: string;
  table_rows?: number;
  table_version?: number | null;
  write_mode?: string;
  rules_evaluated?: number;
  clean?: number;
  quarantined?: number;
  rows_loaded?: number;
  [key: string]: unknown;
}

export interface RunOutput {
  executed?: string[];
  skipped?: string[];
  failed?: string[];
  nodes?: Record<string, RunNodeOutput>;
  [key: string]: unknown;
}

export interface Run {
  id: string;
  run_type: string;
  target_type: string | null;
  target_id: string | null;
  state: RunState;
  attempt: number;
  progress: string;
  records_processed: number;
  started_at: string | null;
  finished_at: string | null;
  error: string | null;
  output: RunOutput | null;
  created_at: string;
  updated_at: string;
}

/** Derived client-side: the Data Belt API has no single overview endpoint. */
export interface BeltOverview {
  sources: number;
  sourcesHealthy: number;
  pipelines: number;
  pipelinesActive: number;
  runsTotal: number;
  runsLast24h: number;
  failedLast24h: number;
}
