"use client";

import Link from "next/link";

/**
 * Settings — `/api/v1/workspace`. Shows only what is stored and saves only
 * through the server (which re-checks permissions); success appears after the
 * saved state comes back. The plan and the account itself are managed in
 * AakaarIO (single sign-on), so they're read-only here and say so.
 */

import { useState } from "react";
import { useRouter } from "next/navigation";
import { BellOff, Building2, CreditCard, Loader2, LogOut, ScrollText, Shield, Users } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { cn } from "@/shared/lib/utils";
import { crmApi } from "@/shared/lib/api-client";
import { aakaarioUrl } from "@/shared/lib/aakaario";
import { fetchAudit, fetchMembers, fetchRoles, fetchWorkspace, renameWorkspace, setMemberRoles, signOutEverywhere, type MemberInfo, type RoleInfo } from "../../api";
import { BeltPageFrame } from "../belt-page-frame";
import { ConfirmTyped, ErrorNote, Pill, Stat, Tabs, Unavailable, field, label, when } from "../platform-ui";

const keys = { ws: ["data-belt", "workspace"] as const, members: ["data-belt", "workspace", "members"] as const, roles: ["data-belt", "workspace", "roles"] as const };

function useMyPermissions() {
  const me = useQuery({ queryKey: ["crm", "me", "permissions"], queryFn: () => crmApi<{ permissions: string[]; email: string }>("/api/v1/auth/me") });
  return { can: (p: string) => !!me.data?.permissions.includes(p), loaded: me.isSuccess };
}

function Workspace({ canAdmin }: { canAdmin: boolean }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: keys.ws, queryFn: fetchWorkspace });
  const [name, setName] = useState<string | null>(null);
  const save = useMutation({ mutationFn: (n: string) => renameWorkspace(n),
    onSuccess: (w) => { qc.setQueryData(keys.ws, w); setName(null); toast.success(`Saved — the workspace is now “${w.name}”`); },
    onError: (e: Error) => toast.error("Not saved", { description: e.message }) });
  if (q.isPending) return <p className="text-xs text-muted-foreground">Loading…</p>;
  if (q.isError) return <ErrorNote error={q.error} />;
  const w = q.data;
  const value = name ?? w.name;
  const ent = w.entitlements as Record<string, unknown>;
  return (
    <div className="flex flex-col gap-3">
      <form className="orion-panel flex flex-col gap-2 p-3" onSubmit={(e) => { e.preventDefault(); if (value.trim() && value !== w.name) save.mutate(value.trim()); }}>
        <span className={label}>Workspace name</span>
        <div className="flex flex-wrap gap-2">
          <input value={value} onChange={(e) => setName(e.target.value)} disabled={!canAdmin} maxLength={200} className={cn(field, "w-72 disabled:opacity-60")} aria-label="Workspace name" />
          <button type="submit" disabled={!canAdmin || !value.trim() || value === w.name || save.isPending} className="orion-add-widget flex h-8 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold disabled:opacity-50">
            {save.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} Save
          </button>
        </div>
        <p className="text-xs text-muted-foreground">{canAdmin ? "Visible to everyone in the workspace. Changes are audited." : "Only workspace administrators can rename the workspace."} · slug <span className="font-mono">{w.slug}</span> · created {when(w.created_at)}</p>
      </form>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <Stat title="Plan" value={w.plan ? w.plan.replace("orion_", "ORION ").replace(/\b\w/g, (c) => c.toUpperCase()) : "—"} note={w.plan_expires_at ? `renews/ends ${when(w.plan_expires_at)}` : "from AakaarIO"} />
        <Stat title="Members" value={w.members} note={ent.max_users ? `active, of ${String(ent.max_users)} seats` : "active people · no seat limit set"} />
        <Stat title="Automations" value={w.automation_included ? "Included" : "Not included"} note={w.automation_included ? (w.automation_runs ? `${Number(w.automation_runs).toLocaleString("en-IN")} runs a month` : "no monthly run limit") : "ORION Pro or the Automation add-on"} />
        <Stat title="Account" value={w.linked_to_aakaario ? "AakaarIO SSO" : "Local"} note={w.linked_to_aakaario ? "sign-in and billing live in AakaarIO" : ""} />
      </div>
    </div>
  );
}

