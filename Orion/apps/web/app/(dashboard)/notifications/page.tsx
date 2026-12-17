"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Bell, MailCheck, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/shared/components/ui/card";
import { Button } from "@/shared/components/ui/button";
import { Badge } from "@/shared/components/ui/badge";
import { EmptyState } from "@/shared/components/ui/empty-state";
import { useCan } from "@/features/access/api";
import { ago, CATEGORY, NoteRow } from "@/features/notifications/components/note-row";
import { EmailPreferences } from "@/features/notifications/components/email-preferences";
import {
  useDeliveryLog,
  useInbox,
  useMarkRead,
  useRetryFailed,
  type Category,
  type LogItem,
  type Note,
} from "@/features/people/api";
import { friendlyError } from "@/shared/lib/friendly-error";
import { cn } from "@/shared/lib/utils";

const FILTERS: (Category | "all")[] = ["all", "task", "leave", "meeting", "attendance", "team"];
const STATUS_TONE: Record<LogItem["status"], "success" | "warning" | "destructive" | "secondary"> = {
  sent: "success",
  pending: "warning",
  failed: "destructive",
  skipped: "secondary",
};

export default function NotificationsPage() {
  const router = useRouter();
  const can = useCan();
  const isAdmin = can("company");
  const [category, setCategory] = useState<Category | "all">("all");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const inbox = useInbox({ category, unread: unreadOnly, limit: 50 });
  const markRead = useMarkRead();
  const unread = inbox.data?.unread ?? 0;
  const items = inbox.data?.items ?? [];

  function open(note: Note) {
    if (!note.read) markRead.mutate({ ids: [note.id] });
    if (note.link) router.push(note.link);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight">Notifications</h2>
          <p className="text-sm text-muted-foreground">
            {unread ? `${unread} unread` : "You're all caught up"} · tasks, leave, meetings and attendance, in ORION and by email.
          </p>
        </div>
        <Button variant="outline" disabled={!unread || markRead.isPending} onClick={() => markRead.mutate({ all: true })}>
          <MailCheck className="h-4 w-4" /> Mark all read
        </Button>
      </div>

      <div className="grid gap-4 lg:grid-cols-12">
        <Card className="lg:col-span-8">
          <CardHeader className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle>Inbox</CardTitle>
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <input type="checkbox" checked={unreadOnly} onChange={(e) => setUnreadOnly(e.target.checked)} />
                Unread only
              </label>
            </div>
            <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Kinds">
              {FILTERS.map((f) => (
                <button
                  key={f}
                  type="button"
                  role="tab"
                  aria-selected={category === f}
                  onClick={() => setCategory(f)}
                  className={cn(
                    "rounded-full border px-3 py-1 text-xs transition",
                    category === f ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:text-foreground",
                  )}
                >
                  {f === "all" ? "All" : CATEGORY[f].label}
                </button>
              ))}
            </div>
          </CardHeader>
          <CardContent className="space-y-2">
            {inbox.isLoading ? (
              <p className="text-sm text-muted-foreground">Loading…</p>
            ) : items.length === 0 ? (
              <EmptyState
                variant="inline"
                icon={Bell}
                title={unreadOnly ? "Nothing unread" : "Nothing here yet"}
                description="When a task is assigned, leave is decided, a meeting changes or someone punches in, it shows up here."
              />
            ) : (
              items.map((note) => <NoteRow key={note.id} note={note} onOpen={open} />)
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-4">
          <CardHeader>
            <CardTitle>Email me about</CardTitle>
            <CardDescription>Everything always appears here; choose what also reaches your inbox.</CardDescription>
          </CardHeader>
          <CardContent>
            <EmailPreferences />
          </CardContent>
        </Card>
      </div>

      {isAdmin ? <DeliveryLogCard /> : null}
    </div>
  );
}

function DeliveryLogCard() {
  const [state, setState] = useState("all");
  const log = useDeliveryLog(state, true);
  const retry = useRetryFailed();
  const counts = log.data?.last_7_days;
  const now = log.dataUpdatedAt;

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
        <div>
          <CardTitle>Email delivery</CardTitle>
          <CardDescription>
            Every email ORION sends for your company. Failed sends are retried after 1, 5, 15 and 60 minutes.
          </CardDescription>
        </div>
        <Button
          variant="outline"
          size="sm"
          disabled={!counts?.failed || retry.isPending}
          onClick={() =>
            retry.mutate([], {
              onSuccess: (r) => toast.success(r.queued ? `${r.queued} sent again` : "Nothing to retry"),
              onError: (e) => toast.error(friendlyError(e)),
            })
          }
        >
          <RefreshCw className="h-3.5 w-3.5" /> Retry failed
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {(["sent", "pending", "failed", "skipped"] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setState(state === s ? "all" : s)}
              className={cn(
                "rounded-xl border p-3 text-left transition",
                state === s ? "border-primary bg-primary/5" : "border-border/60 hover:bg-glass-hover",
              )}
            >
              <p className="text-2xl font-bold tabular-nums">{counts?.[s] ?? "–"}</p>
              <p className="text-xs capitalize text-muted-foreground">{s} · last 7 days</p>
            </button>
          ))}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr className="border-b border-border">
                <th className="py-2 pr-3 font-medium">To</th>
                <th className="py-2 pr-3 font-medium">Notification</th>
                <th className="py-2 pr-3 font-medium">Status</th>
                <th className="py-2 pr-3 font-medium">Tries</th>
                <th className="py-2 font-medium">When</th>
              </tr>
            </thead>
            <tbody>
              {(log.data?.items ?? []).map((x) => (
                <tr key={x.id} className="border-b border-border/50 align-top">
                  <td className="py-2 pr-3">{x.to}</td>
                  <td className="py-2 pr-3">
                    <p className="max-w-[320px] truncate">{x.title}</p>
                    {x.error ? <p className="max-w-[320px] truncate text-xs text-muted-foreground">{x.error}</p> : null}
                  </td>
                  <td className="py-2 pr-3">
                    <Badge variant={STATUS_TONE[x.status]} className="capitalize">{x.status}</Badge>
                    {x.next_try ? <p className="mt-1 text-[11px] text-muted-foreground">next try {new Date(x.next_try).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</p> : null}
                  </td>
                  <td className="py-2 pr-3 tabular-nums">{x.attempts}</td>
                  <td className="py-2 text-xs text-muted-foreground">{ago(x.sent_at ?? x.at, now)}</td>
                </tr>
              ))}
              {log.data && !log.data.items.length ? (
                <tr><td colSpan={5} className="py-6 text-center text-sm text-muted-foreground">No emails yet.</td></tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}
