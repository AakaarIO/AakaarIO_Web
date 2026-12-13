import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { create } from "zustand";

import { ApiError, CRM_API_URL, crmApi } from "@/shared/lib/api-client";
import { friendlyApiMessage } from "@/shared/lib/friendly-error";
import { useAuthStore } from "@/store/auth-store";

/** Secure Vault (CRM API: /api/v1/vault). Everything inside needs a 15-minute ticket. */

export interface Folder {
  id: string;
  name: string;
  owner_only: boolean;
  files: number;
  size: number;
  can_upload: boolean;
  /** Admin and above */
  managers?: { user_id: string; name: string; can_upload: boolean }[];
}

export interface Vault {
  folders: Folder[];
  can_manage: boolean;
  max_file: number;
  used?: number;
  quota?: number;
  managers?: { id: string; name: string }[];
}

export interface VaultFile {
  id: string;
  folder_id: string;
  name: string;
  size: number;
  added_by: string;
  added_at: string;
  can_delete: boolean;
  deleted_by: string | null;
  /** When a deleted file is removed for good. */
  gone_on: string | null;
}

export interface Activity {
  id: string;
  action: string;
  by: string;
  about: string | null;
  with: string[] | null;
  at: string;
}

// ── the ticket ───────────────────────────────────────────────────────────────
interface Ticket {
  value: string;
  until: number;
  user: string;
}
const STORED = "orion:vault";

function stored(): Ticket | null {
  try {
    const t = JSON.parse(sessionStorage.getItem(STORED) ?? "null") as Ticket | null;
    return t && t.until > Date.now() && t.user === useAuthStore.getState().user?.id ? t : null;
  } catch {
    return null;
  }
}

/** Kept for this tab only, so a reload doesn't ask again within the 15 minutes. */
export const useTicket = create<{ ticket: Ticket | null; load: () => void; open: (value: string, seconds: number) => void; lock: () => void }>((set) => ({
  ticket: null,
  load: () => set({ ticket: stored() }),
  open: (value, seconds) => {
    const ticket = { value, until: Date.now() + seconds * 1000, user: useAuthStore.getState().user?.id ?? "" };
    try {
      sessionStorage.setItem(STORED, JSON.stringify(ticket));
    } catch {
      /* storage blocked: it lasts until the page is left */
    }
    set({ ticket });
  },
  lock: () => {
    try {
      sessionStorage.removeItem(STORED);
    } catch {
      /* nothing stored */
    }
    set({ ticket: null });
  },
}));

const headers = () => ({ "X-Vault-Ticket": useTicket.getState().ticket?.value ?? "" });

async function inside<T>(path: string, options: { method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"; body?: object } = {}): Promise<T> {
  try {
    return await crmApi<T>(`/api/v1/vault${path}`, { ...options, headers: headers() });
  } catch (error) {
    if (error instanceof ApiError && error.status === 423) useTicket.getState().lock();
    throw error;
  }
}

/** For bytes rather than JSON: uploads and downloads. */
async function raw(path: string, init: RequestInit): Promise<Response> {
  const call = () =>
    fetch(`${CRM_API_URL}/api/v1/vault${path}`, {
      ...init,
      cache: "no-store",
      headers: { ...headers(), Authorization: `Bearer ${useAuthStore.getState().accessToken}`, "Content-Type": "application/octet-stream" },
    });
  let response: Response;
  try {
    response = await call();
  } catch {
    throw new ApiError(0, friendlyApiMessage(0, null));
  }
  if (response.ok) return response;
  if (response.status === 423) useTicket.getState().lock();
  const payload: unknown = await response.json().catch(() => null);
  throw new ApiError(response.status, friendlyApiMessage(response.status, payload), payload);
}

// ── getting in ───────────────────────────────────────────────────────────────
export function useVaultStatus() {
  return useQuery({
    queryKey: ["orion", "vault-status"],
    queryFn: () => crmApi<{ method: "aakaario" | "password"; minutes: number }>("/api/v1/vault/status"),
    retry: false,
  });
}

export async function unlock(proof: { token?: string; password?: string }) {
  const got = await crmApi<{ ticket: string; expires_in: number }>("/api/v1/vault/unlock", { method: "POST", body: proof });
  useTicket.getState().open(got.ticket, got.expires_in);
}

// ── inside ───────────────────────────────────────────────────────────────────
const KEY = ["orion", "vault"] as const;
// Names of sensitive files shouldn't linger in memory after the vault closes.
const fresh = { gcTime: 0, staleTime: 0, retry: false };

export const useVault = () => useQuery({ queryKey: [...KEY, "folders"], queryFn: () => inside<Vault>("/folders"), ...fresh });
export const useFiles = (folder: string) =>
  useQuery({ queryKey: [...KEY, "files", folder], queryFn: () => inside<VaultFile[]>(`/folders/${folder}/files`), ...fresh });
export const useBin = () => useQuery({ queryKey: [...KEY, "bin"], queryFn: () => inside<VaultFile[]>("/bin"), ...fresh });
export const ACTIVITY_PAGE = 30;
export const useActivity = (page: number) =>
  useQuery({ queryKey: [...KEY, "activity", page], queryFn: () => inside<{ total: number; items: Activity[] }>(`/activity?limit=${ACTIVITY_PAGE}&offset=${page * ACTIVITY_PAGE}`), ...fresh });

export function useVaultMutations() {
  const client = useQueryClient();
  const onSuccess = () => client.invalidateQueries({ queryKey: KEY });
  return {
    createFolder: useMutation({ mutationFn: (body: { name: string; owner_only: boolean }) => inside<Folder>("/folders", { method: "POST", body }), onSuccess }),
    renameFolder: useMutation({ mutationFn: ({ id, name }: { id: string; name: string }) => inside<Folder>(`/folders/${id}`, { method: "PATCH", body: { name } }), onSuccess }),
    removeFolder: useMutation({ mutationFn: (id: string) => inside<void>(`/folders/${id}`, { method: "DELETE" }), onSuccess }),
    share: useMutation({
      mutationFn: ({ id, managers }: { id: string; managers: { user_id: string; can_upload: boolean }[] }) => inside<Folder>(`/folders/${id}/access`, { method: "PUT", body: { managers } }),
      onSuccess,
    }),
    upload: useMutation({
      mutationFn: ({ folder, file }: { folder: string; file: File }) => raw(`/folders/${folder}/files?name=${encodeURIComponent(file.name)}`, { method: "POST", body: file }).then((r) => r.json() as Promise<VaultFile>),
      onSettled: onSuccess,
    }),
    remove: useMutation({ mutationFn: (id: string) => inside<void>(`/files/${id}`, { method: "DELETE" }), onSuccess }),
    restore: useMutation({ mutationFn: (id: string) => inside<VaultFile>(`/files/${id}/restore`, { method: "POST" }), onSuccess }),
  };
}

export async function downloadFile(file: VaultFile) {
  const blob = await (await raw(`/files/${file.id}/content`, { method: "GET" })).blob();
  const url = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement("a"), { href: url, download: file.name });
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export const fileSize = (bytes: number) =>
  bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
