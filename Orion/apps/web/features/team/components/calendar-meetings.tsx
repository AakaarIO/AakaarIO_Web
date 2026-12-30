"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { CalendarClock, ExternalLink, Pencil, Video } from "lucide-react";

import { listEvents, type ApiCalendarEvent } from "@/features/calendar/api";
import { joinAndOpen } from "@/features/meetings/join";
import { CalendarMeetingEdit } from "./calendar-meeting-edit";

const AHEAD_DAYS = 60;
const SHOWN = 6;

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const dayOnly = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });

function part(event: ApiCalendarEvent) {
  if (event.your_role === "organiser") return "You organise";
  if (event.your_role === "invited") return "You're invited";
  return "On the company calendar";
}

/**
 * Meetings made in the Calendar, outside any capsule. They are meetings all
 * the same, so Sync-up lists the ones ahead next to the capsules' own, with
 * the same Join button.
 */
export function CalendarMeetings() {
  // One window per visit: from now, two months ahead.
  const [from] = useState(() => new Date());
  const [all, setAll] = useState(false);
  const [editing, setEditing] = useState<ApiCalendarEvent | null>(null);
  const query = useQuery({
    queryKey: ["orion", "syncup", "calendar-meetings", from.toISOString().slice(0, 10)],
    queryFn: () => listEvents(from, new Date(from.getTime() + AHEAD_DAYS * 86_400_000)),
  });
  const ahead = (query.data ?? []).filter(
    (event) => event.kind === "meeting" && !event.room_id && new Date(event.end_at).getTime() > from.getTime(),
  );
  if (query.isLoading || query.isError || ahead.length === 0) return null;
  const shown = all ? ahead : ahead.slice(0, SHOWN);

  return (
    <section className="neon-panel min-w-0 rounded-2xl p-4" aria-labelledby="calendar-meetings-title">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 id="calendar-meetings-title" className="text-base font-semibold text-foreground">Meetings outside capsules</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Scheduled from the Calendar, not in a capsule · {ahead.length} in the next {AHEAD_DAYS} days
          </p>
        </div>
        <Link href="/calendar" className="text-xs font-medium text-primary">Open Calendar</Link>
      </div>
      <ul className="mt-3 space-y-2">
        {shown.map((event) => (
          <li key={event.id} className="orion-glass-control flex flex-wrap items-center gap-3 rounded-xl p-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
              <CalendarClock className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-xs font-medium text-foreground">{event.title}</span>
              <span className="block truncate text-xs text-muted-foreground">
                {event.all_day ? `${dayOnly(event.start_at)} · All day` : when(event.start_at)}
                {event.series_id ? " · Repeats" : ""} · {part(event)}
                {event.invitees.length ? ` · ${event.invitees.length} invited` : ""}
              </span>
            </span>
            <span className="flex items-center gap-1">
              {event.meet_url ? (
                <a
                  href={event.meet_url}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => { e.preventDefault(); void joinAndOpen(event.id, event.meet_url!); }}
                  className="orion-add-widget flex h-7 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold"
                >
                  <Video className="h-3.5 w-3.5" aria-hidden="true" />Join
                </a>
              ) : (
                <span className="px-1 text-xs text-muted-foreground">No link</span>
              )}
              <button
                type="button"
                onClick={() => setEditing(event)}
                aria-label={`Edit ${event.title}`}
                title="Edit: time, people, title"
                className="grid h-7 w-7 place-items-center rounded-lg text-muted-foreground hover:text-foreground"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
              <Link
                href={`/calendar?event=${event.id}`}
                aria-label={`Open ${event.title} in the Calendar`}
                title="Open in the Calendar"
                className="grid h-7 w-7 place-items-center rounded-lg text-muted-foreground hover:text-foreground"
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </Link>
            </span>
          </li>
        ))}
      </ul>
      {ahead.length > SHOWN ? (
        <button type="button" onClick={() => setAll((v) => !v)} className="mt-3 text-xs font-medium text-primary">
          {all ? "Show fewer" : `Show all ${ahead.length}`}
        </button>
      ) : null}
      {editing ? <CalendarMeetingEdit key={editing.id} event={editing} onClose={() => setEditing(null)} /> : null}
    </section>
  );
}
