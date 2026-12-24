"use client";

import { useMemo, useState } from "react";
import { Check, KeyRound, X } from "lucide-react";
import { toast } from "sonner";

import { friendlyError } from "@/shared/lib/friendly-error";
import { cn } from "@/shared/lib/utils";
import { usePersonItems, useSetPersonItems, type PersonAccess, type PersonItem } from "../api";

type Choice = "default" | "give" | "block";
const CHOICES: { id: Choice; label: string }[] = [
  { id: "default", label: "As it is" },
  { id: "give", label: "Give" },
  { id: "block", label: "Block" },
];

/** Where an item comes from today, in a few words. */
function source(i: PersonItem) {
  const from = [
    i.from_level ? "Their level" : null,
    ...i.teams.map((t) => `Team ${t}`),
    i.given ? "Given directly" : null,
    i.with_given ? "Comes with something given to them" : null,
  ].filter(Boolean);
  return from.length ? from.join(" · ") : "Not given";
}

/** One person's access, item by item: what they have and where it comes from, and
 *  the power to give them an item without a team, or block it whatever their teams
 *  give. Owners and Admins only. */
export function PersonAccessDialog({ person, onClose }: { person: PersonAccess; onClose: () => void }) {
  const { data, isLoading, isError, error } = usePersonItems(person.id);
  const save = useSetPersonItems(person.id);
  const [choices, setChoices] = useState<Record<string, Choice> | null>(null);

  const saved = useMemo(() => Object.fromEntries((data?.items ?? []).map((i) => [i.id, i.given ? "give" : i.blocked ? "block" : "default"])) as Record<string, Choice>, [data]);
  const shown = choices ?? saved;
  const groups = [...new Set((data?.items ?? []).map((i) => i.group))];
  const dirty = choices !== null && Object.keys(shown).some((k) => shown[k] !== saved[k]);

  function submit() {
    const give = Object.keys(shown).filter((k) => shown[k] === "give");
    const block = Object.keys(shown).filter((k) => shown[k] === "block");
    save.mutate({ give, block }, {
      onSuccess: () => { setChoices(null); toast.success(`Access saved for ${person.name}. It applies on their next click.`); },
      onError: (e) => toast.error(friendlyError(e)),
    });
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4" role="dialog" aria-modal="true" aria-labelledby="person-access-title" onKeyDown={(e) => { if (e.key === "Escape") onClose(); }}>
      <button type="button" aria-label="Close" tabIndex={-1} onClick={onClose} className="absolute inset-0 bg-black/70 backdrop-blur-sm" />
      <div className="neon-panel relative z-10 flex max-h-[calc(100dvh-2rem)] w-full max-w-2xl flex-col rounded-2xl shadow-floating">
        <header className="flex items-start justify-between gap-3 border-b border-border p-5">
          <div>
            <h2 id="person-access-title" className="flex items-center gap-2 text-base font-semibold text-foreground"><KeyRound className="h-4 w-4 text-primary" aria-hidden="true" />Access for {person.name}</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">On top of their level ({person.level_name}) and their teams. <span className="text-foreground">Give</span> adds it without a team; <span className="text-foreground">Block</span> takes away what their teams give.</p>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="grid h-8 w-8 place-items-center text-muted-foreground"><X className="h-4 w-4" /></button>
        </header>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
          {isLoading ? <div className="h-48 animate-pulse rounded-xl bg-foreground/5" aria-busy="true" />
            : isError || !data ? <p role="alert" className="text-xs text-destructive">{friendlyError(error)}</p>
            : groups.map((group) => (
              <fieldset key={group} className="rounded-xl border border-border p-3">
                <legend className="px-1 text-xs font-semibold text-foreground">{group}</legend>
                <ul className="divide-y divide-border">
                  {data.items.filter((i) => i.group === group).map((i) => (
                    <li key={i.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2.5">
                      <span className={cn("grid h-5 w-5 shrink-0 place-items-center rounded-full", i.has ? "bg-success/15 text-success" : "bg-foreground/[0.06] text-muted-foreground")} title={i.has ? "Has it now" : "Doesn't have it"}>
                        {i.has ? <Check className="h-3 w-3" aria-hidden="true" /> : <X className="h-3 w-3" aria-hidden="true" />}
                        <span className="sr-only">{i.has ? "Has it now" : "Doesn't have it"}</span>
                      </span>
                      <span className="min-w-0 flex-1 basis-56">
                        <span className="block text-sm text-foreground">{i.label}</span>
                        <span className="block text-xs text-muted-foreground">{source(i)}{i.blocked ? " · blocked for them" : ""}</span>
                      </span>
                      <span className="flex rounded-lg border border-border p-0.5" role="group" aria-label={`${i.label} for ${person.name}`}>
                        {CHOICES.map((c) => {
                          const off = (c.id === "give" && !i.grantable) || (c.id === "block" && i.from_level && !i.teams.length && !i.given);
                          return (
                            <button key={c.id} type="button" aria-pressed={shown[i.id] === c.id} disabled={off}
                              title={off ? (c.id === "give" ? "You don't have this yourself" : "Their level gives it; a deny in Security & Access can take it away") : undefined}
                              onClick={() => setChoices({ ...shown, [i.id]: c.id })}
                              className={cn("h-7 rounded-md px-2.5 text-xs disabled:opacity-40",
                                shown[i.id] === c.id ? (c.id === "block" ? "bg-destructive/15 text-destructive" : c.id === "give" ? "bg-primary/15 text-primary" : "bg-foreground/10 text-foreground") : "text-muted-foreground hover:text-foreground")}>
                              {c.label}
                            </button>
                          );
                        })}
                      </span>
                    </li>
                  ))}
                </ul>
              </fieldset>
            ))}
          <p className="text-xs text-muted-foreground">Whatever their level gives stays; to take that away, set a deny in Security &amp; Access. Giving something also gives what it needs.</p>
        </div>
        <footer className="flex justify-end gap-2 border-t border-border p-4">
          <button type="button" onClick={onClose} className="rounded-lg border border-border px-4 py-2 text-xs text-muted-foreground">{dirty ? "Cancel" : "Close"}</button>
          <button type="button" disabled={!dirty || save.isPending} onClick={submit} className="orion-add-widget rounded-lg px-4 py-2 text-xs font-semibold disabled:opacity-50">{save.isPending ? "Saving…" : "Save access"}</button>
        </footer>
      </div>
    </div>
  );
}
