"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, Clock, Inbox, Mail, Search } from "lucide-react";
import { Card, CardContent } from "@/shared/components/ui/card";
import { Badge } from "@/shared/components/ui/badge";
import { Input } from "@/shared/components/ui/input";
import { EmptyState } from "@/shared/components/ui/empty-state";
import { useDebouncedValue } from "@/shared/hooks/use-debounced-value";
import { cn } from "@/shared/lib/utils";
import { CATEGORY, ago } from "@/features/notifications/components/note-row";
import { useInbox, useMarkRead, type Category, type Note } from "@/features/people/api";

/**
 * Emails ORION sent you: task, leave, meeting and attendance updates, with
 * whether each one was delivered. Connecting your own mailbox isn't available yet.
 */

const FILTERS: (Category | "all")[] = ["all", "task", "leave", "meeting", "attendance", "team"];
const DELIVERY: Record<Note["email"], { label: string; tone: "success" | "warning" | "destructive" | "secondary"; icon: typeof Mail }> = {
  sent: { label: "Delivered", tone: "success", icon: CheckCircle2 },
  pending: { label: "Sending", tone: "warning", icon: Clock },
  failed: { label: "Not delivered", tone: "destructive", icon: AlertTriangle },
  skipped: { label: "Not emailed", tone: "secondary", icon: Mail },
};

export default function EmailsPage() {
  const router = useRouter();
  const [category, setCategory] = useState<Category | "all">("all");
  const [search, setSearch] = useState("");
  const q = useDebouncedValue(search);
  const inbox = useInbox({ emailed: true, category, q, limit: 100 });
  const markRead = useMarkRead();
  const items = useMemo(() => inbox.data?.items ?? [], [inbox.data]);
  const [openId, setOpenId] = useState<string | null>(null);
  const open = items.find((n) => n.id === openId) ?? items[0] ?? null;

  function select(n: Note) {
    setOpenId(n.id);
    if (!n.read) markRead.mutate({ ids: [n.id] });
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-bold tracking-tight">Emails</h2>
        <p className="text-sm text-muted-foreground">
          Emails ORION sent you about tasks, leave, meetings and attendance. Connecting your own Gmail or Outlook inbox isn’t available yet.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search emails" className="pl-9" aria-label="Search emails" />
        </div>
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Kinds">
          {FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              role="tab"
              aria-selected={category === f}
              onClick={() => setCategory(f)}
              className={cn("rounded-full border px-3 py-1 text-xs transition", category === f ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:text-foreground")}
            >
              {f === "all" ? "All" : CATEGORY[f].label}
            </button>
          ))}
        </div>
      </div>

      {inbox.isLoading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : items.length === 0 ? (
        <EmptyState
          icon={Inbox}
          title={q || category !== "all" ? "No emails match" : "No emails yet"}
          description="When ORION emails you about a task, leave, a meeting or attendance, it appears here."
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-12">
          <Card className="lg:col-span-5">
            <CardContent className="max-h-[70vh] space-y-1 overflow-y-auto p-2">
              {items.map((n) => {
                const meta = CATEGORY[n.category] ?? CATEGORY.team;
                return (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => select(n)}
                    className={cn(
                      "flex w-full gap-3 rounded-xl p-3 text-left transition hover:bg-glass-hover",
                      open?.id === n.id && "bg-primary/[0.07]",
                    )}
                  >
                    <span className={cn("mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg", meta.tone)}>
                      <meta.icon className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className={cn("truncate text-sm", n.read ? "font-medium" : "font-semibold")}>{n.title}</span>
                        {!n.read ? <span className="h-2 w-2 shrink-0 rounded-full bg-primary" /> : null}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">{n.body}</span>
                    </span>
                    <span className="shrink-0 text-[11px] text-muted-foreground">{ago(n.sent_at ?? n.at)}</span>
                  </button>
                );
              })}
            </CardContent>
          </Card>

          {open ? (
            <Card className="lg:col-span-7">
              <CardContent className="space-y-4 p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs text-muted-foreground">From ORION · {CATEGORY[open.category]?.label}</p>
                    <h3 className="mt-1 text-lg font-semibold">{open.title}</h3>
                    <p className="text-xs text-muted-foreground">{new Date(open.sent_at ?? open.at).toLocaleString()}</p>
                  </div>
                  <Badge variant={DELIVERY[open.email].tone}>{DELIVERY[open.email].label}</Badge>
                </div>
                {open.body ? <p className="text-sm">{open.body}</p> : null}
                {open.facts.length ? (
                  <dl className="divide-y divide-border/60 rounded-xl border border-border/60 text-sm">
                    {open.facts.map(([k, v]) => (
                      <div key={k} className="grid grid-cols-[120px_1fr] gap-3 px-3 py-2">
                        <dt className="text-muted-foreground">{k}</dt>
                        <dd className="min-w-0 break-words">
                          {/^https:\/\/\S+$/.test(v) ? <a href={v} target="_blank" rel="noreferrer noopener" className="text-primary hover:underline">Open link</a> : v}
                        </dd>
                      </div>
                    ))}
                  </dl>
                ) : null}
                {open.link ? (
                  <button type="button" onClick={() => router.push(open.link!)} className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">
                    Open in ORION
                  </button>
                ) : null}
              </CardContent>
            </Card>
          ) : null}
        </div>
      )}
    </div>
  );
}
