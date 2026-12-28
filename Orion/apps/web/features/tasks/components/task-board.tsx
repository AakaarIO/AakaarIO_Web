"use client";

import { useRef, useState } from "react";
import { DndContext, KeyboardSensor, PointerSensor, pointerWithin, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { Bug } from "lucide-react";

import type { ApiTask } from "@/features/crm/api";
import { cn } from "@/shared/lib/utils";
import { STAGES, isLate, shortDay, type Stage } from "../api";

/** Why a card can't be picked up, or null when it can. The server has the last word either way. */
function fixed(t: ApiTask): string | null {
  if (!t.can_move) return "You can't move this task";
  if (t.stage === "done" && !t.can_approve) return "Only someone who can approve it can reopen a finished task";
  return null;
}

function Card({ task, scale, onOpen }: { task: ApiTask; scale: number; onOpen: () => void }) {
  const why = fixed(task);
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: task.id, disabled: Boolean(why) });
  return (
    <button
      ref={setNodeRef}
      type="button"
      onClick={onOpen}
      title={why ?? "Drag to another column, or click to open"}
      style={transform ? { transform: `translate3d(${transform.x / scale}px, ${transform.y / scale}px, 0)` } : undefined}
      className={cn("orion-glass-control w-full touch-none rounded-xl p-3 text-left", why ? "cursor-pointer" : "cursor-grab", isDragging && "relative z-30 cursor-grabbing shadow-xl ring-1 ring-primary/50")}
      {...attributes}
      {...listeners}
    >
      <span className="block break-words text-xs font-medium text-foreground">{task.kind === "bug" ? <Bug className="mr-1 inline h-3 w-3 text-destructive" aria-label="Bug" /> : null}{task.title}</span>
      <span className="mt-2 flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="truncate">{task.assignee_name ?? "Nobody yet"}</span>
        <span className={cn("shrink-0", isLate(task) && "font-medium text-destructive")}>{task.due_date ? shortDay(task.due_date) : ""}</span>
      </span>
    </button>
  );
}

function Column({ stage, rows, dragging, scale, onOpen }: { stage: (typeof STAGES)[number]; rows: ApiTask[]; dragging: boolean; scale: number; onOpen: (t: ApiTask) => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: stage.id });
  return (
    <section ref={setNodeRef} aria-label={stage.label} className={cn("min-h-32 min-w-0 rounded-xl border border-border bg-foreground/[0.02] p-2 transition-colors", dragging && "border-dashed", isOver && "border-primary/60 bg-primary/[0.06]")}>
      <header className="flex items-center justify-between px-1 py-2"><h2 className="text-xs font-semibold" style={{ color: stage.color }}>{stage.label}</h2><span className="text-xs text-muted-foreground tabular-nums">{rows.length}</span></header>
      <div className="space-y-2">
        {rows.slice(0, 50).map((t) => <Card key={t.id} task={t} scale={scale} onOpen={() => onOpen(t)} />)}
        {rows.length > 50 ? <p className="px-1 text-xs text-muted-foreground">{rows.length - 50} more. Use the list to see them all.</p> : null}
        {dragging && !rows.length ? <p className="px-1 py-3 text-center text-xs text-muted-foreground">Drop here</p> : null}
      </div>
    </section>
  );
}

/** The board: a column per stage. A card is dragged to another column to change its stage. */
export function TaskBoard({ tasks, onOpen, onMove }: { tasks: ApiTask[]; onOpen: (t: ApiTask) => void; onMove: (t: ApiTask, stage: Stage) => Promise<unknown> }) {
  const [dragging, setDragging] = useState(false);
  // The app is drawn scaled (CSS zoom), so a pointer distance is scaled back for the card to stay under the pointer.
  const grid = useRef<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(1);
  function start() {
    const el = grid.current;
    if (el?.offsetWidth) setScale(el.getBoundingClientRect().width / el.offsetWidth || 1);
    setDragging(true);
  }
  // Where a card was just dropped, shown at once while the server saves it.
  const [moved, setMoved] = useState<Record<string, Stage>>({});
  // A small distance before a drag starts, so a plain click still opens the task.
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor));

  async function drop(e: DragEndEvent) {
    setDragging(false);
    const task = tasks.find((t) => t.id === e.active.id);
    const stage = e.over?.id as Stage | undefined;
    if (!task || !stage || stage === (moved[task.id] ?? task.stage)) return;
    setMoved((m) => ({ ...m, [task.id]: stage }));
    try {
      await onMove(task, stage);
    } finally {
      setMoved(({ [task.id]: _gone, ...rest }) => rest);
    }
  }

  return (
    <DndContext sensors={sensors} collisionDetection={pointerWithin} onDragStart={start} onDragCancel={() => setDragging(false)} onDragEnd={drop}>
      <div ref={grid} className="grid gap-3 p-3 sm:grid-cols-2 xl:grid-cols-4">
        {STAGES.map((stage) => (
          <Column
            key={stage.id}
            stage={stage}
            dragging={dragging}
            scale={scale}
            onOpen={onOpen}
            rows={tasks.filter((t) => (moved[t.id] ?? t.stage) === stage.id).sort((a, b) => (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999"))}
          />
        ))}
      </div>
    </DndContext>
  );
}
