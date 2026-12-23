import { crmApi, WORKSPACE_ID } from "@/shared/lib/api-client";
import { useAuthStore } from "@/store/auth-store";
import { BASE_PATH } from "@/shared/lib/base-path";

/** Where ORION is open right now, for links in the emails the server sends. */
export const appBase = () => (typeof window === "undefined" ? undefined : `${window.location.origin}${BASE_PATH}`);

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

/** Store a fresh session: the token pair plus who it belongs to. */
export async function finishSignIn(tokens: TokenPair) {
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

/** One-step sign-in. Only the automated tests allow it; everywhere else the
 * server answers 403 and the emailed code (startLogin/verifyLogin) is used. */
export async function login(input: { email: string; password: string; workspaceId?: string }) {
  const workspaceId = workspaceOf(input.workspaceId);
  const tokens = await crmApi<TokenPair>("/api/v1/auth/login", {
    method: "POST",
    anonymous: true,
    headers: workspaceId ? { "X-Workspace-Id": workspaceId } : {},
    body: { email: input.email, password: input.password },
  });
  return finishSignIn(tokens);
}

export interface LoginStart {
  challenge: string;
  email_hint: string;
  expires_in: number;
  resend_in: number;
}

export interface WorkspaceOption {
  id: string;
  name: string;
  level_name: string;
}

interface LoginVerify {
  access_token: string | null;
  refresh_token: string | null;
  token_type: string;
  expires_in: number | null;
  choose: WorkspaceOption[];
}

/** Step 1: email + password. On success ORION emails a 6-digit code. */
export function startLogin(input: { email: string; password: string }) {
  return crmApi<LoginStart>("/api/v1/auth/login/start", {
    method: "POST",
    anonymous: true,
    body: input,
  });
}

/** Step 2: the code. Either signs in, or lists the workspaces to pick from
 * (then call again with the same code and the chosen workspaceId). */
export async function verifyLogin(input: {
  challenge: string;
  code: string;
  workspaceId?: string;
}): Promise<{ signedIn: true } | { signedIn: false; choose: WorkspaceOption[] }> {
  const result = await crmApi<LoginVerify>("/api/v1/auth/login/verify", {
    method: "POST",
    anonymous: true,
    body: { challenge: input.challenge, code: input.code, workspace_id: input.workspaceId ?? null, app_base: appBase() },
  });
  if (!result.access_token || !result.refresh_token) {
    return { signedIn: false, choose: result.choose };
  }
  await finishSignIn({
    access_token: result.access_token,
    refresh_token: result.refresh_token,
    token_type: result.token_type,
    expires_in: result.expires_in ?? 0,
  });
  return { signedIn: true };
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
    body: { token, invite, app_base: appBase() },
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

export function startReset(email: string) {
  return crmApi<{ challenge: string }>("/api/v1/auth/password/reset/start", {
    method: "POST", anonymous: true, body: { email },
  });
}

export function finishReset(input: {
  challenge: string;
  code: string;
  new_password: string;
  workspace_id?: string;
}) {
  return crmApi<{ choose: Pick<WorkspaceOption, "id" | "name">[] }>("/api/v1/auth/password/reset/finish", {
    method: "POST", anonymous: true, body: input,
  });
}
