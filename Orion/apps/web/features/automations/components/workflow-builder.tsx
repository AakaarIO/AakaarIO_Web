"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  Circle,
  Clock3,
  FlaskConical,
  Copy,
  GitBranch,
  Grid2X2,
  Hand,
  History,
  Link2,
  Maximize2,
  Minus,
  MoreHorizontal,
  MousePointer2,
  Minimize2,
  Pause,
  Play,
  Plus,
  Redo2,
  Save,
  Scan,
  Search,
  Server,
  Settings2,
  Sparkles,
  Trash2,
  Undo2,
  TrendingUp,
  Unplug,
  X,
  Zap,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  Background,
  BackgroundVariant,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  type Connection,
  type Edge as FlowEdge,
  type Node as FlowNode,
  type NodeProps,
  type ReactFlowInstance,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { toast } from "sonner";
import {
  createAutomation,
  fetchAutomation,
  fetchRuns,
  removeAutomation,
  runAutomation,
  updateAutomation,
} from "../api";
import {
  categoryForNode,
  createSeedAutomation,
  defaultAutomationSettings,
  nodeCatalog,
  nodePresetFor,
} from "../constants";
import type {
  Automation,
  AutomationEdge,
  AutomationNode,
  AutomationRun,
  ValidationIssue,
} from "../types";
import { NodeConfigPanel } from "./node-config-panel";
import { cn } from "@/shared/lib/utils";
import { useDebouncedValue } from "@/shared/hooks/use-debounced-value";
import { Skeleton, SkeletonCard } from "@/shared/components/ui/skeleton";
import { useConfirm } from "@/shared/components/ui/confirm-dialog";

type BuilderTab = "Builder" | "Analytics" | "Versions" | "Settings";
type Snapshot = { nodes: AutomationNode[]; edges: AutomationEdge[] };

function blankAutomation(): Automation {
  const now = new Date().toISOString();
  return {
    id: "",
    workspaceId: "orion-solutions",
    name: "Untitled Automation",
    description: "",
    status: "Draft",
    trigger: "Not configured",
    nodes: [],
    edges: [],
    settings: defaultAutomationSettings,
    createdBy: "Alex Morgan",
    createdAt: now,
    updatedAt: now,
    version: 1,
    lastRun: null,
    successRate: 0,
    totalRuns: 0,
    failedRuns: 0,
    tasksAutomated: 0,
    hoursSaved: 0,
    category: "Custom",
    versions: [],
  };
}

function nodeTone(category: AutomationNode["category"]) {
  return category === "trigger"
    ? {
        border: "border-primary/35",
        icon: "bg-primary/12 text-primary",
        handle: "!bg-primary",
      }
    : category === "logic"
      ? {
          border: "border-[#8773ef]/35",
          icon: "bg-[#806be8]/12 text-[#a28ff7]",
          handle: "!bg-[#8d78f0]",
        }
      : {
          border: "border-warning/30",
          icon: "bg-warning/10 text-warning",
          handle: "!bg-warning",
        };
}

function localValidation(automation: Automation): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const triggers = automation.nodes.filter(
    (node) => node.category === "trigger",
  );
  issues.push(
    triggers.length === 1
      ? { id: "trigger", level: "success", message: "Trigger configured" }
      : {
          id: "trigger",
          level: "error",
          message: triggers.length
            ? "Use exactly one trigger"
            : "Add a workflow trigger",
        },
  );
  const incomplete = automation.nodes.filter((node) => !node.configured);
  issues.push(
    incomplete.length
      ? {
          id: "config",
          level: "error",
          message: `${incomplete.length} node${incomplete.length === 1 ? "" : "s"} need configuration`,
          nodeId: incomplete[0].id,
        }
      : { id: "config", level: "success", message: "All nodes configured" },
  );
  const connected = new Set(
    automation.edges.flatMap((edge) => [edge.source, edge.target]),
  );
  const orphans = automation.nodes.filter(
    (node) => automation.nodes.length > 1 && !connected.has(node.id),
  );
  issues.push(
    orphans.length
      ? {
          id: "orphan",
          level: "error",
          message: `${orphans.length} orphan node${orphans.length === 1 ? "" : "s"}`,
          nodeId: orphans[0].id,
        }
      : { id: "connections", level: "success", message: "Connections valid" },
  );
  automation.nodes
    .filter((node) => node.type === "Condition")
    .forEach((node) => {
      if (automation.edges.filter((edge) => edge.source === node.id).length < 2)
        issues.push({
          id: `branch-${node.id}`,
          level: "error",
          message: `${node.title} needs TRUE and FALSE paths`,
          nodeId: node.id,
        });
    });
  return issues;
}

type WorkflowFlowData = Record<string, unknown> & {
  node: AutomationNode;
  onDelete: (id: string) => void;
  onDuplicate: (id: string) => void;
  onAddAfter: (id: string) => void;
};
type WorkflowFlowNode = FlowNode<WorkflowFlowData, "workflow">;

