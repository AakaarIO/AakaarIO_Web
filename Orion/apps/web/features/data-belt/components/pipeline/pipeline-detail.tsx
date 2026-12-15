"use client";

import { SkeletonCard } from "@/shared/components/ui/skeleton";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import {
  AlertTriangle,
  ChevronRight,
  Database,
  History,
  List,
  Loader2,
  LogIn,
  Maximize,
  Minimize,
  Play,
  Plus,
  Rocket,
  Search,
  Share2,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";

import { cn } from "@/shared/lib/utils";
import { dataBeltHref } from "../../constants/sections";
import {
  bottomTabs,
  categoryDefaultLabel,
  iconForNodeType,
  paletteGroups,
  type CanvasNode,
  type NodeCategory,
  type PaletteItem,
} from "../../constants/pipeline";
import {
  applyRunToNodes,
  canvasToPipeline,
  describeConfig,
  formatDuration,
  formatRows,
  pipelineToCanvas,
  runDurationMs,
  useBackendSession,
  useCreateStarterPipeline,
  useDataSources,
  usePipeline,
  usePipelineRuns,
  usePipelines,
  useRunPipeline,
  missingSettings,
  useSavePipeline,
  useUpdatePipelineMeta,
  warehouseTableFor,
} from "../../hooks";
import { NODE_HEIGHT, NODE_WIDTH, layeredLayout, validateGraph, type Point } from "../../layout";
import type { DataSource, PipelineDetail as PipelineDetailModel, Run } from "../../types";
import { NodePalette } from "./node-palette";
import { NodeInspector } from "./node-inspector";
import { InsertNodeDialog } from "./insert-node-dialog";
import { PipelineGraph } from "./pipeline-graph";
import { PipelineDetailsPanel } from "./pipeline-details-panel";
import { PipelineFlowColumns } from "./pipeline-flow-columns";
import { PipelineLegend } from "./pipeline-legend";
import { PipelineRunRail, type RunPhase } from "./pipeline-run-rail";
import { ShareDialog, DeployDialog } from "./pipeline-dialogs";
import {
  AlertsPanel,
  DataPreviewPanel,
  LogsPanel,
  MetricsPanel,
  RunHistoryPanel,
} from "./pipeline-bottom-panels";

/** How long the editor waits after the last change before saving the graph. */
const GRAPH_SAVE_DEBOUNCE_MS = 900;
/** Gap between a node and the one appended after it — matches the layout engine. */
const APPEND_GAP = 96;

/** Node type used for a node added via a column's "+ Add", by category. */
const defaultNodeTypeFor: Record<NodeCategory, string> = {
  source: "source",
  ingestion: "custom",
  transform: "transform",
  quality: "quality_check",
  storage: "warehouse_load",
  consumption: "custom",
  utility: "custom",
};

function BeltState({
  icon: Icon,
  title,
  body,
  action,
}: {
  icon: LucideIcon;
  title: string;
  body: string;
  action?: React.ReactNode;
}) {
  return (
    <section className="orion-panel grid min-h-[360px] flex-1 place-items-center p-5 text-center">
      <div className="flex max-w-md flex-col items-center gap-3">
        <span className="grid h-10 w-10 place-items-center rounded-full bg-primary/12 text-primary">
          <Icon className="h-5 w-5" />
        </span>
        <p className="text-sm font-semibold text-foreground">{title}</p>
        <p className="text-xs leading-relaxed text-muted-foreground">{body}</p>
        {action}
      </div>
    </section>
  );
}

/**
 * Resolves the session and the pipeline to edit, then hands the editor a
 * fully loaded one. Everything below this point is real: the graph, its runs
 * and every edit go through the Data Belt API.
 */
export function PipelineDetail({ id }: { id?: string }) {
  const { hydrated, signedIn } = useBackendSession();
  const pipelines = usePipelines();
  const sources = useDataSources();
  const [openId, setOpenId] = useState<string | null>(null);

  const list = pipelines.data?.items ?? [];
  // The one in the address, unless the address names none that exists.
  const activeId = openId ?? (list.some((item) => item.id === id) ? id! : (list[0]?.id ?? null));
  const detail = usePipeline(activeId);
  const createStarter = useCreateStarterPipeline();

  if (!hydrated) {
    return <SkeletonCard className="min-h-[300px] flex-1" lines={6} />;
  }

  if (!signedIn) {
    return (
      <BeltState
        icon={LogIn}
        title="Sign in to open the pipeline editor"
        body="Pipelines live in your workspace on the Data Belt API. Sign in with the account created by `make bootstrap`."
        action={
          <Link
            href="/login"
            className="orion-add-widget flex h-9 items-center gap-2 rounded-lg px-3.5 text-sm font-semibold"
          >
            Sign in
          </Link>
        }
      />
    );
  }

  const failure = pipelines.error ?? detail.error;
  if (failure) {
    return (
      <BeltState
        icon={AlertTriangle}
        title="Could not reach the Data Belt API"
        body={failure.message}
        action={
          <button
            type="button"
            onClick={() => {
              void pipelines.refetch();
              void detail.refetch();
            }}
            className="orion-glass-control h-9 rounded-lg px-3.5 text-sm text-foreground"
          >
            Retry
          </button>
        }
      />
    );
  }

  if (pipelines.isPending || (activeId !== null && detail.isPending)) {
    return (
      <SkeletonCard className="min-h-[300px] flex-1" lines={6} />
    );
  }

  if (!activeId || !detail.data) {
    const firstSource = sources.data?.items[0]?.id ?? null;
    return (
      <BeltState
        icon={Database}
        title="No pipelines yet"
        body={
          firstSource
            ? "Create a starter pipeline wired to your first data source, then build it out on the canvas."
            : "Create a pipeline to start. Register a data source first if you want its source node connected."
        }
        action={
          <button
            type="button"
            disabled={createStarter.isPending}
            onClick={() =>
              createStarter.mutate(
                { name: `Pipeline ${new Date().toLocaleDateString()}`, sourceId: firstSource },
                {
                  onSuccess: (created) => {
                    setOpenId(created.id);
                    toast.success("Pipeline created");
                  },
                  onError: (error) =>
                    toast.error("Could not create pipeline", { description: error.message }),
                },
              )
            }
            className="orion-add-widget flex h-9 items-center gap-2 rounded-lg px-3.5 text-sm font-semibold disabled:opacity-60"
          >
            {createStarter.isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Plus className="h-4 w-4" />
            )}
            Create pipeline
          </button>
        }
      />
    );
  }

  return (
    <PipelineEditor
      key={detail.data.id}
      pipeline={detail.data}
      dataSources={sources.data?.items ?? []}
      onSwitch={setOpenId}
      options={list.map((item) => ({ id: item.id, name: item.name }))}
    />
  );
}

