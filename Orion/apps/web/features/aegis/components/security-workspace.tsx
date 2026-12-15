"use client";

import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Ban, Bot, Building2, Check, Clock, Minus, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { ADMIN, useMe, usePeopleAccess } from "@/features/access/api";
import {
  useAegisMutations,
  useAegisOverview,
  useAgents,
  useMatrix,
  usePolicies,
} from "@/features/aegis/api";
import { useConfirm } from "@/shared/components/ui/confirm-dialog";
import { EmptyState } from "@/shared/components/ui/empty-state";
import { friendlyError } from "@/shared/lib/friendly-error";
import { cn } from "@/shared/lib/utils";

/**
 * Security & Access (ORION AEGIS). Every rule is enforced by the CRM API;
 * this screen only shows what the server returns and offers what it allows.
 */

const field =
  "orion-glass-control h-10 w-full rounded-lg px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-primary";
const primary =
  "inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition hover:opacity-90 disabled:opacity-50";
const quiet =
  "inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-muted-foreground transition hover:bg-foreground/5 hover:text-foreground";

const TABS = ["Organization", "Permission matrix", "Policies", "AI agents"] as const;
type Tab = (typeof TABS)[number];
const CAPABILITIES = ["read", "analyze", "generate", "recommend", "execute", "modify", "delete", "administer"];

function Panel({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="orion-panel min-w-0 p-4">
      <header className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-foreground">{title}</h2>
        {action}
      </header>
      {children}
    </section>
  );
}

const fail = (error: unknown) => toast.error(friendlyError(error));