function WorkflowNodeCard({ data, selected }: NodeProps<WorkflowFlowNode>) {
  const { node, onDelete, onDuplicate, onAddAfter } = data;
  const tone = nodeTone(node.category);
  return (
    <article
      data-workflow-node
      className={cn(
        "group w-[240px] cursor-grab select-none rounded-xl border bg-[#0f1112]/95 shadow-[0_14px_34px_rgba(0,0,0,.34)] backdrop-blur-xl transition-[box-shadow,border-color] active:cursor-grabbing",
        tone.border,
        selected &&
          "ring-2 ring-primary/45 shadow-[0_18px_45px_rgba(0,0,0,.45)]",
        node.state === "running" && "animate-pulse ring-2 ring-primary/60",
      )}
    >
      <Handle
        type="target"
        position={Position.Left}
        className={cn(
          "!h-4 !w-4 !border-2 !border-[#0c0d0d] transition-transform hover:!scale-125",
          tone.handle,
        )}
        aria-label={`Connect into ${node.title}`}
      />
      <header className="flex items-center gap-2 border-b border-border/60 p-3">
        <span
          className={cn(
            "grid h-8 w-8 shrink-0 place-items-center rounded-lg",
            tone.icon,
          )}
        >
          {node.type.includes("MCP") ? (
            <Server className="h-4 w-4" />
          ) : node.category === "trigger" ? (
            <Zap className="h-4 w-4" />
          ) : node.category === "logic" ? (
            <GitBranch className="h-4 w-4" />
          ) : (
            <Play className="h-4 w-4" />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <b className="block truncate text-xs">{node.title}</b>
          <span className="text-xs uppercase tracking-[.12em] text-muted-foreground">
            {node.category}
          </span>
        </span>
        <button
          onClick={(event) => {
            event.stopPropagation();
            onDuplicate(node.id);
          }}
          className="nodrag grid h-7 w-7 place-items-center rounded-md text-muted-foreground hover:bg-foreground/5 hover:text-foreground"
          title="Duplicate node"
        >
          <Copy className="h-3.5 w-3.5" />
        </button>
        <button
          onClick={(event) => {
            event.stopPropagation();
            onDelete(node.id);
          }}
          className="nodrag grid h-7 w-7 place-items-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
          title="Delete node"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </header>
      <div className="p-3">
        <p className="line-clamp-2 min-h-8 text-xs leading-relaxed text-muted-foreground">
          {node.config.description ||
            (node.configured
              ? "Configured and ready"
              : "Select this node to configure its settings")}
        </p>
        <div className="mt-2 flex items-center gap-1.5 text-xs">
          <span
            className={cn(
              "h-1.5 w-1.5 rounded-full",
              node.configured ? "bg-success" : "bg-warning",
            )}
          />
          <span className={node.configured ? "text-success" : "text-warning"}>
            {node.configured ? "Configured" : "Needs configuration"}
          </span>
        </div>
      </div>
      <Handle
        type="source"
        position={Position.Right}
        className={cn(
          "!h-4 !w-4 !border-2 !border-[#0c0d0d] transition-transform hover:!scale-125",
          tone.handle,
        )}
        aria-label={`Connect from ${node.title}`}
      />
      <button
        onClick={(event) => {
          event.stopPropagation();
          onAddAfter(node.id);
        }}
        className="nodrag absolute -right-12 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-full border border-primary/30 bg-[#0d0f0f] text-primary opacity-0 shadow-lg transition-all hover:scale-110 group-hover:opacity-100 [.selected_&]:opacity-100"
        title="Add next node"
      >
        <Plus className="h-3.5 w-3.5" />
      </button>
    </article>
  );
}

const workflowNodeTypes = { workflow: WorkflowNodeCard };

function WorkflowAnalytics({
  automation,
  runs,
}: {
  automation: Automation;
  runs: AutomationRun[];
}) {
  const metrics = useMemo(() => {
    const chronologicalRuns = [...runs].sort(
      (left, right) =>
        new Date(left.startedAt).getTime() -
        new Date(right.startedAt).getTime(),
    );
    const total = Math.max(automation.totalRuns, runs.length);
    const failed = Math.max(
      automation.failedRuns,
      runs.filter((run) => run.status === "Failed").length,
    );
    const successful = Math.max(0, total - failed);
    const completed = runs.filter(
      (run) => run.status === "Success" || run.status === "Failed",
    );
    const averageDuration = completed.length
      ? Math.round(
          completed.reduce((sum, run) => sum + run.durationMs, 0) /
            completed.length,
        )
      : 0;
    const durations = chronologicalRuns.slice(-10);
    const peakDuration = Math.max(...durations.map((run) => run.durationMs), 1);
    const lastSevenDays = Array.from({ length: 7 }, (_, index) => {
      const date = new Date();
      date.setHours(0, 0, 0, 0);
      date.setDate(date.getDate() - (6 - index));
      const end = new Date(date);
      end.setDate(end.getDate() + 1);
      return {
        label: date.toLocaleDateString(undefined, { weekday: "short" }),
        count: runs.filter((run) => {
          const started = new Date(run.startedAt);
          return started >= date && started < end;
        }).length,
      };
    });
    return {
      total,
      failed,
      successful,
      averageDuration,
      durations,
      peakDuration,
      lastSevenDays,
      recent: [...runs]
        .sort(
          (left, right) =>
            new Date(right.startedAt).getTime() -
            new Date(left.startedAt).getTime(),
        )
        .slice(0, 6),
    };
  }, [automation.failedRuns, automation.totalRuns, runs]);
  const successRate = metrics.total
    ? Math.round((metrics.successful / metrics.total) * 100)
    : 0;
  const maxDailyRuns = Math.max(
    ...metrics.lastSevenDays.map((day) => day.count),
    1,
  );
  const statCards = [
    [
      "Total runs",
      metrics.total.toLocaleString(),
      "All workflow executions",
      Activity,
      "text-primary bg-primary/10",
    ],
    [
      "Successful",
      metrics.successful.toLocaleString(),
      `${successRate}% completion rate`,
      CheckCircle2,
      "text-success bg-success/10",
    ],
    [
      "Failed",
      metrics.failed.toLocaleString(),
      metrics.failed ? "Needs attention" : "No failures recorded",
      AlertTriangle,
      metrics.failed
        ? "text-destructive bg-destructive/10"
        : "text-muted-foreground bg-foreground/5",
    ],
    [
      "Average execution",
      metrics.averageDuration ? `${metrics.averageDuration} ms` : "—",
      metrics.averageDuration
        ? "Completed run average"
        : "Awaiting first execution",
      Clock3,
      "text-[#a28ff7] bg-[#806be8]/10",
    ],
  ] as const;
  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-[#070809] p-4 sm:p-5">
      <div className="mx-auto max-w-[1540px] space-y-4">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <span className="text-xs font-semibold uppercase tracking-[.16em] text-primary">
              Workflow intelligence
            </span>
            <h2 className="mt-1 text-lg font-semibold">Execution analytics</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Monitor reliability, throughput, and the performance of every
              automated run.
            </p>
          </div>
          <Link
            href={`/automations/${automation.id}/runs`}
            className="orion-glass-control flex h-9 items-center gap-2 rounded-lg px-3 text-xs text-primary"
          >
            <Activity className="h-3.5 w-3.5" />
            Open run history
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </header>
        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {statCards.map(([label, value, note, Icon, tone]) => (
            <article
              key={label}
              className="orion-panel relative overflow-hidden p-4"
            >
              <span
                className={`grid h-8 w-8 place-items-center rounded-lg ${tone}`}
              >
                <Icon className="h-4 w-4" />
              </span>
              <span className="absolute right-4 top-4 text-xs text-muted-foreground">
                {label}
              </span>
              <b className="mt-4 block text-2xl tracking-tight">{value}</b>
              <span className="mt-1 block text-xs text-muted-foreground">
                {note}
              </span>
            </article>
          ))}
        </section>
        <section className="grid gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(320px,.9fr)]">
          <article className="orion-panel overflow-hidden p-4">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-sm font-semibold">Execution duration</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Last {metrics.durations.length || 0} recorded executions
                </p>
              </div>
              <span className="flex items-center gap-1 text-xs text-primary">
                <TrendingUp className="h-3.5 w-3.5" />
                Milliseconds
              </span>
            </div>
            {metrics.durations.length ? (
              <div className="mt-6 flex h-52 items-end gap-2 border-b border-border/70 px-1">
                {metrics.durations.map((run) => (
                  <div
                    key={run.id}
                    className="group flex min-w-0 flex-1 flex-col items-center justify-end gap-2"
                  >
                    <span className="opacity-0 transition-opacity group-hover:opacity-100 text-xs text-foreground">
                      {run.durationMs}ms
                    </span>
                    <div
                      className="relative w-full max-w-12 overflow-hidden rounded-t-md bg-primary/10"
                      style={{
                        height: `${Math.max(18, Math.round((run.durationMs / metrics.peakDuration) * 164))}px`,
                      }}
                    >
                      <span
                        className={`absolute inset-x-0 bottom-0 rounded-t-md ${run.status === "Failed" ? "bg-destructive/80" : "bg-primary/75"}`}
                        style={{ height: "100%" }}
                      />
                    </div>
                    <span className="w-full truncate text-center text-xs text-muted-foreground">
                      {new Date(run.startedAt).toLocaleDateString(undefined, {
                        month: "short",
                        day: "numeric",
                      })}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="mt-5 grid h-52 place-items-center rounded-xl border border-dashed border-border bg-foreground/[.012] text-center">
                <div>
                  <Clock3 className="mx-auto h-6 w-6 text-muted-foreground" />
                  <b className="mt-2 block text-xs">
                    No execution data yet
                  </b>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Run a test to begin tracking duration and reliability.
                  </p>
                </div>
              </div>
            )}
          </article>
          <article className="orion-panel p-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold">Workflow health</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Live performance indicators
                </p>
              </div>
              <span
                className={`grid h-8 w-8 place-items-center rounded-full ${metrics.failed ? "bg-warning/10 text-warning" : "bg-success/10 text-success"}`}
              >
                <Activity className="h-4 w-4" />
              </span>
            </div>
            <div className="mt-5 space-y-4">
              <div>
                <div className="flex justify-between text-xs">
                  <span className="text-muted-foreground">Success rate</span>
                  <b>{successRate}%</b>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-foreground/5">
                  <span
                    className="block h-full rounded-full bg-success"
                    style={{ width: `${successRate}%` }}
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3 border-y border-border/70 py-3">
                <div>
                  <span className="text-xs text-muted-foreground">
                    Tasks automated
                  </span>
                  <b className="mt-1 block text-lg">
                    {automation.tasksAutomated.toLocaleString()}
                  </b>
                </div>
                <div>
                  <span className="text-xs text-muted-foreground">
                    Hours saved
                  </span>
                  <b className="mt-1 block text-lg">
                    {automation.hoursSaved.toLocaleString()}h
                  </b>
                </div>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted-foreground">Current version</span>
                <b>v{automation.version}</b>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted-foreground">Execution policy</span>
                <b className="capitalize">
                  {automation.settings.executionPolicy.replace("-", " ")}
                </b>
              </div>
            </div>
          </article>
        </section>
        <section className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <article className="orion-panel p-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold">Weekly throughput</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Runs received during the last seven days
                </p>
              </div>
              <span className="text-xs text-primary">
                {runs.length} observed
              </span>
            </div>
            <div className="mt-6 flex h-32 items-end gap-3">
              {metrics.lastSevenDays.map((day) => (
                <div
                  key={day.label}
                  className="flex flex-1 flex-col items-center gap-2"
                >
                  <span className="text-xs font-semibold">
                    {day.count || "—"}
                  </span>
                  <span
                    className="w-full max-w-10 rounded-t-md bg-primary/70 transition-all"
                    style={{
                      height: `${day.count ? Math.max(12, Math.round((day.count / maxDailyRuns) * 84)) : 4}px`,
                    }}
                  />
                  <span className="text-xs text-muted-foreground">
                    {day.label}
                  </span>
                </div>
              ))}
            </div>
          </article>
          <article className="orion-panel overflow-hidden">
            <div className="flex items-center justify-between border-b border-border p-4">
              <div>
                <h3 className="text-sm font-semibold">Recent executions</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Latest workflow activity
                </p>
              </div>
              <Link
                href={`/automations/${automation.id}/runs`}
                className="text-xs text-primary hover:underline"
              >
                View all
              </Link>
            </div>
            {metrics.recent.length ? (
              <div>
                {metrics.recent.map((run) => (
                  <Link
                    href={`/automations/${automation.id}/runs`}
                    key={run.id}
                    className="grid grid-cols-[minmax(0,1fr)_70px_80px] items-center gap-3 border-b border-border/60 px-4 py-3 text-xs last:border-0 hover:bg-foreground/[.025]"
                  >
                    <span className="min-w-0">
                      <b className="block truncate">{run.triggerRecord}</b>
                      <span className="mt-1 block truncate text-muted-foreground">
                        {new Date(run.startedAt).toLocaleString()}
                      </span>
                    </span>
                    <span className="text-muted-foreground">
                      {run.durationMs} ms
                    </span>
                    <span
                      className={`w-fit rounded-full px-2 py-1 text-xs ${run.status === "Success" ? "bg-success/10 text-success" : run.status === "Failed" ? "bg-destructive/10 text-destructive" : "bg-warning/10 text-warning"}`}
                    >
                      {run.status}
                    </span>
                  </Link>
                ))}
              </div>
            ) : (
              <div className="grid h-40 place-items-center text-center">
                <div>
                  <Activity className="mx-auto h-5 w-5 text-muted-foreground" />
                  <p className="mt-2 text-xs text-muted-foreground">
                    Execution activity will appear here after the first run.
                  </p>
                </div>
              </div>
            )}
          </article>
        </section>
      </div>
    </div>
  );
}

function ValidationPanel({
  issues,
  onSelect,
}: {
  issues: ValidationIssue[];
  onSelect: (id: string) => void;
}) {
  return (
    <div className="absolute bottom-4 right-4 z-30 w-72 rounded-xl border border-border bg-[#0d0f0f]/98 p-3 shadow-2xl">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-semibold">Workflow validation</h3>
        <span
          className={cn(
            "rounded-full px-2 py-1 text-xs",
            issues.some((issue) => issue.level === "error")
              ? "bg-destructive/10 text-destructive"
              : "bg-success/10 text-success",
          )}
        >
          {issues.filter((issue) => issue.level === "error").length} errors
        </span>
      </div>
      <div className="mt-3 space-y-2">
        {issues.map((issue) => (
          <button
            key={issue.id}
            onClick={() => issue.nodeId && onSelect(issue.nodeId)}
            className="flex w-full items-center gap-2 text-left text-xs"
          >
            <span
              className={cn(
                "grid h-5 w-5 shrink-0 place-items-center rounded-full",
                issue.level === "success"
                  ? "bg-success/10 text-success"
                  : issue.level === "warning"
                    ? "bg-warning/10 text-warning"
                    : "bg-destructive/10 text-destructive",
              )}
            >
              {issue.level === "success" ? (
                <Check className="h-3 w-3" />
              ) : (
                <span>!</span>
              )}
            </span>
            <span className="text-muted-foreground">{issue.message}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function WorkflowBuilder({ automationId }: { automationId?: string }) {
  const confirm = useConfirm();
  const router = useRouter();
  const [automation, setAutomation] = useState<Automation>(blankAutomation);
  const [loading, setLoading] = useState(Boolean(automationId));
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search);
  const [zoom, setZoom] = useState(0.8);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [canvasTool, setCanvasTool] = useState<"select" | "pan">("select");
  const [flowInstance, setFlowInstance] = useState<ReactFlowInstance<
    WorkflowFlowNode,
    FlowEdge
  > | null>(null);
  const [nodePicker, setNodePicker] = useState<{
    sourceId?: string;
    position?: { x: number; y: number };
  } | null>(null);
  const [draggedNodeType, setDraggedNodeType] = useState<string | null>(null);
  const [isDragOverCanvas, setIsDragOverCanvas] = useState(false);
  const [tab, setTab] = useState<BuilderTab>("Builder");
  const [compareVersionId, setCompareVersionId] = useState<string | null>(null);
  const [validationOpen, setValidationOpen] = useState(false);
  const [testOpen, setTestOpen] = useState(false);
  const [activationOpen, setActivationOpen] = useState(false);
  const [novaOpen, setNovaOpen] = useState(false);
  const [novaPrompt, setNovaPrompt] = useState("");
  const [lastRun, setLastRun] = useState<AutomationRun | null>(null);
  const [runs, setRuns] = useState<AutomationRun[]>([]);
  const [history, setHistory] = useState<Snapshot[]>([]);
  const [future, setFuture] = useState<Snapshot[]>([]);
  const hydratedRef = useRef(false);
  const savedSignatureRef = useRef("");
  const canvasRef = useRef<HTMLDivElement>(null);

  const signature = useCallback(
    (item: Automation) =>
      JSON.stringify({
        name: item.name,
        description: item.description,
        nodes: item.nodes,
        edges: item.edges,
        settings: item.settings,
      }),
    [],
  );

  useEffect(() => {
    if (!automationId) {
      hydratedRef.current = true;
      return;
    }
    void fetchAutomation(automationId)
      .then(({ automation: item }) => {
        savedSignatureRef.current = signature(item);
        setAutomation(item);
        setSavedAt(item.updatedAt);
        setLoading(false);
        hydratedRef.current = true;
      })
      .catch((error) => {
        toast.error(error.message);
        router.push("/automations");
      });
  }, [automationId, router, signature]);

  const issues = useMemo(() => localValidation(automation), [automation]);
  const selected =
    automation.nodes.find((node) => node.id === selectedId) ?? null;

  const recordHistory = useCallback(() => {
    setHistory((items) => [
      ...items.slice(-29),
      {
        nodes: structuredClone(automation.nodes),
        edges: structuredClone(automation.edges),
      },
    ]);
    setFuture([]);
  }, [automation.nodes, automation.edges]);

  const changeGraph = (
    nodes: AutomationNode[],
    edges = automation.edges,
    withHistory = true,
  ) => {
    if (withHistory) recordHistory();
    setAutomation((current) => ({
      ...current,
      nodes,
      edges,
      status: current.status === "Active" ? "Draft" : current.status,
    }));
  };

  const save = useCallback(
    async (silent = false) => {
      if (!hydratedRef.current) return automation;
      setSaving(true);
      try {
        const payload = {
          ...automation,
          status:
            automation.status === "Active"
              ? ("Draft" as const)
              : automation.status,
        };
        const result = automation.id
          ? await updateAutomation(automation.id, payload)
          : await createAutomation(payload);
        savedSignatureRef.current = signature(result.automation);
        setAutomation(result.automation);
        setSavedAt(new Date().toISOString());
        if (!automation.id)
          router.replace(`/automations/${result.automation.id}`);
        if (!silent) toast.success("Draft saved");
        return result.automation;
      } catch (error) {
        if (!silent)
          toast.error(error instanceof Error ? error.message : "Save failed");
        throw error;
      } finally {
        setSaving(false);
      }
    },
    [automation, router, signature],
  );

  useEffect(() => {
    if (
      !automation.id ||
      !hydratedRef.current ||
      loading ||
      savedSignatureRef.current === signature(automation)
    )
      return;
    const timer = window.setTimeout(() => {
      void save(true);
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [automation, loading, save, signature]);

  const addNode = (
    title: string,
    position?: { x: number; y: number },
    sourceId?: string,
  ) => {
    const category = categoryForNode(title);
    if (
      category === "trigger" &&
      automation.nodes.some((node) => node.category === "trigger")
    )
      return toast.error("A workflow can have only one trigger");
    recordHistory();
    const index = automation.nodes.length;
    const source = automation.nodes.find((node) => node.id === sourceId);
    const preset = nodePresetFor(title);
    const node: AutomationNode = {
      id: crypto.randomUUID(),
      type: preset.type,
      category,
      title,
      x: position?.x ?? (source ? source.x + 340 : 100 + (index % 5) * 300),
      y: position?.y ?? (source ? source.y : 120 + Math.floor(index / 5) * 190),
      configured: ![
        "Condition",
        "Branch",
        "Switch",
        "Filter",
        "Send Email",
        "Create Task",
        "Assign Lead",
        "Assign Deal",
        "Wait / Delay",
        "HTTP Request",
        "Webhook",
        "MCP Client",
        "MCP Server Trigger",
      ].includes(preset.type),
      config: preset.config,
    };
    const nextEdge = sourceId
      ? { id: crypto.randomUUID(), source: sourceId, target: node.id }
      : null;
    setAutomation((current) => ({
      ...current,
      status: current.status === "Active" ? "Draft" : current.status,
      nodes: [...current.nodes, node],
      edges: nextEdge ? [...current.edges, nextEdge] : current.edges,
    }));
    setSelectedId(node.id);
    setSelectedEdgeId(null);
    setNodePicker(null);
  };

  const startLibraryDrag = (
    event: ReactDragEvent<HTMLButtonElement>,
    title: string,
  ) => {
    setDraggedNodeType(title);
    event.dataTransfer.setData("application/orion-node", title);
    event.dataTransfer.setData("text/plain", title);
    event.dataTransfer.effectAllowed = "copy";
  };

  const dropLibraryNode = (event: ReactDragEvent<HTMLDivElement>) => {
    event.preventDefault();
    const title =
      event.dataTransfer.getData("application/orion-node") ||
      event.dataTransfer.getData("text/plain") ||
      draggedNodeType;
    setIsDragOverCanvas(false);
    setDraggedNodeType(null);
    if (!title || !flowInstance) return;
    const position = flowInstance.screenToFlowPosition(
      { x: event.clientX, y: event.clientY },
      { snapToGrid: true },
    );
    const category = categoryForNode(title);
    const candidates =
      category === "trigger"
        ? []
        : automation.nodes
            .filter(
              (node) =>
                node.type !== "Stop Workflow" && node.x <= position.x + 100,
            )
            .map((node) => ({
              node,
              outgoing: automation.edges.filter(
                (edge) => edge.source === node.id,
              ).length,
              distance: Math.hypot(position.x - node.x, position.y - node.y),
            }))
            .sort(
              (left, right) =>
                (left.outgoing === 0 ? -1 : 1) -
                  (right.outgoing === 0 ? -1 : 1) ||
                left.distance - right.distance,
            );
    const source = candidates[0]?.node;
    addNode(title, position, source?.id);
    if (source)
      toast.success(`${title} added and connected to ${source.title}`);
  };

  const deleteNode = (id: string) => {
    recordHistory();
    setAutomation((current) => ({
      ...current,
      nodes: current.nodes.filter((node) => node.id !== id),
      edges: current.edges.filter(
        (edge) => edge.source !== id && edge.target !== id,
      ),
    }));
    if (selectedId === id) setSelectedId(null);
    toast.success("Node removed", {
      action: { label: "Undo", onClick: () => undo() },
    });
  };
  const duplicateNode = (id: string) => {
    const source = automation.nodes.find((node) => node.id === id);
    if (!source) return;
    if (source.category === "trigger")
      return toast.error("A workflow can have only one trigger");
    recordHistory();
    const copy: AutomationNode = {
      ...structuredClone(source),
      id: crypto.randomUUID(),
      title: `${source.title} copy`,
      x: source.x + 36,
      y: source.y + 156,
      state: "idle",
    };
    setAutomation((current) => ({
      ...current,
      status: current.status === "Active" ? "Draft" : current.status,
      nodes: [...current.nodes, copy],
    }));
    setSelectedId(copy.id);
    setSelectedEdgeId(null);
    toast.success("Node duplicated");
  };
  const deleteEdge = (id: string) => {
    recordHistory();
    setAutomation((current) => ({
      ...current,
      status: current.status === "Active" ? "Draft" : current.status,
      edges: current.edges.filter((edge) => edge.id !== id),
    }));
    setSelectedEdgeId(null);
    toast.success("Connection removed", {
      action: { label: "Undo", onClick: () => undo() },
    });
  };
  const connect = ({ source: sourceId, target }: Connection) => {
    if (
      !sourceId ||
      !target ||
      sourceId === target ||
      automation.edges.some(
        (edge) => edge.source === sourceId && edge.target === target,
      )
    )
      return;
    const source = automation.nodes.find((node) => node.id === sourceId);
    const sourceEdges = automation.edges.filter(
      (edge) => edge.source === sourceId,
    );
    const label =
      source?.type === "Condition"
        ? sourceEdges.length
          ? "FALSE"
          : "TRUE"
        : undefined;
    changeGraph(automation.nodes, [
      ...automation.edges,
      { id: crypto.randomUUID(), source: sourceId, target, label },
    ]);
    setSelectedEdgeId(null);
  };
  const undo = () => {
    const previous = history.at(-1);
    if (!previous) return;
    setFuture((items) => [
      {
        nodes: structuredClone(automation.nodes),
        edges: structuredClone(automation.edges),
      },
      ...items,
    ]);
    setHistory((items) => items.slice(0, -1));
    setAutomation((current) => ({ ...current, ...previous }));
  };
  const redo = () => {
    const next = future[0];
    if (!next) return;
    setHistory((items) => [
      ...items,
      {
        nodes: structuredClone(automation.nodes),
        edges: structuredClone(automation.edges),
      },
    ]);
    setFuture((items) => items.slice(1));
    setAutomation((current) => ({ ...current, ...next }));
  };

  const autoLayout = () => {
    if (!automation.nodes.length) return;
    recordHistory();
    const incoming = new Map(automation.nodes.map((node) => [node.id, 0]));
    automation.edges.forEach((edge) =>
      incoming.set(edge.target, (incoming.get(edge.target) ?? 0) + 1),
    );
    const queue = automation.nodes
      .filter((node) => node.category === "trigger" || !incoming.get(node.id))
      .map((node) => ({ id: node.id, layer: 0 }));
    const layers = new Map<string, number>();
    while (queue.length) {
      const current = queue.shift()!;
      if ((layers.get(current.id) ?? -1) >= current.layer) continue;
      layers.set(current.id, current.layer);
      automation.edges
        .filter((edge) => edge.source === current.id)
        .forEach((edge) =>
          queue.push({ id: edge.target, layer: current.layer + 1 }),
        );
    }
    let orphanLayer = Math.max(0, ...layers.values()) + 1;
    automation.nodes.forEach((node) => {
      if (!layers.has(node.id)) layers.set(node.id, orphanLayer++);
    });
    const grouped = new Map<number, AutomationNode[]>();
    automation.nodes.forEach((node) =>
      grouped.set(layers.get(node.id)!, [
        ...(grouped.get(layers.get(node.id)!) ?? []),
        node,
      ]),
    );
    const next = automation.nodes.map((node) => {
      const layer = layers.get(node.id)!;
      const peers = grouped.get(layer)!;
      const row = peers.findIndex((item) => item.id === node.id);
      return { ...node, x: 96 + layer * 310, y: 110 + row * 190 };
    });
    setAutomation((current) => ({
      ...current,
      status: current.status === "Active" ? "Draft" : current.status,
      nodes: next,
    }));
    toast.success("Workflow arranged");
  };

  const fitCanvas = () => {
    if (!automation.nodes.length) {
      void flowInstance?.setViewport(
        { x: 80, y: 100, zoom: 0.8 },
        { duration: 350 },
      );
      return;
    }
    void flowInstance?.fitView({
      padding: 0.22,
      minZoom: 0.35,
      maxZoom: 1.1,
      duration: 450,
    });
  };

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement === canvasRef.current)
        await document.exitFullscreen();
      else {
        await canvasRef.current?.requestFullscreen();
        window.setTimeout(
          () =>
            void flowInstance?.fitView({
              padding: 0.22,
              minZoom: 0.35,
              maxZoom: 1.1,
              duration: 350,
            }),
          80,
        );
      }
    } catch {
      toast.error("Fullscreen mode is not available in this browser");
    }
  };

  useEffect(() => {
    const updateFullscreen = () => {
      const active = document.fullscreenElement === canvasRef.current;
      setIsFullscreen(active);
    };
    document.addEventListener("fullscreenchange", updateFullscreen);
    return () =>
      document.removeEventListener("fullscreenchange", updateFullscreen);
  }, []);

  const test = async () => {
    try {
      const saved = await save(true);
      const { run } = await runAutomation(saved.id, "test");
      setLastRun(run);
      setTestOpen(true);
      setRuns((items) => [run, ...items]);
      toast.success("Test run completed");
    } catch (error) {
      setValidationOpen(true);
      toast.error(error instanceof Error ? error.message : "Test failed");
    }
  };
  const activate = async () => {
    if (issues.some((issue) => issue.level === "error")) {
      setValidationOpen(true);
      setActivationOpen(false);
      return toast.error("Resolve validation errors before activation");
    }
    try {
      const saved = await save(true);
      const { automation: active } = await updateAutomation(saved.id, {
        status: "Active",
      });
      setAutomation(active);
      setActivationOpen(false);
      toast.success("Automation activated");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Activation failed");
    }
  };
  const pause = async () => {
    if (!automation.id) return;
    const { automation: paused } = await updateAutomation(automation.id, {
      status: "Paused",
    });
    setAutomation(paused);
    toast.success(
      "New executions paused; running jobs follow the configured policy",
    );
  };

  const buildWithNova = () => {
    if (!novaPrompt.trim())
      return toast.error("Describe what you want to automate");
    const generated = createSeedAutomation("nova-preview");
    recordHistory();
    setAutomation((current) => ({
      ...current,
      name:
        current.name === "Untitled Automation"
          ? "High Value Lead Follow-up"
          : current.name,
      description: novaPrompt.trim(),
      status: "Draft",
      nodes: generated.nodes,
      edges: generated.edges,
    }));
    setNovaOpen(false);
    setNovaPrompt("");
    toast.success(
      "Nova created a draft for review — activation remains manual",
    );
  };

  useEffect(() => {
    if (tab === "Analytics" && automation.id)
      void fetchRuns(automation.id).then((result) => setRuns(result.runs));
  }, [tab, automation.id]);

  const filteredCatalog = useMemo(
    () =>
      Object.entries(nodeCatalog)
        .map(
          ([group, items]) =>
            [
              group,
              items.filter((item) =>
                item.toLowerCase().includes(debouncedSearch.toLowerCase()),
              ),
            ] as const,
        )
        .filter(([, items]) => items.length),
    [debouncedSearch],
  );
  const flowNodes: WorkflowFlowNode[] = automation.nodes.map((node) => ({
    id: node.id,
    type: "workflow",
    position: { x: node.x, y: node.y },
    data: {
      node,
      onDelete: deleteNode,
      onDuplicate: duplicateNode,
      onAddAfter: (id: string) => setNodePicker({ sourceId: id }),
    },
    selected: selectedId === node.id,
  }));
  const flowEdges = useMemo<FlowEdge[]>(
    () =>
      automation.edges.map((edge) => ({
        id: edge.id,
        source: edge.source,
        target: edge.target,
        label: edge.label,
        type: "default",
        animated: automation.status === "Active",
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color: selectedEdgeId === edge.id ? "#f0b642" : "#cb6e2c",
        },
        style: {
          stroke:
            selectedEdgeId === edge.id
              ? "#f0b642"
              : automation.status === "Active"
                ? "var(--c-main, #ff6b00)"
                : "#8f603f",
          strokeWidth: selectedEdgeId === edge.id ? 3 : 2,
        },
        labelStyle: {
          fill: edge.label === "TRUE" ? "#d47531" : "#e27782",
          fontSize: 10,
        },
      })),
    [automation.edges, automation.status, selectedEdgeId],
  );

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.matches("input, textarea, select, [contenteditable='true']"))
        return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void save();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
        return;
      }
      if ((event.key === "Delete" || event.key === "Backspace") && selectedId) {
        event.preventDefault();
        deleteNode(selectedId);
        return;
      }
      if (
        (event.key === "Delete" || event.key === "Backspace") &&
        selectedEdgeId
      ) {
        event.preventDefault();
        deleteEdge(selectedEdgeId);
        return;
      }
      if (event.key === "Escape") {
        setSelectedId(null);
        setSelectedEdgeId(null);
        setNodePicker(null);
        setCanvasTool("select");
      }
      if (event.key === "0") fitCanvas();
      if (event.key === "+" || event.key === "=")
        void flowInstance?.zoomIn({ duration: 180 });
      if (event.key === "-") void flowInstance?.zoomOut({ duration: 180 });
    };
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  });

  const deleteWorkflow = async () => {
    if (!automation.id) {
      router.push("/automations");
      return;
    }
    try {
      await removeAutomation(automation.id);
      toast.success("Automation deleted");
      router.push("/automations");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not delete automation",
      );
    }
  };

  const comparedVersion =
    automation.versions.find((version) => version.id === compareVersionId) ??
    null;

  if (loading)
    return (
      <div role="status" aria-label="Loading workflow" className="flex h-[calc(100dvh-76px)] min-h-[650px] flex-col gap-3">
        <div className="flex items-center gap-3">
          <Skeleton className="h-9 w-9" />
          <Skeleton className="h-6 w-56" />
          <Skeleton className="ml-auto h-9 w-28" />
        </div>
        <div className="grid flex-1 gap-3 lg:grid-cols-[240px_minmax(0,1fr)_300px]">
          <SkeletonCard lines={8} />
          <Skeleton className="h-full rounded-xl" />
          <SkeletonCard lines={6} />
        </div>
      </div>
    );
  return (
    <div className="-mx-3 -mb-3 -mt-1 flex h-[calc(100dvh-76px)] min-h-[650px] flex-col overflow-hidden sm:-mx-4">
      <header className="flex flex-wrap items-center gap-3 border-b border-border bg-[#0a0c0c]/90 px-4 py-3 backdrop-blur-xl">
        <Link
          href="/automations"
          className="grid h-9 w-9 place-items-center rounded-lg border border-border text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div className="min-w-0 flex-1">
          <input
            value={automation.name}
            onChange={(event) =>
              setAutomation((current) => ({
                ...current,
                name: event.target.value,
              }))
            }
            className="w-full max-w-md bg-transparent text-sm font-semibold outline-none"
          />
          <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
            <span
              className={cn(
                "rounded-full px-2 py-0.5",
                automation.status === "Active"
                  ? "bg-success/10 text-success"
                  : automation.status === "Paused"
                    ? "bg-warning/10 text-warning"
                    : "bg-primary/10 text-primary",
              )}
            >
              {automation.status}
            </span>
            <span>Version {automation.version}</span>
            <span>
              {saving ? "Saving…" : savedAt ? "Saved just now" : "Not saved"}
            </span>
          </div>
        </div>
        <nav className="hidden items-center gap-1 rounded-lg border border-border p-1 lg:flex">
          {(["Builder", "Analytics", "Versions", "Settings"] as const).map(
            (item) => (
              <button
                key={item}
                onClick={() => setTab(item)}
                className={cn(
                  "rounded-md px-3 py-1.5 text-xs",
                  tab === item
                    ? "bg-primary/12 text-primary"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {item}
              </button>
            ),
          )}
        </nav>
        <button
          onClick={() => setNovaOpen(true)}
          className="orion-glass-control flex h-9 items-center gap-2 rounded-lg px-3 text-xs"
        >
          <Bot className="h-4 w-4 text-primary" />
          Build with Nova
        </button>
        <button
          onClick={() => void save()}
          disabled={saving}
          className="orion-glass-control flex h-9 items-center gap-2 rounded-lg px-3 text-xs"
        >
          <Save className="h-4 w-4" />
          Save Draft
        </button>
        <button
          onClick={() => void test()}
          className="orion-glass-control flex h-9 items-center gap-2 rounded-lg px-3 text-xs"
        >
          <FlaskConical className="h-4 w-4" />
          Test
        </button>
        {automation.status === "Active" ? (
          <button
            onClick={() => void pause()}
            className="flex h-9 items-center gap-2 rounded-lg border border-warning/30 bg-warning/10 px-3 text-xs text-warning"
          >
            <Pause className="h-4 w-4" />
            Pause
          </button>
        ) : (
          <button
            onClick={() => setActivationOpen(true)}
            className="flex h-9 items-center gap-2 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground"
          >
            <Play className="h-4 w-4" />
            Activate
          </button>
        )}
      </header>

      {tab === "Builder" ? (
        <div className="relative flex min-h-0 flex-1">
          <aside className="hidden w-[220px] shrink-0 flex-col border-r border-border bg-[#0c0d0d]/90 lg:flex">
            <div className="border-b border-border p-3">
              <h2 className="text-xs font-semibold">Node library</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Drag nodes onto the canvas · auto-connect enabled.
              </p>
              <label className="orion-glass-control mt-3 flex h-8 items-center gap-2 rounded-lg px-2">
                <Search className="h-3.5 w-3.5 text-muted-foreground" />
                <input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search nodes..."
                  className="min-w-0 flex-1 bg-transparent text-xs outline-none"
                />
              </label>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-3">
              {filteredCatalog.map(([group, items]) => (
                <section key={group} className="mb-4">
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-[.16em] text-muted-foreground">
                    {group}
                  </h3>
                  <div className="space-y-1">
                    {items.map((item) => (
                      <button
                        key={item}
                        draggable
                        aria-label={`Drag ${item} to canvas`}
                        title="Drag to canvas"
                        onDragStart={(event) => startLibraryDrag(event, item)}
                        onDragEnd={() => {
                          setDraggedNodeType(null);
                          setIsDragOverCanvas(false);
                        }}
                        onClick={() =>
                          toast.info(
                            "Drag this node onto the canvas to place it",
                          )
                        }
                        className={cn(
                          "group flex w-full cursor-grab items-center gap-2 rounded-lg border p-2 text-left text-xs transition-colors active:cursor-grabbing",
                          draggedNodeType === item
                            ? "border-primary/40 bg-primary/10 text-primary"
                            : "border-transparent text-muted-foreground hover:border-border hover:bg-foreground/[.03] hover:text-foreground",
                        )}
                      >
                        <span
                          className={cn(
                            "grid h-6 w-6 shrink-0 place-items-center rounded-md",
                            group === "Triggers"
                              ? "bg-primary/10 text-primary"
                              : group === "Logic"
                                ? "bg-[#7f68e8]/10 text-[#9d8af4]"
                                : group === "MCP Connectors"
                                  ? "bg-primary/10 text-primary"
                                  : "bg-warning/10 text-warning",
                          )}
                        >
                          {group === "Triggers" ? (
                            <Zap className="h-3 w-3" />
                          ) : group === "Logic" ? (
                            <GitBranch className="h-3 w-3" />
                          ) : group === "MCP Connectors" ? (
                            <Server className="h-3 w-3" />
                          ) : (
                            <Play className="h-3 w-3" />
                          )}
                        </span>
                        <span className="truncate">{item}</span>
                        <span className="ml-auto text-xs text-muted-foreground/70">
                          Drag
                        </span>
                      </button>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          </aside>

          <div
            ref={canvasRef}
            className="relative min-w-0 flex-1 overflow-hidden bg-[#070809] fullscreen:h-dvh fullscreen:w-screen"
          >
            <div className="absolute left-3 top-3 z-30 flex items-center gap-1 rounded-xl border border-border bg-[#0d0f0f]/92 p-1 shadow-xl backdrop-blur-xl">
              <button
                onClick={undo}
                disabled={!history.length}
                className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground hover:bg-foreground/5 disabled:opacity-30"
                title="Undo (Ctrl+Z)"
              >
                <Undo2 className="h-4 w-4" />
              </button>
              <button
                onClick={redo}
                disabled={!future.length}
                className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground hover:bg-foreground/5 disabled:opacity-30"
                title="Redo (Ctrl+Shift+Z)"
              >
                <Redo2 className="h-4 w-4" />
              </button>
              <span className="mx-1 h-5 w-px bg-border" />
              <button
                onClick={() => setCanvasTool("select")}
                className={cn(
                  "grid h-8 w-8 place-items-center rounded-lg",
                  canvasTool === "select"
                    ? "bg-primary/12 text-primary"
                    : "text-muted-foreground hover:bg-foreground/5",
                )}
                title="Select nodes"
              >
                <MousePointer2 className="h-4 w-4" />
              </button>
              <button
                onClick={() => setCanvasTool("pan")}
                className={cn(
                  "grid h-8 w-8 place-items-center rounded-lg",
                  canvasTool === "pan"
                    ? "bg-primary/12 text-primary"
                    : "text-muted-foreground hover:bg-foreground/5",
                )}
                title="Pan infinite canvas"
              >
                <Hand className="h-4 w-4" />
              </button>
              <button
                onClick={autoLayout}
                className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground hover:bg-foreground/5"
                title="Auto-arrange workflow"
              >
                <Grid2X2 className="h-4 w-4" />
              </button>
              <span className="mx-1 h-5 w-px bg-border" />
              <button
                onClick={() => void flowInstance?.zoomOut({ duration: 180 })}
                className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground hover:bg-foreground/5"
                title="Zoom out"
              >
                <ZoomOut className="h-4 w-4" />
              </button>
              <span className="w-10 text-center text-xs">
                {Math.round(zoom * 100)}%
              </span>
              <button
                onClick={() => void flowInstance?.zoomIn({ duration: 180 })}
                className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground hover:bg-foreground/5"
                title="Zoom in"
              >
                <ZoomIn className="h-4 w-4" />
              </button>
              <button
                onClick={fitCanvas}
                className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground hover:bg-foreground/5"
                title="Fit workflow to screen (0)"
              >
                <Scan className="h-4 w-4" />
              </button>
              <button
                onClick={() => void toggleFullscreen()}
                className={cn(
                  "grid h-8 w-8 place-items-center rounded-lg",
                  isFullscreen
                    ? "bg-primary/12 text-primary"
                    : "text-muted-foreground hover:bg-foreground/5",
                )}
                title={
                  isFullscreen ? "Exit fullscreen" : "Open canvas fullscreen"
                }
              >
                {isFullscreen ? (
                  <Minimize2 className="h-4 w-4" />
                ) : (
                  <Maximize2 className="h-4 w-4" />
                )}
              </button>
              <span className="mx-1 h-5 w-px bg-border" />
              <button
                onClick={() => setValidationOpen((value) => !value)}
                className={cn(
                  "flex h-8 items-center gap-2 rounded-lg px-2 text-xs",
                  issues.some((issue) => issue.level === "error")
                    ? "text-destructive"
                    : "text-success",
                )}
              >
                <CheckCircle2 className="h-4 w-4" />
                Validate
              </button>
            </div>
            <button
              onClick={() =>
                setNodePicker({
                  position: flowInstance?.screenToFlowPosition({
                    x: window.innerWidth * 0.58,
                    y: window.innerHeight * 0.48,
                  }),
                })
              }
              className="absolute right-4 top-4 z-30 flex h-9 items-center gap-2 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground shadow-lg"
            >
              <Plus className="h-4 w-4" />
              Add node
            </button>
            {selectedEdgeId ? (
              <div className="absolute left-1/2 top-3 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full border border-warning/30 bg-[#11160e]/95 px-3 py-2 text-xs text-warning shadow-xl">
                Connection selected
                <button
                  onClick={() => deleteEdge(selectedEdgeId)}
                  className="rounded-full p-0.5 hover:bg-destructive/10 hover:text-destructive"
                  title="Delete connection"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
                <button onClick={() => setSelectedEdgeId(null)}>
                  <X className="h-3 w-3" />
                </button>
              </div>
            ) : null}
            <div
              className={cn(
                "h-full w-full transition-[box-shadow]",
                isDragOverCanvas &&
                  "shadow-[inset_0_0_0_2px_rgba(var(--c-main-rgb),.7)]",
              )}
              onDragEnter={(event) => {
                if (
                  event.dataTransfer.types.includes("application/orion-node") ||
                  draggedNodeType
                ) {
                  event.preventDefault();
                  setIsDragOverCanvas(true);
                }
              }}
              onDragOver={(event) => {
                if (
                  event.dataTransfer.types.includes("application/orion-node") ||
                  draggedNodeType
                ) {
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "copy";
                  setIsDragOverCanvas(true);
                }
              }}
              onDragLeave={(event) => {
                if (
                  !event.currentTarget.contains(
                    event.relatedTarget as Node | null,
                  )
                )
                  setIsDragOverCanvas(false);
              }}
              onDrop={dropLibraryNode}
            >
              <ReactFlow<WorkflowFlowNode, FlowEdge>
                nodes={flowNodes}
                edges={flowEdges}
                nodeTypes={workflowNodeTypes}
                onInit={setFlowInstance}
                onMove={(_, viewport) => setZoom(viewport.zoom)}
                onConnect={connect}
                onNodeClick={(_, node) => {
                  setSelectedId(node.id);
                  setSelectedEdgeId(null);
                }}
                onEdgeClick={(_, edge) => {
                  setSelectedEdgeId(edge.id);
                  setSelectedId(null);
                }}
                onPaneClick={() => {
                  setSelectedId(null);
                  setSelectedEdgeId(null);
                }}
                onNodeDragStart={() => recordHistory()}
                onNodesChange={(changes) => {
                  const positions = new Map(
                    changes.flatMap((change) =>
                      change.type === "position" && change.position
                        ? [[change.id, change.position] as const]
                        : [],
                    ),
                  );
                  if (!positions.size) return;
                  setAutomation((current) => ({
                    ...current,
                    status:
                      current.status === "Active" ? "Draft" : current.status,
                    nodes: current.nodes.map((node) => {
                      const position = positions.get(node.id);
                      return position
                        ? { ...node, x: position.x, y: position.y }
                        : node;
                    }),
                  }));
                }}
                onNodeDragStop={(_, node) =>
                  setAutomation((current) => ({
                    ...current,
                    nodes: current.nodes.map((item) =>
                      item.id === node.id
                        ? {
                            ...item,
                            x: Math.round(node.position.x / 12) * 12,
                            y: Math.round(node.position.y / 12) * 12,
                          }
                        : item,
                    ),
                  }))
                }
                defaultViewport={{ x: 72, y: 90, zoom: 0.8 }}
                minZoom={0.2}
                maxZoom={1.75}
                snapToGrid
                snapGrid={[12, 12]}
                panOnDrag={canvasTool === "pan" ? true : [1, 2]}
                selectionOnDrag={canvasTool === "select"}
                panOnScroll
                zoomOnScroll={false}
                zoomOnPinch
                zoomOnDoubleClick={false}
                autoPanOnNodeDrag
                autoPanOnConnect
                autoPanSpeed={22}
                connectionLineStyle={{ stroke: "var(--c-main, #ff6b00)", strokeWidth: 2 }}
                deleteKeyCode={null}
                fitViewOptions={{ padding: 0.22, minZoom: 0.35, maxZoom: 1.1 }}
                proOptions={{ hideAttribution: true }}
              >
                <Background
                  variant={BackgroundVariant.Dots}
                  gap={24}
                  size={1}
                  color="rgba(109, 117, 116,.24)"
                />
              </ReactFlow>
            </div>
            {!automation.nodes.length ? (
              <div className="pointer-events-none absolute inset-0 z-20 grid place-items-center">
                <div
                  className={cn(
                    "pointer-events-none w-96 rounded-2xl border border-dashed p-5 text-center shadow-2xl backdrop-blur-xl transition-all",
                    isDragOverCanvas
                      ? "scale-[1.03] border-primary/70 bg-primary/10"
                      : "border-primary/25 bg-[#0d0f0f]/94",
                  )}
                >
                  <Grid2X2 className="mx-auto h-8 w-8 text-primary/60" />
                  <h3 className="mt-3 text-sm font-semibold">
                    {isDragOverCanvas && draggedNodeType
                      ? `Drop ${draggedNodeType} here`
                      : "Build your workflow"}
                  </h3>
                  <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                    {isDragOverCanvas
                      ? "Release to place this node at the cursor position."
                      : "Add a trigger, connect logic and actions, or connect an MCP server."}
                  </p>
                  <button
                    onClick={() =>
                      setNodePicker({ position: { x: 120, y: 120 } })
                    }
                    className="pointer-events-auto mt-4 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground"
                  >
                    Add first node
                  </button>
                </div>
              </div>
            ) : null}
            {validationOpen ? (
              <ValidationPanel
                issues={issues}
                onSelect={(id) => setSelectedId(id)}
              />
            ) : null}
          </div>
          {selected ? (
            <NodeConfigPanel
              key={selected.id}
              node={selected}
              automationId={automation.id || undefined}
              onClose={() => setSelectedId(null)}
              onSave={(next) => {
                changeGraph(
                  automation.nodes.map((node) =>
                    node.id === next.id ? next : node,
                  ),
                );
                setSelectedId(null);
              }}
            />
          ) : null}
          {nodePicker ? (
            <div
              className="absolute inset-0 z-50 grid place-items-center bg-black/45 p-4 backdrop-blur-[2px]"
              onMouseDown={(event) => {
                if (event.target === event.currentTarget) setNodePicker(null);
              }}
            >
              <section className="orion-panel flex max-h-[76dvh] w-full max-w-2xl flex-col overflow-hidden shadow-2xl">
                <header className="flex items-start gap-4 border-b border-border p-4">
                  <span className="grid h-10 w-10 place-items-center rounded-xl bg-primary/10 text-primary">
                    <Plus className="h-5 w-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <h2 className="text-sm font-semibold">Add workflow node</h2>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Search CRM actions, logic, triggers, and MCP integrations.
                    </p>
                  </div>
                  <button
                    onClick={() => setNodePicker(null)}
                    className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground hover:bg-foreground/5"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </header>
                <div className="border-b border-border p-4">
                  <label className="orion-glass-control flex h-10 items-center gap-2 rounded-xl px-3">
                    <Search className="h-4 w-4 text-muted-foreground" />
                    <input
                      autoFocus
                      value={search}
                      onChange={(event) => setSearch(event.target.value)}
                      placeholder="Search nodes, actions, or MCP..."
                      className="min-w-0 flex-1 bg-transparent text-xs outline-none"
                    />
                  </label>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto p-4">
                  {filteredCatalog.map(([group, items]) => (
                    <section key={group} className="mb-5">
                      <h3 className="mb-2 text-xs font-semibold uppercase tracking-[.16em] text-muted-foreground">
                        {group}
                      </h3>
                      <div className="grid gap-2 sm:grid-cols-2">
                        {items.map((item) => (
                          <button
                            key={item}
                            onClick={() =>
                              addNode(
                                item,
                                nodePicker.position,
                                nodePicker.sourceId,
                              )
                            }
                            className="group flex items-center gap-3 rounded-xl border border-border bg-foreground/[.015] p-3 text-left hover:border-primary/35 hover:bg-primary/[.035]"
                          >
                            <span
                              className={cn(
                                "grid h-9 w-9 shrink-0 place-items-center rounded-xl",
                                item.includes("MCP")
                                  ? "bg-primary/12 text-primary"
                                  : group === "Triggers"
                                    ? "bg-primary/10 text-primary"
                                    : group === "Logic"
                                      ? "bg-[#7f68e8]/10 text-[#9d8af4]"
                                      : "bg-warning/10 text-warning",
                              )}
                            >
                              {item.includes("MCP") ? (
                                <Server className="h-4 w-4" />
                              ) : group === "Triggers" ? (
                                <Zap className="h-4 w-4" />
                              ) : group === "Logic" ? (
                                <GitBranch className="h-4 w-4" />
                              ) : (
                                <Play className="h-4 w-4" />
                              )}
                            </span>
                            <span className="min-w-0 flex-1">
                              <b className="block truncate text-xs">
                                {item}
                              </b>
                              <span className="text-xs text-muted-foreground">
                                {item === "MCP Client"
                                  ? "Call tools from an external MCP server"
                                  : item === "MCP Server Trigger"
                                    ? "Expose this workflow to MCP clients"
                                    : `Add ${group.toLowerCase()} node`}
                              </span>
                            </span>
                            <Plus className="h-4 w-4 text-muted-foreground transition-colors group-hover:text-primary" />
                          </button>
                        ))}
                      </div>
                    </section>
                  ))}
                </div>
              </section>
            </div>
          ) : null}
          <div className="min-h-0 flex-1 overflow-y-auto p-4 lg:hidden">
            <div className="mb-3 flex gap-2">
              <button
                onClick={() => addNode("Lead Created")}
                className="rounded-lg bg-primary px-3 py-2 text-xs text-primary-foreground"
              >
                Add step
              </button>
              <button
                onClick={() => setNovaOpen(true)}
                className="orion-glass-control rounded-lg px-3 py-2 text-xs"
              >
                Build with Nova
              </button>
            </div>
            <div className="space-y-2">
              {automation.nodes.map((node, index) => (
                <button
                  key={node.id}
                  onClick={() => setSelectedId(node.id)}
                  className="orion-panel flex w-full items-center gap-3 p-3 text-left"
                >
                  <span className="grid h-7 w-7 place-items-center rounded-full bg-primary/10 text-xs text-primary">
                    {index + 1}
                  </span>
                  <span className="flex-1">
                    <b className="block text-xs">{node.title}</b>
                    <span className="text-xs text-muted-foreground">
                      {node.type}
                    </span>
                  </span>
                  <ChevronDown className="h-4 w-4 text-muted-foreground" />
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {tab === "Analytics" ? (
        <WorkflowAnalytics automation={automation} runs={runs} />
      ) : null}

      {tab === "Versions" ? (
        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          <section className="orion-panel mx-auto max-w-3xl p-5">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold">Version history</h2>
                <p className="mt-1 text-xs text-muted-foreground">
                  Active versions are preserved when you edit a workflow.
                </p>
              </div>
              <History className="h-5 w-5 text-primary" />
            </div>
            <div className="mt-5 grid gap-2 sm:grid-cols-3">
              {[
                ["Current release", `v${automation.version}`],
                ["Saved snapshots", automation.versions.length.toString()],
                [
                  "Workflow structure",
                  `${automation.nodes.length} nodes · ${automation.edges.length} connections`,
                ],
              ].map(([label, value]) => (
                <div
                  key={label}
                  className="rounded-xl border border-border bg-foreground/[.018] p-3"
                >
                  <span className="text-xs uppercase tracking-[.12em] text-muted-foreground">
                    {label}
                  </span>
                  <b className="mt-1 block text-xs">{value}</b>
                </div>
              ))}
            </div>
            {comparedVersion ? (
              <div className="mt-3 rounded-xl border border-primary/25 bg-primary/[.045] p-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <span className="text-xs font-semibold uppercase tracking-[.14em] text-primary">
                      Comparing with v{comparedVersion.version}
                    </span>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {comparedVersion.note || "Saved workflow snapshot"}
                    </p>
                  </div>
                  <button
                    onClick={() => setCompareVersionId(null)}
                    className="text-xs text-muted-foreground hover:text-foreground"
                  >
                    Close
                  </button>
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-lg bg-background/35 p-2">
                    <b className="block text-sm">
                      {comparedVersion.snapshot.nodes.length}
                    </b>
                    <span className="text-xs text-muted-foreground">
                      nodes then
                    </span>
                  </div>
                  <div className="rounded-lg bg-background/35 p-2">
                    <b className="block text-sm">
                      {comparedVersion.snapshot.edges.length}
                    </b>
                    <span className="text-xs text-muted-foreground">
                      connections then
                    </span>
                  </div>
                  <div className="rounded-lg bg-background/35 p-2">
                    <b className="block text-sm">
                      {automation.nodes.length -
                        comparedVersion.snapshot.nodes.length >
                      0
                        ? "+"
                        : ""}
                      {automation.nodes.length -
                        comparedVersion.snapshot.nodes.length}
                    </b>
                    <span className="text-xs text-muted-foreground">
                      node change
                    </span>
                  </div>
                </div>
              </div>
            ) : null}
            <div className="mt-5 space-y-2">
              <div className="flex items-center gap-3 rounded-xl border border-primary/25 bg-primary/5 p-3">
                <span className="grid h-9 w-9 place-items-center rounded-full bg-primary/10 text-primary">
                  <Check className="h-4 w-4" />
                </span>
                <span className="flex-1">
                  <b className="block text-xs">
                    Version {automation.version} — Current
                  </b>
                  <span className="text-xs text-muted-foreground">
                    {new Date(automation.updatedAt).toLocaleString()}
                  </span>
                </span>
                <span className="rounded-full bg-success/10 px-2 py-1 text-xs text-success">
                  Current
                </span>
              </div>
              {automation.versions.map((version) => (
                <div
                  key={version.id}
                  className="flex items-center gap-3 rounded-xl border border-border p-3"
                >
                  <span className="grid h-9 w-9 place-items-center rounded-full bg-foreground/5 text-xs">
                    v{version.version}
                  </span>
                  <span className="flex-1">
                    <b className="block text-xs">Version {version.version}</b>
                    <span className="text-xs text-muted-foreground">
                      {new Date(version.createdAt).toLocaleString()} ·{" "}
                      {version.createdBy}
                    </span>
                  </span>
                  <button
                    onClick={() =>
                      setCompareVersionId((current) =>
                        current === version.id ? null : version.id,
                      )
                    }
                    className="rounded-lg border border-border px-3 py-2 text-xs text-muted-foreground hover:border-primary/30 hover:text-primary"
                  >
                    {compareVersionId === version.id
                      ? "Hide compare"
                      : "Compare"}
                  </button>
                  <button
                    onClick={async () => {
                      if (
                        !(await confirm({
                          title: `Restore version ${version.version}?`,
                          description: "Your current workflow is saved as a new draft version first.",
                          confirmLabel: "Restore",
                          destructive: false,
                        }))
                      )
                        return;
                      const response = await fetch(
                        `/api/automations/${automation.id}/versions/${version.id}/restore`,
                        { method: "POST" },
                      );
                      const body = await response.json();
                      if (response.ok) {
                        setAutomation(body.automation);
                        toast.success(
                          `Version ${version.version} restored as draft`,
                        );
                      }
                    }}
                    className="rounded-lg border border-border px-3 py-2 text-xs hover:border-primary/30 hover:text-primary"
                  >
                    Restore
                  </button>
                </div>
              ))}
            </div>
          </section>
        </div>
      ) : null}

      {tab === "Settings" ? (
        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          <section className="orion-panel mx-auto max-w-3xl p-5">
            <h2 className="text-sm font-semibold">Execution & notifications</h2>
            <div className="mt-5 grid gap-4 md:grid-cols-2">
              <label className="text-xs text-muted-foreground">
                Retry policy
                <select
                  value={automation.settings.retryPolicy}
                  onChange={(event) =>
                    setAutomation((current) => ({
                      ...current,
                      settings: {
                        ...current.settings,
                        retryPolicy: event.target
                          .value as Automation["settings"]["retryPolicy"],
                      },
                    }))
                  }
                  className="orion-glass-control mt-2 h-10 w-full rounded-lg px-3 text-xs"
                >
                  <option value="immediate">Retry immediately</option>
                  <option value="1-minute">After 1 minute</option>
                  <option value="5-minutes">After 5 minutes</option>
                  <option value="1-hour">After 1 hour</option>
                </select>
              </label>
              <label className="text-xs text-muted-foreground">
                Maximum retries
                <input
                  type="number"
                  min={0}
                  max={10}
                  value={automation.settings.maxRetries}
                  onChange={(event) =>
                    setAutomation((current) => ({
                      ...current,
                      settings: {
                        ...current.settings,
                        maxRetries: Number(event.target.value),
                      },
                    }))
                  }
                  className="orion-glass-control mt-2 h-10 w-full rounded-lg px-3 text-xs"
                />
              </label>
              <label className="text-xs text-muted-foreground">
                When paused
                <select
                  value={automation.settings.executionPolicy}
                  onChange={(event) =>
                    setAutomation((current) => ({
                      ...current,
                      settings: {
                        ...current.settings,
                        executionPolicy: event.target
                          .value as Automation["settings"]["executionPolicy"],
                      },
                    }))
                  }
                  className="orion-glass-control mt-2 h-10 w-full rounded-lg px-3 text-xs"
                >
                  <option value="finish-running">
                    Finish running jobs safely
                  </option>
                  <option value="cancel-running">Cancel running jobs</option>
                </select>
              </label>
              <div className="space-y-3 rounded-xl border border-border p-3">
                {[
                  ["notifyOnFailure", "Notify when automation fails"],
                  ["notifyOnPause", "Notify when automation is paused"],
                ].map(([key, label]) => (
                  <label
                    key={key}
                    className="flex items-center justify-between gap-3 text-xs"
                  >
                    <span>{label}</span>
                    <input
                      type="checkbox"
                      checked={
                        automation.settings[
                          key as "notifyOnFailure" | "notifyOnPause"
                        ]
                      }
                      onChange={(event) =>
                        setAutomation((current) => ({
                          ...current,
                          settings: {
                            ...current.settings,
                            [key]: event.target.checked,
                          },
                        }))
                      }
                      className="accent-primary"
                    />
                  </label>
                ))}
              </div>
            </div>
            <section className="mt-5 border-t border-border pt-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-xs font-semibold">
                    Reliability & guardrails
                  </h3>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Set limits that keep high-volume workflows predictable and
                    safe.
                  </p>
                </div>
                <span className="rounded-full bg-primary/10 px-2 py-1 text-xs text-primary">
                  Advanced
                </span>
              </div>
              <div className="mt-4 grid gap-4 md:grid-cols-2">
                <label className="text-xs text-muted-foreground">
                  Execution timeout
                  <input
                    type="number"
                    min={1000}
                    max={300000}
                    step={1000}
                    value={automation.settings.timeoutMs ?? 30000}
                    onChange={(event) =>
                      setAutomation((current) => ({
                        ...current,
                        settings: {
                          ...current.settings,
                          timeoutMs: Number(event.target.value),
                        },
                      }))
                    }
                    className="orion-glass-control mt-2 h-10 w-full rounded-lg px-3 text-xs"
                  />
                  <span className="mt-1 block text-xs">
                    Milliseconds before a run is stopped
                  </span>
                </label>
                <label className="text-xs text-muted-foreground">
                  Concurrent runs
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={automation.settings.concurrencyLimit ?? 5}
                    onChange={(event) =>
                      setAutomation((current) => ({
                        ...current,
                        settings: {
                          ...current.settings,
                          concurrencyLimit: Number(event.target.value),
                        },
                      }))
                    }
                    className="orion-glass-control mt-2 h-10 w-full rounded-lg px-3 text-xs"
                  />
                  <span className="mt-1 block text-xs">
                    Maximum executions running at once
                  </span>
                </label>
                <label className="text-xs text-muted-foreground">
                  Failure circuit breaker
                  <input
                    type="number"
                    min={1}
                    max={25}
                    value={automation.settings.failureThreshold ?? 3}
                    onChange={(event) =>
                      setAutomation((current) => ({
                        ...current,
                        settings: {
                          ...current.settings,
                          failureThreshold: Number(event.target.value),
                        },
                      }))
                    }
                    className="orion-glass-control mt-2 h-10 w-full rounded-lg px-3 text-xs"
                  />
                  <span className="mt-1 block text-xs">
                    Pause and notify after this many failures
                  </span>
                </label>
                <label className="text-xs text-muted-foreground">
                  Audit retention
                  <input
                    type="number"
                    min={7}
                    max={730}
                    value={automation.settings.auditRetentionDays ?? 90}
                    onChange={(event) =>
                      setAutomation((current) => ({
                        ...current,
                        settings: {
                          ...current.settings,
                          auditRetentionDays: Number(event.target.value),
                        },
                      }))
                    }
                    className="orion-glass-control mt-2 h-10 w-full rounded-lg px-3 text-xs"
                  />
                  <span className="mt-1 block text-xs">
                    Days to retain execution history
                  </span>
                </label>
              </div>
              <div className="mt-4 grid gap-2 sm:grid-cols-3">
                {[
                  [
                    "notifyOnSuccess",
                    "Success updates",
                    "Notify after successful runs",
                  ],
                  [
                    "notifyOnRecovery",
                    "Recovery updates",
                    "Notify when a workflow recovers",
                  ],
                  [
                    "manualApproval",
                    "Manual approval",
                    "Hold live runs for approval",
                  ],
                ].map(([key, label, description]) => (
                  <label
                    key={key}
                    className="flex cursor-pointer items-start gap-3 rounded-xl border border-border p-3 hover:border-primary/30"
                  >
                    <input
                      type="checkbox"
                      checked={
                        automation.settings[
                          key as
                            | "notifyOnSuccess"
                            | "notifyOnRecovery"
                            | "manualApproval"
                        ] ?? false
                      }
                      onChange={(event) =>
                        setAutomation((current) => ({
                          ...current,
                          settings: {
                            ...current.settings,
                            [key]: event.target.checked,
                          },
                        }))
                      }
                      className="mt-0.5 accent-primary"
                    />
                    <span>
                      <b className="block text-xs">{label}</b>
                      <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">
                        {description}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </section>
            <div className="mt-6 flex items-center justify-between border-t border-border pt-5">
              <button
                onClick={async () => {
                  if (
                    await confirm({
                      title: `Delete ${automation.name}?`,
                      description: "Its versions and run history go with it. This can't be undone.",
                      confirmLabel: "Delete automation",
                    })
                  )
                    void deleteWorkflow();
                }}
                className="flex h-9 items-center gap-2 rounded-lg border border-destructive/25 px-3 text-xs text-destructive hover:bg-destructive/10"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete automation
              </button>
              <button
                onClick={() => void save()}
                className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground"
              >
                Save settings
              </button>
            </div>
          </section>
        </div>
      ) : null}

      {novaOpen ? (
        <div className="fixed inset-0 z-[100] grid place-items-center bg-black/70 p-4 backdrop-blur-sm">
          <section className="orion-panel w-full max-w-xl p-5">
            <div className="flex items-start justify-between">
              <div>
                <span className="flex items-center gap-2 text-xs font-semibold">
                  <Sparkles className="h-4 w-4 text-primary" />
                  Build with Nova
                </span>
                <p className="mt-1 text-xs text-muted-foreground">
                  Describe what you want to automate.
                </p>
              </div>
              <button onClick={() => setNovaOpen(false)}>
                <X className="h-4 w-4 text-muted-foreground" />
              </button>
            </div>
            <textarea
              value={novaPrompt}
              onChange={(event) => setNovaPrompt(event.target.value)}
              rows={6}
              className="orion-glass-control mt-4 w-full resize-none rounded-xl p-3 text-xs outline-none focus:border-primary/40"
              placeholder="When a high-value lead comes from the website, assign it to Sarah, send a welcome email, wait two days, and create a follow-up task if they haven't replied."
            />
            <div className="mt-3 rounded-lg border border-warning/20 bg-warning/5 p-3 text-xs text-warning">
              Nova creates a reviewable draft and never activates it
              automatically.
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                onClick={() => setNovaOpen(false)}
                className="rounded-lg border border-border px-4 py-2 text-xs"
              >
                Cancel
              </button>
              <button
                onClick={buildWithNova}
                className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground"
              >
                Create draft workflow
              </button>
            </div>
          </section>
        </div>
      ) : null}
      {activationOpen ? (
        <div className="fixed inset-0 z-[100] grid place-items-center bg-black/70 p-4 backdrop-blur-sm">
          <section className="orion-panel w-full max-w-md p-5">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-primary/10 text-primary">
              <Play className="h-5 w-5" />
            </span>
            <h2 className="mt-4 text-base font-semibold">
              Activate automation?
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
              This workflow will begin processing new matching records. Existing
              records are not processed automatically.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setActivationOpen(false)}
                className="rounded-lg border border-border px-4 py-2 text-xs"
              >
                Cancel
              </button>
              <button
                onClick={() => void activate()}
                className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground"
              >
                Activate
              </button>
            </div>
          </section>
        </div>
      ) : null}
      {testOpen && lastRun ? (
        <div className="fixed inset-0 z-[100] grid place-items-center bg-black/70 p-4 backdrop-blur-sm">
          <section className="orion-panel max-h-[85dvh] w-full max-w-lg overflow-y-auto p-5">
            <div className="flex items-start justify-between">
              <div>
                <span className="text-xs uppercase tracking-[.16em] text-primary">
                  Test execution
                </span>
                <h2 className="mt-1 text-base font-semibold">
                  {lastRun.status} · {lastRun.durationMs} ms
                </h2>
                <p className="text-xs text-muted-foreground">
                  John Smith — Acme Corporation
                </p>
              </div>
              <button onClick={() => setTestOpen(false)}>
                <X className="h-4 w-4 text-muted-foreground" />
              </button>
            </div>
            <div className="mt-5 space-y-2">
              {lastRun.steps.map((step, index) => (
                <div key={step.id} className="flex gap-3">
                  <div className="flex flex-col items-center">
                    <span
                      className={cn(
                        "grid h-6 w-6 place-items-center rounded-full",
                        step.status === "Waiting"
                          ? "bg-warning/10 text-warning"
                          : "bg-success/10 text-success",
                      )}
                    >
                      {step.status === "Waiting" ? (
                        <Clock3 className="h-3.5 w-3.5" />
                      ) : (
                        <Check className="h-3.5 w-3.5" />
                      )}
                    </span>
                    {index < lastRun.steps.length - 1 ? (
                      <span className="h-7 w-px bg-border" />
                    ) : null}
                  </div>
                  <div>
                    <b className="block text-xs">{step.nodeTitle}</b>
                    <span className="text-xs text-muted-foreground">
                      {step.message}
                    </span>
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-5 flex justify-end">
              <Link
                href={`/automations/${automation.id}/runs`}
                className="rounded-lg border border-primary/25 px-4 py-2 text-xs text-primary"
              >
                View run history
              </Link>
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
}
