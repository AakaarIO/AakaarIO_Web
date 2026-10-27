"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CornerDownLeft, Search } from "lucide-react";

import { cn } from "@/shared/lib/utils";
import { paletteGroups, type PaletteItem } from "../../constants/pipeline";

/**
 * The picker behind every ＋ on the canvas.
 *
 * It is a command palette rather than a menu because the node catalog is
 * long enough to scroll: typing three letters and pressing Enter should be
 * the fastest way to put a step in a pipeline. Arrow keys move, Enter
 * picks, Escape cancels — the same contract as the app's Cmd+K palette.
 */
export function InsertNodeDialog({
  title,
  subtitle,
  onPick,
  onClose,
}: {
  title: string;
  subtitle: string;
  onPick: (item: PaletteItem) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);

  const search = query.trim().toLowerCase();
  const items = useMemo(() => {
    const all = paletteGroups.flatMap((group) =>
      group.items.map((item) => ({ item, group: group.label })),
    );
    if (search === "") return all;
    return all.filter(
      ({ item, group }) =>
        item.label.toLowerCase().includes(search) || group.toLowerCase().includes(search),
    );
  }, [search]);

  // A filtered list can be shorter than the previous selection.
  const index = Math.min(active, Math.max(0, items.length - 1));

  useEffect(() => {
    listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: "nearest" });
  }, [index, items.length]);

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const delta = event.key === "ArrowDown" ? 1 : -1;
      setActive((current) => {
        const next = Math.min(items.length - 1, Math.max(0, Math.min(current, items.length - 1) + delta));
        return next;
      });
      return;
    }
    if (event.key === "Enter" && items[index]) {
      event.preventDefault();
      onPick(items[index].item);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-start justify-center p-4 pt-[14vh]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="insert-node-title"
    >
      <button
        type="button"
        aria-label="Cancel"
        onClick={onClose}
        className="absolute inset-0 bg-black/70 backdrop-blur-sm"
      />
      <div className="neon-panel relative z-10 flex w-full max-w-md flex-col overflow-hidden rounded-2xl">
        <div className="border-b border-border px-4 pb-2.5 pt-3.5">
          <p id="insert-node-title" className="text-[13px] font-semibold text-foreground">
            {title}
          </p>
          <p className="mt-0.5 text-[10px] text-muted-foreground">{subtitle}</p>
        </div>

        <div className="flex items-center gap-2 border-b border-border px-4 py-2.5">
          <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <input
            // A command palette that needs a click before you can type is broken.
            autoFocus
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
            onKeyDown={onKeyDown}
            placeholder="Search for a step…"
            aria-label="Search for a step"
            className="min-w-0 flex-1 bg-transparent text-[12px] text-foreground outline-none placeholder:text-muted-foreground"
          />
          <kbd className="flex items-center gap-1 rounded border border-border px-1.5 py-0.5 text-[9px] text-muted-foreground">
            <CornerDownLeft className="h-2.5 w-2.5" />
            add
          </kbd>
        </div>

        <ul ref={listRef} className="max-h-[42vh] overflow-y-auto p-1.5">
          {items.map(({ item, group }, position) => {
            const Icon = item.icon;
            return (
              <li key={`${group}-${item.id}`}>
                <button
                  type="button"
                  data-active={position === index}
                  onMouseEnter={() => setActive(position)}
                  onClick={() => onPick(item)}
                  className={cn(
                    "flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition",
                    position === index ? "bg-foreground/[0.08]" : "hover:bg-foreground/[0.05]",
                  )}
                >
                  <span
                    className="grid h-7 w-7 shrink-0 place-items-center rounded-md"
                    style={{ backgroundColor: `${item.tone}1f`, color: item.tone }}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12px] text-foreground">{item.label}</span>
                    <span className="block truncate text-[9px] text-muted-foreground">{group}</span>
                  </span>
                </button>
              </li>
            );
          })}
          {items.length === 0 ? (
            <li className="px-2 py-6 text-center text-[11px] text-muted-foreground">
              No step matches “{query}”.
            </li>
          ) : null}
        </ul>
      </div>
    </div>
  );
}
