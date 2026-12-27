"use client";

import Link from "next/link";
import { CalendarOff } from "lucide-react";

import { InsightCard } from "@/shared/components/insights";
import { getInitials } from "@/shared/lib/utils";
import { useLeaveNow, type LeaveNowRow } from "../api";

const day = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });

function Row({ row, away }: { row: LeaveNowRow; away: boolean }) {
  const span = row.starts_on === row.ends_on ? day(row.starts_on) : `${day(row.starts_on)} to ${day(row.ends_on)}`;
  return (
    <li className="flex items-center gap-3 py-2">
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-foreground/[0.07] text-xs font-semibold text-foreground">{getInitials(row.person)}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-foreground">{row.person}</span>
        <span className="block truncate text-xs text-muted-foreground">
          {row.kind_label}{row.half_day ? " · half day" : ""} · {away ? (row.starts_on === row.ends_on ? "today" : `until ${day(row.ends_on)}`) : span}
        </span>
      </span>
      <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{row.days === 0.5 ? "½ day" : `${row.days} ${row.days === 1 ? "day" : "days"}`}</span>
    </li>
  );
}

/**
 * Who is on leave, for the people who look after them: away today, away in the
 * next two weeks, and how many requests are waiting for a decision. Admins and
 * Owners see everyone. Shows nothing to someone who looks after nobody.
 */
export function OnLeaveCard() {
  const { data } = useLeaveNow();
  if (!data?.manages) return null;
  const quiet = data.today.length === 0 && data.upcoming.length === 0;
  return (
    <InsightCard
      title="On leave"
      subtitle={`${data.today.length} away today · ${data.upcoming.length} in the next two weeks`}
      action={
        <Link href="/team?view=leave&tab=team" className="text-xs font-medium text-primary hover:underline">
          {data.pending ? `${data.pending} waiting for a decision →` : "All leave →"}
        </Link>
      }
      bodyClassName="px-5 pb-4 pt-1"
    >
      {quiet ? (
        <p className="flex items-center gap-2 py-3 text-xs text-muted-foreground"><CalendarOff className="h-4 w-4" aria-hidden="true" /> Nobody is on leave today or in the next two weeks.</p>
      ) : (
        <div className="grid gap-x-8 md:grid-cols-2">
          <div>
            <p className="pt-2 text-xs font-medium text-muted-foreground">Away today</p>
            {data.today.length ? <ul className="divide-y divide-border">{data.today.map((row) => <Row key={row.id} row={row} away />)}</ul> : <p className="py-2 text-xs text-muted-foreground">Everyone is in.</p>}
          </div>
          <div>
            <p className="pt-2 text-xs font-medium text-muted-foreground">Coming up</p>
            {data.upcoming.length ? <ul className="divide-y divide-border">{data.upcoming.slice(0, 6).map((row) => <Row key={row.id} row={row} away={false} />)}</ul> : <p className="py-2 text-xs text-muted-foreground">Nothing booked.</p>}
          </div>
        </div>
      )}
    </InsightCard>
  );
}
