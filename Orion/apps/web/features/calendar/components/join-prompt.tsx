"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { CalendarClock, Video, X } from "lucide-react";

import { joinAndOpen } from "@/features/meetings/join";
import { getEvent } from "../api";

/** "Fri 25 Dec · 11:30 – 11:45 PM" in the calendar's time zone. */
function span(startIso: string, endIso: string, allDay: boolean, timeZone: string) {
  const start = new Date(startIso);
  const day = new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short", timeZone }).format(start);
  if (allDay) return `${day} · All day`;
  const time = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone });
  return `${day} · ${time.format(start)} – ${time.format(new Date(endIso))}`;
}

const subscribeNever = () => () => {};

/** Where the meeting stands against the clock, in words. */
function standing(startIso: string, endIso: string, now: number) {
  const start = new Date(startIso).getTime();
  const end = new Date(endIso).getTime();
  if (now >= end) return { text: "This meeting has ended", live: false };
  if (now >= start) return { text: "Happening now", live: true };
  const minutes = Math.round((start - now) / 60000);
  if (minutes < 60) return { text: `Starts in ${Math.max(1, minutes)} min`, live: minutes <= 10 };
  const hours = Math.round(minutes / 60);
  if (hours < 24) return { text: `Starts in ${hours} ${hours === 1 ? "hour" : "hours"}`, live: false };
  const days = Math.round(hours / 24);
  return { text: `Starts in ${days} ${days === 1 ? "day" : "days"}`, live: false };
}

/**
 * The small card that floats over the calendar when a link points at one
 * meeting (`/calendar?event=<id>`, as invitation and reminder emails do):
 * the meeting, when it is, and one button straight into the call.
 */
export function JoinPrompt({ eventId, timeZone, now, onFound, onDetails, onClose }: {
  eventId: string;
  timeZone: string;
  /** The calendar's clock; null until it has mounted. */
  now: number | null;
  /** Called once with the meeting's start, so the calendar can show that day. */
  onFound: (startIso: string) => void;
  onDetails: (eventId: string) => void;
  onClose: () => void;
}) {
  const query = useQuery({ queryKey: ["orion", "calendar", "event", eventId], queryFn: () => getEvent(eventId), retry: false });
  const event = query.data;
  const shown = useRef<string | null>(null);
  useEffect(() => {
    if (!event || shown.current === event.id) return;
    shown.current = event.id;
    onFound(event.start_at);
  }, [event, onFound]);

  // Drawn on the page itself, above everything, once there is a page to draw on.
  const mounted = useSyncExternalStore(subscribeNever, () => true, () => false);
  const state = event && now !== null ? standing(event.start_at, event.end_at, now) : null;
  if (!mounted) return null;
  return createPortal(
    <aside
      role="dialog"
      aria-label={event ? `Join ${event.title}` : "Meeting"}
      className="fixed bottom-6 right-6 z-[70] w-[min(22rem,calc(100vw-3rem))] rounded-2xl border border-primary/40 bg-popover p-4 text-popover-foreground shadow-2xl"
    >
      <div className="flex items-start gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
          <CalendarClock className="h-4 w-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          {query.isLoading ? (
            <p className="text-sm text-muted-foreground" aria-busy="true">Finding your meeting…</p>
          ) : !event ? (
            <>
              <p className="text-sm font-semibold text-foreground">Meeting not found</p>
              <p className="mt-0.5 text-xs text-muted-foreground">It was cancelled, or it is not shared with you.</p>
            </>
          ) : (
            <>
              <p className="truncate text-sm font-semibold text-foreground" title={event.title}>{event.title}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">{span(event.start_at, event.end_at, Boolean(event.all_day), timeZone)}</p>
              {state ? (
                <p className={state.live ? "mt-1 text-xs font-medium text-success" : "mt-1 text-xs text-muted-foreground"}>{state.text}</p>
              ) : null}
            </>
          )}
        </div>
        <button type="button" onClick={onClose} aria-label="Close" className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-muted-foreground hover:text-foreground">
          <X className="h-4 w-4" />
        </button>
      </div>
      {event ? (
        <div className="mt-3 flex items-center gap-2">
          {event.meet_url ? (
            <a
              href={event.meet_url}
              target="_blank"
              rel="noreferrer"
              onClick={(e) => { e.preventDefault(); void joinAndOpen(event.id, event.meet_url!); }}
              className="orion-add-widget flex h-9 flex-1 items-center justify-center gap-2 rounded-lg px-3 text-xs font-semibold"
            >
              <Video className="h-3.5 w-3.5" aria-hidden="true" /> Go to meeting
            </a>
          ) : (
            <p className="flex-1 text-xs text-muted-foreground">No meeting link was added to this event.</p>
          )}
          <button type="button" onClick={() => onDetails(event.id)} className="orion-glass-control h-9 rounded-lg px-3 text-xs font-medium text-foreground">
            Details
          </button>
        </div>
      ) : null}
    </aside>,
    document.body,
  );
}
