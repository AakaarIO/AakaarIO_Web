"use client";

import { useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Pencil, Plus, Search, Star, Trash2, UserRound, Users, UsersRound, Video, X } from "lucide-react";
import { toast } from "sonner";

import { Avatar, AvatarFallback } from "@/shared/components/ui/avatar";
import { StatCard } from "@/shared/components/insights";
import { cn, getInitials } from "@/shared/lib/utils";
import { useSessions, type WorkSession } from "@/features/sessions/api";
import { useTasks, type ApiTask } from "@/features/crm/api";
import { Counts, TeamGroups } from "@/features/tasks/components/team-groups";
import { Owner } from "@/features/sessions/components/sessions-workspace";
import { TeamDetail } from "./team-detail";
import { usePeople, useTeamMutations, useTeams, type Person, type Team, type TeamRole } from "../api";
import { useCan } from "@/features/access/api";
import { PeoplePicker } from "./people-picker";
import { useDebouncedValue } from "@/shared/hooks/use-debounced-value";
import { useConfirm } from "@/shared/components/ui/confirm-dialog";
import { EmptyState } from "@/shared/components/ui/empty-state";
import { FieldError } from "@/shared/components/ui/field-error";
import { useFormValidation } from "@/shared/hooks/use-form-validation";
import { maxLength, required, rules } from "@/shared/lib/validators";

const field = "orion-glass-control mt-1.5 h-10 w-full rounded-lg px-3 text-sm text-foreground outline-none aria-[invalid]:border-destructive/60";
const NAME_RULES = { name: rules(required("a name for the team"), maxLength(80, "The name")) };

function TeamDialog({ team, people, onClose }: { team: Team | null; people: Person[]; onClose: () => void }) {
  const { create, update } = useTeamMutations();
  const [name, setName] = useState(team?.name ?? "");
  const [description, setDescription] = useState(team?.description ?? "");
  const [selected, setSelected] = useState<string[]>(team?.members.map((m) => m.id) ?? []);
  const [roles, setRoles] = useState<Record<string, TeamRole>>(
    Object.fromEntries((team?.members ?? []).map((m) => [m.id, m.role])),
  );
  const saving = create.isPending || update.isPending;
  const v = useFormValidation({ name }, NAME_RULES, "team");

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!v.validateAll()) return;
    const body = {
      name: name.trim(),
      description: description.trim() || null,
      members: selected.map((id) => ({ user_id: id, role: roles[id] ?? ("member" as TeamRole) })),
    };
    // the list updates at once; a failed save rolls back with its own toast
    if (team) update.mutate({ id: team.id, ...body }, { onSuccess: () => toast.success("Team updated") });
    else create.mutate(body, { onSuccess: () => toast.success("Team created") });
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4" role="dialog" aria-modal="true" aria-labelledby="team-dialog-title">
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-black/70 backdrop-blur-sm" />
      <form onSubmit={submit} noValidate className="neon-panel relative z-10 flex max-h-[calc(100dvh-2rem)] w-full max-w-xl flex-col rounded-2xl p-5 shadow-floating">
        <header className="flex items-start justify-between gap-3">
          <div>
            <h2 id="team-dialog-title" className="text-base font-semibold text-foreground">{team ? "Edit team" : "New team"}</h2>
            <p className="mt-1 text-xs text-muted-foreground">Group people and choose who leads. Leads can manage the team and its Sync-up capsules.</p>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="grid h-8 w-8 place-items-center text-muted-foreground">
            <X className="h-4 w-4" />
          </button>
        </header>
        <div className="mt-5 min-h-0 space-y-4 overflow-y-auto pr-1">
          <label className="block text-xs text-muted-foreground">
            Team name
            <input autoFocus value={name} onChange={(e) => setName(e.target.value)} {...v.field("name")} placeholder="e.g. Sales EMEA" className={field} />
            <FieldError id={v.errorId("name")} message={v.error("name")} />
          </label>
          <label className="block text-xs text-muted-foreground">
            What the team does <span className="opacity-70">(optional)</span>
            <textarea value={description} maxLength={2000} onChange={(e) => setDescription(e.target.value)} className="orion-glass-control mt-1.5 min-h-20 w-full resize-none rounded-lg p-3 text-sm text-foreground outline-none" />
          </label>
          <PeoplePicker people={people} selected={selected} onChange={setSelected} roles={roles} onRolesChange={setRoles} label="Members" />
        </div>
        <footer className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg border border-border px-4 py-2 text-xs text-muted-foreground">Cancel</button>
          <button type="submit" disabled={saving} className="orion-add-widget rounded-lg px-4 py-2 text-xs font-semibold disabled:opacity-60">
            {saving ? "Saving…" : team ? "Save changes" : "Create team"}
          </button>
        </footer>
      </form>
    </div>
  );
}

