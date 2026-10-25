"use client";

import { useState } from "react";
import { Loader2, Pencil } from "lucide-react";

import { cn } from "@/shared/lib/utils";
import { formatDateTime } from "../../hooks";
import type { PipelineDetail } from "../../types";

/**
 * Everything about the pipeline that is not its graph.
 *
 * Only fields the API actually stores: name, description, active flag and
 * timestamps. The previous version of this panel also showed an owner, a
 * schedule, tags and a version number — none of which exist on `Pipeline`,
 * so they have gone rather than being invented client-side.
 */
export function PipelineDetailsPanel({
  pipeline,
  editMode,
  saving,
  onToggleEdit,
  onSave,
  onToggleActive,
}: {
  pipeline: PipelineDetail;
  editMode: boolean;
  saving: boolean;
  onToggleEdit: () => void;
  onSave: (input: { name: string; description: string | null }) => void;
  onToggleActive: (active: boolean) => void;
}) {
  const [name, setName] = useState(pipeline.name);
  const [description, setDescription] = useState(pipeline.description ?? "");

  const facts = [
    { label: "Status", value: pipeline.is_active ? "Active" : "Draft" },
    { label: "Nodes", value: String(pipeline.nodes.length) },
    { label: "Connections", value: String(pipeline.edges.length) },
    { label: "Created", value: formatDateTime(pipeline.created_at) },
    { label: "Last updated", value: formatDateTime(pipeline.updated_at) },
  ];

  return (
    <div className="flex flex-col gap-4 p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="mb-1 text-[9px] font-semibold uppercase tracking-[.12em] text-muted-foreground">
            {editMode ? "Name" : "Description"}
          </p>
          {editMode ? (
            <div className="flex max-w-3xl flex-col gap-2">
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                aria-label="Pipeline name"
                className="orion-glass-control w-full rounded-lg px-2.5 py-1.5 text-[12px] text-foreground outline-none"
              />
              <textarea
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                rows={3}
                aria-label="Pipeline description"
                placeholder="What this pipeline does"
                className="orion-glass-control w-full rounded-lg px-2.5 py-2 text-[11px] leading-relaxed text-foreground outline-none"
              />
            </div>
          ) : (
            <p className="max-w-3xl text-[11px] leading-relaxed text-foreground">
              {pipeline.description || "No description yet."}
            </p>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {editMode ? (
            <button
              type="button"
              disabled={saving || !name.trim()}
              onClick={() => onSave({ name: name.trim(), description: description.trim() || null })}
              className="orion-add-widget flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-semibold disabled:opacity-60"
            >
              {saving ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
              Save
            </button>
          ) : null}
          <button
            type="button"
            onClick={onToggleEdit}
            className="orion-glass-control flex h-7 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-[11px] text-foreground"
          >
            <Pencil className="h-3 w-3" />
            {editMode ? "Cancel" : "Edit"}
          </button>
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-x-6 gap-y-2.5 sm:grid-cols-3 lg:grid-cols-5">
        {facts.map((fact) => (
          <div key={fact.label} className="min-w-0">
            <dt className="text-[9px] font-semibold uppercase tracking-[.12em] text-muted-foreground">
              {fact.label}
            </dt>
            <dd className="mt-0.5 truncate text-[11px] font-medium text-foreground" title={fact.value}>
              {fact.value}
            </dd>
          </div>
        ))}
      </dl>

      <label className="flex w-fit cursor-pointer items-center gap-2 text-[11px] text-foreground">
        <input
          type="checkbox"
          checked={pipeline.is_active}
          onChange={(event) => onToggleActive(event.target.checked)}
          className="h-3.5 w-3.5 accent-[#35dadd]"
        />
        <span>
          Active
          <span className={cn("ml-1.5 text-[10px] text-muted-foreground")}>
            — an inactive pipeline can still be run by hand, but is skipped by schedulers.
          </span>
        </span>
      </label>
    </div>
  );
}
