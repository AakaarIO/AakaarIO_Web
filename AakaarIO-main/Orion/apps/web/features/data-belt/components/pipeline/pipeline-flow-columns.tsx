"use client";

import { useState } from "react";
import { Copy, MoreVertical, Plus, Settings2, Trash2 } from "lucide-react";

import { cn } from "@/shared/lib/utils";
import {
  categoryMeta,
  categoryOrder,
  nodeStateMeta,
  type CanvasNode,
  type NodeCategory,
} from "../../constants/pipeline";
import { PipelineLegend } from "./pipeline-legend";

/** Split "12.4M rows · 2m 18s" into its volume and latency halves. */
function splitStatusLine(statusLine?: string) {
  if (!statusLine) return { volume: undefined, latency: undefined };
  const [volume, latency] = statusLine.split(" · ");
  return { volume, latency };
}

/**
 * The "Your Data Flow" view: the same nodes as the canvas, grouped into
 * columns by category instead of laid out as a graph. No connectors to draw —
 * the column order alone tells the story — but each column gets a waypoint
 * dot so the eye still reads it as one continuous flow rather than six
 * unrelated lists.
 */
export function PipelineFlowColumns({
  nodes,
  selectedId,
  onSelect,
  onConfigure,
  onDuplicate,
  onDelete,
  onAddToCategory,
}: {
  nodes: CanvasNode[];
  selectedId: string;
  onSelect: (id: string) => void;
  onConfigure: (id: string) => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
  onAddToCategory: (category: NodeCategory) => void;
}) {
  const [showVolume, setShowVolume] = useState(true);
  const [showLatency, setShowLatency] = useState(true);
  const [menuFor, setMenuFor] = useState<string | null>(null);

  const present = categoryOrder.filter((category) =>
    nodes.some((node) => node.category === category),
  );
  const presentSet = new Set(present);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-auto p-4">
        <div className="flex min-h-full items-stretch gap-3">
          {present.map((category, index) => {
            const columnNodes = nodes.filter((node) => node.category === category);
            const tone = categoryMeta[category].tone;
            return (
              <div key={category} className="flex items-stretch gap-3">
                <div className="flex w-[196px] shrink-0 flex-col">
                  <div className="flex items-center gap-2 px-0.5 pb-2">
                    <h3 className="text-[12px] font-semibold text-foreground">
                      {categoryMeta[category].label}
                    </h3>
                    <span className="rounded-full bg-foreground/[0.08] px-1.5 py-0.5 text-[9px] font-medium text-muted-foreground">
                      {columnNodes.length}
                    </span>
                    <button
                      type="button"
                      onClick={() => onAddToCategory(category)}
                      className="ml-auto flex items-center gap-1 rounded-md border border-dashed border-border px-1.5 py-1 text-[9px] text-muted-foreground transition hover:border-primary/40 hover:text-foreground"
                    >
                      <Plus className="h-2.5 w-2.5" />
                      Add
                    </button>
                  </div>

                  <div className="flex flex-1 flex-col gap-2">
                    {columnNodes.map((node) => {
                      const Icon = node.icon;
                      const state = nodeStateMeta[node.state];
                      const { volume, latency } = splitStatusLine(node.statusLine);
                      const selected = node.id === selectedId;
                      return (
                        <button
                          key={node.id}
                          type="button"
                          onClick={() => onSelect(node.id)}
                          className={cn(
                            "group orion-panel relative flex flex-col gap-1.5 p-2.5 text-left transition",
                            selected && "border-primary/60 ring-1 ring-primary/30",
                          )}
                        >
                          <span className="flex items-center gap-2">
                            <span
                              className="grid h-6 w-6 shrink-0 place-items-center rounded-lg"
                              style={{ backgroundColor: `${tone}1f`, color: tone }}
                            >
                              <Icon className="h-3 w-3" />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[11px] font-semibold text-foreground">
                                {node.label}
                              </span>
                              <span className="block truncate text-[9px] text-muted-foreground">
                                {node.subtitle}
                              </span>
                            </span>
                            <span
                              className={cn(
                                "flex shrink-0 items-center gap-1 text-[9px]",
                                state.textClass,
                              )}
                            >
                              <span className={cn("h-1.5 w-1.5 rounded-full", state.dotClass)} />
                            </span>
                          </span>

                          {(showVolume && volume) || (showLatency && latency) ? (
                            <span className="flex items-center gap-1.5 truncate pl-8 text-[9px] text-muted-foreground">
                              {showVolume && volume ? <span>{volume}</span> : null}
                              {showVolume && volume && showLatency && latency ? (
                                <span>·</span>
                              ) : null}
                              {showLatency && latency ? <span>{latency}</span> : null}
                            </span>
                          ) : null}

                          <span
                            role="button"
                            tabIndex={0}
                            aria-label={`${node.label} actions`}
                            onClick={(event) => {
                              event.stopPropagation();
                              setMenuFor((current) => (current === node.id ? null : node.id));
                            }}
                            className="absolute -right-1.5 -top-1.5 z-10 grid h-5 w-5 cursor-pointer place-items-center rounded-md border border-border bg-[#0b1220] text-muted-foreground shadow transition hover:border-primary/40 hover:text-foreground"
                          >
                            <MoreVertical className="h-2.5 w-2.5" />
                          </span>

                          {menuFor === node.id ? (
                            <>
                              <span
                                role="button"
                                tabIndex={0}
                                aria-label="Close menu"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  setMenuFor(null);
                                }}
                                className="fixed inset-0 z-20 cursor-default"
                              />
                              <div
                                onClick={(event) => event.stopPropagation()}
                                className="neon-panel absolute -right-1.5 top-6 z-30 w-32 rounded-lg p-1 text-left"
                              >
                                <button
                                  type="button"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    setMenuFor(null);
                                    onConfigure(node.id);
                                  }}
                                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[10px] text-foreground transition hover:bg-foreground/[0.08]"
                                >
                                  <Settings2 className="h-3 w-3" />
                                  Configure
                                </button>
                                <button
                                  type="button"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    setMenuFor(null);
                                    onDuplicate(node.id);
                                  }}
                                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[10px] text-foreground transition hover:bg-foreground/[0.08]"
                                >
                                  <Copy className="h-3 w-3" />
                                  Duplicate
                                </button>
                                <button
                                  type="button"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    setMenuFor(null);
                                    onDelete(node.id);
                                  }}
                                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[10px] text-destructive transition hover:bg-destructive/10"
                                >
                                  <Trash2 className="h-3 w-3" />
                                  Delete
                                </button>
                              </div>
                            </>
                          ) : null}
                        </button>
                      );
                    })}
                    {columnNodes.length === 0 ? (
                      <p className="rounded-lg border border-dashed border-border p-3 text-center text-[10px] text-muted-foreground">
                        No nodes yet
                      </p>
                    ) : null}
                  </div>
                </div>

                {index < present.length - 1 ? (
                  <div className="flex w-3 shrink-0 items-center justify-center">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: tone }}
                    />
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-4 border-t border-border px-4 py-2.5">
        <PipelineLegend present={presentSet} className="flex flex-wrap gap-3" />

        <div className="ml-auto flex items-center gap-4">
          <label className="flex cursor-pointer items-center gap-2 text-[10px] text-muted-foreground">
            <span
              role="switch"
              aria-checked={showVolume}
              onClick={() => setShowVolume((value) => !value)}
              className={cn(
                "relative h-4 w-7 rounded-full transition",
                showVolume ? "bg-primary" : "bg-foreground/15",
              )}
            >
              <span
                className={cn(
                  "absolute top-0.5 h-3 w-3 rounded-full bg-white transition-transform",
                  showVolume ? "translate-x-3.5" : "translate-x-0.5",
                )}
              />
            </span>
            Show data volume
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-[10px] text-muted-foreground">
            <span
              role="switch"
              aria-checked={showLatency}
              onClick={() => setShowLatency((value) => !value)}
              className={cn(
                "relative h-4 w-7 rounded-full transition",
                showLatency ? "bg-primary" : "bg-foreground/15",
              )}
            >
              <span
                className={cn(
                  "absolute top-0.5 h-3 w-3 rounded-full bg-white transition-transform",
                  showLatency ? "translate-x-3.5" : "translate-x-0.5",
                )}
              />
            </span>
            Show latency
          </label>
        </div>
      </div>
    </div>
  );
}
