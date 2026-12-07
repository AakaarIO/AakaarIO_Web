"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, CalendarDays, Users } from "lucide-react";

import * as calendarApi from "@/features/calendar/api";
import { eventKindMeta } from "@/features/calendar/constants/events";
import { Card, CardContent, CardHeader, CardTitle } from "@/shared/components/ui/card";
import { useAuthStore } from "@/store/auth-store";

const DAY = 24 * 60 * 60 * 1000;
const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });

/** This workspace's next three meetings, calls and reviews (two weeks ahead). */
export function WidgetCalendar() {
  const signedIn = useAuthStore((s) => Boolean(s.accessToken));
  const upcoming = useQuery({
    queryKey: ["dashboard", "upcoming-events"],
    queryFn: async () => {
      const now = new Date();
      const events = await calendarApi.listEvents(now, new Date(+now + 14 * DAY));
      return events
        .filter((e) => +new Date(e.end_at) > +now && e.kind !== "task")
        .toSorted((a, b) => +new Date(a.start_at) - +new Date(b.start_at))
        .slice(0, 3);
    },
    enabled: signedIn,
  });
  const events = upcoming.data ?? [];

  return (
    <Card className="group hover:shadow-card-hover transition-all duration-200">
      <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
        <CardTitle>Upcoming Meetings</CardTitle>
        <Link href="/calendar" aria-label="Open calendar">
          <ArrowUpRight className="h-4 w-4 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity" />
        </Link>
      </CardHeader>
      <CardContent className="space-y-3">
        {upcoming.isLoading ? (
          <div className="h-24 animate-pulse rounded-lg bg-foreground/5" aria-busy="true" />
        ) : events.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-6 text-center text-xs text-muted-foreground">
            <CalendarDays className="h-5 w-5" aria-hidden="true" />
            No meetings in the next two weeks.
            <Link href="/calendar" className="text-primary">Schedule one</Link>
          </div>
        ) : (
          events.map((event) => (
            <Link key={event.id} href="/calendar" className="flex gap-3 rounded-lg p-2 transition-colors hover:bg-glass-hover">
              <div className="mt-0.5 h-8 w-1 shrink-0 rounded-full" style={{ backgroundColor: eventKindMeta[event.kind]?.color }} />
              <div className="flex-1 space-y-1">
                <p className="text-sm font-medium">{event.title}</p>
                <p className="text-xs text-muted-foreground">{day(event.start_at)} · {time(event.start_at)} – {time(event.end_at)}</p>
                {event.invitees.length ? (
                  <div className="flex items-center gap-1 text-xs text-muted-foreground">
                    <Users className="h-3 w-3" />
                    <span>{event.invitees.length} invited</span>
                  </div>
                ) : null}
              </div>
            </Link>
          ))
        )}
      </CardContent>
    </Card>
  );
}
