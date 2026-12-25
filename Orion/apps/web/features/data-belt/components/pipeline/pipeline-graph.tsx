"use client";

import { memo, useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Copy,
  Hand,
  LayoutGrid,
  MousePointer2,
  Plus,
  Scan,
  Settings2,
  Trash2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  Background,
  BackgroundVariant,
  BaseEdge,
  EdgeLabelRenderer,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  getSmoothStepPath,
  useNodesState,
  type Connection,
  type Edge as FlowEdge,
  type EdgeProps,
  type Node as FlowNode,
  type NodeProps,
  type ReactFlowInstance,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";

import { cn } from "@/shared/lib/utils";
import {
  categoryMeta,
  nodeStateMeta,
  type CanvasNode,
} from "../../constants/pipeline";
import { NODE_HEIGHT, NODE_WIDTH, type GraphIssue, type IssueLevel, type Point } from "../../layout";

/**
 * The pipeline authoring canvas.
 *
 * Built on React Flow — the same engine as the CRM automations builder — so
 * the two node canvases in this app behave identically: drag to connect,
 * drag from the palette to drop, scroll to pan, pinch to zoom.
 *
 * Two interactions are borrowed from n8n because they are what make a graph
 * editable rather than merely viewable: hovering a wire reveals a ＋ that
 * inserts a step *into* that connection, and every node carries a ＋ on its
 * output handle that appends the next step already wired up. Without those,
 * adding a node in the middle of a built pipeline means deleting and
 * re-drawing two edges by hand.
 */

/* ── node ─────────────────────────────────────────────────────────────────── */

type PipelineNodeData = Record<string, unknown> & {
  node: CanvasNode;
  dimmed: boolean;
  issue: IssueLevel | null;
  onConfigure: (id: string) => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
  onAppendAfter: (id: string) => void;
};
type PipelineFlowNode = FlowNode<PipelineNodeData, "pipeline">;

/** "12.4M rows · 2m 18s" reads as two facts: what the step produced, and how long it took. */
function splitStatus(statusLine: string) {
  const [metric, duration] = statusLine.split(" · ");
  return { metric, duration };
}

function PipelineNodeCard({ data, selected }: NodeProps<PipelineFlowNode>) {
  const { node, dimmed, issue, onConfigure, onDuplicate, onDelete, onAppendAfter } = data;
  const Icon = node.icon;
  const tone = categoryMeta[node.category].tone;
  const state = nodeStateMeta[node.state];
  const handleClass =
    "!h-3 !w-3 !border-2 !border-popover !bg-muted-foreground transition-transform hover:!scale-150 hover:!bg-primary";

  return (
    <div
      className={cn(
        "group relative transition-opacity",
        dimmed && "opacity-20",
      )}
      style={{ width: NODE_WIDTH, height: NODE_HEIGHT }}
    >
      <Handle
        type="target"
        position={Position.Left}
        className={handleClass}
        aria-label={`Connect into ${node.label}`}
      />

      <article
        className={cn(
          "flex h-full w-full cursor-grab select-none flex-col justify-center gap-1.5 rounded-xl border px-3 py-2 text-left transition-[border-color,box-shadow] duration-150 active:cursor-grabbing",
          selected ? "border-primary/70 ring-1 ring-primary/40" : "border-[var(--node-edge)] hover:border-[var(--node-edge-strong)]",
          issue === "error" && !selected && "border-destructive/60",
          node.state === "running" && "animate-pulse ring-1 ring-info/50",
        )}
        // The card is the theme's own surface with a wash of the step's colour
        // (blue for a source, green for quality...), so it reads in the light
        // theme and still says what kind of step it is.
        style={{
          backgroundColor: `color-mix(in srgb, ${tone} 9%, var(--color-popover))`,
          boxShadow: "0 1px 2px rgba(16, 24, 40, 0.06), 0 10px 24px -14px rgba(0, 0, 0, 0.45)",
          ["--node-edge" as string]: `color-mix(in srgb, ${tone} 38%, var(--color-border))`,
          ["--node-edge-strong" as string]: `color-mix(in srgb, ${tone} 70%, var(--color-border))`,
        }}
      >
        <span className="flex items-center gap-2.5">
          <span
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg"
            style={{ backgroundColor: `${tone}1f`, color: tone }}
          >
            <Icon className="h-4 w-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold leading-tight text-foreground">
              {node.label}
            </span>
            <span className="block truncate text-xs leading-tight text-muted-foreground">
              {node.subtitle}
            </span>
          </span>
          {issue ? (
            <AlertTriangle
              className={cn(
                "h-3.5 w-3.5 shrink-0",
                issue === "error" ? "text-destructive" : "text-warning",
              )}
              aria-label={issue === "error" ? "Has an error" : "Has a warning"}
            />
          ) : null}
        </span>

        {/* A processing step reports what it produced; everything else reports
            the state it is in. */}
        {node.statusLine ? (
          (() => {
            const { metric, duration } = splitStatus(node.statusLine);
            return (
              <span className="flex items-center justify-between gap-1.5 text-xs">
                <span className="flex min-w-0 items-center gap-1 truncate text-success">
                  <CheckCircle2 className="h-3 w-3 shrink-0" />
                  {metric}
                </span>
                {duration ? (
                  <span className="flex shrink-0 items-center gap-1 text-muted-foreground">
                    <Clock className="h-3 w-3" />
                    {duration}
                  </span>
                ) : null}
              </span>
            );
          })()
        ) : (
          <span className={cn("flex items-center gap-1.5 truncate text-xs", state.textClass)}>
            <span className={cn("h-2 w-2 shrink-0 rounded-full", state.dotClass)} />
            {state.label}
          </span>
        )}
      </article>

      {/* Hover actions. Absolute so they never change the card's geometry,
          which the layout engine depends on. */}
      <div className="absolute -top-2.5 right-1 flex items-center gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
        {[
          { icon: Settings2, label: "Configure", run: () => onConfigure(node.id) },
          { icon: Copy, label: "Duplicate", run: () => onDuplicate(node.id) },
          { icon: Trash2, label: "Delete", run: () => onDelete(node.id), danger: true },
        ].map(({ icon: ActionIcon, label, run, danger }) => (
          <button
            key={label}
            type="button"
            title={label}
            aria-label={`${label} ${node.label}`}
            onClick={(event) => {
              event.stopPropagation();
              run();
            }}
            className={cn(
              "nodrag grid h-6 w-6 place-items-center rounded-md border border-border bg-popover text-muted-foreground transition hover:text-foreground",
              danger ? "hover:border-destructive/60 hover:text-destructive" : "hover:border-primary/50",
            )}
          >
            <ActionIcon className="h-3 w-3" />
          </button>
        ))}
      </div>

      <Handle
        type="source"
        position={Position.Right}
        className={handleClass}
        aria-label={`Connect from ${node.label}`}
      />

      {/* Append-after: the fast path for building a chain left to right. */}
      <button
        type="button"
        title="Add next step"
        aria-label={`Add a step after ${node.label}`}
        onClick={(event) => {
          event.stopPropagation();
          onAppendAfter(node.id);
        }}
        className="nodrag absolute -right-8 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-full border border-dashed border-border bg-popover text-muted-foreground opacity-0 transition hover:border-primary hover:text-primary group-hover:opacity-100"
      >
        <Plus className="h-3 w-3" />
      </button>
    </div>
  );
}

const pipelineNodeTypes = { pipeline: memo(PipelineNodeCard) };

/* ── edge ─────────────────────────────────────────────────────────────────── */

type InsertEdgeData = Record<string, unknown> & {
  tone: string;
  dimmed: boolean;
  hovered: boolean;
  onInsert: () => void;
  onDelete: () => void;
};
type PipelineFlowEdge = FlowEdge<InsertEdgeData, "insertable">;

function InsertableEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  markerEnd,
  data,
}: EdgeProps<PipelineFlowEdge>) {
  const [path, labelX, labelY] = getSmoothStepPath({
    borderRadius: 16,
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
  });
  const tone = data?.tone ?? "#94a3b8";
  const hovered = data?.hovered ?? false;

  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        style={{
          stroke: tone,
          strokeWidth: hovered ? 2.5 : 1.75,
          strokeOpacity: data?.dimmed ? 0.12 : hovered ? 1 : 0.6,
          transition: "stroke-opacity 150ms, stroke-width 150ms",
        }}
      />
      {hovered ? (
        <EdgeLabelRenderer>
          <div
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
            className="nodrag nopan pointer-events-auto absolute flex items-center gap-1"
          >
            <button
              type="button"
              title="Insert a step here"
              aria-label="Insert a step into this connection"
              onClick={data?.onInsert}
              className="grid h-5 w-5 place-items-center rounded-full border border-border bg-popover text-muted-foreground shadow-md transition hover:border-primary hover:text-primary"
            >
              <Plus className="h-3 w-3" />
            </button>
            <button
              type="button"
              title="Remove this connection"
              aria-label="Remove this connection"
              onClick={data?.onDelete}
              className="grid h-5 w-5 place-items-center rounded-full border border-border bg-popover text-muted-foreground shadow-md transition hover:border-destructive/60 hover:text-destructive"
            >
              <Trash2 className="h-2.5 w-2.5" />
            </button>
          </div>
        </EdgeLabelRenderer>
      ) : null}
    </>
  );
}