function PipelineEditor({
  pipeline,
  dataSources,
  onSwitch,
  options,
}: {
  pipeline: PipelineDetailModel;
  dataSources: DataSource[];
  onSwitch: (id: string) => void;
  options: { id: string; name: string }[];
}) {
  const saveGraph = useSavePipeline(pipeline.id);
  const updateMeta = useUpdatePipelineMeta(pipeline.id);
  const runMutation = useRunPipeline(pipeline.id);
  const runsQuery = usePipelineRuns(pipeline.id);
  const runs: Run[] = runsQuery.items;

  // ── graph state ──────────────────────────────────────────────────────
  // Seeded once from the API; the editor then owns it and pushes changes
  // back, debounced, rather than re-reading the server on every keystroke.
  const [initial] = useState(() => pipelineToCanvas(pipeline));
  const [nodes, setNodes] = useState<CanvasNode[]>(initial.nodes);
  const [edges, setEdges] = useState<[string, string][]>(initial.edges);
  const [positions, setPositions] = useState<Record<string, Point>>(() =>
    Object.keys(initial.positions).length > 0
      ? initial.positions
      : Object.fromEntries(layeredLayout(initial.nodes, initial.edges)),
  );
  const [selectedId, setSelectedId] = useState(() => initial.nodes[0]?.id ?? "");
  // Each node's executor configuration, keyed by node key. Held here rather
  // than read from `pipeline` on every render so an inspector edit is
  // visible immediately, before the debounced save lands.
  const [nodeConfigs, setNodeConfigs] = useState<Record<string, Record<string, unknown>>>(() =>
    Object.fromEntries(pipeline.nodes.map((node) => [node.key, node.config])),
  );
  const [inspectorNodeId, setInspectorNodeId] = useState<string | null>(null);
  const addCounter = useRef(0);
  const dirtyRef = useRef(false);

  // ── view / chrome state ──────────────────────────────────────────────
  const [bottomTab, setBottomTab] = useState<(typeof bottomTabs)[number]>("Run History");
  const [viewMode, setViewMode] = useState<"canvas" | "list">("canvas");
  const [canvasQuery, setCanvasQuery] = useState("");
  const [paletteCollapsed, setPaletteCollapsed] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const canvasPanelRef = useRef<HTMLDivElement>(null); // the palette and canvas: both go full screen
  const resultsRef = useRef<HTMLDivElement>(null);

  const [editMode, setEditMode] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [deployOpen, setDeployOpen] = useState(false);
  // Which ＋ was pressed: a wire (insert between) or a node (append after).
  const [insertTarget, setInsertTarget] = useState<
    { kind: "edge"; from: string; to: string } | { kind: "after"; id: string } | null
  >(null);

  const latestRun = runs[0];
  const shownRun = selectedRunId ? runs.find((run) => run.id === selectedRunId) : latestRun;
  const showingLatestRun = !selectedRunId || selectedRunId === latestRun?.id;

  const issues = useMemo(() => validateGraph(nodes, edges), [nodes, edges]);
  const shownNodes = useMemo(() => applyRunToNodes(nodes, shownRun), [nodes, shownRun]);
  const inspectorNode = nodes.find((node) => node.id === inspectorNodeId) ?? null;
  const presentCategories = new Set(nodes.map((node) => node.category));

  const runPhase: RunPhase = runMutation.isPending
    ? "running"
    : shownRun?.state === "FAILED"
      ? "failed"
      : shownRun?.state === "SUCCESS"
        ? "success"
        : shownRun
          ? "running"
          : "idle";

  useEffect(() => {
    function onChange() {
      setIsFullscreen(document.fullscreenElement === canvasPanelRef.current);
    }
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  // ── persistence ──────────────────────────────────────────────────────

  useEffect(() => {
    if (!dirtyRef.current) return;
    const timer = window.setTimeout(() => {
      dirtyRef.current = false;
      saveGraph
        .mutateAsync(canvasToPipeline(nodes, edges, positions, nodeConfigs))
        .catch((error: Error) => {
          dirtyRef.current = true;
          toast.error("Could not save the pipeline", { description: error.message });
        });
    }, GRAPH_SAVE_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fire on graph changes only, not on mutation identity
  }, [nodes, edges, positions, nodeConfigs]);

  function markDirty() {
    dirtyRef.current = true;
  }

  async function flushGraph() {
    if (!dirtyRef.current) return;
    dirtyRef.current = false;
    try {
      await saveGraph.mutateAsync(canvasToPipeline(nodes, edges, positions, nodeConfigs));
    } catch (error) {
      dirtyRef.current = true;
      throw error;
    }
  }

  /* ── node mutations ────────────────────────────────────────────────── */

  /** A key the API will accept and that no existing node already uses. */
  function nextKey(prefix: string) {
    const base = prefix.replace(/[^a-z0-9_]+/gi, "_").toLowerCase();
    let key = "";
    do {
      addCounter.current += 1;
      key = `${base}_${addCounter.current}`;
    } while (nodes.some((node) => node.id === key));
    return key;
  }

  /** Right of everything, level with the last column — a predictable landing spot. */
  function endOfGraph(): Point {
    const placed = Object.values(positions);
    if (placed.length === 0) return { x: 0, y: 0 };
    const right = Math.max(...placed.map((point) => point.x));
    const column = placed.filter((point) => point.x === right);
    const middle = column.reduce((total, point) => total + point.y, 0) / column.length;
    return { x: right + NODE_WIDTH + APPEND_GAP, y: middle };
  }

  function place(node: CanvasNode, at: Point) {
    markDirty();
    setNodeConfigs((current) => ({ ...current, [node.id]: current[node.id] ?? {} }));
    setNodes((current) => [...current, node]);
    setPositions((current) => ({ ...current, [node.id]: at }));
    setSelectedId(node.id);
  }

  function nodeFrom(item: PaletteItem, key: string): CanvasNode {
    return {
      id: key,
      label: item.label,
      subtitle: "Not configured",
      category: item.category,
      nodeType: item.id,
      state: "idle",
      icon: item.icon,
    };
  }

  function addNode(item: PaletteItem) {
    place(nodeFrom(item, nextKey(item.id)), endOfGraph());
    toast.success(`${item.label} added`, {
      description: "Drag from its right handle to connect it.",
    });
  }

  /** A palette item dropped straight onto the canvas keeps where it landed. */
  function dropNode(paletteItemId: string, at: Point) {
    const item = paletteGroups
      .flatMap((group) => group.items)
      .find((entry) => entry.id === paletteItemId);
    if (!item) return;
    place(nodeFrom(item, nextKey(item.id)), at);
    toast.success(`${item.label} added`);
  }

  function addToCategory(category: NodeCategory) {
    const nodeType = defaultNodeTypeFor[category];
    place(
      {
        id: nextKey(category),
        label: categoryDefaultLabel[category],
        subtitle: "Not configured",
        category,
        nodeType,
        state: "idle",
        icon: iconForNodeType(nodeType, category),
      },
      endOfGraph(),
    );
    toast.success(`${categoryDefaultLabel[category]} added`);
  }

  function duplicateNode(id: string) {
    const source = nodes.find((node) => node.id === id);
    if (!source) return;
    const anchor = positions[id] ?? endOfGraph();
    // Directly below the original, where a copy is expected to appear.
    place(
      { ...source, id: nextKey(`${id}_copy`), label: `${source.label} copy` },
      { x: anchor.x, y: anchor.y + NODE_HEIGHT + 26 },
    );
    toast.success(`Duplicated “${source.label}”`);
  }

  function deleteNode(id: string) {
    const target = nodes.find((node) => node.id === id);
    if (!target) return;
    if (nodes.length <= 1) {
      toast.error("A pipeline needs at least one node");
      return;
    }
    markDirty();
    setNodes((current) => current.filter((node) => node.id !== id));
    setEdges((current) => current.filter(([from, to]) => from !== id && to !== id));
    setPositions((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
    if (selectedId === id) {
      const fallback = nodes.find((node) => node.id !== id);
      if (fallback) setSelectedId(fallback.id);
    }
    if (inspectorNodeId === id) setInspectorNodeId(null);
    toast.error(`Deleted “${target.label}”`, { description: "Its connections were removed too." });
  }

  function dragNode(id: string, x: number, y: number) {
    markDirty();
    setPositions((current) => ({ ...current, [id]: { x, y } }));
  }

  /** Selecting AND opening the drawer are the same gesture from a menu click. */
  function openInspector(id: string) {
    setSelectedId(id);
    setInspectorNodeId(id);
  }

  /** An inspector save goes straight to the API, not through the debounce —
   * configuration is deliberate work, and should not sit unsaved. */
  async function saveNodeConfig(key: string, config: Record<string, unknown>) {
    const merged = { ...nodeConfigs, [key]: config };
    setNodeConfigs(merged);
    // Re-derive the subtitle so the card reflects what was just configured.
    setNodes((current) =>
      current.map((node) =>
        node.id === key ? { ...node, subtitle: describeConfig(node.category, config) } : node,
      ),
    );
    dirtyRef.current = false;
    try {
      await saveGraph.mutateAsync(canvasToPipeline(nodes, edges, positions, merged));
      toast.success("Node configuration saved");
      setInspectorNodeId(null);
    } catch (error) {
      dirtyRef.current = true;
      toast.error("Could not save the node", {
        description: error instanceof Error ? error.message : "Unknown error",
      });
    }
  }

  /* ── edge mutations ────────────────────────────────────────────────── */

  function connectNodes(from: string, to: string) {
    if (from === to) return;
    markDirty();
    setEdges((current) =>
      current.some(([a, b]) => a === from && b === to) ? current : [...current, [from, to]],
    );
  }

  function disconnect(from: string, to: string) {
    markDirty();
    setEdges((current) => current.filter(([a, b]) => !(a === from && b === to)));
    toast.success("Connection removed");
  }

  /** The node picked from a ＋, wired into the place that ＋ belonged to. */
  function insertPicked(item: PaletteItem) {
    const target = insertTarget;
    setInsertTarget(null);
    if (!target) return;

    const key = nextKey(item.id);
    const node = nodeFrom(item, key);

    if (target.kind === "after") {
      const anchor = positions[target.id] ?? endOfGraph();
      place(node, { x: anchor.x + NODE_WIDTH + APPEND_GAP, y: anchor.y });
      setEdges((current) => [...current, [target.id, key] as [string, string]]);
      toast.success(`${item.label} added after this step`);
      return;
    }

    const from = positions[target.from];
    const to = positions[target.to];
    place(node, from && to ? { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 } : endOfGraph());
    // A -> B becomes A -> new -> B.
    setEdges((current) => [
      ...current.filter(([a, b]) => !(a === target.from && b === target.to)),
      [target.from, key] as [string, string],
      [key, target.to] as [string, string],
    ]);
    toast.success(`${item.label} inserted into the connection`);
  }

  function tidyLayout() {
    const laid = layeredLayout(nodes, edges);
    if (laid.size === 0) {
      toast.error("Cannot tidy this graph", {
        description: "It contains a cycle — remove the loop first.",
      });
      return;
    }
    markDirty();
    setPositions(Object.fromEntries(laid));
    toast.success("Layout tidied");
  }

  /* ── runs ──────────────────────────────────────────────────────────── */

  async function runPipeline() {
    if (runMutation.isPending) return;
    // Name the steps that can't run yet instead of failing on the server
    // with an internal error (BUG-007).
    const blocked = nodes
      .map((node) => ({ node, need: missingSettings(node.category, nodeConfigs[node.id] ?? {}) }))
      .filter((x) => x.need);
    if (blocked.length) {
      toast.error(blocked.length === 1 ? "One step isn't set up yet" : `${blocked.length} steps aren't set up yet`, {
        description: blocked.map(({ node, need }) => `${node.label}: ${need}`).join(" · "),
      });
      return;
    }
    setBottomTab("Run History");
    setSelectedRunId(null);
    try {
      // Run what is on screen: flush unsaved edits before executing.
      await flushGraph();
      const run = await runMutation.mutateAsync();
      setSelectedRunId(run.id);
      if (run.state === "SUCCESS") {
        setBottomTab("Output");
        toast.success("Run finished", {
          action: { label: "See the output", onClick: showOutput },
          description: `${formatRows(run.records_processed)} records · ${formatDuration(
            runDurationMs(run),
          )}`,
        });
      } else {
        toast.error("Run failed", { description: run.error ?? "See the run history" });
      }
    } catch (error) {
      toast.error("Run could not complete", {
        description: error instanceof Error ? error.message : "Unknown error",
      });
    }
  }

  function showOutput() {
    if (document.fullscreenElement) void document.exitFullscreen();
    setBottomTab("Output");
    window.setTimeout(() => resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 80);
  }

  /** The rail's Edit affordance jumps to the panel it actually edits. */
  function editDetails() {
    setBottomTab("Details");
    setEditMode(true);
  }

  function toggleFullscreen() {
    if (!canvasPanelRef.current) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => undefined);
    } else {
      canvasPanelRef.current.requestFullscreen?.().catch(() => {
        toast.error("Fullscreen is not available in this browser");
      });
    }
  }

  const saving = saveGraph.isPending || updateMeta.isPending;
  // In full screen the browser shows only the canvas element, so a drawer must be
  // drawn inside it to be seen.
  const onScreen = (what: ReactNode) => (isFullscreen && canvasPanelRef.current ? createPortal(what, canvasPanelRef.current) : what);

  return (
    <div className="flex min-h-full flex-col gap-3">
      {/* ── header ───────────────────────────────────────────────────── */}
      <header className="flex shrink-0 flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <nav className="flex items-center gap-1 text-xs text-muted-foreground">
            <Link href={dataBeltHref("overview")} className="hover:text-foreground">
              Data Belt
            </Link>
            <ChevronRight className="h-3 w-3" />
            <Link href={dataBeltHref("pipelines")} className="hover:text-foreground">
              Pipelines
            </Link>
            <ChevronRight className="h-3 w-3" />
            <span className="text-foreground">{pipeline.name}</span>
          </nav>

          <div className="mt-0.5 flex flex-wrap items-center gap-2">
            <h1 className="text-[22px] font-semibold leading-tight tracking-tight text-foreground">
              {pipeline.name}
            </h1>
            <span
              className={cn(
                "flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium",
                pipeline.is_active
                  ? "bg-success/12 text-success"
                  : "bg-muted-foreground/12 text-muted-foreground",
              )}
            >
              {pipeline.is_active ? "Live" : "Draft"}
            </span>
            {saving ? (
              <span className="flex items-center gap-1 text-xs text-muted-foreground">
                <Loader2 className="h-3 w-3 animate-spin" />
                Saving
              </span>
            ) : null}
          </div>
          <p className="mt-0.5 max-w-2xl text-xs text-muted-foreground">
            {pipeline.description ?? `${nodes.length} nodes · ${edges.length} connections`}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {options.length > 1 ? (
            <div className="relative">
              <button
                type="button"
                aria-expanded={switcherOpen}
                onClick={() => setSwitcherOpen((open) => !open)}
                className="orion-glass-control flex h-9 items-center gap-2 rounded-lg px-3 text-sm text-foreground"
              >
                Switch pipeline
              </button>
              {switcherOpen ? (
                <>
                  <button
                    type="button"
                    aria-label="Close pipeline picker"
                    onClick={() => setSwitcherOpen(false)}
                    className="fixed inset-0 z-30 cursor-default"
                  />
                  <div className="neon-panel absolute right-0 top-11 z-40 w-56 rounded-xl p-1.5">
                    {options.map((option) => (
                      <button
                        key={option.id}
                        type="button"
                        onClick={() => {
                          onSwitch(option.id);
                          setSwitcherOpen(false);
                        }}
                        className={cn(
                          "block w-full truncate rounded-lg px-2.5 py-2 text-left text-sm transition hover:bg-foreground/[0.06]",
                          option.id === pipeline.id
                            ? "text-primary"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {option.name}
                      </button>
                    ))}
                  </div>
                </>
              ) : null}
            </div>
          ) : null}

          <button
            type="button"
            onClick={() => setShareOpen(true)}
            className="orion-glass-control flex h-9 items-center gap-2 rounded-lg px-3 text-sm text-foreground"
          >
            <Share2 className="h-3.5 w-3.5" />
            Share
          </button>

          <button
            type="button"
            onClick={runPipeline}
            disabled={runMutation.isPending}
            className="orion-glass-control flex h-9 items-center gap-2 rounded-lg px-3 text-sm text-foreground disabled:opacity-60"
          >
            {runMutation.isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Play className="h-3.5 w-3.5" />
            )}
            {runMutation.isPending ? "Running" : "Test Run"}
          </button>

          <button
            type="button"
            onClick={() => setDeployOpen(true)}
            className="orion-add-widget flex h-9 items-center gap-2 rounded-lg px-3.5 text-sm font-semibold transition hover:brightness-110 active:scale-[0.98]"
          >
            <Rocket className="h-4 w-4" />
            {pipeline.is_active ? "Deploy again" : "Deploy"}
          </button>
        </div>
      </header>

      {/* ── run history + the run currently on the canvas ─────────────── */}
      <PipelineRunRail
        runs={runs}
        selectedRunId={shownRun?.id ?? null}
        onSelectRun={setSelectedRunId}
        phase={runPhase}
        run={shownRun}
        onEdit={editDetails}
      />

        <>
          {/* The canvas is sized to the screen, not to its contents: 100dvh
              less the chrome above it (72px top bar, header, run rail, tabs
              and gaps ≈ 280px) leaves it filling exactly what is left, plus
              ~40px so the panel below peeks in and shows there is more to
              scroll to. Clamped so it stays usable on a short laptop and
              does not become a wasteland on a tall desktop. */}
          <div
            ref={canvasPanelRef}
            className={cn(
              "flex h-[clamp(300px,calc(100dvh-320px),700px)] shrink-0 gap-3",
              isFullscreen && "!h-full bg-background p-3",
            )}
          >
            <NodePalette
              onAdd={addNode}
              collapsed={paletteCollapsed}
              onToggleCollapsed={() => setPaletteCollapsed((value) => !value)}
            />

            {/* Canvas owns the full remaining width — configuring a node opens
                a drawer instead of permanently reserving a third column for
                it, which is what was squeezing the graph narrow. */}
            <section className="flex min-h-0 min-w-0 flex-1 flex-col">
              <div className="orion-panel flex min-h-0 flex-1 flex-col overflow-hidden">
                <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border px-3 py-2">
                  {viewMode === "list" ? (
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-foreground">
                        Your Data Flow
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        Visualize and manage how your data moves from source to insights.
                      </p>
                    </div>
                  ) : (
                    <div className="orion-glass-control flex h-8 min-w-0 max-w-[220px] flex-1 items-center gap-1.5 rounded-lg px-2.5">
                      <Search className="h-3 w-3 shrink-0 text-muted-foreground" />
                      <input
                        value={canvasQuery}
                        onChange={(event) => setCanvasQuery(event.target.value)}
                        placeholder="Search nodes..."
                        className="min-w-0 flex-1 bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground"
                      />
                    </div>
                  )}

                  <div className="ml-auto flex items-center gap-1">
                    {/* Zoom, fit, tidy and the grid toggle sit on the canvas
                        itself, where the thing they act on is. */}
                    {!showingLatestRun && shownRun ? (
                      <button
                        type="button"
                        onClick={() => setSelectedRunId(null)}
                        title="Back to the latest run"
                        className="orion-glass-control mr-1 flex h-7 items-center gap-1.5 rounded-md px-2 text-xs text-foreground"
                      >
                        <History className="h-3 w-3 text-muted-foreground" />
                        Showing #{shownRun.id.slice(0, 8).toUpperCase()}
                        <span className="text-primary">· Latest</span>
                      </button>
                    ) : null}
                    {isFullscreen ? (
                      <>
                        {shownRun ? (
                          <span role="status" className="mr-1 text-xs text-muted-foreground">
                            {runMutation.isPending ? "Running…" : shownRun.state === "SUCCESS" ? `Finished: ${formatRows(shownRun.records_processed)} records` : shownRun.state === "FAILED" ? "The last run failed" : "Running…"}
                          </span>
                        ) : null}
                        <button
                          type="button"
                          onClick={runPipeline}
                          disabled={runMutation.isPending}
                          className="orion-add-widget mr-1 flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold disabled:opacity-60"
                        >
                          {runMutation.isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : <Play className="h-3 w-3" />}
                          Run
                        </button>
                      </>
                    ) : null}
                    <button
                      type="button"
                      title={isFullscreen ? "Exit full screen" : "Full screen"}
                      aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
                      onClick={toggleFullscreen}
                      className="grid h-7 w-7 place-items-center rounded-md text-muted-foreground transition hover:bg-foreground/[0.08] hover:text-foreground"
                    >
                      {isFullscreen ? (
                        <Minimize className="h-3.5 w-3.5" />
                      ) : (
                        <Maximize className="h-3.5 w-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode((mode) => (mode === "canvas" ? "list" : "canvas"))}
                      className="orion-glass-control flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs text-foreground"
                    >
                      <List className="h-3 w-3" />
                      {viewMode === "canvas" ? "View as List" : "View as Canvas"}
                    </button>
                  </div>
                </div>

                {viewMode === "canvas" ? (
                  <>
                    <PipelineGraph
                      nodes={shownNodes}
                      edges={edges}
                      positions={positions}
                      selectedId={selectedId}
                      searchQuery={canvasQuery}
                      issues={issues}
                      onSelect={setSelectedId}
                      onMoveNode={dragNode}
                      onConnectNodes={connectNodes}
                      onDisconnect={disconnect}
                      onInsertOnEdge={(from, to) => setInsertTarget({ kind: "edge", from, to })}
                      onAppendAfter={(id) => setInsertTarget({ kind: "after", id })}
                      onConfigure={openInspector}
                      onDuplicate={duplicateNode}
                      onDelete={deleteNode}
                      onDropItem={dropNode}
                      onTidy={tidyLayout}
                      fitKey={`${isFullscreen}-${paletteCollapsed}-${nodes.length}`}
                    />
                    <div className="flex shrink-0 flex-wrap items-center gap-3 border-t border-border px-3 py-2">
                      <span className="text-xs text-muted-foreground">
                        Drag from a dot to connect. Point at a line to add a step inside it.
                      </span>
                      <PipelineLegend
                        present={presentCategories}
                        className="ml-auto flex flex-wrap items-center gap-3"
                      />
                    </div>
                  </>
                ) : (
                  <PipelineFlowColumns
                    nodes={shownNodes}
                    selectedId={selectedId}
                    onSelect={setSelectedId}
                    onConfigure={openInspector}
                    onDuplicate={duplicateNode}
                    onDelete={deleteNode}
                    onAddToCategory={addToCategory}
                  />
                )}
              </div>
            </section>
          </div>

          {/* ── below the canvas ──────────────────────────────────────────
              A sibling of the canvas row, not a child of it, so it keeps its
              natural height: run history gets its whole table rather than a
              260px window onto it. */}
          <div ref={resultsRef} className="orion-panel flex shrink-0 flex-col overflow-hidden">
            <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-border px-2">
              {bottomTabs.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setBottomTab(item)}
                  className={cn(
                    "border-b-2 px-2.5 py-2 text-xs font-medium transition",
                    bottomTab === item
                      ? "border-primary text-primary"
                      : "border-transparent text-muted-foreground hover:text-foreground",
                  )}
                >
                  {item}
                </button>
              ))}
              <Link
                href={dataBeltHref("monitoring")}
                className="ml-auto pr-1 text-xs text-primary transition hover:text-primary/80"
              >
                View all runs
              </Link>
            </div>

            <div>
              {bottomTab === "Run History" ? (
                <RunHistoryPanel
                  runs={runs}
                  pipelineName={pipeline.name}
                  selectedRunId={shownRun?.id ?? null}
                  onSelectRun={setSelectedRunId}
                />
              ) : null}
              {bottomTab === "Logs" ? <LogsPanel runId={shownRun?.id ?? null} /> : null}
              {bottomTab === "Output" ? (
                <DataPreviewPanel table={warehouseTableFor(pipeline)} />
              ) : null}
              {bottomTab === "Metrics" ? <MetricsPanel runs={runs} /> : null}
              {bottomTab === "Alerts" ? <AlertsPanel /> : null}
              {bottomTab === "Details" ? (
                <PipelineDetailsPanel
                  pipeline={pipeline}
                  editMode={editMode}
                  saving={updateMeta.isPending}
                  onToggleEdit={() => setEditMode((value) => !value)}
                  onSave={(input) =>
                    updateMeta.mutate(input, {
                      onSuccess: () => {
                        setEditMode(false);
                        toast.success("Pipeline updated");
                      },
                      onError: (error) =>
                        toast.error("Could not update pipeline", { description: error.message }),
                    })
                  }
                  onToggleActive={(is_active) =>
                    updateMeta.mutate(
                      { is_active },
                      {
                        onError: (error) =>
                          toast.error("Could not change status", { description: error.message }),
                      },
                    )
                  }
                />
              ) : null}
            </div>
          </div>
        </>

      {/* ── node inspector drawer ───────────────────────────────────────── */}
      {inspectorNode ? onScreen(
        <>
          <button
            type="button"
            aria-label="Close inspector"
            onClick={() => setInspectorNodeId(null)}
            className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm"
          />
          <div className="fixed bottom-4 right-4 top-4 z-50 flex">
            <NodeInspector
              key={inspectorNode.id}
              node={inspectorNode}
              config={nodeConfigs[inspectorNode.id] ?? {}}
              dataSources={dataSources}
              saving={saveGraph.isPending}
              onSave={(config) => void saveNodeConfig(inspectorNode.id, config)}
              onClose={() => setInspectorNodeId(null)}
            />
          </div>
        </>,
      ) : null}

      {insertTarget ? onScreen(
        <InsertNodeDialog
          title={insertTarget.kind === "edge" ? "Insert a step" : "Add the next step"}
          subtitle={
            insertTarget.kind === "edge"
              ? "It is wired into this connection, between the two steps it joins."
              : "It is added to the right and wired up automatically."
          }
          onPick={insertPicked}
          onClose={() => setInsertTarget(null)}
        />,
      ) : null}

      {shareOpen ? (
        <ShareDialog pipelineId={pipeline.id} pipelineName={pipeline.name} onClose={() => setShareOpen(false)} />
      ) : null}
      {deployOpen ? (
        <DeployDialog
          pipelineName={pipeline.name}
          version={pipeline.is_active ? "Active" : "Draft"}
          onClose={() => setDeployOpen(false)}
          onDeployed={() =>
            updateMeta.mutate(
              { is_active: true },
              {
                onSuccess: () => {
                  setDeployOpen(false);
                  void runPipeline().then(showOutput);
                },
                onError: (error) =>
                  toast.error("Could not activate", { description: error.message }),
              },
            )
          }
        />
      ) : null}
    </div>
  );
}
