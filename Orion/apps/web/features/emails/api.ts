"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { crmApi } from "@/shared/lib/api-client";
import { useAuthStore } from "@/store/auth-store";

const key = ["orion", "mail"] as const;
const BASE = "/api/v1/mail";

export interface MailboxStatus {
  connected: boolean;
  /** Admins and Owners connect or change it. */
  can_connect: boolean;
  address?: string;
  display_name?: string | null;
  imap_host?: string;
  imap_port?: number;
  smtp_host?: string;
  smtp_port?: number;
  username?: string;
  status?: "connected" | "error";
  last_check_at?: string | null;
  last_error?: string | null;
}

export interface MailboxInput {
  address: string;
  display_name?: string;
  imap_host: string;
  imap_port: number;
  smtp_host: string;
  smtp_port: number;
  username?: string;
  /** Left out when changing other details: the saved one is kept. */
  password?: string;
}

export type MailTag = "inbox" | "spam" | "dummy";

export interface MailReply {
  id: string;
  message_id: string;
  subject: string;
  body: string;
  status: "draft" | "sent" | "discarded";
  /** nova: Nova wrote it. automation: an automation's fixed text. person: someone typed it. */
  written_by: "nova" | "automation" | "person";
  automation_name: string | null;
  sent_by: string;
  sent_at: string | null;
  error: string | null;
}

export interface MailMessage {
  id: string;
  from_email: string;
  from_name: string;
  subject: string;
  preview: string;
  received_at: string;
  tag: MailTag;
  tag_reason: string | null;
  tagged_by: "rule" | "nova" | "automation" | "person";
  reply: MailReply | null;
  body?: string;
  to?: string;
}

export interface MailCounts {
  inbox: number;
  spam: number;
  dummy: number;
  waiting: number;
}

const useSignedIn = () => useAuthStore((s) => Boolean(s.accessToken));

export function useMailbox(enabled = true) {
  const signedIn = useSignedIn();
  return useQuery({ queryKey: [...key, "mailbox"], queryFn: () => crmApi<MailboxStatus>(`${BASE}/mailbox`), enabled: signedIn && enabled });
}

export function useMessages(tag: MailTag | "hidden" | "all", q: string, enabled: boolean) {
  const signedIn = useSignedIn();
  const params = new URLSearchParams({ tag });
  if (q.trim()) params.set("q", q.trim());
  return useQuery({
    queryKey: [...key, "messages", tag, q.trim()],
    queryFn: () => crmApi<{ messages: MailMessage[]; counts: MailCounts }>(`${BASE}/messages?${params}`),
    enabled: signedIn && enabled,
    refetchInterval: 60_000,
  });
}

export function useMessage(id: string | null) {
  const signedIn = useSignedIn();
  return useQuery({ queryKey: [...key, "message", id], queryFn: () => crmApi<MailMessage>(`${BASE}/messages/${id}`), enabled: signedIn && Boolean(id) });
}

export function useReplies(state: "draft" | "sent", enabled: boolean) {
  const signedIn = useSignedIn();
  return useQuery({
    queryKey: [...key, "replies", state],
    queryFn: () => crmApi<{ replies: (MailReply & { to: string; to_name: string; about: string })[] }>(`${BASE}/replies?state=${state}`),
    enabled: signedIn && enabled,
  });
}

export function useMailActions() {
  const qc = useQueryClient();
  const done = () => qc.invalidateQueries({ queryKey: key });
  return {
    connect: useMutation({ mutationFn: (body: MailboxInput) => crmApi<MailboxStatus>(`${BASE}/mailbox`, { method: "PUT", body }), onSuccess: done }),
    disconnect: useMutation({ mutationFn: () => crmApi<void>(`${BASE}/mailbox`, { method: "DELETE" }), onSuccess: done }),
    sync: useMutation({ mutationFn: () => crmApi<MailboxStatus & { new: number }>(`${BASE}/sync`, { method: "POST" }), onSuccess: done }),
    tag: useMutation({ mutationFn: ({ id, tag }: { id: string; tag: MailTag }) => crmApi<MailMessage>(`${BASE}/messages/${id}/tag`, { method: "POST", body: { tag } }), onSuccess: done }),
    /** With `body`: your own words. Without: Nova writes it, following `guidance`. */
    draft: useMutation({ mutationFn: ({ id, body, guidance }: { id: string; body?: string; guidance?: string }) => crmApi<MailReply>(`${BASE}/messages/${id}/draft`, { method: "POST", body: { body: body || null, guidance: guidance || null } }), onSuccess: done }),
    edit: useMutation({ mutationFn: ({ id, body }: { id: string; body: string }) => crmApi<MailReply>(`${BASE}/replies/${id}`, { method: "PATCH", body: { body } }), onSuccess: done }),
    send: useMutation({ mutationFn: (id: string) => crmApi<MailReply>(`${BASE}/replies/${id}/send`, { method: "POST" }), onSuccess: done, onError: done }),
    discard: useMutation({ mutationFn: (id: string) => crmApi<MailReply>(`${BASE}/replies/${id}/discard`, { method: "POST" }), onSuccess: done }),
  };
}
