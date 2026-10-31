"use client";

/**
 * Lineage as left-to-right columns: each node sits one column after the
 * furthest thing that feeds it. Every edge comes from the API's lineage graph
 * (written by the registry / lakehouse / warehouse as they act), so nothing
 * here is inferred. Nodes link to the page that owns them.
 */

import Link from "next/link";
import { ArrowRight, Boxes, Database, FileUp, Layers, Network } from "lucide-react";

import { cn } from "@/shared/lib/utils";
import type { LineageGraph, LineageNode } from "../api";
import { dataBeltHref } from "../constants/sections";

const KIND: Record<string, { icon: typeof Layers; label: string; tone: string }> = {
  source: { icon: FileUp, label: "Source", tone: "border-slate-400/30 text-slate-200" },
  schema: { icon: Layers, label: "Schema", tone: "border-violet-400/35 text-violet-200" },
  lakehouse_table: { icon: Boxes, label: "Lakehouse", tone: "border-sky-400/35 text-sky-200" },
  warehouse_relation: { icon: Database, label: "Warehouse", tone: "border-emerald-400/35 text-emerald-200" },
};

const LAYER_TONE: Record<string, string> = {
  bronze: "border-amber-600/40 text-amber-200",
  silver: "border-slate-300/40 text-slate-100",
  gold: "border-yellow-400/45 text-yellow-200",
};

function hrefFor(n: LineageNode): string | null {
  if (n.kind === "schema") return `${dataBeltHref("schema-registry")}?schema=${n.ref}`;
  if (n.kind === "lakehouse_table") return `${dataBeltHref("lakehouse")}?table=${n.ref}`;
  if (n.kind === "warehouse_relation") return `${dataBeltHref("warehouse")}?relation=${encodeURIComponent(n.ref)}`;
  return null;
}

function columns(graph: LineageGraph): LineageNode[][] {
  const depth = new Map<string, number>(graph.nodes.map((n) => [n.id, 0]));
  // longest-path layering; the graph is a DAG, bounded by node count
  for (let i = 0; i < graph.nodes.length; i++) {
    let moved = false;
    for (const e of graph.edges) {
      const d = (depth.get(e.from) ?? 0) + 1;
      if (d > (depth.get(e.to) ?? 0)) {
        depth.set(e.to, d);
        moved = true;
      }
    }
    if (!moved) break;
  }
  const out: LineageNode[][] = [];
  for (const n of graph.nodes) (out[depth.get(n.id) ?? 0] ??= []).push(n);
  return out.filter(Boolean);
}

function Chip({ node }: { node: LineageNode }) {
  const meta = KIND[node.kind] ?? { icon: Network, label: node.kind, tone: "border-border text-foreground" };
  const layer = node.kind === "lakehouse_table" ? node.label?.split(" · ").pop() : undefined;
  const tone = layer && LAYER_TONE[layer] ? LAYER_TONE[layer] : meta.tone;
  const Icon = meta.icon;
  const body = (
    <span
      className={cn(
        "flex min-w-[150px] max-w-[230px] flex-col gap-0.5 rounded-lg border bg-foreground/[0.03] px-2.5 py-1.5 transition",
        tone,
        node.root && "ring-1 ring-primary/70",
      )}
    >
      <span className="flex items-center gap-1 text-[9px] font-semibold uppercase tracking-[.1em] opacity-80">
        <Icon className="h-3 w-3" /> {layer ? `${meta.label} · ${layer}` : meta.label}
      </span>
      <span className="truncate font-mono text-[11px]" title={node.label ?? node.ref}>
        {(layer ? node.label?.replace(` · ${layer}`, "") : node.label) ?? node.ref}
      </span>
    </span>
  );
  const href = hrefFor(node);
  return href && !node.root ? (
    <Link href={href} className="hover:brightness-125">
      {body}
    </Link>
  ) : (
    body
  );
}

export function LineageFlow({ graph, empty }: { graph: LineageGraph | undefined; empty?: string }) {
  if (!graph || graph.edges.length === 0) {
    return <p className="text-[11px] text-muted-foreground">{empty ?? "No lineage recorded yet."}</p>;
  }
  const cols = columns(graph);
  return (
    <div className="overflow-x-auto pb-1">
      <div className="flex min-w-max items-center gap-2">
        {cols.map((col, i) => (
          <div key={i} className="flex items-center gap-2">
            {i > 0 ? <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" /> : null}
            <div className="flex flex-col gap-1.5">
              {col.map((n) => (
                <Chip key={n.id} node={n} />
              ))}
            </div>
          </div>
        ))}
      </div>
      {graph.truncated ? <p className="mt-1 text-[10px] text-amber-300">Showing the first 200 nodes.</p> : null}
    </div>
  );
}