function Members({ canAdmin }: { canAdmin: boolean }) {
  const qc = useQueryClient();
  const members = useQuery({ queryKey: keys.members, queryFn: fetchMembers });
  const roles = useQuery({ queryKey: keys.roles, queryFn: fetchRoles });
  const [editing, setEditing] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const save = useMutation({ mutationFn: (p: { id: string; roles: string[] }) => setMemberRoles(p.id, p.roles),
    onSuccess: () => { toast.success("Roles saved"); setEditing(null); qc.invalidateQueries({ queryKey: keys.members }); },
    onError: (e: Error) => toast.error("Roles not saved", { description: e.message }) });
  if (members.isPending || roles.isPending) return <p className="text-xs text-muted-foreground">Loading members…</p>;
  if (members.isError) return <ErrorNote error={members.error} />;
  if (roles.isError) return <ErrorNote error={roles.error} />;
  const start = (m: MemberInfo) => { setEditing(m.id); setPicked(m.roles.map((r) => r.id)); };
  return (
    <div className="flex flex-col gap-3">
      <div className="orion-panel overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead><tr className="text-xs uppercase tracking-wider text-muted-foreground">{["Member", "Sign-in", "Roles", "Joined", ""].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr></thead>
          <tbody>{members.data.map((m) => (
            <tr key={m.id} className="border-t border-border align-top">
              <td className="px-3 py-2"><span className="block text-foreground">{m.full_name}{m.is_you ? " (you)" : ""}</span><span className="text-muted-foreground">{m.email}</span></td>
              <td className="px-3 py-2">{m.sso ? "AakaarIO SSO" : "password"}{m.is_active ? "" : " · disabled"}</td>
              <td className="px-3 py-2">{editing === m.id ? (
                <div className="flex flex-col gap-1">
                  {roles.data.map((r: RoleInfo) => (
                    <label key={r.id} className="flex items-center gap-1.5"><input type="checkbox" checked={picked.includes(r.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, r.id] : picked.filter((x) => x !== r.id))} />
                      {r.name}{r.is_admin ? <span className="text-xs text-amber-300"> admin</span> : null}</label>
                  ))}
                </div>
              ) : m.roles.map((r) => <Pill key={r.id} status="unknown">{r.name}</Pill>)}</td>
              <td className="px-3 py-2 text-muted-foreground">{when(m.created_at)}</td>
              <td className="px-3 py-2 text-right">{canAdmin ? (editing === m.id ? (
                <span className="flex justify-end gap-1.5">
                  <button type="button" onClick={() => save.mutate({ id: m.id, roles: picked })} disabled={save.isPending} className="orion-add-widget flex h-7 items-center gap-1 rounded-md px-2 font-semibold">{save.isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : null} Save</button>
                  <button type="button" onClick={() => setEditing(null)} className="h-7 px-2 text-muted-foreground">Cancel</button>
                </span>
              ) : <button type="button" onClick={() => start(m)} className="text-primary hover:underline">Change roles</button>) : null}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      <details className="orion-panel p-3 text-xs">
        <summary className="cursor-pointer font-medium text-foreground">What each role can do</summary>
        <ul className="mt-2 flex flex-col gap-2">{roles.data.map((r) => (
          <li key={r.id}><b className="text-foreground">{r.name}</b>{r.description ? ` — ${r.description}` : ""}<p className="mt-0.5 font-mono text-xs text-muted-foreground">{r.permissions.join("  ")}</p></li>
        ))}</ul>
      </details>
      <p className="text-xs text-muted-foreground">New members join through AakaarIO single sign-on. The last administrator can’t remove their own admin role.</p>
    </div>
  );
}

function Security() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const out = useMutation({ mutationFn: signOutEverywhere,
    onSuccess: () => { toast.success("Every session was revoked — sign in again"); setOpen(false); setTimeout(() => router.push("/login"), 800); },
    onError: (e: Error) => toast.error("Not done", { description: e.message }) });
  return (
    <div className="flex flex-col gap-3">
      <section className="orion-panel flex flex-col gap-2 p-3">
        <span className="flex items-center gap-1.5 text-sm font-semibold text-foreground"><LogOut className="h-3.5 w-3.5" /> Sign out everywhere</span>
        <p className="text-xs text-muted-foreground">Revokes every session and token for your account on every device — this one included. Use it if a device was lost or a token may have leaked.</p>
        <button type="button" onClick={() => setOpen(true)} className="flex h-8 w-fit items-center gap-1.5 rounded-lg border border-red-400/40 px-3 text-sm text-red-200">Sign out everywhere…</button>
      </section>
      <section className="orion-panel flex flex-col gap-1.5 p-3 text-xs">
        <span className="flex items-center gap-1.5 text-sm font-semibold text-foreground"><Shield className="h-3.5 w-3.5" /> Password and two-factor</span>
        <p className="text-muted-foreground">Change your password and see how you sign in, right here in ORION. Every sign-in is confirmed with a code sent to your email.</p>
        <Link href="/settings?tab=security" className="w-fit text-primary hover:underline">Open security settings →</Link>
      </section>
      <ConfirmTyped open={open} title="Sign out everywhere?" phrase="sign out" action="Sign out everywhere" busy={out.isPending}
        body="All of your sessions end immediately, including this one." onConfirm={() => out.mutate()} onClose={() => setOpen(false)} />
    </div>
  );
}

function Audit() {
  const [page, setPage] = useState(0);
  const [action, setAction] = useState("");
  const q = useQuery({ queryKey: ["data-belt", "audit", page, action], queryFn: () => fetchAudit({ limit: 25, offset: page * 25, action }) });
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <input value={action} onChange={(e) => { setAction(e.target.value); setPage(0); }} placeholder="Filter by action, e.g. member" className={cn(field, "w-64")} aria-label="Filter by action" />
        {q.data ? <span className="ml-auto text-xs text-muted-foreground">{q.data.total} entries · append-only</span> : null}
      </div>
      {q.isPending ? <p className="text-xs text-muted-foreground">Loading the audit trail…</p> : q.isError ? <ErrorNote error={q.error} /> : q.data.items.length === 0 ? <Unavailable>No audit entries match.</Unavailable> : (
        <div className="orion-panel overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead><tr className="text-xs uppercase tracking-wider text-muted-foreground">{["When", "Who", "Action", "Entity", "Change"].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr></thead>
            <tbody>{q.data.items.map((a) => (
              <tr key={a.id} className="border-t border-border align-top">
                <td className="whitespace-nowrap px-3 py-1.5 text-muted-foreground">{when(a.at)}</td><td className="px-3 py-1.5">{a.actor ?? "—"}</td>
                <td className="px-3 py-1.5 font-mono text-foreground">{a.action}</td><td className="px-3 py-1.5 text-muted-foreground">{a.entity_type}</td>
                <td className="max-w-[380px] truncate px-3 py-1.5 font-mono text-xs text-muted-foreground" title={JSON.stringify({ before: a.before, after: a.after })}>
                  {a.before ? `${JSON.stringify(a.before)} → ` : ""}{JSON.stringify(a.after ?? {})}</td>
              </tr>
            ))}</tbody>
          </table>
          <div className="flex items-center justify-end gap-2 border-t border-border px-3 py-1.5 text-xs">
            <button type="button" disabled={page === 0} onClick={() => setPage(page - 1)} className="px-2 disabled:opacity-40">Previous</button>
            <span className="text-muted-foreground">Page {page + 1} of {Math.max(1, Math.ceil(q.data.total / 25))}</span>
            <button type="button" disabled={(page + 1) * 25 >= q.data.total} onClick={() => setPage(page + 1)} className="px-2 disabled:opacity-40">Next</button>
          </div>
        </div>
      )}
    </div>
  );
}

