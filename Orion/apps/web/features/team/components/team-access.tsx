"use client";

import { useMemo, useState } from "react";
import { KeyRound, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { friendlyError } from "@/shared/lib/friendly-error";
import { cn } from "@/shared/lib/utils";
import { useTeamAccess, useTeamAccessMutations, type AccessGrant, type AccessItem, type AccessPerson, type Team } from "../api";

const control = "orion-glass-control h-8 rounded-lg px-2 text-xs";

/** Everything an item needs, then the item: giving one gives what it needs. */
function withNeeds(id: string, items: Map<string, AccessItem>, out = new Set<string>()) {
  if (out.has(id) || !items.has(id)) return out;
  out.add(id);
  for (const n of items.get(id)!.needs) withNeeds(n, items, out);
  return out;
}

/** What this team may do, picked from a list. Owners and Admins only. */
export function TeamAccessPanel({ team }: { team: Team }) {
  const { data, isLoading, isError, error } = useTeamAccess(team.id, true);
  const { save, setGithubByTeam } = useTeamAccessMutations(team.id);
  const [grants, setGrants] = useState<AccessGrant[] | null>(null);
  const [people, setPeople] = useState<AccessPerson[] | null>(null);
  const [adding, setAdding] = useState<{ user_id: string; item: string; effect: AccessPerson["effect"] }>({ user_id: "", item: "", effect: "grant" });

  const items = useMemo(() => new Map((data?.items ?? []).map((i) => [i.id, i])), [data]);
  const groups = useMemo(() => [...new Set((data?.items ?? []).map((i) => i.group))], [data]);
  const shownGrants = grants ?? data?.grants ?? [];
  const shownPeople = people ?? data?.people ?? [];
  const dirty = grants !== null || people !== null;
  const leads = team.members.filter((m) => m.role === "lead").length;
  const name = (id: string) => team.members.find((m) => m.id === id)?.name ?? "Someone who left";

  if (isLoading) return <section className="orion-panel h-40 animate-pulse" aria-busy="true" />;
  if (isError || !data) return <p role="alert" className="orion-panel p-4 text-xs text-destructive">{friendlyError(error)}</p>;

  const given = (id: string) => shownGrants.find((g) => g.item === id);
  // needed by something ticked: shown ticked, can't be unticked alone
  const required = new Set(shownGrants.flatMap((g) => [...withNeeds(g.item, items)].filter((n) => n !== g.item)));

  function toggle(item: AccessItem, on: boolean) {
    const now = shownGrants.filter((g) => g.item !== item.id);
    if (on) {
      const add = [...withNeeds(item.id, items)].filter((id) => !now.some((g) => g.item === id));
      setGrants([...now, ...add.map((id) => ({ item: id, applies_to: "members" as const }))]);
    } else {
      // taking it away also takes away what depends on it
      const lost = new Set([item.id]);
      let grew = true;
      while (grew) {
        grew = false;
        for (const g of now) if (!lost.has(g.item) && items.get(g.item)?.needs.some((n) => lost.has(n))) { lost.add(g.item); grew = true; }
      }
      setGrants(now.filter((g) => !lost.has(g.item)));
    }
  }
  function scope(id: string, applies_to: AccessGrant["applies_to"]) {
    setGrants(shownGrants.map((g) => (g.item === id ? { ...g, applies_to } : g)));
  }
  function addPerson() {
    if (!adding.user_id || !adding.item) return;
    const rest = shownPeople.filter((x) => !(x.user_id === adding.user_id && x.item === adding.item));
    setPeople([...rest, { ...adding }]);
    setAdding({ user_id: "", item: "", effect: "grant" });
  }
  function submit() {
    save.mutate(
      { grants: shownGrants, people: shownPeople },
      { onSuccess: () => { setGrants(null); setPeople(null); toast.success("Access saved. It applies on their next click."); }, onError: (e) => toast.error(friendlyError(e)) },
    );
  }

  return (
    <section className="orion-panel p-4" aria-label={`${team.name} access`}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground"><KeyRound className="h-4 w-4 text-primary" aria-hidden="true" />Access</h2>
          <p className="mt-0.5 max-w-prose text-xs text-muted-foreground">What {team.name} may do, on top of what each person’s level already gives them. A deny set on someone in Security &amp; Access still wins.</p>
        </div>
        {dirty ? (
          <div className="flex gap-2">
            <button type="button" onClick={() => { setGrants(null); setPeople(null); }} className="rounded-lg border border-border px-3 py-1.5 text-xs text-muted-foreground">Cancel</button>
            <button type="button" disabled={save.isPending} onClick={submit} className="orion-add-widget rounded-lg px-4 py-1.5 text-xs font-semibold disabled:opacity-60">{save.isPending ? "Saving…" : "Save access"}</button>
          </div>
        ) : null}
      </header>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        {groups.map((group) => (
          <fieldset key={group} className="rounded-xl border border-border p-3">
            <legend className="px-1 text-xs font-semibold text-foreground">{group}</legend>
            <ul className="space-y-2.5">
              {data.items.filter((i) => i.group === group).map((i) => {
                const g = given(i.id);
                const locked = required.has(i.id);
                const who = !g ? null : g.applies_to === "leads" ? `${leads} lead${leads === 1 ? "" : "s"}` : `All ${team.members.length} member${team.members.length === 1 ? "" : "s"}`;
                return (
                  <li key={i.id} className="flex items-start gap-3">
                    <input id={`access-${i.id}`} type="checkbox" checked={Boolean(g)} disabled={!i.grantable || locked} onChange={(e) => toggle(i, e.target.checked)} className="mt-0.5 h-4 w-4 accent-primary" />
                    <label htmlFor={`access-${i.id}`} className="min-w-0 flex-1">
                      <span className="block text-sm text-foreground">{i.label}</span>
                      <span className="block text-xs text-muted-foreground">{i.description}</span>
                      {locked ? <span className="mt-0.5 block text-xs text-muted-foreground">Needed by something else ticked here.</span> : null}
                      {!i.grantable ? <span className="mt-0.5 block text-xs text-warning">You can’t give this: you don’t have it yourself.</span> : null}
                    </label>
                    {g ? (
                      <span className="flex shrink-0 flex-col items-end gap-1">
                        <select aria-label={`Who gets ${i.label}`} value={g.applies_to} onChange={(e) => scope(i.id, e.target.value as AccessGrant["applies_to"])} className={control}>
                          <option value="members">All members</option><option value="leads">Leads only</option>
                        </select>
                        <span className="text-[11px] text-muted-foreground">{who}</span>
                      </span>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </fieldset>
        ))}
      </div>

      <section className="mt-4 rounded-xl border border-border p-3" aria-label="One person">
        <h3 className="text-xs font-semibold text-foreground">One person</h3>
        <p className="text-xs text-muted-foreground">Give one member something extra, or take one thing back from them, without changing the rest of the team.</p>
        {shownPeople.length ? (
          <ul className="mt-2 divide-y divide-border">
            {shownPeople.map((x) => (
              <li key={`${x.user_id}-${x.item}`} className="flex items-center gap-2 py-1.5 text-sm">
                <span className={cn("rounded border px-1.5 py-0.5 text-[11px]", x.effect === "grant" ? "border-success/25 bg-success/10 text-success" : "border-destructive/25 bg-destructive/10 text-destructive")}>{x.effect === "grant" ? "Also gets" : "Not for"}</span>
                <span className="min-w-0 flex-1 truncate text-foreground">{name(x.user_id)} · <span className="text-muted-foreground">{items.get(x.item)?.label ?? x.item}</span></span>
                <button type="button" aria-label="Remove" onClick={() => setPeople(shownPeople.filter((y) => y !== x))} className="grid h-7 w-7 place-items-center rounded-lg text-muted-foreground hover:text-destructive"><Trash2 className="h-3.5 w-3.5" /></button>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <select aria-label="Person" value={adding.user_id} onChange={(e) => setAdding({ ...adding, user_id: e.target.value })} className={control}>
            <option value="">Choose someone</option>
            {team.members.map((m) => <option key={m.id} value={m.id}>{m.name}{m.role === "lead" ? " (lead)" : ""}</option>)}
          </select>
          <select aria-label="Give or take" value={adding.effect} onChange={(e) => setAdding({ ...adding, effect: e.target.value as AccessPerson["effect"] })} className={control}>
            <option value="grant">also gets</option><option value="exclude">doesn’t get</option>
          </select>
          <select aria-label="What" value={adding.item} onChange={(e) => setAdding({ ...adding, item: e.target.value })} className={control}>
            <option value="">Choose what</option>
            {data.items.filter((i) => i.grantable).map((i) => <option key={i.id} value={i.id}>{i.group}: {i.label}</option>)}
          </select>
          <button type="button" disabled={!adding.user_id || !adding.item} onClick={addPerson} className="orion-glass-control inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs disabled:opacity-50"><Plus className="h-3.5 w-3.5" aria-hidden="true" />Add</button>
        </div>
      </section>

      <label className="mt-4 flex items-start gap-3 rounded-xl border border-border p-3">
        <input type="checkbox" checked={data.github_by_team} disabled={setGithubByTeam.isPending}
          onChange={(e) => setGithubByTeam.mutate(e.target.checked, { onSuccess: () => toast.success(e.target.checked ? "GitHub is now for teams given it" : "GitHub is open to everyone again"), onError: (err) => toast.error(friendlyError(err)) })}
          className="mt-0.5 h-4 w-4 accent-primary" />
        <span>
          <span className="block text-sm text-foreground">For the whole company: the GitHub page only for teams given it</span>
          <span className="block text-xs text-muted-foreground">Off, everyone who can see tasks sees the GitHub page, as now. On, people below Admin see it only when one of their teams has “See the GitHub page”.</span>
        </span>
      </label>
    </section>
  );
}
