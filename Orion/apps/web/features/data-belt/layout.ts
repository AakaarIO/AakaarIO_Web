import type { CanvasNode } from "./constants/pipeline";

/**
 * Auto-layout for the pipeline DAG.
 *
 * The previous canvas placed a node by its *category* — a transform node
 * always sat in the transform column, even when the graph said it ran after
 * the warehouse load. That made the picture disagree with the edges.
 *
 * Here, x comes from the graph itself: a node's layer is its longest path
 * from a root, so an edge always points left-to-right and never backwards.
 * Within a layer, nodes are ordered by the average position of their
 * upstream neighbours (the barycentre heuristic), which is what keeps the
 * five source nodes from crossing their wires on the way into ingestion.
 *
 * Positions are a starting point, not a rule: the canvas stores whatever the
 * user drags, and "Tidy" runs this again.
 */

/** Card geometry — must match the node card's own width/height in `pipeline-graph.tsx`. */
export const NODE_WIDTH = 264;
export const NODE_HEIGHT = 100;
/** Horizontal gap between layers, and vertical gap between cards in a layer. */
const LAYER_GAP = 104;
const ROW_GAP = 30;
const LAYER_PITCH = NODE_WIDTH + LAYER_GAP;
const ROW_PITCH = NODE_HEIGHT + ROW_GAP;

export interface Point {
  x: number;
  y: number;
}

/**
 * Longest-path layering over a DAG.
 *
 * Returns null when the graph has a cycle — the caller keeps the current
 * positions rather than drawing something misleading, and the canvas
 * surfaces the cycle as a validation issue instead.
 */
function assignLayers(
  nodes: CanvasNode[],
  edges: [string, string][],
): Map<string, number> | null {
  const indegree = new Map(nodes.map((node) => [node.id, 0]));
  const downstream = new Map<string, string[]>(nodes.map((node) => [node.id, []]));

  for (const [from, to] of edges) {
    if (!indegree.has(from) || !indegree.has(to)) continue;
    downstream.get(from)!.push(to);
    indegree.set(to, indegree.get(to)! + 1);
  }

  const layer = new Map(nodes.map((node) => [node.id, 0]));
  // Kahn's algorithm, seeded in the graph's own node order so an unconnected
  // graph lays out in the order the user built it.
  const ready = nodes.filter((node) => indegree.get(node.id) === 0).map((node) => node.id);
  let visited = 0;

  while (ready.length > 0) {
    const id = ready.shift()!;
    visited += 1;
    for (const next of downstream.get(id)!) {
      layer.set(next, Math.max(layer.get(next)!, layer.get(id)! + 1));
      indegree.set(next, indegree.get(next)! - 1);
      if (indegree.get(next) === 0) ready.push(next);
    }
  }

  return visited === nodes.length ? layer : null;
}

/** Lay the graph out left to right. Returns an empty map for a cyclic graph. */
export function layeredLayout(
  nodes: CanvasNode[],
  edges: [string, string][],
): Map<string, Point> {
  const positions = new Map<string, Point>();
  if (nodes.length === 0) return positions;

  const layer = assignLayers(nodes, edges);
  if (layer === null) return positions;

  const upstream = new Map<string, string[]>(nodes.map((node) => [node.id, []]));
  for (const [from, to] of edges) {
    if (upstream.has(to) && upstream.has(from)) upstream.get(to)!.push(from);
  }

  const columns = new Map<number, CanvasNode[]>();
  for (const node of nodes) {
    const index = layer.get(node.id)!;
    if (!columns.has(index)) columns.set(index, []);
    columns.get(index)!.push(node);
  }

  // Left to right: each layer is ordered against the layer already placed, so
  // a node sits across from whatever feeds it.
  const rowOf = new Map<string, number>();
  for (const index of [...columns.keys()].sort((a, b) => a - b)) {
    const column = columns.get(index)!;
    const ordered = column
      .map((node, fallback) => {
        const parents = upstream
          .get(node.id)!
          .map((parent) => rowOf.get(parent))
          .filter((row): row is number => row !== undefined);
        const barycentre =
          parents.length > 0
            ? parents.reduce((total, row) => total + row, 0) / parents.length
            : fallback;
        return { node, barycentre, fallback };
      })
      .sort((a, b) => a.barycentre - b.barycentre || a.fallback - b.fallback);

    // Centre the column on y=0 so layers of different sizes stay aligned.
    const offset = ((ordered.length - 1) * ROW_PITCH) / 2;
    ordered.forEach(({ node }, row) => {
      rowOf.set(node.id, row);
      positions.set(node.id, {
        x: index * LAYER_PITCH,
        y: row * ROW_PITCH - offset,
      });
    });
  }

  return positions;
}

/** Positions for the seed graph, used before the user has dragged anything. */
export function seedPositions(
  nodes: CanvasNode[],
  edges: [string, string][],
): Record<string, Point> {
  return Object.fromEntries(layeredLayout(nodes, edges));
}

/* ── validation ──────────────────────────────────────────────────────────── */

export type IssueLevel = "error" | "warning";

export interface GraphIssue {
  nodeId: string | null;
  level: IssueLevel;
  message: string;
}

/**
 * The checks n8n runs in the background while you wire a workflow: anything
 * that would make the graph unrunnable, and anything that is merely
 * suspicious. Reported rather than blocked — a half-built pipeline is a
 * normal state to save in.
 */
export function validateGraph(nodes: CanvasNode[], edges: [string, string][]): GraphIssue[] {
  const issues: GraphIssue[] = [];
  if (nodes.length === 0) return issues;

  const hasIncoming = new Set(edges.map(([, to]) => to));
  const hasOutgoing = new Set(edges.map(([from]) => from));

  for (const node of nodes) {
    if (node.category === "utility") continue; // notes and schedules connect to nothing by design
    const connected = hasIncoming.has(node.id) || hasOutgoing.has(node.id);
    if (!connected) {
      issues.push({
        nodeId: node.id,
        level: "warning",
        message: `“${node.label}” is not connected to anything`,
      });
      continue;
    }
    if (node.category !== "source" && !hasIncoming.has(node.id)) {
      issues.push({
        nodeId: node.id,
        level: "error",
        message: `“${node.label}” has no input — it will never receive data`,
      });
    }
  }

  if (assignLayers(nodes, edges) === null) {
    issues.push({
      nodeId: null,
      level: "error",
      message: "The graph contains a cycle; a pipeline must flow one way",
    });
  }

  return issues;
}
