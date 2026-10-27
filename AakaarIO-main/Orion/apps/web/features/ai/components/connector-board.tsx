"use client";

import { Sparkles, type LucideIcon } from "lucide-react";

import { cn } from "@/shared/lib/utils";
import type { AIConnector, ConnectorCategory } from "../types/connectors";

/**
 * The Orion connector graph.
 *
 * Rendered both as the hero of the AI workspace and inside the floating
 * assistant orb, so it lives here rather than inline on the page. The nodes are
 * derived from real connector state — they are not a fixed Slack/Jira/GitHub
 * set — and every part of it is clickable.
 */

const statusLabel: Record<AIConnector["status"], string> = {
  connected: "Connected",
  available: "Available",
  needs_attention: "Needs attention",
};

/** Four fixed corners; the data decides who sits in them. */
const places = [
  "float-soft left-0 top-0",
  "float-soft-delay right-0 top-2",
  "float-soft bottom-0 left-0",
  "float-soft-delay bottom-0 right-0",
];

export function orbitConnectorsFrom(connectors: AIConnector[]) {
  const rank = { connected: 0, needs_attention: 1, available: 2 } as const;
  return [...connectors]
    .sort((a, b) => rank[a.status] - rank[b.status])
    .slice(0, 4);
}

/** Objects Nova can actually reach: disconnected sources expose none. */
export function reachableObjectCount(connectors: AIConnector[]) {
  return connectors
    .filter((connector) => connector.status === "connected")
    .reduce((total, connector) => total + connector.objects.length, 0);
}

export function ConnectorBoard({
  connectors,
  iconFor,
  selectedId,
  flowCount,
  busy = false,
  compact = false,
  onSelect,
  onAsk,
  className,
}: {
  connectors: AIConnector[];
  iconFor: (connector: AIConnector) => LucideIcon;
  selectedId?: string;
  flowCount: number;
  busy?: boolean;
  compact?: boolean;
  onSelect: (connector: AIConnector) => void;
  onAsk: () => void;
  className?: string;
}) {
  const orbit = orbitConnectorsFrom(connectors);
  const liveCount = connectors.filter(
    (connector) => connector.status === "connected",
  ).length;

  return (
    <div
      className={cn(
        "relative flex w-full flex-col gap-3 overflow-hidden rounded-[28px] border border-white/10 bg-background/50 p-4 shadow-inner shadow-white/5",
        compact ? "min-h-[214px]" : "min-h-[280px]",
        className,
      )}
    >
      <div className="relative flex-1">
        <div
          className={cn(
            "absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-primary/30 bg-primary/10 shadow-glow",
            compact ? "h-20 w-20" : "h-24 w-24",
          )}
        />
        <button
          type="button"
          onClick={onAsk}
          disabled={busy}
          title="Ask Nova across every connected source"
          aria-label="Ask Nova across every connected source"
          className={cn(
            "absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-2xl bg-background/85 ring-1 ring-white/10 transition hover:scale-105 hover:ring-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60",
            compact ? "h-12 w-12" : "h-14 w-14",
          )}
        >
          <Sparkles
            className={cn("text-primary", compact ? "h-5 w-5" : "h-6 w-6")}
          />
        </button>

        {orbit.map((connector, index) => {
          const Icon = iconFor(connector);
          // Two chips share each edge of a ~290px column, so a name like
          // "Google Calendar" collides with its neighbour. Drop the prefix.
          const shortName = connector.name.replace(/^(Google|Microsoft)\s+/, "");
          const isLive = connector.status === "connected";
          const needsAttention = connector.status === "needs_attention";
          return (
            <button
              key={connector.id}
              type="button"
              onClick={() => onSelect(connector)}
              title={`${connector.name} — ${statusLabel[connector.status]}`}
              className={cn(
                "absolute flex items-center gap-1.5 whitespace-nowrap rounded-xl border px-2.5 py-1.5 font-medium transition hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                compact ? "text-[11px]" : "text-xs",
                places[index],
                selectedId === connector.id && "ring-1 ring-primary/60",
                isLive
                  ? "border-primary/35 bg-primary/15 text-foreground"
                  : needsAttention
                    ? "border-warning/40 bg-warning/10 text-foreground"
                    : "border-white/10 bg-white/[0.08] text-muted-foreground",
              )}
            >
              <Icon
                className={cn(
                  "h-3.5 w-3.5 shrink-0",
                  isLive
                    ? "text-primary"
                    : needsAttention
                      ? "text-warning"
                      : "text-muted-foreground",
                )}
              />
              <span>{shortName}</span>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-3 gap-2 rounded-2xl border border-white/10 bg-background/70 p-2.5 backdrop-blur-xl">
        {[
          { value: liveCount, label: "Live" },
          { value: reachableObjectCount(connectors), label: "Objects" },
          { value: flowCount, label: "Flows" },
        ].map((stat) => (
          <div key={stat.label} className="text-center">
            <p className={cn("font-bold", compact ? "text-base" : "text-lg")}>
              {stat.value}
            </p>
            <p className="text-[10px] text-muted-foreground">{stat.label}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

export type { ConnectorCategory };
