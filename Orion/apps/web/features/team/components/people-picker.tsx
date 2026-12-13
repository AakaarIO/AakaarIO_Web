"use client";

import { useMemo, useState } from "react";
import { Check, Search, Star } from "lucide-react";

import { Avatar, AvatarFallback } from "@/shared/components/ui/avatar";
import { cn, getInitials } from "@/shared/lib/utils";
import type { Person, TeamRole } from "../api";
import { useDebouncedValue } from "@/shared/hooks/use-debounced-value";

/**
 * Pick people from the workspace. With `roles`, each picked person can be
 * marked as a lead (team editor); without it, it's a plain multi-select
 * (room members, meeting attendees).
 */
export function PeoplePicker({
  people,
  selected,
  onChange,
  roles,
  onRolesChange,
  label = "People",
}: {
  people: Person[];
  selected: string[];
  onChange: (ids: string[]) => void;
  roles?: Record<string, TeamRole>;
  onRolesChange?: (roles: Record<string, TeamRole>) => void;
  label?: string;
}) {
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebouncedValue(query);
  const picked = useMemo(() => new Set(selected), [selected]);
  const shown = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    return q ? people.filter((p) => `${p.name} ${p.email}`.toLowerCase().includes(q)) : people;
  }, [people, debouncedQuery]);

  const toggle = (id: string) => onChange(picked.has(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  const toggleLead = (id: string) => {
    if (!roles || !onRolesChange) return;
    onRolesChange({ ...roles, [id]: roles[id] === "lead" ? "member" : "lead" });
    if (!picked.has(id)) onChange([...selected, id]);
  };

  return (
    <fieldset className="min-w-0">
      <legend className="flex w-full items-center justify-between text-xs text-muted-foreground">
        <span>{label}</span>
        <span>{selected.length} selected</span>
      </legend>
      <label className="orion-glass-control mt-1.5 flex h-9 items-center gap-2 rounded-lg px-3">
        <Search className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search people"
          aria-label={`Search ${label.toLowerCase()}`}
          className="min-w-0 flex-1 bg-transparent text-xs text-foreground outline-none"
        />
      </label>
      <ul className="mt-2 max-h-56 space-y-1 overflow-y-auto pr-1" aria-label={label}>
        {shown.length === 0 ? <li className="px-2 py-3 text-center text-xs text-muted-foreground">No one matches.</li> : null}
        {shown.map((person) => {
          const on = picked.has(person.id);
          const lead = roles?.[person.id] === "lead";
          return (
            <li key={person.id} className={cn("flex items-center gap-2 rounded-lg px-2 py-1.5", on && "bg-primary/[0.07]")}>
              <button
                type="button"
                role="checkbox"
                aria-checked={on}
                onClick={() => toggle(person.id)}
                className="flex min-w-0 flex-1 items-center gap-2 text-left"
              >
                <span className={cn("grid h-4 w-4 shrink-0 place-items-center rounded border", on ? "border-primary bg-primary text-black" : "border-border")}>
                  {on ? <Check className="h-3 w-3" aria-hidden="true" /> : null}
                </span>
                <Avatar className="h-6 w-6">
                  <AvatarFallback className="text-xs">{getInitials(person.name)}</AvatarFallback>
                </Avatar>
                <span className="min-w-0">
                  <span className="block truncate text-xs text-foreground">{person.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">{person.email}</span>
                </span>
              </button>
              {roles ? (
                <button
                  type="button"
                  aria-pressed={lead}
                  aria-label={lead ? `${person.name} is a lead` : `Make ${person.name} a lead`}
                  onClick={() => toggleLead(person.id)}
                  className={cn(
                    "flex h-6 items-center gap-1 rounded-md border px-2 text-xs",
                    lead ? "border-amber-500/30 bg-amber-500/10 text-amber-400" : "border-border text-muted-foreground",
                  )}
                >
                  <Star className={cn("h-3 w-3", lead && "fill-current")} aria-hidden="true" />
                  Lead
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}
