"use client";

import { useState } from "react";
import { ChevronRight, Radio, UsersRound, Video } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/shared/components/ui/card";
import { Badge } from "@/shared/components/ui/badge";
import { EmptyState } from "@/shared/components/ui/empty-state";
import { cn } from "@/shared/lib/utils";
import {
  useMeetingDetail,
  useMeetingsAttendance,
  usePeopleAttendance,
  type Counts,
  type MeetingRow,
  type Status,
} from "../api";

const STATUS: Record<Status, { label: string; tone: "success" | "default" | "secondary" | "destructive" }> = {
  joined: { label: "Joined", tone: "success" },
  left: { label: "Left", tone: "default" },
  invited: { label: "Invited", tone: "secondary" },
  not_joined: { label: "Not joined", tone: "destructive" },
};

const RANGES = [7, 30, 90] as const;

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const clock = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "–";

/** Managers, Admins and Owners: who joins meetings, live and over time. */
export function MeetingAttendance() {
  const [days, setDays] = useState<(typeof RANGES)[number]>(30);
  const [open, setOpen] = useState<string | null>(null);
  const meetings = useMeetingsAttendance(days, true);
  const people = usePeopleAttendance(days, true);
  const list = meetings.data?.meetings ?? [];
  const live = list.filter((m) => m.state === "live");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight">Meeting attendance</h2>
          <p className="text-sm text-muted-foreground">
            Counted when people join with ORION’s Join button. Updates every 10 seconds.
          </p>
        </div>
        <div className="flex gap-1.5" role="group" aria-label="Period">
          {RANGES.map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setDays(d)}
              className={cn(
                "rounded-full border px-3 py-1 text-xs transition",
                days === d ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:text-foreground",
              )}
            >
              Last {d} days
            </button>
          ))}
        </div>
      </div>

      {live.length ? (
        <div className="grid gap-3 md:grid-cols-2">
          {live.map((m) => (
            <button key={m.id} type="button" onClick={() => setOpen(m.id)} className="rounded-2xl border border-success/40 bg-success/[0.05] p-4 text-left transition hover:bg-success/[0.08]">
              <p className="flex items-center gap-2 text-xs font-semibold text-success"><Radio className="h-3.5 w-3.5 animate-pulse" /> Live now</p>
              <p className="mt-1 truncate font-semibold">{m.title}</p>
              <p className="mt-2 text-3xl font-bold tabular-nums">
                {m.counts.active}
                <span className="text-base font-medium text-muted-foreground"> in the meeting · {m.counts.joined} of {m.counts.invited} joined</span>
              </p>
            </button>
          ))}
        </div>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-12">
        <Card className="xl:col-span-5">
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><UsersRound className="h-4 w-4 text-primary" /> By person</CardTitle>
            <CardDescription>Meetings that have ended in the last {days} days.</CardDescription>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full min-w-[420px] text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr className="border-b border-border">
                  <th className="py-2 pr-2 font-medium">Person</th>
                  <th className="py-2 pr-2 text-right font-medium">Invited</th>
                  <th className="py-2 pr-2 text-right font-medium">Joined</th>
                  <th className="py-2 pr-2 text-right font-medium">Missed</th>
                  <th className="py-2 pr-2 text-right font-medium">Rate</th>
                  <th className="py-2 text-right font-medium">Time</th>
                </tr>
              </thead>
              <tbody>
                {(people.data?.people ?? []).map((p) => (
                  <tr key={p.user_id} className="border-b border-border/50">
                    <td className="py-2 pr-2 font-medium">{p.name}</td>
                    <td className="py-2 pr-2 text-right tabular-nums">{p.invited}</td>
                    <td className="py-2 pr-2 text-right tabular-nums">{p.joined}</td>
                    <td className={cn("py-2 pr-2 text-right tabular-nums", p.missed && "text-destructive")}>{p.missed}</td>
                    <td className="py-2 pr-2 text-right tabular-nums">
                      {p.rate === null ? <span className="text-muted-foreground">–</span> : (
                        <span className={cn(p.rate >= 80 ? "text-success" : p.rate < 50 ? "text-destructive" : "text-warning")}>{p.rate}%</span>
                      )}
                    </td>
                    <td className="py-2 text-right tabular-nums text-muted-foreground">{p.minutes ? `${p.minutes} min` : "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>

        <Card className="xl:col-span-7">
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><Video className="h-4 w-4 text-primary" /> Meetings</CardTitle>
            <CardDescription>Open one to see each person’s status and join and leave times.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {meetings.data && !list.length ? (
              <EmptyState variant="inline" icon={Video} title="No meetings" description="Meetings with invited people show up here." />
            ) : null}
            {list.map((m) => (
              <MeetingItem key={m.id} m={m} open={open === m.id} onToggle={() => setOpen(open === m.id ? null : m.id)} />
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function CountChips({ c, ended }: { c: Counts; ended: boolean }) {
  return (
    <span className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
      <span><b className="text-foreground">{c.invited}</b> invited</span>
      <span><b className="text-foreground">{c.joined}</b> joined</span>
      {!ended ? <span><b className="text-success">{c.active}</b> in now</span> : null}
      {ended ? <span><b className={c.not_joined ? "text-destructive" : "text-foreground"}>{c.not_joined}</b> not joined</span> : null}
    </span>
  );
}

function MeetingItem({ m, open, onToggle }: { m: MeetingRow; open: boolean; onToggle: () => void }) {
  return (
    <div className={cn("rounded-xl border border-border/60", open && "border-primary/40")}>
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-center gap-3 p-3 text-left">
        <ChevronRight className={cn("h-4 w-4 shrink-0 text-muted-foreground transition", open && "rotate-90")} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="truncate text-sm font-medium">{m.title}</span>
            {m.state === "live" ? <Badge variant="success">Live</Badge> : m.state === "upcoming" ? <Badge variant="secondary">Upcoming</Badge> : null}
          </span>
          <span className="block text-xs text-muted-foreground">{when(m.start_at)}{m.organiser ? ` · by ${m.organiser}` : ""}{m.sync_up ? " · Sync-up" : ""}</span>
          <CountChips c={m.counts} ended={m.state === "ended"} />
        </span>
      </button>
      {open ? <MeetingDetailPanel id={m.id} /> : null}
    </div>
  );
}

function MeetingDetailPanel({ id }: { id: string }) {
  const d = useMeetingDetail(id).data;
  if (!d) return <p className="px-4 pb-3 text-xs text-muted-foreground">Loading…</p>;
  return (
    <div className="space-y-3 border-t border-border/60 p-3">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[460px] text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              <th className="py-1.5 pr-2 font-medium">Person</th>
              <th className="py-1.5 pr-2 font-medium">Status</th>
              <th className="py-1.5 pr-2 font-medium">Joined</th>
              <th className="py-1.5 pr-2 font-medium">Left</th>
              <th className="py-1.5 text-right font-medium">Time</th>
            </tr>
          </thead>
          <tbody>
            {d.participants.map((p) => (
              <tr key={p.user_id} className="border-t border-border/40">
                <td className="py-1.5 pr-2">
                  {p.name}
                  {p.organiser ? <span className="ml-1 text-[11px] text-muted-foreground">(organiser)</span> : null}
                </td>
                <td className="py-1.5 pr-2"><Badge variant={STATUS[p.status].tone}>{STATUS[p.status].label}</Badge></td>
                <td className="py-1.5 pr-2 tabular-nums">{clock(p.first_joined_at)}{p.joins > 1 ? <span className="text-[11px] text-muted-foreground"> · {p.joins}×</span> : null}</td>
                <td className="py-1.5 pr-2 tabular-nums">{p.status === "joined" ? <span className="text-success">in now</span> : clock(p.left_at)}</td>
                <td className="py-1.5 text-right tabular-nums text-muted-foreground">{p.minutes ? `${p.minutes} min` : "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {d.history.length ? (
        <details className="text-xs text-muted-foreground">
          <summary className="cursor-pointer">Join and leave history ({d.history.length})</summary>
          <ol className="mt-2 space-y-1">
            {d.history.map((h, i) => (
              <li key={i} className="tabular-nums">
                {clock(h.at)} · {h.name} {h.kind === "join" ? "joined" : h.kind === "leave" ? "left" : "dropped out (no signal)"}
              </li>
            ))}
          </ol>
        </details>
      ) : null}
    </div>
  );
}