const TABS = [
  { id: "workspace", label: "Workspace", icon: Building2 }, { id: "members", label: "Team & access", icon: Users }, { id: "security", label: "Security", icon: Shield },
  { id: "notifications", label: "Notifications", icon: BellOff }, { id: "billing", label: "Usage & billing", icon: CreditCard }, { id: "audit", label: "Audit log", icon: ScrollText },
] as const;

export function SettingsWorkspace() {
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("workspace");
  const perms = useMyPermissions();
  const canAdmin = perms.can("workspace:admin");
  return (
    <BeltPageFrame title="Settings" subtitle="Your workspace, who's in it and what they can do, security, and the audit trail. Everything here is saved on the server and audited.">
      <Tabs tabs={[...TABS].filter((t) => t.id !== "audit" || perms.can("audit:read") || !perms.loaded)} value={tab} onChange={setTab} label="Settings sections" />
      {tab === "workspace" ? <Workspace canAdmin={canAdmin} /> : tab === "members" ? <Members canAdmin={canAdmin} /> : tab === "security" ? <Security />
        : tab === "audit" ? <Audit />
          : tab === "notifications" ? <Unavailable>ORION doesn’t send notifications yet — there are no email/Slack channels or alert rules to configure. Monitoring shows current issues; AakaarIO notifications are configured in AakaarIO.</Unavailable>
            : (
              <div className="flex flex-col gap-2">
                <Unavailable>Billing is handled by AakaarIO: your ORION plan and add-ons are bought there and arrive here through single sign-on.</Unavailable>
                <a href={aakaarioUrl("/pricing")} className="w-fit text-xs text-primary hover:underline">Open AakaarIO billing →</a>
              </div>
            )}
    </BeltPageFrame>
  );
}