function TeamCard({ team, sessions, tasks, onEdit, onDelete }: { team: Team; sessions: WorkSession[]; tasks: ApiTask[]; onEdit: () => void; onDelete: () => void }) {
  const leads = team.members.filter((m) => m.role === "lead");
  const managers = team.managers.filter((m) => !leads.some((l) => l.id === m.id)); // said once when they also lead it
  return (
    <article className="neon-panel relative flex flex-col rounded-2xl p-4 transition hover:border-primary/35">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-sm font-semibold"><Link href={`/team?id=${team.id}`} className="text-foreground after:absolute after:inset-0 after:rounded-2xl hover:text-primary focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-primary">{team.name}</Link></h2>
          <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{team.description || "No description yet."}</p>
        </div>
        {team.can_manage ? (
          <div className="relative z-10 flex shrink-0 gap-1">
            <button type="button" onClick={onEdit} aria-label={`Edit ${team.name}`} className="grid h-7 w-7 place-items-center rounded-lg text-muted-foreground hover:bg-foreground/5 hover:text-foreground">
              <Pencil className="h-3.5 w-3.5" />
            </button>
            <button type="button" onClick={onDelete} aria-label={`Delete ${team.name}`} className="grid h-7 w-7 place-items-center rounded-lg text-muted-foreground hover:bg-red-500/10 hover:text-red-400">
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : null}
      </header>
      <p className="mt-3 text-xs text-muted-foreground">
        {team.members.length} {team.members.length === 1 ? "member" : "members"}
        {leads.length ? ` · led by ${leads.map((l) => l.name).join(", ")}` : " · no lead yet"}
        {managers.length ? ` · ${managers.length === 1 ? "manager" : "managers"} ${managers.map((m) => m.name).join(", ")}` : ""}
      </p>
      {team.can_see_work ? <Counts tasks={tasks} className="mt-2" /> : null}
      <ul className="mt-3 flex-1 space-y-1.5" aria-label={`${team.name} members`}>
        {team.members.slice(0, 6).map((m) => (
          <li key={m.id} className="flex items-center gap-2">
            <Avatar className="h-6 w-6">
              <AvatarFallback className="text-xs">{getInitials(m.name)}</AvatarFallback>
            </Avatar>
            <span className="min-w-0 flex-1 truncate text-xs text-foreground">{m.name}</span>
            {m.role === "lead" ? (
              <span className="flex items-center gap-1 rounded-md border border-amber-500/25 bg-amber-500/10 px-1.5 py-0.5 text-xs text-amber-400">
                <Star className="h-2.5 w-2.5 fill-current" aria-hidden="true" /> Lead
              </span>
            ) : null}
          </li>
        ))}
        {team.members.length > 6 ? <li className="text-xs text-muted-foreground">+{team.members.length - 6} more</li> : null}
        {team.members.length === 0 ? <li className="text-xs text-muted-foreground">No members yet.</li> : null}
      </ul>
      {team.can_see_work ? (
        <div className="relative z-10 mt-4 space-y-2 border-t border-border pt-3">
          {sessions.length ? sessions.map((s) => (
            <Link key={s.id} href={`/sessions?id=${s.id}`} className="block rounded-lg px-1 py-0.5 hover:bg-foreground/[0.04]">
              <span className="flex items-center justify-between gap-2 text-xs"><span className="min-w-0 truncate font-medium text-foreground">{s.name}</span><span className={cn("shrink-0 tabular-nums text-muted-foreground", s.progress.health === "at_risk" && "text-destructive")}>{s.progress.health === "at_risk" ? "At risk · " : ""}{s.progress.percent}%</span></span>
              <span className="mt-1 flex items-center gap-2"><Owner session={s} /><span className="h-1.5 flex-1 overflow-hidden rounded-full bg-foreground/10"><span className="block h-full bg-emerald-500" style={{ width: `${s.progress.percent}%` }} /></span></span>
            </Link>
          )) : <p className="text-xs text-muted-foreground">No session is running.</p>}
        </div>
      ) : null}
      <Link href={`/sync-up?team=${team.id}`} className="orion-glass-control relative z-10 mt-3 flex h-8 items-center justify-center gap-2 rounded-lg text-xs text-foreground">
        <Video className="h-3.5 w-3.5 text-primary" aria-hidden="true" /> Sync-up capsules
      </Link>
    </article>
  );
}

export function TeamWorkspace() {
  const confirm = useConfirm();
  const canCreate = useCan()("teams:write");
  const teamsQuery = useTeams();
  const peopleQuery = usePeople();
  const allTasks = useTasks().data;
  const openId = useSearchParams().get("id");
  // A company-wide session is every team's session too.
  const running = (useSessions().data ?? []).filter((s) => s.state === "active" || s.state === "ended");
  const { remove } = useTeamMutations();
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebouncedValue(query);
  const [editing, setEditing] = useState<Team | null | undefined>(undefined); // undefined: closed, null: new

  const teams = useMemo(() => teamsQuery.data ?? [], [teamsQuery.data]);
  const people = useMemo(() => peopleQuery.data ?? [], [peopleQuery.data]);
  const stats = useMemo(() => {
    const inTeams = new Set(teams.flatMap((t) => t.members.map((m) => m.id)));
    return {
      inTeams: inTeams.size,
      leads: new Set(teams.flatMap((t) => t.members.filter((m) => m.role === "lead").map((m) => m.id))).size,
      unassigned: people.filter((p) => !inTeams.has(p.id)).length,
    };
  }, [teams, people]);
  const shown = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    if (!q) return teams;
    return teams.filter((t) => `${t.name} ${t.description ?? ""} ${t.members.map((m) => `${m.name} ${m.email}`).join(" ")}`.toLowerCase().includes(q));
  }, [teams, debouncedQuery]);

  async function confirmDelete(team: Team) {
    if (!(await confirm({ title: `Delete “${team.name}”?`, description: "Its Sync-up capsules and their meetings are deleted too.", confirmLabel: "Delete team" }))) return;
    remove.mutate(team.id, { onSuccess: () => toast.success("Team deleted") });
  }

  if (openId && teamsQuery.data) return <TeamDetail key={openId} team={teams.find((t) => t.id === openId)} />;

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">Team</h1>
          <p className="mt-1 text-sm text-muted-foreground">Your company&apos;s teams, who is in them and who leads them.</p>
        </div>
        {canCreate ? (
          <button type="button" onClick={() => setEditing(null)} className="orion-add-widget flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold text-primary-foreground transition hover:brightness-110 active:scale-[0.98]">
            <Plus className="h-4 w-4" /> New team
          </button>
        ) : null}
      </header>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={UsersRound} label="Teams" value={teams.length.toLocaleString()} caption="In this workspace" info="Teams in your company that you can see." />
        <StatCard icon={Users} label="People in teams" value={stats.inTeams.toLocaleString()} caption={`Of ${people.length} in the workspace`} info="Different people who are in at least one team." />
        <StatCard icon={Star} label="Leads" value={stats.leads.toLocaleString()} caption="Can manage their team" info="People marked as a lead of a team. A lead can manage that team." />
        <StatCard icon={UserRound} label="Not in a team" value={stats.unassigned.toLocaleString()} caption="Ready to be added" info="People in the company who aren't in any team yet." />
      </div>

      <label className="orion-glass-control flex h-9 max-w-md items-center gap-2 rounded-lg px-3">
        <Search className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search teams or people" aria-label="Search teams or people" className="min-w-0 flex-1 bg-transparent text-xs text-foreground outline-none" />
      </label>

      {teamsQuery.isLoading ? (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3" aria-busy="true">
          {[0, 1, 2].map((i) => <div key={i} className="neon-panel h-56 animate-pulse rounded-2xl" />)}
        </div>
      ) : teamsQuery.isError ? (
        <div role="alert" className="neon-panel rounded-2xl p-4 text-center text-xs text-muted-foreground">
          {teamsQuery.error instanceof Error ? teamsQuery.error.message : "Couldn't load teams."}
          <button type="button" onClick={() => teamsQuery.refetch()} className="ml-2 text-primary">Try again</button>
        </div>
      ) : shown.length === 0 ? (
        teams.length ? (
          <EmptyState icon={UsersRound} title="No team matches your search" description="Try another name, or clear the search."
            action={{ label: "Clear search", icon: X, onClick: () => setQuery("") }} />
        ) : (
          <EmptyState icon={UsersRound} title="No teams yet" description={canCreate ? "Create your first team to group people and give it a lead." : "An Admin can create teams."}
            action={canCreate ? { label: "Create team", onClick: () => setEditing(null) } : undefined} />
        )
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {shown.map((team) => <TeamCard key={team.id} team={team} tasks={(allTasks ?? []).filter((t) => t.team_id === team.id)} sessions={running.filter((s) => !s.team || s.team.id === team.id).sort((a, b) => Number(!a.team) - Number(!b.team))} onEdit={() => setEditing(team)} onDelete={() => confirmDelete(team)} />)}
        </div>
      )}

      {allTasks?.length && shown.length ? (
        <section aria-label="Tasks by team" className="space-y-2 pt-2">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div><h2 className="text-sm font-semibold text-foreground">Tasks by team</h2><p className="text-xs text-muted-foreground">Every task you can see, in the team it is for. Most pressing first: P0, then P1, P2 and P3.</p></div>
            <Link href="/tasks?view=teams" className="text-xs font-medium text-primary">Open in Tasks</Link>
          </div>
          <div className="orion-panel"><TeamGroups tasks={allTasks} teams={shown} /></div>
        </section>
      ) : null}

      {editing !== undefined ? <TeamDialog team={editing} people={people} onClose={() => setEditing(undefined)} /> : null}
    </div>
  );
}
