import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { crmApi, dataBeltApi } from "@/shared/lib/api-client";
import { withBase } from "@/shared/lib/base-path";
import { useAuthStore } from "@/store/auth-store";

/** Access levels, people and invitations (CRM API: /api/v1/access). */

export const OWNER = 5;
export const ADMIN = 4;
export const MANAGER = 3;
export const TEAM_LEAD = 2;

export interface Me {
  user_id: string;
  email: string;
  full_name: string;
  permissions: string[];
  level: number;
  level_name: string;
  workspace_name: string;
  /** Whether the Secure Vault exists for this person. */
  vault: boolean;
  /** A starting password is still in use: the app asks for a new one first. */
  must_change_password?: boolean;
  /** False for accounts that have only signed in through AakaarIO so far. */
  has_password?: boolean;
  /** Linked to an AakaarIO account (can also arrive through "Continue with AakaarIO"). */
  aakaario_linked?: boolean;
  plan?: string | null;
  /** IANA zone the person picked (null until set). */
  timezone?: string | null;
  /** The workspace's default zone for members who haven't picked one. */
  workspace_timezone?: string | null;
  /** What ORION uses: theirs, else the workspace's, else Asia/Kolkata. */
  effective_timezone?: string;
}

export interface LevelOption {
  level: number;
  name: string;
}

export interface AuditRow {
  id: string;
  action: string;
  actor: string;
  about: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  at: string;
}

export interface Overview {
  level: number;
  level_name: string;
  workspace: string;
  tasks: { open: number; overdue: number; due_today: number; due_this_week: number; completed_this_week: number; in_review: number };
  my_tasks: { id: string; title: string; due_date: string | null }[];
  grantable: LevelOption[];
  /** Manager and above */
  pending_invites?: number;
  by_level?: (LevelOption & { count: number })[];
  /** Admin and above */
  seats?: { used: number; limit: number | null };
  teams?: { id: string; name: string; members: number; open: number; overdue: number }[];
  recent_changes?: AuditRow[];
}

export interface PersonAccess {
  id: string;
  name: string;
  email: string;
  level: number;
  level_name: string;
  manager_id: string | null;
  manager_name: string | null;
  is_active: boolean;
  is_you: boolean;
  account_holder: boolean;
  can_manage: boolean;
  open_tasks: number;
  overdue_tasks: number;
  joined: string;
}

export interface Invite {
  id: string;
  email: string;
  level: number;
  level_name: string;
  manager_name: string | null;
  invited_by: string | null;
  expires_at: string;
  expired: boolean;
  can_manage: boolean;
}

/** Only returned once, when the link is made. */
export type InviteWithLink = Invite & { token: string; emailed?: boolean };

const keys = {
  me: ["orion", "access", "me"] as const,
  all: ["orion", "access"] as const,
  overview: ["orion", "access", "overview"] as const,
  people: ["orion", "access", "people"] as const,
  invites: ["orion", "access", "invites"] as const,
  workspaces: ["orion", "access", "workspaces"] as const,
};

const useSignedIn = () => useAuthStore((state) => Boolean(state.accessToken));

/** Who is signed in, read from the server so a level change shows on the next page. */
export function useMe() {
  const enabled = useSignedIn();
  return useQuery({ queryKey: keys.me, queryFn: () => crmApi<Me>("/api/v1/auth/me"), enabled, staleTime: 30_000 });
}

/**
 * Can this person use something? Menus hide what they can't; the server is what
 * actually refuses. Until the answer arrives, use what sign-in returned.
 */
export function useCan() {
  const { data } = useMe();
  const stored = useAuthStore((state) => state.permissions);
  const held = data?.permissions ?? stored;
  // "vault" isn't a permission: it depends on level and on folders shared with you.
  return (code?: string) => {
    if (!code) return true;
    if (code === "vault") return Boolean(data?.vault);
    // The Company page shows spending and everyone's work: Owners and Admins.
    if (code === "company") return (data?.level ?? 0) >= ADMIN;
    // "a|b": either will do (full automations, or only one's own)
    return code.split("|").some((c) => held.includes(c));
  };
}

