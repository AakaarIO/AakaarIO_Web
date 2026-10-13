"use client";

import { useMemo, useState } from "react";
import { ChevronUp, PanelLeftClose, PanelLeftOpen, Search, X } from "lucide-react";

import { cn } from "@/shared/lib/utils";
import { paletteGroups, type PaletteItem } from "../../constants/pipeline";

/**
 * Left rail of node types.
 *
 * Two ways to add, as in n8n: drag an item onto the canvas to place it
 * exactly where you want, or click it to append it to the end of the
 * graph. Drag is the precise gesture; click is the fast one, and neither
 * requires the other.
 *
 * Search filters across every group at once and auto-expands what matched,
 * so finding "dbt" never means remembering it lives under Transformations.
 */
export function NodePalette({
  onAdd,
  collapsed,
  onToggleCollapsed,
}: {
  onAdd: (item: PaletteItem) => void;
  collapsed: boolean;
  onToggleCollapsed: () => void;
}) {
  const [closedGroups, setClosedGroups] = useState<Record<string, boolean>>({});
  const [query, setQuery] = useState("");

  const search = query.trim().toLowerCase();
  const groups = useMemo(
    () =>
      paletteGroups
        .map((group) => ({
          ...group,
          items: group.items.filter(
            (item) =>
              search === "" ||
              item.label.toLowerCase().includes(search) ||
              item.category.toLowerCase().includes(search),
          ),
        }))
        .filter((group) => group.items.length > 0),
    [search],
  );

  if (collapsed) {
    return (
      <aside className="orion-panel flex h-full w-11 shrink-0 flex-col items-center gap-1 self-stretch py-2.5">
        <button
          type="button"
          onClick={onToggleCollapsed}
          title="Show node palette"
          aria-label="Show node palette"
          className="grid h-7 w-7 place-items-center rounded-md text-muted-foreground transition hover:bg-foreground/[0.08] hover:text-foreground"
        >
          <PanelLeftOpen className="h-4 w-4" />
        </button>
        <span className="my-1 h-px w-5 bg-border" />
        {/* One mark per group: enough to recognise the catalog is still there. */}
        {paletteGroups.map((group) => {
          const Icon = group.items[0]?.icon;
          if (!Icon) return null;
          return (
            <button
              key={group.id}
              type="button"
              onClick={onToggleCollapsed}
              title={group.label}
              aria-label={`${group.label} — expand palette`}
              className="grid h-7 w-7 place-items-center rounded-md transition hover:bg-foreground/[0.08]"
              style={{ color: group.items[0].tone }}
            >
              <Icon className="h-3.5 w-3.5" />
            </button>
          );
        })}
      </aside>
    );
  }

  return (
    <aside className="orion-panel flex h-full w-[184px] shrink-0 flex-col self-stretch overflow-hidden">
      <div className="flex shrink-0 items-center gap-1 border-b border-border px-2.5 py-2">
        <p className="flex-1 text-[12px] font-semibold text-foreground">Nodes</p>
        <button
          type="button"
          onClick={onToggleCollapsed}
          title="Hide node palette"
          aria-label="Hide node palette"
          className="grid h-6 w-6 place-items-center rounded-md text-muted-foreground transition hover:bg-foreground/[0.08] hover:text-foreground"
        >
          <PanelLeftClose className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="shrink-0 px-2.5 pb-1 pt-2">
        <div className="orion-glass-control flex h-7 items-center gap-1.5 rounded-lg px-2">
          <Search className="h-3 w-3 shrink-0 text-muted-foreground" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search nodes"
            aria-label="Search nodes"
            className="min-w-0 flex-1 bg-transparent text-[11px] text-foreground outline-none placeholder:text-muted-foreground"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear node search"
              className="text-muted-foreground transition hover:text-foreground"
            >
              <X className="h-3 w-3" />
            </button>
          ) : null}
        </div>
      </div>

      <div className="scrollbar-none flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto p-2.5 [&::-webkit-scrollbar]:hidden">
        {groups.map((group) => {
          // While searching, every surviving group is open — hiding a match
          // behind a collapsed header would make search look broken.
          const isOpen = search !== "" || !closedGroups[group.id];
          return (
            <section key={group.id}>
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() =>
                  setClosedGroups((current) => ({ ...current, [group.id]: !current[group.id] }))
                }
                className="flex w-full items-center gap-1 px-0.5 pb-1.5 text-[11px] font-semibold text-foreground transition hover:text-primary"
              >
                {group.label}
                <ChevronUp
                  className={cn(
                    "ml-auto h-3.5 w-3.5 text-muted-foreground transition-transform",
                    !isOpen && "rotate-180",
                  )}
                />
              </button>
              {isOpen ? (
                <ul className="flex flex-col gap-0.5">
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          draggable
                          onDragStart={(event) => {
                            event.dataTransfer.setData("application/orion-palette-item", item.id);
                            event.dataTransfer.effectAllowed = "copy";
                          }}
                          onClick={() => onAdd(item)}
                          title={`Drag onto the canvas, or click to add ${item.label}`}
                          className="flex w-full cursor-grab items-center gap-2 rounded-lg px-1.5 py-1.5 text-left transition hover:bg-foreground/[0.07] active:scale-[0.98] active:cursor-grabbing"
                        >
                          <span
                            className="grid h-6 w-6 shrink-0 place-items-center rounded-md"
                            style={{ backgroundColor: `${item.tone}1f`, color: item.tone }}
                          >
                            <Icon className="h-3 w-3" />
                          </span>
                          <span className="min-w-0 flex-1 truncate text-[11.5px] text-foreground">
                            {item.label}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </section>
          );
        })}

        {groups.length === 0 ? (
          <p className="px-1 py-6 text-center text-[11px] text-muted-foreground">
            No node matches “{query}”.
          </p>
        ) : null}
      </div>

      <p className="shrink-0 border-t border-border px-2.5 py-2 text-[9px] leading-relaxed text-muted-foreground">
        Drag onto the canvas to place it, or click to add it at the end.
      </p>
    </aside>
  );
}
