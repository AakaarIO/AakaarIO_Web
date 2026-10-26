"use client";

import { categoryMeta, categoryOrder, type NodeCategory } from "../../constants/pipeline";

/** Category colour key, shared by the canvas and the list view. */
export function PipelineLegend({
  present,
  className,
}: {
  /** Only show categories actually in use, so an empty utility group doesn't clutter the key. */
  present: Set<NodeCategory>;
  className?: string;
}) {
  const items = categoryOrder.filter((category) => present.has(category));
  return (
    <div className={className}>
      {items.map((category) => (
        <span
          key={category}
          className="flex items-center gap-1.5 text-[10px] text-muted-foreground"
        >
          <span
            className="h-2 w-2 rounded-full"
            style={{ backgroundColor: categoryMeta[category].tone }}
          />
          {categoryMeta[category].label}
        </span>
      ))}
    </div>
  );
}
