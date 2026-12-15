import { crmApi, WORKSPACE_ID } from "@/shared/lib/api-client";
import { useAuthStore } from "@/store/auth-store";

interface TokenPair {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
}

interface UserRead {
  id: string;
  email: string;
  full_name: string;
  is_active: boolean;
}

interface PrincipalRead {
  user_id: string;
  workspace_id: string;
  email: string;
  full_name?: string;
  permissions: string[];
}

/**
 * Pre-auth there is no token to read tenancy from, so the workspace is named
 * explicitly: typed in, or NEXT_PUBLIC_WORKSPACE_ID (`make bootstrap` prints it).
 */
function workspaceOf(workspaceId?: string): string {
  return workspaceId?.trim() || WORKSPACE_ID;
}

function requireWorkspace(workspaceId?: string): string {
  const id = workspaceOf(workspaceId);
  if (!id) throw new Error("Enter your Workspace ID to create an account.");
  return id;
}

export async function login(input: { email: string; password: string; workspaceId?: string }) {
  // No Workspace ID: the server finds the one workspace these credentials open.
  const workspaceId = workspaceOf(input.workspaceId);
  const tokens = await crmApi<TokenPair>("/api/v1/auth/login", {
    method: "POST",
    anonymous: true,
    headers: workspaceId ? { "X-Workspace-Id": workspaceId } : {},
    body: { email: input.email, password: input.password },
  });
  // /auth/me needs the token, but the store is not populated yet — pass it by hand.
  const me = await crmApi<PrincipalRead>("/api/v1/auth/me", {
    anonymous: true,
    headers: { Authorization: `Bearer ${tokens.access_token}` },
  });
  useAuthStore.getState().signIn({
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    workspaceId: me.workspace_id,
    user: { id: me.user_id, email: me.email, fullName: me.full_name || me.email },
    permissions: me.permissions,
  });
  return me;
}

export async function register(input: {
  email: string;
  fullName: string;
  password: string;
  workspaceId?: string;
}) {
  const workspaceId = requireWorkspace(input.workspaceId);
  const user = await crmApi<UserRead>("/api/v1/auth/register", {
    method: "POST",
    anonymous: true,
    headers: { "X-Workspace-Id": workspaceId },
    body: { email: input.email, full_name: input.fullName, password: input.password },
  });
  await login({ email: input.email, password: input.password, workspaceId });
  return user;
}

interface SSOExchange extends TokenPair {
  workspace_id: string;
  provisioned: boolean;
}

/** Second half of the AakaarIO hand-off: one-time token -> Orion session. */
export async function exchangeAakaarioToken(token: string, invite: string | null = null) {
  const tokens = await crmApi<SSOExchange>("/api/v1/auth/sso/aakaario", {
    method: "POST",
    anonymous: true,
    body: { token, invite },
  });
  const me = await crmApi<PrincipalRead>("/api/v1/auth/me", {
    anonymous: true,
    headers: { Authorization: `Bearer ${tokens.access_token}` },
  });
  useAuthStore.getState().signIn({
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    workspaceId: me.workspace_id,
    user: { id: me.user_id, email: me.email, fullName: me.full_name || me.email },
    permissions: me.permissions,
  });
  return { me, provisioned: tokens.provisioned };
}

export function signOut() {
  useAuthStore.getState().signOut();
}
