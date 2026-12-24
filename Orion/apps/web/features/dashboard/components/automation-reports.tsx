"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, History, Sparkles, Trash2, Workflow } from "lucide-react";
import { toast } from "sonner";

import { ADMIN, useMe } from "@/features/access/api";
import { clearCards, fetchCardHistory, fetchCards, type DashboardCard } from "@/features/automations/api";
import { Answer } from "@/features/nova/components/answer";
import { useConfirm } from "@/shared/components/ui/confirm-dialog";
import { Skeleton } from "@/shared/components/ui/skeleton";
import { friendlyError } from "@/shared/lib/friendly-error";
import { cn } from "@/shared/lib/utils";

const KEY = ["crm", "automation-cards"];

function when(iso: string) {
  const d = new Date(iso);
  const mins = Math.round((Date.now() - d.getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  if (mins < 24 * 60 && d.toDateString() === new Date().toDateString()) return `today, ${d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
  return d.toLocaleString([], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

function Card({ card, admin }: { card: DashboardCard; admin: boolean }) {
  const client = useQueryClient();
  const confirm = useConfirm();
  const [open, setOpen] = useState(false);
  const [past, setPast] = useState(false);
  const history = useQuery({ queryKey: [...KEY, card.automationId], queryFn: () => fetchCardHistory(card.automationId), enabled: past });
  const clear = useMutation({
    mutationFn: () => clearCards(card.automationId),
    onSuccess: () => { toast.success("Taken off the dashboard"); return client.invalidateQueries({ queryKey: KEY }); },
    onError: (e) => toast.error(friendlyError(e)),
  });
  const long = card.body.length > 420 || card.body.split("\n").length > 8;
  const earlier = (history.data ?? []).filter((c) => c.id !== card.id);
  return (
    <article className="orion-panel flex min-w-0 flex-col p-4">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground"><Workflow className="h-3 w-3 text-primary" aria-hidden="true" /><Link href={`/automations/${card.automationId}`} className="truncate hover:text-foreground">{card.automationName}</Link><span aria-hidden="true">·</span><time dateTime={card.postedAt}>{when(card.postedAt)}</time></p>
          <h3 className="mt-1 text-sm font-semibold text-foreground">{card.title}</h3>
        </div>
        {admin ? (
          <button type="button" aria-label={`Take ${card.automationName} off the dashboard`} disabled={clear.isPending} onClick={async () => { if (await confirm({ title: "Take these reports off the dashboard?", description: `Every card ${card.automationName} has posted is removed. The automation keeps running and will post again next time.`, confirmLabel: "Remove" })) clear.mutate(); }} className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-foreground/5 hover:text-destructive disabled:opacity-50"><Trash2 className="h-3.5 w-3.5" /></button>
        ) : null}
      </header>
      <div className={cn("mt-2 text-sm leading-relaxed text-muted-foreground", long && !open && "max-h-44 overflow-hidden [mask-image:linear-gradient(to_bottom,black_65%,transparent)]")}>
        <Answer text={card.body} />
      </div>
      <footer className="mt-3 flex flex-wrap items-center gap-3 text-xs">
        {long ? <button type="button" onClick={() => setOpen((v) => !v)} className="flex items-center gap-1 text-primary hover:underline"><ChevronDown className={cn("h-3.5 w-3.5 transition", open && "rotate-180")} />{open ? "Show less" : "Read all"}</button> : null}
        <button type="button" onClick={() => setPast((v) => !v)} aria-expanded={past} className="flex items-center gap-1 text-muted-foreground hover:text-foreground"><History className="h-3.5 w-3.5" />{past ? "Hide earlier" : "Earlier reports"}</button>
        <span className="ml-auto text-muted-foreground">For {card.audience.toLowerCase()}</span>
      </footer>
      {past ? (
        <ol className="mt-3 space-y-2 border-t border-border pt-3">
          {history.isLoading ? <li><Skeleton className="h-10 w-full" /></li> : null}
          {!history.isLoading && !earlier.length ? <li className="text-xs text-muted-foreground">No earlier reports yet.</li> : null}
          {earlier.map((c) => (
            <li key={c.id}>
              <details className="rounded-lg border border-border px-3 py-2">
                <summary className="cursor-pointer text-xs text-foreground">{c.title} <span className="text-muted-foreground">· {when(c.postedAt)}</span></summary>
                <div className="mt-2 text-sm text-muted-foreground"><Answer text={c.body} /></div>
              </details>
            </li>
          ))}
        </ol>
      ) : null}
    </article>
  );
}

/** What automations posted here with "Post to Dashboard": the newest report of each. */
export function AutomationReports() {
  const me = useMe().data;
  const admin = (me?.level ?? 0) >= ADMIN;
  const cards = useQuery({ queryKey: KEY, queryFn: fetchCards, refetchInterval: 60_000 });
  if (cards.isLoading) return null;
  if (cards.isError) return null; // the rest of the dashboard still works
  const list = cards.data ?? [];
  if (!list.length) {
    if (!admin) return null;
    return (
      <section className="orion-panel flex flex-wrap items-center justify-between gap-3 p-4" aria-label="Automation reports">
        <div className="flex min-w-0 items-start gap-3">
          <span className="orion-glass-icon grid h-9 w-9 shrink-0 place-items-center rounded-lg text-primary"><Sparkles className="h-4 w-4" aria-hidden="true" /></span>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-foreground">Reports from your data, here every morning</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">An automation can ask Nova about tasks, attendance, leave, sessions and sales on a schedule, and post the answer to this dashboard for the people you choose.</p>
          </div>
        </div>
        <Link href="/automations/templates" className="orion-add-widget shrink-0 rounded-lg px-3.5 py-2 text-xs font-semibold">Set up a daily briefing</Link>
      </section>
    );
  }
  return (
    <section aria-labelledby="automation-reports-title" className="space-y-2">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="automation-reports-title" className="text-sm font-semibold text-foreground">Automation reports</h2>
        {admin ? <Link href="/automations" className="text-xs text-muted-foreground hover:text-foreground">Manage automations</Link> : null}
      </div>
      <div className={cn("grid gap-3", list.length > 1 && "lg:grid-cols-2")}>
        {list.map((c) => <Card key={c.id} card={c} admin={admin} />)}
      </div>
    </section>
  );
}
