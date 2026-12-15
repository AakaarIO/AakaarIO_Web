import { AsyncLocalStorage } from "node:async_hooks";
import { NextResponse } from "next/server";

/**
 * Request context for the automation engine's server routes.
 *
 * The engine (automation-store.ts) used to keep one JSON file on the web
 * server's disk — shared by every tenant, unauthenticated, and impossible to
 * run on more than one replica. Storage now lives in the CRM API
 * (`/api/v1/automation-store`, one versioned document per workspace). Each
 * route handler runs inside `withStore()`, which carries the caller's own
 * credential; the store forwards it, so the CRM API does the authentication,
 * the permission check and the tenant scoping.
 */

type StoreContext = { headers: Record<string, string>; actor: string };

const storage = new AsyncLocalStorage<StoreContext>();

export class StoreAuthError extends Error {
  constructor(public readonly status: 401 | 403) {
    super(status === 401 ? "Sign in to manage automations" : "You do not have access to automations");
  }
}

/** The workspace's ORION plan does not include this (e.g. running workflows on Basic). */
export class StorePlanError extends Error {}

/** The workflow can't run as it is. The message names the first problem. */
export class StoreInvalidError extends Error {}

export class StoreConflictError extends Error {
  constructor() {
    super("Automations changed in another session. Reload and try again.");
  }
}

/** Server-side base URL of the CRM API (private network address when deployed). */
export function crmApiUrl(): string {
  const internal = process.env.ORION_CRM_API_INTERNAL_URL;
  if (internal) return internal.replace(/\/$/, "");
  const pub = process.env.NEXT_PUBLIC_CRM_API_URL ?? "";
  return /^https?:\/\//.test(pub) ? pub.replace(/\/$/, "") : "http://localhost:8000";
}

function credentialFrom(request: Request): Record<string, string> | null {
  const header = request.headers.get("authorization") ?? "";
  const token = header.replace(/^Bearer\s+/i, "").trim();
  if (token.startsWith("orion_")) return { "X-API-Key": token }; // workspace API key (MCP clients)
  if (token) return { Authorization: `Bearer ${token}` };
  const apiKey = request.headers.get("x-api-key");
  return apiKey ? { "X-API-Key": apiKey } : null;
}

export function storeContext(): StoreContext {
  const ctx = storage.getStore();
  if (!ctx) throw new StoreAuthError(401);
  return ctx;
}

/** Run a handler with the caller's credential; map store errors to HTTP. */
export async function withStore(request: Request, handler: () => Promise<Response>): Promise<Response> {
  const headers = credentialFrom(request);
  if (!headers) return NextResponse.json({ error: "Sign in to manage automations" }, { status: 401 });
  try {
    return await storage.run({ headers, actor: "Workspace member" }, handler);
  } catch (error) {
    if (error instanceof StoreAuthError) return NextResponse.json({ error: error.message }, { status: error.status });
    if (error instanceof StoreConflictError) return NextResponse.json({ error: error.message }, { status: 409 });
    if (error instanceof StoreInvalidError) return NextResponse.json({ error: error.message }, { status: 422 });
    if (error instanceof StorePlanError) return NextResponse.json({ error: error.message }, { status: 402 });
    console.error("automation route failed", error);
    return NextResponse.json({ error: "Automation request failed" }, { status: 500 });
  }
}