function Organization({ isAdmin }: { isAdmin: boolean }) {
  const { data } = useAegisOverview();
  const people = usePeopleAccess();
  const m = useAegisMutations();
  const confirm = useConfirm();
  const [name, setName] = useState("");
  const managers = (people.data ?? []).filter((p) => p.level >= 3 && p.is_active);

  if (!data) return <p className="text-sm text-muted-foreground">Loading…</p>;
  const create = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    m.createDepartment.mutate({ name: name.trim() }, { onSuccess: () => setName(""), onError: fail });
  };

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {data.levels.map((l) => (
          <div key={l.level} className="orion-panel p-3">
            <p className="text-xs text-muted-foreground">{l.name}</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-foreground">{l.people}</p>
          </div>
        ))}
      </div>

      <Panel title="Departments">
        {isAdmin && (
          <form onSubmit={create} className="mb-3 flex gap-2">
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="New department, e.g. Engineering" className={field} maxLength={80} />
            <button type="submit" className={primary} disabled={m.createDepartment.isPending}><Plus className="h-4 w-4" />Add</button>
          </form>
        )}
        {data.departments.length === 0 ? (
          <EmptyState icon={Building2} title="No departments yet" description="Departments set each Manager's scope. Admins can add them here." />
        ) : (
          <ul className="divide-y divide-border">
            {data.departments.map((d) => (
              <li key={d.id} className="space-y-2 py-3">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm font-medium text-foreground">{d.name}</span>
                  {isAdmin && (
                    <button
                      type="button"
                      className={quiet}
                      onClick={async () => {
                        if (await confirm({ title: `Delete ${d.name}?`, description: "Its teams stay, without a department.", confirmLabel: "Delete", destructive: true }))
                          m.deleteDepartment.mutate(d.id, { onError: fail });
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />Delete
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span>Managers:</span>
                  {isAdmin ? (
                    <select
                      multiple
                      value={d.managers.map((x) => x.id)}
                      onChange={(e) =>
                        m.setManagers.mutate(
                          { id: d.id, user_ids: Array.from(e.target.selectedOptions, (o) => o.value) },
                          { onError: fail },
                        )
                      }
                      className="orion-glass-control min-h-16 rounded-lg px-2 py-1 text-xs text-foreground"
                    >
                      {managers.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.level_name})</option>)}
                    </select>
                  ) : (
                    <span className="text-foreground">{d.managers.map((x) => x.name).join(", ") || "none"}</span>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {d.teams.map((t) => (
                    <span key={t.id} className="inline-flex items-center gap-1 rounded-full bg-foreground/5 px-2.5 py-1 text-xs text-foreground">
                      {t.name}
                      {isAdmin && (
                        <button type="button" aria-label={`Remove ${t.name}`} onClick={() => m.placeTeam.mutate({ team: t.id, department_id: null }, { onError: fail })}>
                          <Minus className="h-3 w-3" />
                        </button>
                      )}
                    </span>
                  ))}
                  {isAdmin && data.unassigned_teams.length > 0 && (
                    <select
                      value=""
                      onChange={(e) => e.target.value && m.placeTeam.mutate({ team: e.target.value, department_id: d.id }, { onError: fail })}
                      className="orion-glass-control h-7 rounded-full px-2 text-xs text-foreground"
                    >
                      <option value="">Add a team…</option>
                      {data.unassigned_teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                    </select>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}

function PermissionMatrix() {
  const { data } = useMatrix();
  if (!data) return <p className="text-sm text-muted-foreground">Loading…</p>;
  return (
    <Panel title="Default permissions by level">
      <p className="mb-3 text-xs text-muted-foreground">
        What each level gets by default. Policies can deny any of these, or grant one for a limited time.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-muted-foreground">
              <th className="py-1.5 pr-4 font-medium">Permission</th>
              {data.levels.map((l) => <th key={l} className="px-2 py-1.5 text-center font-medium">{l}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {data.rows.map((r) => (
              <tr key={r.permission}>
                <td className="py-1.5 pr-4"><span className="font-mono text-xs text-foreground">{r.permission}</span><span className="block text-xs text-muted-foreground">{r.description}</span></td>
                {data.levels.map((l) => (
                  <td key={l} className="px-2 text-center">
                    {r.levels[l] ? <Check className="mx-auto h-4 w-4 text-emerald-500" aria-label="yes" /> : <span className="text-muted-foreground" aria-label="no">·</span>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

function Policies({ isAdmin }: { isAdmin: boolean }) {
  const { data } = usePolicies();
  const people = usePeopleAccess();
  const matrix = useMatrix();
  const m = useAegisMutations();
  const [form, setForm] = useState({ effect: "deny" as "allow" | "deny", user_id: "", permission: "", reason: "", hours: 8 });
  const names = useMemo(() => new Map((people.data ?? []).map((p) => [p.id, p.name])), [people.data]);
  const targets = (people.data ?? []).filter((p) => p.can_manage && !p.is_you);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    m.createPolicy.mutate(
      { effect: form.effect, user_id: form.user_id, permission: form.permission, reason: form.reason, hours: form.effect === "allow" ? form.hours : undefined },
      { onSuccess: () => { toast.success("Policy saved"); setForm({ ...form, permission: "", reason: "" }); }, onError: fail },
    );
  };

  return (
    <div className="space-y-3">
      {isAdmin && (
        <Panel title="Add a policy">
          <form onSubmit={submit} className="grid gap-2 md:grid-cols-6">
            <select value={form.effect} onChange={(e) => setForm({ ...form, effect: e.target.value as "allow" | "deny" })} className={field}>
              <option value="deny">Deny</option>
              <option value="allow">Grant for a time</option>
            </select>
            <select required value={form.user_id} onChange={(e) => setForm({ ...form, user_id: e.target.value })} className={field}>
              <option value="">Person…</option>
              {targets.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <select required value={form.permission} onChange={(e) => setForm({ ...form, permission: e.target.value })} className={field}>
              <option value="">Permission…</option>
              {form.effect === "deny" && <option value="*">everything (*)</option>}
              {(matrix.data?.rows ?? []).map((r) => <option key={r.permission} value={r.permission}>{r.permission}</option>)}
            </select>
            {form.effect === "allow" ? (
              <input type="number" min={1} max={168} value={form.hours} onChange={(e) => setForm({ ...form, hours: Number(e.target.value) })} className={field} aria-label="Hours" />
            ) : <span className="hidden md:block" />}
            <input required minLength={3} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="Reason" className={field} />
            <button type="submit" className={primary} disabled={m.createPolicy.isPending}>Save</button>
          </form>
        </Panel>
      )}
      <Panel title="Active policies">
        {!data?.length ? (
          <p className="py-3 text-xs text-muted-foreground">No denies or timed grants are in force.</p>
        ) : (
          <ul className="divide-y divide-border">
            {data.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm">
                <span className="flex min-w-0 items-center gap-2">
                  {p.effect === "deny" ? <Ban className="h-4 w-4 text-destructive" /> : <Clock className="h-4 w-4 text-amber-500" />}
                  <span className="font-mono text-xs">{p.permission}</span>
                  <span className="text-muted-foreground">for {p.user_id ? names.get(p.user_id) ?? "a person" : "an agent"} · {p.reason}</span>
                  {p.expires_at && <span className="text-xs text-muted-foreground">until {new Date(p.expires_at).toLocaleString("en-IN")}</span>}
                </span>
                {isAdmin && <button type="button" className={quiet} onClick={() => m.revokePolicy.mutate(p.id, { onError: fail })}>Revoke</button>}
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}

function Agents({ isAdmin, me, permissions }: { isAdmin: boolean; me?: string; permissions: string[] }) {
  const { data } = useAgents();
  const m = useAegisMutations();
  const [name, setName] = useState("");
  const [caps, setCaps] = useState<string[]>(["read"]);
  const [perms, setPerms] = useState<string[]>([]);
  const grantable = permissions.filter((p) => !["aegis:write", "workspace:admin", "api_keys:write", "webhooks:write", "integrations:write"].includes(p)).sort();
  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  return (
    <div className="space-y-3">
      {isAdmin && (
        <Panel title="Register an agent">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              m.createAgent.mutate({ name, capabilities: caps, permissions: perms }, { onSuccess: () => { setName(""); setPerms([]); toast.success("Agent registered"); }, onError: fail });
            }}
            className="space-y-3"
          >
            <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Agent name, e.g. nova-sales-writer" className={field} maxLength={80} />
            <div className="flex flex-wrap gap-1.5">
              {CAPABILITIES.map((c) => (
                <button key={c} type="button" onClick={() => setCaps(toggle(caps, c))} className={cn("rounded-full px-2.5 py-1 text-xs", caps.includes(c) ? "bg-primary/15 text-primary" : "bg-foreground/5 text-muted-foreground")}>{c}</button>
              ))}
            </div>
            <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
              {grantable.map((p) => (
                <button key={p} type="button" onClick={() => setPerms(toggle(perms, p))} className={cn("rounded-full px-2.5 py-1 font-mono text-xs", perms.includes(p) ? "bg-primary/15 text-primary" : "bg-foreground/5 text-muted-foreground")}>{p}</button>
              ))}
            </div>
            <button type="submit" className={primary} disabled={m.createAgent.isPending}>Register</button>
          </form>
        </Panel>
      )}
      <Panel title="Agents">
        {!data?.length ? (
          <EmptyState icon={Bot} title="No agents registered" description="Every Nova agent or automation gets its own identity and never more access than its owner." />
        ) : (
          <ul className="divide-y divide-border">
            {data.map((a) => (
              <li key={a.id} className="flex flex-wrap items-start justify-between gap-3 py-3 text-sm">
                <div className="min-w-0 space-y-1">
                  <p className="font-medium text-foreground">{a.name} {!a.is_active && <span className="text-xs text-destructive">revoked</span>}</p>
                  <p className="text-xs text-muted-foreground">{a.capabilities.join(" · ") || "no capabilities"}</p>
                  <p className="font-mono text-xs text-muted-foreground">{a.effective_permissions.join(", ") || "no effective permissions"}</p>
                </div>
                {a.is_active && (isAdmin || a.owner_id === me) && (
                  <button type="button" className={quiet} onClick={() => m.revokeAgent.mutate(a.id, { onError: fail })}>Revoke</button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}

export function SecurityWorkspace() {
  const me = useMe().data;
  const [tab, setTab] = useState<Tab>("Organization");
  const isAdmin = (me?.level ?? 1) >= ADMIN && Boolean(me?.permissions.includes("aegis:write"));

  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-xl font-semibold text-foreground">Security &amp; Access</h1>
        <p className="text-sm text-muted-foreground">One policy engine for every person, agent and action. Deny by default; every change is audited.</p>
      </header>
      <nav className="flex flex-wrap gap-1" aria-label="Security sections">
        {TABS.map((t) => (
          <button key={t} type="button" onClick={() => setTab(t)} aria-current={tab === t ? "page" : undefined}
            className={cn("rounded-lg px-3 py-1.5 text-sm", tab === t ? "bg-primary/15 font-medium text-primary" : "text-muted-foreground hover:bg-foreground/5")}>
            {t}
          </button>
        ))}
      </nav>
      {tab === "Organization" && <Organization isAdmin={isAdmin} />}
      {tab === "Permission matrix" && <PermissionMatrix />}
      {tab === "Policies" && <Policies isAdmin={isAdmin} />}
      {tab === "AI agents" && <Agents isAdmin={isAdmin} me={me?.user_id} permissions={me?.permissions ?? []} />}
    </div>
  );
}
