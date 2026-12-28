import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { ApiError, CRM_API_URL, crmApi } from "@/shared/lib/api-client";
import { friendlyApiMessage } from "@/shared/lib/friendly-error";
import { useAuthStore } from "@/store/auth-store";

export type AgreementState = "open" | "closed" | "complete";
export type Named = "yes" | "no" | "unknown";

export interface Agreement {
  id: string;
  title: string;
  file_name: string;
  size: number;
  sha256: string;
  audience: string;
  created_at: string;
  closes_at: string;
  state: AgreementState;
  signed: number;
  total: number;
  asked_me: boolean;
  my_signed_at: string | null;
  /** Does the document name me? Only those it names can sign. unknown: Nova hasn't looked yet. */
  names_me: Named | null;
  /** After an upload: how many of those asked the document names. */
  named?: number;
}

export interface Signer {
  user_id: string;
  name: string;
  signed_at: string | null;
  kind: "drawn" | "typed" | null;
  typed_name: string | null;
  me: boolean;
  /** Their name as the document writes it: their signature goes beside it. */
  mention: string | null;
  names: Named;
}

export interface AgreementDetail extends Agreement {
  uploaded_by: string;
  can_manage: boolean;
  signers: Signer[];
}

export type Audience = { kind: "everyone" } | { kind: "team"; teamId: string } | { kind: "people"; ids: string[] };

const BASE = "/api/v1/agreements";
const keys = {
  list: ["orion", "agreements"] as const,
  one: (id: string) => ["orion", "agreement", id] as const,
};

/** Raw-bytes calls (upload, download) that crmApi's JSON client doesn't cover. */
async function bytes(path: string, init: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`${CRM_API_URL}${BASE}${path}`, {
      ...init,
      cache: "no-store",
      headers: { Authorization: `Bearer ${useAuthStore.getState().accessToken}`, "Content-Type": "application/octet-stream" },
    });
  } catch {
    throw new ApiError(0, friendlyApiMessage(0, null));
  }
  if (response.ok) return response;
  const payload: unknown = await response.json().catch(() => null);
  throw new ApiError(response.status, friendlyApiMessage(response.status, payload), payload);
}

/** Refetched every few seconds while the page is open, so a signature shows without a reload. */
export function useAgreements() {
  const enabled = useAuthStore((state) => Boolean(state.accessToken));
  return useQuery({ queryKey: keys.list, queryFn: () => crmApi<{ can_upload: boolean; items: Agreement[] }>(BASE), enabled, refetchInterval: 8000 });
}

export function useAgreement(id: string | null) {
  return useQuery({
    queryKey: keys.one(id ?? ""),
    queryFn: () => crmApi<AgreementDetail>(`${BASE}/${id}`),
    enabled: Boolean(id),
    refetchInterval: (query) => (query.state.data?.state === "open" ? 3000 : 20000),
    retry: false,
  });
}

/** The drawn signatures. Asked for again only when the number signed changes. */
export function useSignatureImages(id: string | null, signed: number) {
  return useQuery({
    queryKey: ["orion", "agreement-signatures", id, signed],
    queryFn: () => crmApi<Record<string, string>>(`${BASE}/${id}/signatures`),
    enabled: Boolean(id) && signed > 0,
    staleTime: Infinity,
    placeholderData: (before) => before,
  });
}

/** The document exactly as uploaded. It never changes, so it is fetched once. */
export function useAgreementFile(id: string | null) {
  return useQuery({
    queryKey: ["orion", "agreement-file", id],
    queryFn: async () => (await bytes(`/${id}/file`, { method: "GET" })).arrayBuffer(),
    enabled: Boolean(id),
    staleTime: Infinity,
    gcTime: 5 * 60_000,
    retry: false,
  });
}

export async function downloadSignedCopy(a: Agreement) {
  const blob = await (await bytes(`/${a.id}/signed-copy`, { method: "GET" })).blob();
  const url = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement("a"), { href: url, download: a.file_name.replace(/\.docx$/i, "") + " (signed).docx" });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function useAgreementMutations() {
  const client = useQueryClient();
  const refresh = (id?: string) => {
    void client.invalidateQueries({ queryKey: keys.list });
    if (id) void client.invalidateQueries({ queryKey: keys.one(id) });
  };
  return {
    upload: useMutation({
      mutationFn: async ({ file, title, audience }: { file: File; title: string; audience: Audience }) => {
        const q = new URLSearchParams({ title, file_name: file.name, audience: audience.kind });
        if (audience.kind === "team") q.set("team_id", audience.teamId);
        if (audience.kind === "people") q.set("people", audience.ids.join(","));
        return (await (await bytes(`?${q}`, { method: "POST", body: file })).json()) as Agreement;
      },
      onSuccess: () => refresh(),
    }),
    sign: useMutation({
      mutationFn: ({ id, ...body }: { id: string; kind: "drawn" | "typed"; name?: string; image?: string; agreed: boolean }) =>
        crmApi<{ signed: number; total: number }>(`${BASE}/${id}/sign`, { method: "POST", body }),
      onSettled: (_data, _error, { id }) => refresh(id),
    }),
    /** Does the document name me? The server searches it, and asks Nova about near misses. */
    check: useMutation({
      mutationFn: (id: string) => crmApi<{ named: boolean; mention: string | null; by: string | null }>(`${BASE}/${id}/check`, { method: "POST", body: {} }),
      onSettled: (_data, _error, id) => refresh(id),
    }),
    /** What is around the document: its title, who is asked, 24 more hours. Never the document itself. */
    edit: useMutation({
      mutationFn: ({ id, ...body }: { id: string; title?: string; add?: string[]; remove?: string[]; extend?: boolean }) =>
        crmApi<AgreementDetail>(`${BASE}/${id}`, { method: "PATCH", body }),
      onSuccess: (_data, { id }) => refresh(id),
    }),
    close: useMutation({
      mutationFn: (id: string) => crmApi<{ closes_at: string }>(`${BASE}/${id}/close`, { method: "POST", body: {} }),
      onSuccess: (_data, id) => refresh(id),
    }),
    remove: useMutation({
      mutationFn: (id: string) => crmApi<void>(`${BASE}/${id}`, { method: "DELETE" }),
      onSuccess: () => refresh(),
    }),
  };
}