const pipelineEdgeTypes = { insertable: InsertableEdge };

/* ── canvas ───────────────────────────────────────────────────────────────── */

const ZOOM_STEP = 1.25;

export function PipelineGraph({
  nodes,
  edges,
  positions,
  selectedId,
  searchQuery,
  issues,
  onSelect,
  onMoveNode,
  onConnectNodes,
  onDisconnect,
  onInsertOnEdge,
  onAppendAfter,
  onConfigure,
  onDuplicate,
  onDelete,
  onDropItem,
  onTidy,
  fitKey,
}: {
  nodes: CanvasNode[];
  edges: [string, string][];
  positions: Record<string, Point>;
  selectedId: string;
  searchQuery: string;
  issues: GraphIssue[];
  onSelect: (id: string) => void;
  onMoveNode: (id: string, x: number, y: number) => void;
  onConnectNodes: (from: string, to: string) => void;
  onDisconnect: (from: string, to: string) => void;
  onInsertOnEdge: (from: string, to: string) => void;
  onAppendAfter: (id: string) => void;
  onConfigure: (id: string) => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
  /** A palette item dropped onto the canvas, with canvas-space coordinates. */
  onDropItem: (paletteItemId: string, at: Point) => void;
  onTidy: () => void;
  /** Changes when the canvas is resized (full screen): show everything again. */
  fitKey: string;
}) {
  const [flow, setFlow] = useState<ReactFlowInstance<PipelineFlowNode, PipelineFlowEdge> | null>(null);
  const [zoom, setZoom] = useState(1);
  const [tool, setTool] = useState<"pan" | "select">("pan");
  const [showGrid, setShowGrid] = useState(true);
  const [hoveredEdge, setHoveredEdge] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const query = searchQuery.trim().toLowerCase();
  const matches = useCallback(
    (node: CanvasNode) =>
      query === "" ||
      node.label.toLowerCase().includes(query) ||
      node.subtitle.toLowerCase().includes(query) ||
      categoryMeta[node.category].label.toLowerCase().includes(query),
    [query],
  );

  const issueByNode = useMemo(() => {
    const map = new Map<string, IssueLevel>();
    for (const issue of issues) {
      if (!issue.nodeId) continue;
      // An error outranks a warning on the same node.
      if (issue.level === "error" || !map.has(issue.nodeId)) map.set(issue.nodeId, issue.level);
    }
    return map;
  }, [issues]);

  const drawn = useMemo<PipelineFlowNode[]>(
    () =>
      nodes.map((node) => ({
        id: node.id,
        type: "pipeline" as const,
        position: positions[node.id] ?? { x: 0, y: 0 },
        selected: node.id === selectedId,
        data: {
          node,
          dimmed: !matches(node),
          issue: issueByNode.get(node.id) ?? null,
          onConfigure,
          onDuplicate,
          onDelete,
          onAppendAfter,
        },
      })),
    [nodes, positions, selectedId, matches, issueByNode, onConfigure, onDuplicate, onDelete, onAppendAfter],
  );

  // React Flow moves the cards while they are dragged; the pipeline hears once,
  // at the end. Without this a card only jumped to its place on release.
  const [flowNodes, setFlowNodes, onFlowNodes] = useNodesState<PipelineFlowNode>([]);
  useEffect(() => setFlowNodes((now) => {
    const sizes = new Map(now.map((node) => [node.id, node.measured]));
    return drawn.map((node) => ({ ...node, measured: sizes.get(node.id) }));
  }), [drawn, setFlowNodes]);
  useEffect(() => {
    const t = window.setTimeout(() => void flow?.fitView({ padding: 0.2, minZoom: 0.35, maxZoom: 1.1, duration: 300 }), 120);
    return () => window.clearTimeout(t);
  }, [flow, fitKey]);

  const flowEdges = useMemo<PipelineFlowEdge[]>(() => {
    const byId = new Map(nodes.map((node) => [node.id, node]));
    return edges.map(([from, to]) => {
      const source = byId.get(from);
      // Wires inherit their source's colour, so five sources feeding one
      // ingestion node stay tellable apart where they converge.
      const tone = source ? categoryMeta[source.category].tone : "#94a3b8";
      const id = `${from}->${to}`;
      return {
        id,
        source: from,
        target: to,
        type: "insertable" as const,
        animated: source?.state === "running" || source?.state === "streaming",
        markerEnd: { type: MarkerType.ArrowClosed, width: 14, height: 14, color: tone },
        data: {
          tone,
          dimmed: Boolean(source && !matches(source)),
          hovered: hoveredEdge === id,
          onInsert: () => onInsertOnEdge(from, to),
          onDelete: () => onDisconnect(from, to),
        },
      };
    });
  }, [nodes, edges, hoveredEdge, matches, onInsertOnEdge, onDisconnect]);

  const stepZoom = (direction: 1 | -1) => {
    if (!flow) return;
    const next = direction === 1 ? flow.getZoom() * ZOOM_STEP : flow.getZoom() / ZOOM_STEP;
    void flow.zoomTo(Math.min(1.75, Math.max(0.2, next)), { duration: 160 });
  };

  const errors = issues.filter((issue) => issue.level === "error").length;
  const warnings = issues.length - errors;

  return (
    <div
      className="relative min-h-0 flex-1"
      onDragOver={(event) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragOver(false);
        const itemId = event.dataTransfer.getData("application/orion-palette-item");
        if (!itemId || !flow) return;
        const at = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY });
        onDropItem(itemId, { x: at.x - NODE_WIDTH / 2, y: at.y - NODE_HEIGHT / 2 });
      }}
    >
      <ReactFlow<PipelineFlowNode, PipelineFlowEdge>
        nodes={flowNodes}
        edges={flowEdges}
        nodeTypes={pipelineNodeTypes}
        edgeTypes={pipelineEdgeTypes}
        onInit={setFlow}
        onMove={(_, viewport) => setZoom(viewport.zoom)}
        onNodeClick={(_, node) => onSelect(node.id)}
        onNodeDoubleClick={(_, node) => onConfigure(node.id)}
        onNodesChange={onFlowNodes}
        onNodeDragStop={(_, __, moved) =>
          moved.forEach((node) => onMoveNode(node.id, Math.round(node.position.x / 8) * 8, Math.round(node.position.y / 8) * 8))
        }
        onEdgeMouseEnter={(_, edge) => setHoveredEdge(edge.id)}
        onEdgeMouseLeave={() => setHoveredEdge(null)}
        onConnect={(connection: Connection) => {
          if (!connection.source || !connection.target) return;
          onConnectNodes(connection.source, connection.target);
        }}
        minZoom={0.2}
        maxZoom={1.75}
        connectionRadius={32}
        panOnDrag={tool === "pan" ? true : [1, 2]}
        selectionOnDrag={tool === "select"}
        panOnScroll
        zoomOnScroll={false}
        zoomOnPinch
        zoomOnDoubleClick={false}
        autoPanOnNodeDrag
        autoPanOnConnect
        connectionLineStyle={{ stroke: "var(--c-main, #ff6b00)", strokeWidth: 2 }}
        deleteKeyCode={null}
        fitView
        fitViewOptions={{ padding: 0.2, minZoom: 0.35, maxZoom: 1.1 }}
        proOptions={{ hideAttribution: true }}
      >
        {showGrid ? (
          <Background variant={BackgroundVariant.Dots} gap={24} size={1} color="rgba(109, 117, 116,.24)" />
        ) : null}
        {nodes.length > 6 ? (
          <MiniMap
            pannable
            zoomable
            ariaLabel="Overview of the pipeline"
            nodeColor={(node) => categoryMeta[(node as PipelineFlowNode).data.node.category].tone}
            nodeBorderRadius={12}
            maskColor="color-mix(in srgb, var(--color-foreground) 14%, transparent)"
            style={{ width: 168, height: 104, background: "var(--color-popover)", border: "1px solid var(--color-border)", borderRadius: 12, overflow: "hidden" }}
          />
        ) : null}
      </ReactFlow>

      {/* ── floating toolbar ─────────────────────────────────────────────── */}
      <div className="orion-glass-control absolute bottom-3 left-3 flex items-center gap-0.5 rounded-lg p-1">
        {[
          { icon: ZoomOut, label: "Zoom out", run: () => stepZoom(-1) },
          { icon: ZoomIn, label: "Zoom in", run: () => stepZoom(1) },
        ].map(({ icon: Icon, label, run }, index) => (
          <span key={label} className="flex items-center">
            <button
              type="button"
              title={label}
              aria-label={label}
              onClick={run}
              className="grid h-6 w-6 place-items-center rounded-md text-muted-foreground transition hover:bg-foreground/[0.08] hover:text-foreground"
            >
              <Icon className="h-3.5 w-3.5" />
            </button>
            {index === 0 ? (
              <span className="w-9 text-center text-xs tabular-nums text-foreground">
                {Math.round(zoom * 100)}%
              </span>
            ) : null}
          </span>
        ))}

        <span className="mx-0.5 h-4 w-px bg-border" />

        {[
          {
            icon: Scan,
            label: "Fit to screen",
            run: () => void flow?.fitView({ padding: 0.2, duration: 220 }),
            active: false,
          },
          { icon: LayoutGrid, label: "Tidy layout", run: onTidy, active: false },
          {
            icon: tool === "pan" ? Hand : MousePointer2,
            label: tool === "pan" ? "Switch to select" : "Switch to pan",
            run: () => setTool((current) => (current === "pan" ? "select" : "pan")),
            active: tool === "select",
          },
          {
            icon: BackgroundDots,
            label: showGrid ? "Hide grid" : "Show grid",
            run: () => setShowGrid((value) => !value),
            active: showGrid,
          },
        ].map(({ icon: Icon, label, run, active }) => (
          <button
            key={label}
            type="button"
            title={label}
            aria-label={label}
            aria-pressed={active}
            onClick={run}
            className={cn(
              "grid h-6 w-6 place-items-center rounded-md transition hover:bg-foreground/[0.08] hover:text-foreground",
              active ? "text-primary" : "text-muted-foreground",
            )}
          >
            <Icon className="h-3.5 w-3.5" />
          </button>
        ))}
      </div>

      {/* ── validation ───────────────────────────────────────────────────── */}
      {issues.length > 0 ? (
        <details className="absolute right-3 top-3 z-10 w-60">
          <summary
            className={cn(
              "orion-glass-control flex cursor-pointer list-none items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium",
              errors > 0 ? "text-destructive" : "text-warning",
            )}
          >
            <AlertTriangle className="h-3 w-3" />
            {errors > 0 ? `${errors} error${errors === 1 ? "" : "s"}` : null}
            {errors > 0 && warnings > 0 ? " · " : null}
            {warnings > 0 ? `${warnings} warning${warnings === 1 ? "" : "s"}` : null}
          </summary>
          <ul className="neon-panel mt-1 flex flex-col gap-1 rounded-lg p-1.5">
            {issues.map((issue, index) => (
              <li key={`${issue.nodeId ?? "graph"}-${index}`}>
                <button
                  type="button"
                  disabled={!issue.nodeId}
                  onClick={() => issue.nodeId && onSelect(issue.nodeId)}
                  className="w-full rounded-md px-1.5 py-1 text-left text-xs leading-snug text-muted-foreground transition enabled:hover:bg-foreground/[0.06] enabled:hover:text-foreground"
                >
                  <span
                    className={cn(
                      "mr-1 inline-block h-1.5 w-1.5 rounded-full align-middle",
                      issue.level === "error" ? "bg-destructive" : "bg-warning",
                    )}
                  />
                  {issue.message}
                </button>
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      {/* ── drop hint ────────────────────────────────────────────────────── */}
      {dragOver ? (
        <div className="pointer-events-none absolute inset-3 grid place-items-center rounded-xl border-2 border-dashed border-primary/70 bg-primary/5">
          <p className="text-xs font-medium text-primary">Drop to add this step</p>
        </div>
      ) : null}

      {nodes.length === 0 ? (
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <p className="max-w-xs text-center text-xs text-muted-foreground">
            Drag a node from the palette, or click one, to start building this pipeline.
          </p>
        </div>
      ) : null}
    </div>
  );
}

/** Small inline mark for the grid toggle — lucide has no dotted-grid glyph. */
function BackgroundDots({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 14 14" className={className} fill="currentColor" aria-hidden="true">
      {[2, 7, 12].map((y) => [2, 7, 12].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.1" />))}
    </svg>
  );
}