export function useOverview() {
  const enabled = useSignedIn();
  return useQuery({ queryKey: keys.overview, queryFn: () => crmApi<Overview>("/api/v1/access/overview"), enabled });
}

export function usePeopleAccess() {
  return useQuery({ queryKey: keys.people, queryFn: () => crmApi<PersonAccess[]>("/api/v1/access/people") });
}

export function useInvites() {
  return useQuery({ queryKey: keys.invites, queryFn: () => crmApi<Invite[]>("/api/v1/access/invites") });
}

export const AUDIT_PAGE = 30;

export function useAudit(accessOnly: boolean, page: number) {
  return useQuery({
    queryKey: [...keys.all, "audit", accessOnly, page],
    queryFn: () =>
      crmApi<{ total: number; items: AuditRow[] }>(
        `/api/v1/access/audit?access_only=${accessOnly}&limit=${AUDIT_PAGE}&offset=${page * AUDIT_PAGE}`,
      ),
  });
}

export function useAccessMutations() {
  const client = useQueryClient();
  // Levels and reporting lines affect each other, so show what the server decided.
  const onSuccess = () => client.invalidateQueries({ queryKey: keys.all });
  return {
    change: useMutation({
      mutationFn: ({ id, ...body }: { id: string; level?: number; manager_id?: string | null }) =>
        crmApi<PersonAccess>(`/api/v1/access/people/${id}`, { method: "PATCH", body }),
      onSuccess,
    }),
    setActive: useMutation({
      mutationFn: ({ id, active }: { id: string; active: boolean }) =>
        crmApi<PersonAccess>(`/api/v1/access/people/${id}/${active ? "reactivate" : "deactivate"}`, { method: "POST" }),
      onSuccess,
    }),
    remove: useMutation({
      mutationFn: (id: string) =>
        crmApi<{ removed: boolean; name: string; unassigned_tasks: number }>(`/api/v1/access/people/${id}`, { method: "DELETE" }),
      onSuccess: () => client.invalidateQueries({ queryKey: ["orion"] }),
    }),
    invite: useMutation({
      mutationFn: (body: { email: string; level: number; manager_id: string | null }) =>
        crmApi<InviteWithLink>("/api/v1/access/invites", { method: "POST", body: { ...body, link_base: linkBase() } }),
      onSuccess,
    }),
    renew: useMutation({
      mutationFn: (id: string) =>
        crmApi<InviteWithLink>(`/api/v1/access/invites/${id}/renew`, { method: "POST", body: { link_base: linkBase() } }),
      onSuccess,
    }),
    revoke: useMutation({
      mutationFn: (id: string) => crmApi<void>(`/api/v1/access/invites/${id}`, { method: "DELETE" }),
      onSuccess,
    }),
    rename: useMutation({
      mutationFn: (name: string) => dataBeltApi<{ name: string }>("/api/v1/workspace", { method: "PATCH", body: { name } }),
      onSuccess,
    }),
  };
}

/** Where ORION is open, so the emailed link opens the same site. */
const linkBase = () => `${window.location.origin}${withBase("")}`.replace(/\/$/, "");

/** The secret sits in the URL fragment, which browsers never send to a server. */
export const inviteLink = (token: string) => `${window.location.origin}${withBase("/join")}#invite=${token}`;

// ── joining ──────────────────────────────────────────────────────────────────
export interface InvitePreview {
  workspace: string;
  email: string;
  level_name: string;
  invited_by: string;
  expires_at: string;
}

export interface JoinStarted {
  challenge: string;
  email_hint: string;
  expires_in: number;
  resend_in: number;
}

