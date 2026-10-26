/**
 * Browser-side client for the two FastAPI services.
 *
 * Both authenticate with the same JWT (issued by the CRM API's
 * `/auth/login`), so one client holds the token and only the base URL
 * differs. Requests go straight from the browser — the Next.js server never
 * sees the token — which is why both services allow this origin via CORS.
 */

import { useAuthStore } from "@/store/auth-store";

export const CRM_API_URL = process.env.NEXT_PUBLIC_CRM_API_URL ?? "http://localhost:8000";
export const DATABELT_API_URL =
  process.env.NEXT_PUBLIC_DATABELT_API_URL ?? "http://localhost:8001";
/** Pre-auth requests need a workspace; `make bootstrap` prints this id. */
export const WORKSPACE_ID = process.env.NEXT_PUBLIC_WORKSPACE_ID ?? "";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly detail?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: object;
  headers?: Record<string, string>;
  /** Skip the Bearer header (login/register). */
  anonymous?: boolean;
}

/** FastAPI reports validation errors as a list of {loc, msg}; flatten them. */
function describe(status: number, payload: unknown): string {
  if (payload && typeof payload === "object" && "detail" in payload) {
    const detail = (payload as { detail: unknown }).detail;
    if (typeof detail === "string") return detail;
    if (detail && typeof detail === "object" && "message" in detail) return String((detail as { message: unknown }).message);
    if (Array.isArray(detail)) {
      const messages = detail
        .map((item) =>
          item && typeof item === "object" && "msg" in item ? String(item.msg) : "",
        )
        .filter(Boolean);
      if (messages.length > 0) return messages.join("; ");
    }
  }
  if (status === 401) return "Your session has expired — sign in again.";
  if (status === 403) return "Your account does not have permission for this.";
  return `Request failed (${status})`;
}

export async function request<T>(
  baseUrl: string,
  path: string,
  { method = "GET", body, headers = {}, anonymous = false }: RequestOptions = {},
): Promise<T> {
  const token = useAuthStore.getState().accessToken;
  const finalHeaders: Record<string, string> = { Accept: "application/json", ...headers };
  if (body !== undefined) finalHeaders["Content-Type"] = "application/json";
  if (!anonymous && token) finalHeaders.Authorization = `Bearer ${token}`;

  let response: Response;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: finalHeaders,
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
    });
  } catch {
    throw new ApiError(0, `Could not reach ${baseUrl} — is the API running?`);
  }

  if (response.status === 401 && !anonymous) {
    // The access token expired (1 h). Refresh tokens rotate and work once,
    // so concurrent 401s share a single refresh; if it fails the session is
    // over and the UI falls back to signed-out.
    if (token && (await refreshSession(baseUrl))) {
      return request<T>(baseUrl, path, { method, body, headers, anonymous });
    }
    useAuthStore.getState().signOut();
  }

  if (response.status === 204) return undefined as T;
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(response.status, describe(response.status, payload), payload);
  return payload as T;
}

let refreshing: Promise<boolean> | null = null;

/** Exchange the stored refresh token for a new pair (single-flight). */
export function refreshSession(_baseUrl?: string): Promise<boolean> {
  if (refreshing) return refreshing;
  const refreshToken = useAuthStore.getState().refreshToken;
  if (!refreshToken) return Promise.resolve(false);
  refreshing = (async () => {
    try {
      const response = await fetch(`${CRM_API_URL}/api/v1/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ refresh_token: refreshToken }),
        cache: "no-store",
      });
      if (!response.ok) return false;
      const pair = (await response.json()) as { access_token: string; refresh_token: string };
      useAuthStore.setState({ accessToken: pair.access_token, refreshToken: pair.refresh_token });
      return true;
    } catch {
      return false;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

export const crmApi = <T>(path: string, options?: RequestOptions) =>
  request<T>(CRM_API_URL, path, options);
export const dataBeltApi = <T>(path: string, options?: RequestOptions) =>
  request<T>(DATABELT_API_URL, path, options);

/** The shape every paginated list endpoint returns. */
export interface Page<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}
