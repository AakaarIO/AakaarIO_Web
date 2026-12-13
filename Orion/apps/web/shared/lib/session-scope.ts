import { useAuthStore } from "@/store/auth-store";

/**
 * Who the browser is acting for right now: one workspace + one user.
 * Anything cached or saved in the browser is keyed by this, so a person who
 * signs in on a browser someone else used starts fresh, never with the
 * previous person's data.
 */
export function sessionScope(): string | null {
  const { workspaceId, user } = useAuthStore.getState();
  return workspaceId && user?.id ? `${workspaceId}:${user.id}` : null;
}

const scopedKey = (key: string, scope: string) => `orion:${scope}:${key}`;

/** Read a value saved for the current workspace + user (or the fallback). */
export function readScoped<T>(key: string, fallback: T): T {
  const scope = sessionScope();
  if (!scope || typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(scopedKey(key, scope));
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback; // blocked storage or a corrupt value
  }
}

/** Save a value for the current workspace + user only. */
export function writeScoped(key: string, value: unknown): void {
  const scope = sessionScope();
  if (!scope || typeof window === "undefined") return;
  try {
    window.localStorage.setItem(scopedKey(key, scope), JSON.stringify(value));
  } catch {
    /* storage blocked or full: the setting just isn't remembered */
  }
}

// Keys from before browser data was scoped: shared by everyone on the browser.
const LEGACY_KEYS = [
  "orion-crm-leads",
  "orion-crm-deals",
  "orion-analytics-views",
  "orion-analytics-goals",
  "orion-analytics-widgets",
  "orion-analytics-schedule",
];

/** Remove the old unscoped keys so nobody inherits them. */
export function dropLegacyKeys(): void {
  if (typeof window === "undefined") return;
  try {
    for (const key of LEGACY_KEYS) window.localStorage.removeItem(key);
  } catch {
    /* storage blocked */
  }
}