/** Step 1 of joining: name + password; ORION emails a code to the invited address. */
export const startJoin = (body: { token: string; name: string; password: string }) =>
  crmApi<JoinStarted>("/api/v1/access/invites/join/start", { method: "POST", anonymous: true, body });

/** Step 2: the code. Creates the account and returns a session. */
export const verifyJoin = (body: { challenge: string; code: string; app_base?: string }) =>
  crmApi<{ access_token: string; refresh_token: string; token_type: string; expires_in: number }>(
    "/api/v1/access/invites/join/verify",
    { method: "POST", anonymous: true, body },
  );

export const previewInvite = (token: string) =>
  crmApi<InvitePreview>("/api/v1/access/invites/preview", { method: "POST", anonymous: true, body: { token } });

const PENDING = "orion:invite";
/** Kept for this tab only, while the person signs in on AakaarIO. */
export const pendingInvite = {
  get: (): string | null => {
    try {
      return sessionStorage.getItem(PENDING);
    } catch {
      return null;
    }
  },
  set: (token: string | null) => {
    try {
      if (token) sessionStorage.setItem(PENDING, token);
      else sessionStorage.removeItem(PENDING);
    } catch {
      /* storage blocked: the sign-in page then asks them to reopen the link */
    }
  },
};

// ── people who belong to more than one workspace ─────────────────────────────
export interface WorkspaceChoice {
  id: string;
  name: string;
  level_name: string;
  current: boolean;
}

export function useWorkspaces() {
  const enabled = useSignedIn();
  return useQuery({
    queryKey: keys.workspaces,
    queryFn: () => crmApi<WorkspaceChoice[]>("/api/v1/auth/workspaces"),
    enabled,
    staleTime: 5 * 60_000,
  });
}

export async function switchWorkspace(id: string) {
  const pair = await crmApi<{ access_token: string; refresh_token: string }>("/api/v1/auth/switch", {
    method: "POST",
    body: { workspace_id: id },
  });
  const me = await crmApi<Me & { workspace_id: string }>("/api/v1/auth/me", {
    anonymous: true,
    headers: { Authorization: `Bearer ${pair.access_token}` },
  });
  useAuthStore.getState().signIn({
    accessToken: pair.access_token,
    refreshToken: pair.refresh_token,
    workspaceId: me.workspace_id,
    user: { id: me.user_id, email: me.email, fullName: me.full_name || me.email },
    permissions: me.permissions,
  });
  // A full load, so nothing cached from the previous workspace stays on screen.
  window.location.assign(withBase("/panel"));
}

// ── one person's access items (CRM API: /api/v1/access/people/{id}/items) ────
export interface PersonItem {
  id: string;
  group: string;
  label: string;
  description: string;
  needs: string[];
  /** False when you don't hold it yourself, so you can't give it. */
  grantable: boolean;
  /** Their level already gives it. */
  from_level: boolean;
  /** Teams that give it. */
  teams: string[];
  /** Given to them directly, without a team. */
  given: boolean;
  /** Comes with something given to them directly (it needs this). */
  with_given: boolean;
  /** Blocked for them, whatever their teams give. */
  blocked: boolean;
  /** Whether they hold it right now, denies included. */
  has: boolean;
}

const itemsKey = (id: string) => ["orion", "access", "items", id] as const;

/** Owners and Admins only; the server refuses the rest. */
export function usePersonItems(userId: string) {
  return useQuery({ queryKey: itemsKey(userId), queryFn: () => crmApi<{ user_id: string; items: PersonItem[] }>(`/api/v1/access/people/${userId}/items`) });
}

export function useSetPersonItems(userId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: { give: string[]; block: string[] }) => crmApi<{ user_id: string; items: PersonItem[] }>(`/api/v1/access/people/${userId}/items`, { method: "PUT", body }),
    onSuccess: (data) => { client.setQueryData(itemsKey(userId), data); void client.invalidateQueries({ queryKey: ["orion", "team-access"] }); },
  });
}
