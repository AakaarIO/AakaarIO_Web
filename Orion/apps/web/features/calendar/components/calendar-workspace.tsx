"use client";

import { InviteStatus } from "./invite-status";
import { RepeatPicker } from "./repeat-picker";
import { defaultRule, repeatDates, repeatProblem } from "../repeat";
import { scheduleInRoom, useRooms } from "@/features/team/api";
import { friendlyError } from "@/shared/lib/friendly-error";
import { tempId } from "@/shared/lib/optimistic";
import { joinAndOpen } from "@/features/meetings/join";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { type CSSProperties, type FormEvent, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  CalendarOff,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Filter,
  Plus,
  Repeat,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/shared/lib/utils";
import { CompanyBrand } from "@/shared/components/company-brand";
import { eventKindMeta } from "../constants/events";
import * as calendarApi from "../api";
import type { ApiCalendarEvent, GoogleStatus } from "../api";
import type {
  CalendarEventDraft,
  CalendarEventKind,
  CalendarView,
  OrionCalendarEvent,
} from "../types";
import { useConfirm } from "@/shared/components/ui/confirm-dialog";
import { EmptyState } from "@/shared/components/ui/empty-state";
import { FieldError } from "@/shared/components/ui/field-error";
import { useFormValidation } from "@/shared/hooks/use-form-validation";
import { maxLength, required, rules } from "@/shared/lib/validators";
import { useTimeZone } from "@/features/access/timezone";
import {
  addDays,
  dayKey,
  daysBetween,
  instantOf,
  mondayOf,
  offsetLabel,
  startOfDay,
  wallOf,
} from "@/shared/lib/timezone";
import { TaskDialog } from "@/features/tasks/components/task-dialog";

/** Saved on the server (not a just-added, still-saving copy). */
const isSaved = (id: string) => !id.startsWith("temp-");

/** The whole day; the grid opens scrolled to just before the current hour. */
const HOURS = Array.from({ length: 24 }, (_, index) => index);
const EVENT_START_TIMES = Array.from({ length: 48 }, (_, index) => index * 0.5);
const DURATIONS = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4];
/** The choices plus the current value, so an event at 9:10 keeps 9:10. */
const withValue = (choices: number[], value: number) =>
  choices.includes(value) ? choices : [...choices, value].sort((a, b) => a - b);
const PX_PER_HOUR = 72;
/** Opaque base under every event card — see the boxShadow note in TimeGrid. */
const CARD_BASE = "#0a1120";
/** Chrome accent for this workspace: aligns calendar controls with Orion teal. */
const ACCENT = "var(--c-main, #ff6b00)"; // AakaarIO brand accent (shared theme)
const kinds = Object.keys(eventKindMeta) as CalendarEventKind[];
/** Named groups of emails that can be invited in one click (the workspace team). */
type TeamGroups = Record<string, string[]>;
/** `key` is the day as "2026-12-31" in the calendar's time zone. */
type WeekDay = { label: string; date: number; month: string; key: string };
const WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function matchingTeam(value: string, teams: TeamGroups) {
  const normalized = value.trim().toLocaleLowerCase();
  return Object.keys(teams).find((team) => team.toLocaleLowerCase() === normalized);
}

/** Hours since midnight of a wall Date, to the second. */
function hoursOf(wall: Date) {
  return wall.getUTCHours() + wall.getUTCMinutes() / 60 + wall.getUTCSeconds() / 3600;
}

/**
 * API event -> the grid's week-relative shape, in the calendar's time zone and
 * to the exact minute. An event that runs past midnight comes back as one
 * piece per day; every piece carries the whole event in `whole`/`startAt`.
 */
function toGridEvents(e: ApiCalendarEvent, weekStart: Date, tz: string): OrionCalendarEvent[] {
  const startInstant = new Date(e.start_at);
  const endInstant = new Date(e.end_at);
  const start = wallOf(startInstant, tz);
  const end = wallOf(endInstant, tz);
  const base = {
    id: e.id,
    title: e.title,
    account: e.account ?? "Internal",
    kind: e.kind,
    attendees: e.invitees.length,
    invitees: e.invitees,
    location: e.location ?? (e.meet_url ? "Google Meet" : ""),
    notes: e.notes ?? "",
    startAt: e.start_at,
    endAt: e.end_at,
    meetUrl: e.meet_url,
    googleLink: e.google_html_link,
    roomId: e.room_id ?? null,
    allDay: Boolean(e.all_day),
    seriesId: e.series_id ?? null,
    whole: {
      dayIndex: daysBetween(weekStart, start),
      startHour: hoursOf(start),
      duration: Math.max(0, (endInstant.getTime() - startInstant.getTime()) / 3_600_000),
    },
  };
  if (e.all_day) {
    // Midnight to midnight where it was made: its middle names the day in any zone.
    const day = startOfDay(wallOf(new Date((startInstant.getTime() + endInstant.getTime()) / 2), tz));
    const dayIndex = daysBetween(weekStart, day);
    return [{ ...base, dayIndex, startHour: 0, duration: 24, whole: { dayIndex, startHour: 0, duration: 24 } }];
  }
  const pieces: OrionCalendarEvent[] = [];
  let cursor = start;
  do {
    const midnight = addDays(startOfDay(cursor), 1);
    const pieceEnd = end < midnight ? end : midnight;
    pieces.push({
      ...base,
      dayIndex: daysBetween(weekStart, cursor),
      startHour: hoursOf(cursor),
      duration: Math.max(0, (pieceEnd.getTime() - cursor.getTime()) / 3_600_000),
      continued: pieces.length > 0,
    });
    cursor = midnight;
  } while (cursor < end && pieces.length < 62);
  return pieces;
}

/** One entry per event (its first visible piece), for lists. */
function firstPieces(events: OrionCalendarEvent[]) {
  const seen = new Set<string>();
  return events.filter((event) => !seen.has(event.id) && Boolean(seen.add(event.id)));
}

/** Hour (fractional) -> [hour 0-23, minute], rounded to the minute for display. */
function clock(hour: number): [number, number] {
  const total = Math.round(hour * 60);
  return [Math.floor(total / 60) % 24, total % 60];
}

const pad = (n: number) => String(n).padStart(2, "0");

function timeLabel(hour: number) {
  const [h, m] = clock(hour);
  return `${h % 12 || 12}:${pad(m)} ${h >= 12 ? "PM" : "AM"}`;
}

/** Ruler form: "8 AM", "12 PM". The ":00" is noise on a column of whole hours. */
function hourLabel(hour: number) {
  return `${hour % 12 || 12} ${hour >= 12 ? "PM" : "AM"}`;
}

const noopSubscribe = () => () => {};

/**
 * Today as "2026-12-31" in the calendar's time zone: "" on the server and
 * during hydration, the real day immediately after. Reading the clock during
 * render would make the server and client markup disagree, and setting it from
 * an effect triggers a cascading render; an explicit server snapshot is the one
 * form that does neither.
 */
function useTodayKey(tz: string) {
  return useSyncExternalStore(
    noopSubscribe,
    () => dayKey(wallOf(new Date(), tz)),
    () => "",
  );
}

/**
 * "8:30 – 9:30 AM" for a range inside one meridiem, "11:00 AM – 12:00 PM" when
 * it straddles noon. Repeating AM on both ends of the common case is noise.
 */
function timeRange(startHour: number, duration: number) {
  const end = startHour + duration;
  const part = (hour: number) => {
    const [h, m] = clock(hour);
    return `${h % 12 || 12}:${pad(m)}`;
  };
  const meridiem = (hour: number) => (clock(hour)[0] >= 12 ? "PM" : "AM");
  return meridiem(startHour) === meridiem(end)
    ? `${part(startHour)} – ${part(end)} ${meridiem(end)}`
    : `${part(startHour)} ${meridiem(startHour)} – ${part(end)} ${meridiem(end)}`;
}

/** Start time alone, "9:30 AM", for cards too narrow for the range. */
function startLabel(startHour: number) {
  const [h, m] = clock(startHour);
  return `${h % 12 || 12}:${pad(m)} ${h >= 12 ? "PM" : "AM"}`;
}

/** Compact form for month cells, where a full "9:00 AM" will not fit. */
function compactTime(hour: number) {
  const [h, m] = clock(hour);
  const suffix = h >= 12 ? "pm" : "am";
  return m ? `${h % 12 || 12}:${pad(m)}${suffix}` : `${h % 12 || 12}${suffix}`;
}

/** 0.5 -> "30m", 1 -> "1h", 1.25 -> "1h 15m". */
function durationLabel(duration: number) {
  const total = Math.round(duration * 60);
  if (total < 60) return `${total}m`;
  return total % 60 ? `${Math.floor(total / 60)}h ${total % 60}m` : `${total / 60}h`;
}

/** "Tomorrow, May 30" style heading used to group the upcoming list by day. */
function dayHeading(
  label: string,
  date: number,
  month: string,
  offsetFromToday: number,
) {
  const weekday: Record<string, string> = {
    Mon: "Monday",
    Tue: "Tuesday",
    Wed: "Wednesday",
    Thu: "Thursday",
    Fri: "Friday",
    Sat: "Saturday",
    Sun: "Sunday",
  };
  const name =
    offsetFromToday === 0
      ? "Today"
      : offsetFromToday === 1
        ? "Tomorrow"
        : (weekday[label] ?? label);
  return `${name}, ${month} ${date}`;
}

const EVENT_RULES = { title: rules(required("a title for the event"), maxLength(200, "The title")) };

function EventDialog({
  event,
  initial,
  days,
  weekStart,
  teams,
  googleConnected,
  onClose,
  onSave,
  onDelete,
}: {
  event?: OrionCalendarEvent;
  initial?: Partial<CalendarEventDraft>;
  days: WeekDay[];
  /** Monday of the shown week: `dayIndex` counts from it (any number, so any date). */
  weekStart: Date;
  teams: TeamGroups;
  googleConnected: boolean;
  onClose: () => void;
  onSave: (draft: CalendarEventDraft) => Promise<void>;
  /** `following`: also the later dates of its series. */
  onDelete?: (following: boolean) => void;
}) {
  // The event as saved (not the piece of it that was clicked), to the minute.
  const whole = event?.whole ?? event;
  const [draft, setDraft] = useState<CalendarEventDraft>({
    title: event?.title ?? "",
    account: event?.account ?? "",
    dayIndex: whole?.dayIndex ?? initial?.dayIndex ?? 3,
    startHour: whole?.startHour ?? initial?.startHour ?? 10,
    duration: whole?.duration ?? 1,
    kind: event?.kind ?? initial?.kind ?? "meeting",
    attendees: event?.attendees ?? 2,
    invitees: event?.invitees ?? [],
    location: event?.location ?? "",
    notes: event?.notes ?? "",
    googleMeet: event ? Boolean(event.meetUrl) || event.kind === "meeting" || event.kind === "call" : true,
    allDay: event?.allDay ?? false,
    roomId: "",
    repeat: defaultRule(dayKey(addDays(weekStart, whole?.dayIndex ?? initial?.dayIndex ?? 3))),
  });
  const [saving, setSaving] = useState(false);
  const zone = useTimeZone();
  const today = useTodayKey(zone);
  const rooms = useRooms();
  const room = (rooms.data ?? []).find((r) => r.id === draft.roomId);
  const firstKey = dayKey(addDays(weekStart, draft.dayIndex));
  const repeatIssue = event ? null : repeatProblem(firstKey, draft.repeat, repeatDates(firstKey, draft.repeat));
  const startWall = addDays(weekStart, draft.dayIndex);
  startWall.setUTCMinutes(Math.round(draft.startHour * 60));
  // "now" as of opening the form: enough to say a chosen time is already over
  const [openedAt] = useState(() => Date.now());
  const startsInPast = draft.allDay
    ? Boolean(today) && firstKey < today
    : instantOf(startWall, zone).getTime() < openedAt - 60_000;
  const [inviteeInput, setInviteeInput] = useState("");
  const [kindOpen, setKindOpen] = useState(false);
  const field =
    "orion-glass-control mt-1.5 h-10 w-full rounded-lg px-3 text-sm text-foreground outline-none";
  const addInvitees = (values: string[], source?: string) => {
    const members = values.map((value) => value.trim().toLocaleLowerCase()).filter(Boolean);
    if (!members.length) return;
    setDraft((current) => {
      const invitees = [...new Set([...current.invitees, ...members])];
      return { ...current, invitees, attendees: invitees.length };
    });
    if (source) toast.success(`${source} invited`);
  };
  const addInviteeInput = () => {
    const input = inviteeInput.trim();
    if (!input) return;
    const team = matchingTeam(input, teams);
    if (team) addInvitees([...teams[team]], `${team} (${teams[team].length} members)`);
    else {
      const emails = input.split(/[\s,;]+/).filter((value) => /^\S+@\S+\.\S+$/.test(value));
      if (!emails.length) return toast.error("Enter a valid email or select a team");
      addInvitees(emails);
    }
    setInviteeInput("");
  };
  const removeInvitee = (email: string) => setDraft((current) => {
    const invitees = current.invitees.filter((invitee) => invitee !== email);
    return { ...current, invitees, attendees: invitees.length };
  });
  const accountTeam = matchingTeam(draft.account, teams);
  const v = useFormValidation(draft, EVENT_RULES, "event");
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!v.validateAll()) return;
    if (saving) return;
    if (repeatIssue) return toast.error(repeatIssue);
    const teamInvitees = accountTeam ? [...teams[accountTeam]] : [];
    const invitees = [...new Set([...draft.invitees, ...teamInvitees])];
    setSaving(true);
    try {
      await onSave({
        ...draft,
        title: draft.title.trim(),
        account: draft.account.trim() || "Internal",
        invitees,
        attendees: invitees.length || draft.attendees,
        notes: draft.notes.trim(),
      });
    } finally {
      setSaving(false);
    }
  }
  return (
    <div
      className="fixed inset-0 z-50 grid h-dvh items-start justify-items-center px-4 py-4 sm:py-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="event-dialog-title"
    >
      <button
        type="button"
        aria-label="Close event dialog"
        onClick={onClose}
        className="absolute inset-0 bg-black/70 backdrop-blur-sm"
      />
      <form
        onSubmit={submit}
        className="orion-event-dialog neon-panel relative z-10 flex max-h-[calc(100dvh/var(--orion-zoom,1)_-_2rem)] w-full max-w-xl flex-col rounded-2xl p-4 shadow-floating sm:max-h-[calc(100dvh/var(--orion-zoom,1)_-_2.5rem)]"
      >
        <header className="flex justify-between">
          <div>
            <h2
              id="event-dialog-title"
              className="text-base font-semibold text-foreground"
            >
              {event ? "Edit event" : "Create event"}
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Schedule the right people with clear context.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="grid h-8 w-8 place-items-center text-muted-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </header>
        <div className="-mx-4 mt-4 min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-1">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-xs text-muted-foreground">
            Event title
            <input
              autoFocus
              value={draft.title}
              onChange={(e) =>
                setDraft((d) => ({ ...d, title: e.target.value }))
              }
              {...v.field("title")}
              className={`${field} aria-[invalid]:border-destructive/60`}
            />
            <FieldError id={v.errorId("title")} message={v.error("title")} />
          </label>
          <label className="text-xs text-muted-foreground">
            Account or team
            <input
              value={draft.account}
              onChange={(e) =>
                setDraft((d) => ({ ...d, account: e.target.value }))
              }
              onBlur={() => {
                const team = matchingTeam(draft.account, teams);
                if (team) addInvitees([...teams[team]], `${team} (${teams[team].length} members)`);
              }}
              className={field}
            />
          </label>
          <div className="text-xs text-muted-foreground">
            <div className="flex items-center justify-between">
              <label htmlFor="event-date">Date</label>
              <label className="flex cursor-pointer items-center gap-1.5 text-foreground">
                <input
                  type="checkbox"
                  checked={draft.allDay}
                  onChange={(e) => setDraft((d) => ({ ...d, allDay: e.target.checked }))}
                  className="accent-[var(--c-main,#ff6b00)]"
                />
                All day
              </label>
            </div>
            <input
              id="event-date"
              type="date"
              value={dayKey(addDays(weekStart, draft.dayIndex))}
              onChange={(e) => {
                if (!e.target.value) return;
                const picked = new Date(`${e.target.value}T00:00:00Z`);
                setDraft((d) => ({ ...d, dayIndex: daysBetween(weekStart, picked) }));
              }}
              className={field}
            />
            {startsInPast ? <span className="mt-1 block text-xs text-warning">This time has already passed. Pick a later time, or save it to record a past event.</span> : null}
          </div>
          {draft.allDay ? null : (
          <>
          <label className="text-xs text-muted-foreground">
            Start time
            <select
              value={draft.startHour}
              onChange={(e) =>
                setDraft((d) => ({ ...d, startHour: Number(e.target.value) }))
              }
              className={field}
            >
              {withValue(EVENT_START_TIMES, draft.startHour).map((hour) => (
                  <option key={hour} value={hour}>
                    {timeLabel(hour)}
                  </option>
                ))}
            </select>
          </label>
          <label className="text-xs text-muted-foreground">
            Duration
            <select
              value={draft.duration}
              onChange={(e) =>
                setDraft((d) => ({ ...d, duration: Number(e.target.value) }))
              }
              className={field}
            >
              {withValue(DURATIONS, draft.duration).map((hours) => (
                <option key={hours} value={hours}>
                  {durationLabel(hours)}
                </option>
              ))}
            </select>
          </label>
          </>
          )}
          <div className="relative text-xs text-muted-foreground">
            <span>Event type</span>
            <button
              type="button"
              aria-haspopup="listbox"
              aria-expanded={kindOpen}
              disabled={Boolean(room)}
              title={room ? "A capsule booking is always a meeting" : undefined}
              onClick={() => setKindOpen((open) => !open)}
              className="orion-glass-control mt-1.5 flex h-10 w-full items-center justify-between rounded-lg px-3 text-left text-sm text-foreground outline-none disabled:opacity-60"
            >
              <span className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: eventKindMeta[draft.kind].color }} />
                {eventKindMeta[draft.kind].label}
              </span>
              <ChevronDown className={cn("h-4 w-4 transition-transform", kindOpen && "rotate-180")} />
            </button>
            {kindOpen ? (
              <div role="listbox" aria-label="Event type" className="neon-panel absolute left-0 right-0 top-[calc(100%+6px)] z-30 overflow-hidden rounded-xl p-1.5 shadow-floating">
                {kinds.map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    role="option"
                    aria-selected={draft.kind === kind}
                    onClick={() => { setDraft((current) => ({ ...current, kind })); setKindOpen(false); }}
                    className={cn("flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-foreground transition hover:bg-primary/10", draft.kind === kind && "bg-primary/12 text-primary")}
                  >
                    <span className="h-2 w-2 rounded-full" style={{ backgroundColor: eventKindMeta[kind].color }} />
                    {eventKindMeta[kind].label}
                    {draft.kind === kind ? <Check className="ml-auto h-3.5 w-3.5" /> : null}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          {!event && (rooms.data ?? []).length ? (
            <label className="text-xs text-muted-foreground">
              Capsule <span className="opacity-70">(optional)</span>
              <select
                value={draft.roomId}
                onChange={(e) => setDraft((d) => ({ ...d, roomId: e.target.value, ...(e.target.value ? { kind: "meeting" as const } : {}) }))}
                className={field}
              >
                <option value="">No capsule</option>
                {(rooms.data ?? []).map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} · {r.members.length} {r.members.length === 1 ? "person" : "people"}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {!event ? (
            <RepeatPicker
              first={firstKey}
              today={today}
              rule={draft.repeat}
              onChange={(repeat) => setDraft((d) => ({ ...d, repeat }))}
            />
          ) : event.seriesId ? (
            <p className="sm:col-span-2 flex items-center gap-2 rounded-lg border border-border/70 bg-foreground/[0.02] px-3 py-2 text-xs text-muted-foreground">
              <Repeat className="h-3.5 w-3.5 shrink-0 text-primary" />
              Part of a repeating meeting. Changes here apply to this date only.
            </p>
          ) : null}
          {room ? (
            <div className="sm:col-span-2 rounded-lg border border-primary/25 bg-primary/[0.06] px-3 py-2.5 text-xs text-muted-foreground">
              <p className="font-medium text-foreground">Booked in {room.name}</p>
              <p className="mt-0.5">
                Everyone in the capsule ({room.members.map((m) => m.name).join(", ")}) gets the invite. A capsule holds one meeting at a time, so every date must be free.
              </p>
            </div>
          ) : (
          <div className="sm:col-span-2">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <label htmlFor="event-invitees">Invite members</label>
              <span>{draft.invitees.length} invited</span>
            </div>
            <div className="orion-glass-control mt-1.5 rounded-lg p-2">
              <div className="flex flex-wrap gap-1.5">
                {draft.invitees.map((email) => (
                  <span key={email} className="inline-flex items-center gap-1 rounded-md bg-primary/12 px-2 py-1 text-xs text-primary">
                    {email}
                    <button type="button" aria-label={`Remove ${email}`} onClick={() => removeInvitee(email)} className="text-primary/80 hover:text-primary"><X className="h-3 w-3" /></button>
                  </span>
                ))}
                <input
                  id="event-invitees"
                  value={inviteeInput}
                  onChange={(e) => setInviteeInput(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); addInviteeInput(); } }}
                  onBlur={addInviteeInput}
                  placeholder="Add email, or a team name"
                  className="min-w-44 flex-1 bg-transparent px-1 py-1 text-sm text-foreground outline-none placeholder:text-muted-foreground"
                />
              </div>
            </div>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {Object.keys(teams).map((team) => (
                <button key={team} type="button" onClick={() => addInvitees([...teams[team]], `${team} (${teams[team].length} members)`)} className="rounded-full border border-border px-2 py-1 text-xs text-muted-foreground transition hover:border-primary/50 hover:text-primary">
                  {team} · {teams[team].length}
                </button>
              ))}
            </div>
          </div>
          )}
          <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 py-2">
            <label className="flex items-center gap-2 text-xs text-foreground">
              <input
                type="checkbox"
                checked={draft.googleMeet}
                onChange={(e) => setDraft((d) => ({ ...d, googleMeet: e.target.checked }))}
              />
              Add Google Meet video link
            </label>
            {event?.meetUrl ? (
              <a
                href={event.meetUrl}
                target="_blank"
                rel="noreferrer"
                onClick={(e) => {
                  if (!isSaved(event.id)) return;
                  e.preventDefault();
                  void joinAndOpen(event.id, event.meetUrl!);
                }}
                className="text-xs font-semibold text-primary"
              >
                Join Google Meet ↗
              </a>
            ) : (
              <span className="text-xs text-muted-foreground">
                {googleConnected
                  ? "Everyone invited gets an email with a calendar invite."
                  : "Everyone invited gets an email with a calendar invite. Connect Google Calendar (right panel) to add Meet links."}
              </span>
            )}
          </div>
          <label className="text-xs text-muted-foreground">
            Location
            <input
              value={draft.location}
              onChange={(e) =>
                setDraft((d) => ({ ...d, location: e.target.value }))
              }
              className={field}
            />
          </label>
          <label className="text-xs text-muted-foreground sm:col-span-2">
            Notes
            <textarea
              value={draft.notes}
              onChange={(e) =>
                setDraft((d) => ({ ...d, notes: e.target.value }))
              }
              className="orion-glass-control mt-1.5 min-h-16 w-full resize-none rounded-lg p-2.5 text-sm text-foreground outline-none"
            />
          </label>
        </div>
        {event && event.kind === "meeting" && event.invitees?.length ? <InviteStatus eventId={event.id} className="mt-3" /> : null}
        </div>
        <footer className="-mx-4 mt-3 flex shrink-0 items-center justify-between border-t border-border px-4 pt-3">
          <div>
            {event && onDelete ? (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <button
                  type="button"
                  onClick={() => onDelete(false)}
                  className="flex items-center gap-2 text-xs text-destructive"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {event.seriesId ? "Delete this date" : "Delete event"}
                </button>
                {event.seriesId ? (
                  <button
                    type="button"
                    onClick={() => onDelete(true)}
                    className="text-xs text-destructive/80 underline-offset-2 hover:text-destructive hover:underline"
                  >
                    This and later dates
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-border px-4 py-2 text-xs text-muted-foreground"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || Boolean(repeatIssue)}
              className="orion-add-widget rounded-lg px-4 py-2 text-xs font-semibold disabled:opacity-60"
            >
              {saving
                ? "Saving…"
                : event
                  ? "Save changes"
                  : draft.repeat.mode !== "none" && !repeatIssue
                    ? `Create ${repeatDates(firstKey, draft.repeat).length} meetings`
                    : "Create event"}
            </button>
          </div>
        </footer>
      </form>
    </div>
  );
}

function TimeGrid({
  days,
  events,
  timeZone,
  selectedDay,
  onSelectDay,
  onEvent,
  onCreate,
}: {
  days: WeekDay[];
  timeZone: string;
  events: OrionCalendarEvent[];
  selectedDay: number;
  onSelectDay: (day: number) => void;
  onEvent: (event: OrionCalendarEvent) => void;
  onCreate: (day: number, hour: number) => void;
}) {
  // The clock starts null and is filled in after mount. Seeding it with
  // `new Date()` renders one time on the server and a later one on the client,
  // which React reports as a hydration mismatch on every page load.
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    const tick = () => setNow(new Date());
    tick();
    const interval = window.setInterval(tick, 30_000);
    return () => window.clearInterval(interval);
  }, []);
  // Open an hour before now (in the calendar's zone), so the current time and
  // what comes next are on screen; an 8:30 PM meeting is visible at 8 PM.
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!scroller.current) return;
    const hour = wallOf(new Date(), timeZone).getUTCHours();
    scroller.current.scrollTop = Math.max(0, Math.min(23, hour - 1)) * PX_PER_HOUR;
  }, [timeZone]);
  const wallNow = now ? wallOf(now, timeZone) : null;
  const todayKey = wallNow ? dayKey(wallNow) : "";
  const currentHour = wallNow ? hoursOf(wallNow) : 0;
  const currentTimeTop = Math.min(
    HOURS.length * PX_PER_HOUR - 2,
    Math.max(2, (currentHour - HOURS[0]) * PX_PER_HOUR),
  );
  const showCurrentTime =
    wallNow !== null && days.some((day) => day.key === todayKey);
  const currentTimeLabel = now
    ? now.toLocaleTimeString("en-US", {
        hour: "numeric",
        minute: "2-digit",
        timeZone,
      })
    : "";
  const gridHeight = HOURS.length * PX_PER_HOUR;
  const columnDay = (visibleIndex: number) => (days.length === 1 ? selectedDay : visibleIndex);
  const allDay = events.filter((event) => event.allDay);
  const timed = events.filter((event) => !event.allDay);

  return (
    <div ref={scroller} className="h-full overflow-auto">
      <div className="min-w-[880px]">
        <div
          className="sticky top-0 z-30 grid grid-cols-[68px_repeat(var(--days),1fr)] border-b bg-popover/95 orion-grid-line backdrop-blur-sm"
          style={{ "--days": days.length } as CSSProperties}
        >
          {/* "GMT" over the offset: one line overflowed the 68px gutter. */}
          <div className="flex flex-col items-end justify-end pb-3 pr-3 text-right font-medium leading-tight text-muted-foreground">
            {(() => {
              const zone = offsetLabel(timeZone, now ?? undefined);
              const match = zone.match(/^([A-Z]+)(.*)$/);
              return match && match[2] ? (
                <>
                  <span className="text-[10px] uppercase tracking-wider text-muted-foreground/70">
                    {match[1]}
                  </span>
                  <span className="text-[11px] tabular-nums">{match[2]}</span>
                </>
              ) : (
                <span className="text-[11px]">{zone}</span>
              );
            })()}
          </div>
          {days.map((day, index) => {
            const isToday = day.key === todayKey;
            return (
              <button
                key={day.label}
                type="button"
                onClick={() => onSelectDay(index)}
                className="border-l orion-grid-line py-2.5 text-center transition hover:bg-foreground/[0.03]"
              >
                <span
                  className={cn(
                    "block text-xs font-medium",
                    isToday ? "text-primary" : "text-muted-foreground",
                  )}
                >
                  {day.label}
                </span>
                {/* Today collapses to a circled number; the rest spell the
                    date out, so a column is readable without the header row. */}
                <span className="mt-1 grid h-8 place-items-center">
                  {isToday ? (
                    <span className="grid h-8 w-8 place-items-center rounded-full bg-primary text-[15px] font-semibold leading-none text-primary-foreground shadow-[0_0_18px_rgba(230, 123, 46,0.35)]">
                      {day.date}
                    </span>
                  ) : (
                    <span
                      className={cn(
                        "rounded-md px-2 py-0.5 text-sm font-semibold leading-none",
                        index === selectedDay
                          ? "bg-foreground/[0.08] text-foreground"
                          : "text-foreground",
                      )}
                    >
                      {day.month} {day.date}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
          {allDay.length ? (
            <>
              <div className="flex items-start justify-end whitespace-nowrap border-t orion-grid-line pr-3 pt-2 text-[11px] font-medium text-muted-foreground/80">
                All day
              </div>
              {days.map((day, visibleIndex) => (
                <div key={`all-${day.key}`} className="flex min-w-0 flex-col gap-1 border-l border-t orion-grid-line p-1">
                  {allDay
                    .filter((event) => event.dayIndex === columnDay(visibleIndex))
                    .map((event) => {
                      const meta = eventKindMeta[event.kind];
                      return (
                        <button
                          key={event.id}
                          data-nova-id={event.id}
                          type="button"
                          onClick={() => onEvent(event)}
                          title={`${event.title}\nAll day`}
                          className="flex min-w-0 items-center gap-1.5 rounded-md border px-2 py-1 text-left text-xs font-semibold text-white/95 transition hover:brightness-125"
                          style={{ backgroundColor: `${meta.color}26`, borderColor: `${meta.color}40` }}
                        >
                          <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: meta.color }} />
                          <span className="truncate">{event.title}</span>
                          {event.seriesId ? <Repeat className="ml-auto h-3 w-3 shrink-0 text-white/55" aria-label="Repeats" /> : null}
                        </button>
                      );
                    })}
                </div>
              ))}
            </>
          ) : null}
        </div>
        <div
          className="relative grid grid-cols-[68px_repeat(var(--days),1fr)]"
          style={{ "--days": days.length } as CSSProperties}
        >
          {/* Hour ruler. Labels sit ON the line they name, which is why they are
              nudged up by half a line-height rather than centred in the row. */}
          <div
            className="relative border-r orion-grid-line"
            style={{ height: gridHeight }}
          >
            {HOURS.slice(1).map((hour) => (
              <span
                key={hour}
                className="absolute right-3 text-[11px] font-medium tabular-nums text-muted-foreground/80"
                style={{ top: (hour - HOURS[0]) * PX_PER_HOUR - 7 }}
              >
                {hourLabel(hour)}
              </span>
            ))}
          </div>

          {days.map((day, visibleIndex) => {
            const actualDay = columnDay(visibleIndex);
            const isTodayColumn = day.key === todayKey;
            const isWeekend = /^(Sat|Sun)/.test(day.label);
            const dayEvents = timed.filter(
              (event) => event.dayIndex === actualDay,
            );
            return (
              <div
                key={visibleIndex}
                className={cn(
                  "relative border-r orion-grid-line last:border-r-0",
                  isTodayColumn
                    ? "bg-primary/[0.022]"
                    : isWeekend
                      ? "bg-white/[0.015]"
                      : "",
                )}
                style={{
                  height: gridHeight,
                  // Hour rules, and fainter half-hour ones, drawn as a
                  // background so events and labels have a line to sit on.
                  backgroundImage: `repeating-linear-gradient(to bottom, rgba(255,255,255,0.07) 0 1px, transparent 1px ${PX_PER_HOUR / 2}px, rgba(255,255,255,0.03) ${PX_PER_HOUR / 2}px ${PX_PER_HOUR / 2 + 1}px, transparent ${PX_PER_HOUR / 2 + 1}px ${PX_PER_HOUR}px)`,
                }}
                onDoubleClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const hour = Math.min(
                    HOURS.at(-1)! + 0.5,
                    Math.max(
                      HOURS[0],
                      Math.round(
                        (HOURS[0] + (e.clientY - rect.top) / PX_PER_HOUR) * 2,
                      ) / 2,
                    ),
                  );
                  onCreate(actualDay, hour);
                }}
              >
                {dayEvents.length === 0 ? (
                  <span className="pointer-events-none absolute inset-x-0 top-1/3 flex flex-col items-center gap-2 text-muted-foreground/60">
                    <CalendarOff className="h-5 w-5" />
                    <span className="text-xs">No events</span>
                  </span>
                ) : null}

                {dayEvents.map((event) => {
                  const meta = eventKindMeta[event.kind];
                  // Every card carries the full set — title, range, account,
                  // attendees — so the floor is the height that fits all of it
                  // rather than a height that drops rows as events get shorter.
                  const top = (event.startHour - HOURS[0]) * PX_PER_HOUR + 2;
                  const height = Math.min(
                    gridHeight - top - 2,
                    Math.max(66, event.duration * PX_PER_HOUR - 4),
                  );
                  // Short cards (an hour is ~68px) get one title line with the
                  // time and people on a single row; taller ones add a second
                  // title line and the account. Rows never overlap.
                  const roomy = height >= 92;
                  // "Internal" is the placeholder for no account: a grey letter
                  // tile for it is noise, so only real accounts get a logo.
                  const hasAccount =
                    !!event.account && event.account !== "Internal";
                  return (
                    <button
                      key={`${event.id}-${event.dayIndex}`}
                      data-nova-id={event.id}
                      type="button"
                      onClick={() => onEvent(event)}
                      title={`${event.title}\n${timeRange(event.startHour, event.duration)}${hasAccount ? `\n${event.account}` : ""}`}
                      // A container, so the card lays itself out by its own width:
                      // a seven-day week leaves each card far narrower than a day view.
                      className="@container group absolute left-1 right-1 z-10 flex flex-col overflow-hidden rounded-[10px] border px-2.5 py-1.5 text-left text-foreground backdrop-blur-sm transition-[transform,box-shadow,border-color] duration-200 hover:z-20 hover:-translate-y-px hover:shadow-[0_12px_28px_-12px_var(--card-glow)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--card-glow)]"
                      style={{
                        top,
                        height,
                        // Opaque base under the tint. Without it the now-line
                        // and hour rules show through the card.
                        backgroundColor: CARD_BASE,
                        backgroundImage: `linear-gradient(160deg, ${meta.color}30 0%, ${meta.color}14 45%, ${meta.color}08 100%)`,
                        borderColor: `${meta.color}38`,
                        // Top highlight and a soft drop: reads as a raised glass tile.
                        boxShadow: `inset 0 1px 0 rgba(255,255,255,0.07), 0 4px 14px -6px rgba(0,0,0,0.6)`,
                        ["--card-glow" as string]: `${meta.color}aa`,
                      }}
                    >
                      <span
                        className={cn(
                          "break-words text-[13px] font-semibold leading-[16px] tracking-[-0.01em] text-white/95 @[160px]:text-sm",
                          roomy ? "line-clamp-2" : "line-clamp-1",
                        )}
                      >
                        {event.title}
                      </span>
                      <span className="mt-1 flex min-w-0 items-center gap-1.5">
                        {hasAccount && !roomy ? (
                          <CompanyBrand
                            company={event.account}
                            showName={false}
                            // The time outranks the logo: it only joins the row
                            // once the card is wide enough for both.
                            className="hidden shrink-0 @[150px]:inline-flex"
                            iconClassName="h-3.5 w-3.5 rounded-[3px] ring-1 ring-white/10"
                          />
                        ) : null}
                        {/* Narrow cards show only the start; the range is in the
                            tooltip and the detail panel. */}
                        <span
                          className="shrink-0 whitespace-nowrap text-[11px] font-semibold leading-[16px] tabular-nums tracking-wide"
                          style={{ color: meta.color }}
                        >
                          <span className="@[200px]:hidden">
                            {startLabel(event.startHour)}
                          </span>
                          <span className="hidden @[200px]:inline">
                            {timeRange(event.startHour, event.duration)}
                          </span>
                        </span>
                        <span className="min-w-0 flex-1" />
                        {event.seriesId ? (
                          <Repeat className="hidden h-3 w-3 shrink-0 text-white/50 @[120px]:block" aria-label="Repeats" />
                        ) : null}
                        {event.attendees > 0 ? (
                          <span
                            className="hidden h-[18px] shrink-0 @[104px]:inline-flex items-center gap-1 rounded-full px-1.5 text-[10.5px] font-semibold tabular-nums leading-none text-white/80"
                            style={{ backgroundColor: `${meta.color}1f` }}
                            aria-label={`${event.attendees} ${event.attendees === 1 ? "attendee" : "attendees"}`}
                          >
                            <Users
                              className="h-3 w-3"
                              style={{ color: meta.color }}
                            />
                            {event.attendees}
                          </span>
                        ) : null}
                      </span>
                      {roomy && hasAccount ? (
                        <CompanyBrand
                          company={event.account}
                          className="mt-auto min-w-0 gap-1.5 pt-1 text-[11px] leading-[16px] text-white/55"
                          iconClassName="h-4 w-4 rounded-[4px] ring-1 ring-white/10"
                        />
                      ) : null}
                    </button>
                  );
                })}
              </div>
            );
          })}

          {/* Now-line last in source order but z-0, so it draws across the
              columns without painting over the event cards (z-10). */}
          {showCurrentTime ? (
            <div
              aria-label={`Current time: ${currentTimeLabel}`}
              className="pointer-events-none absolute left-[68px] right-0 z-0 border-t-2 border-red-500/80"
              style={{ top: currentTimeTop }}
            >
              <span className="absolute -left-1 -top-[5px] h-2.5 w-2.5 rounded-full bg-red-500 shadow-[0_0_10px_rgba(239,68,68,.8)]" />
              {/* The current time, in the gutter over the hour labels. */}
              <span className="absolute -left-[64px] -top-[10px] rounded-full bg-red-500 px-1.5 py-[2px] text-[10px] font-semibold leading-[14px] tabular-nums text-white shadow-[0_0_12px_rgba(239,68,68,.55)]">
                {currentTimeLabel}
              </span>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function MiniMonth({
  anchor,
  selected,
  todayKey,
  onPick,
  onMonth,
}: {
  todayKey: string;
  /** Any day in the month to show (the week being viewed). */
  anchor: Date;
  selected: Date;
  onPick: (day: Date) => void;
  onMonth: (firstOfMonth: Date) => void;
}) {
  // Wall dates (see shared/lib/timezone): read with the UTC getters.
  const first = new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth(), 1));
  const length = new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth() + 1, 0)).getUTCDate();
  const blanks = Array.from({ length: first.getUTCDay() });
  const label = first.toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" });
  return (
    <section className="orion-panel p-3">
      <header className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-foreground">{label}</h3>
        <div className="flex gap-1.5">
          <button type="button" aria-label="Previous month" onClick={() => onMonth(new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() - 1, 1)))}>
            <ChevronLeft className="h-4 w-4 text-muted-foreground hover:text-foreground" />
          </button>
          <button type="button" aria-label="Next month" onClick={() => onMonth(new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 1)))}>
            <ChevronRight className="h-4 w-4 text-muted-foreground hover:text-foreground" />
          </button>
        </div>
      </header>
      <div className="mt-3 grid grid-cols-7 gap-y-1 text-center">
        {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((day) => (
          <span key={day} className="pb-1 text-xs text-muted-foreground">
            {day}
          </span>
        ))}
        {blanks.map((_, index) => (
          <span key={`b-${index}`} />
        ))}
        {Array.from({ length }, (_, index) => addDays(first, index)).map((day) => (
          <button
            key={day.getUTCDate()}
            type="button"
            onClick={() => onPick(day)}
            className={cn(
              "mx-auto grid h-7 w-7 place-items-center rounded-full text-xs transition hover:bg-foreground/[0.06]",
              dayKey(day) === todayKey
                ? "bg-primary font-semibold text-primary-foreground"
                : dayKey(day) === dayKey(selected)
                  ? "bg-foreground/[0.10] text-foreground"
                  : "text-foreground",
            )}
          >
            {day.getUTCDate()}
          </button>
        ))}
      </div>
    </section>
  );
}

export function CalendarWorkspace() {
  const confirm = useConfirm();
  const [apiEvents, setApiEvents] = useState<ApiCalendarEvent[]>([]);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [team, setTeam] = useState<string[]>([]);
  const [google, setGoogle] = useState<GoogleStatus | null>(null);
  const [view, setView] = useState<CalendarView>("week");
  const [weekOffset, setWeekOffset] = useState(0);
  const linkedDay = useSearchParams().get("day"); // ?day=YYYY-MM-DD opens that week
  const [lastLinkedDay, setLastLinkedDay] = useState<string | null>(null);
  const [selectedDay, setSelectedDay] = useState(() => (new Date().getDay() + 6) % 7);
  const router = useRouter();
  const [dialogEvent, openDialog] = useState<
    OrionCalendarEvent | null | undefined
  >(undefined);
  // A Sync-up meeting opens in its capsule: details first, then Start.
  const setDialogEvent = useCallback(
    (event: OrionCalendarEvent | null | undefined) => {
      if (event?.roomId) {
        router.push(`/sync-up?capsule=${event.roomId}&meeting=${event.id}`);
        return;
      }
      openDialog(event);
    },
    [router],
  );
  const [draftSlot, setDraftSlot] = useState<{
    day: number;
    hour: number;
    kind?: CalendarEventKind;
  } | null>(null);
  const [filterOpen, setFilterOpen] = useState(false);
  const [visibleKinds, setVisibleKinds] = useState<Set<CalendarEventKind>>(
    () => new Set(kinds),
  );
  // One zone for the grid, labels, today and the now-line: the person's own
  // (from /auth/me), else this browser's. Days below are wall dates in it.
  const timeZone = useTimeZone();
  if (linkedDay !== lastLinkedDay) {
    setLastLinkedDay(linkedDay);
    if (linkedDay && /^\d{4}-\d{2}-\d{2}$/.test(linkedDay)) {
      const target = new Date(`${linkedDay}T00:00:00Z`);
      setWeekOffset(Math.round(daysBetween(mondayOf(wallOf(new Date(), timeZone)), mondayOf(target)) / 7));
      setSelectedDay((target.getUTCDay() + 6) % 7);
    }
  }
  /** Monday of the shown week. */
  const weekStart = useMemo(
    () => addDays(mondayOf(wallOf(new Date(), timeZone)), weekOffset * 7),
    [weekOffset, timeZone],
  );
  const weekDays = useMemo<WeekDay[]>(
    () =>
      WEEKDAY_LABELS.map((label, index) => {
        const date = addDays(weekStart, index);
        return {
          label,
          date: date.getUTCDate(),
          month: date.toLocaleDateString("en-US", {
            month: "short",
            timeZone: "UTC",
          }),
          key: dayKey(date),
        };
      }),
    [weekStart],
  );
  const weekEnd = useMemo(() => addDays(weekStart, 6), [weekStart]);
  // The month the view is anchored to: the month the shown week starts in.
  const monthStart = useMemo(
    () => new Date(Date.UTC(weekStart.getUTCFullYear(), weekStart.getUTCMonth(), 1)),
    [weekStart],
  );
  // Load everything the week and month views can show in one request.
  useEffect(() => {
    let cancelled = false;
    const from = addDays(mondayOf(monthStart), -7);
    const to = addDays(from, 7 * 8);
    const key = `${weekStart.toISOString()}|${timeZone}|${reloadKey}`;
    calendarApi
      .listEvents(
        instantOf(from < weekStart ? from : weekStart, timeZone),
        instantOf(to > addDays(weekStart, 7) ? to : addDays(weekStart, 7), timeZone),
      )
      .then((rows) => {
        if (!cancelled) setApiEvents(rows);
      })
      .catch((err: unknown) => {
        if (!cancelled) toast.error(err instanceof Error ? err.message : "Couldn't load the calendar");
      })
      .finally(() => {
        if (!cancelled) setLoadedKey(key);
      });
    return () => {
      cancelled = true;
    };
  }, [weekStart, monthStart, timeZone, reloadKey]);
  useEffect(() => {
    calendarApi.listTeam().then((rows) => setTeam(rows.map((r) => r.email))).catch(() => setTeam([]));
    calendarApi.googleStatus().then(setGoogle).catch(() => setGoogle(null));
  }, []);
  const loading = loadedKey !== `${weekStart.toISOString()}|${timeZone}|${reloadKey}`;
  const teams = useMemo<TeamGroups>(() => {
    const groups: TeamGroups = {};
    if (team.length) groups["Whole team"] = team;
    return groups;
  }, [team]);
  const events = useMemo(
    () =>
      apiEvents
        .flatMap((e) => toGridEvents(e, weekStart, timeZone))
        .filter((e) => e.dayIndex >= 0 && e.dayIndex <= 6),
    [apiEvents, weekStart, timeZone],
  );
  const filteredEvents = useMemo(
    () => events.filter((event) => visibleKinds.has(event.kind)),
    [events, visibleKinds],
  );
  const monthLabel = weekStart.toLocaleDateString("en-US", {
    month: "long",
    timeZone: "UTC",
  });
  // Which column is actually today, or -1 when the user has paged to another
  // week. The grid and the upcoming list both key off this, so they agree.
  const todayKey = useTodayKey(timeZone);
  const todayIndex = useMemo(
    () => weekDays.findIndex((day) => day.key === todayKey),
    [weekDays, todayKey],
  );
  const rangeLabel = useMemo(() => {
    if (view === "month")
      return monthStart.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
    if (view === "day") {
      const day = addDays(weekStart, selectedDay);
      return day.toLocaleDateString("en-US", {
        weekday: "long",
        month: "long",
        day: "numeric",
        year: "numeric",
        timeZone: "UTC",
      });
    }
    return `${weekStart.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })} – ${weekEnd.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}`;
  }, [view, weekStart, weekEnd, selectedDay, monthStart]);
  // Six weeks starting on the Monday on or before the 1st, like a real month view.
  const monthCells = useMemo(() => {
    const first = mondayOf(monthStart);
    return Array.from({ length: 42 }, (_, index) => {
      const day = addDays(first, index);
      return { date: day.getUTCDate(), inMonth: day.getUTCMonth() === monthStart.getUTCMonth(), day };
    });
  }, [monthStart]);
  /** Every loaded event keyed by its local day, for the month grid. */
  const eventsByDay = useMemo(() => {
    const map = new Map<string, OrionCalendarEvent[]>();
    for (const e of apiEvents) {
      if (!visibleKinds.has(e.kind)) continue;
      // Every day the event touches, in the calendar's zone.
      const monday = mondayOf(wallOf(new Date(e.start_at), timeZone));
      for (const piece of toGridEvents(e, monday, timeZone)) {
        const key = dayKey(addDays(monday, piece.dayIndex));
        const bucket = map.get(key);
        if (bucket) bucket.push(piece);
        else map.set(key, [piece]);
      }
    }
    return map;
  }, [apiEvents, visibleKinds, timeZone]);
  /** Weeks from this week to the one holding `day` (a wall date). */
  const weeksTo = (day: Date) =>
    Math.round(daysBetween(mondayOf(wallOf(new Date(), timeZone)), mondayOf(day)) / 7);
  function openDate(day: Date) {
    setWeekOffset(weeksTo(day));
    setSelectedDay((day.getUTCDay() + 6) % 7);
    setView("day");
  }
  const upcomingGroups = useMemo(() => {
    const sorted = firstPieces(filteredEvents).sort(
      (a, b) => a.dayIndex - b.dayIndex || a.startHour - b.startHour,
    );
    const from = todayIndex < 0 ? 0 : todayIndex;
    const ahead = sorted.filter((event) => event.dayIndex >= from);
    const groups = new Map<number, OrionCalendarEvent[]>();
    for (const event of (ahead.length ? ahead : sorted).slice(0, 6)) {
      const bucket = groups.get(event.dayIndex);
      if (bucket) bucket.push(event);
      else groups.set(event.dayIndex, [event]);
    }
    return [...groups.entries()];
  }, [filteredEvents, todayIndex]);
  const editingDraft =
    dialogEvent === null && draftSlot
      ? {
          dayIndex: draftSlot.day,
          startHour: draftSlot.hour,
          kind: draftSlot.kind,
        }
      : null;
  async function saveEvent(draft: CalendarEventDraft) {
    // Untouched time: send back exactly what was saved, never a re-derived one.
    const was = dialogEvent?.whole;
    const keep =
      dialogEvent?.startAt && dialogEvent.endAt && was && draft.allDay === Boolean(dialogEvent.allDay) &&
      was.dayIndex === draft.dayIndex && was.startHour === draft.startHour && was.duration === draft.duration;
    // One span per date: a new repeating meeting has several, an edit one.
    const spanOn = (key: string): [Date, Date] => {
      const day = new Date(`${key}T00:00:00Z`);
      if (draft.allDay) return [instantOf(day, timeZone), instantOf(addDays(day, 1), timeZone)];
      const wall = new Date(day);
      wall.setUTCMinutes(Math.round(draft.startHour * 60));
      const from = instantOf(wall, timeZone);
      return [from, new Date(from.getTime() + Math.round(draft.duration * 60) * 60_000)];
    };
    const firstKey = dayKey(addDays(weekStart, draft.dayIndex));
    const keys = dialogEvent ? [firstKey] : repeatDates(firstKey, draft.repeat);
    const [start, end] = keep ? [new Date(dialogEvent.startAt!), new Date(dialogEvent.endAt!)] : spanOn(keys[0]);
    const repeats = keys.slice(1).map((key) => {
      const [from, to] = spanOn(key);
      return { start_at: from.toISOString(), end_at: to.toISOString() };
    });
    const body = {
      title: draft.title,
      kind: draft.kind,
      account: draft.account || null,
      location: draft.location.trim() || null,
      notes: draft.notes || null,
      start_at: start.toISOString(),
      end_at: end.toISOString(),
      invitees: draft.invitees,
      google_meet: draft.googleMeet,
      all_day: draft.allDay,
      ...(repeats.length ? { repeats } : {}),
    };
    if (!dialogEvent && draft.roomId) {
      setDialogEvent(undefined);
      setDraftSlot(null);
      try {
        const saved = await scheduleInRoom(draft.roomId, {
          title: draft.title,
          agenda: draft.notes || null,
          start_at: body.start_at,
          end_at: body.end_at,
          attendee_ids: null,
          video: draft.googleMeet ? "google_meet" : "none",
          video_url: null,
          all_day: draft.allDay,
          ...(repeats.length ? { repeats } : {}),
        });
        const many = (saved.count ?? 1) > 1 ? `${saved.count} meetings booked in the capsule` : "Meeting booked in the capsule";
        if (saved.warning) toast.warning(`${many}. ${saved.warning}`);
        else toast.success(many);
      } catch (err) {
        toast.error(friendlyError(err, "Couldn't book the capsule. Please try again."));
      } finally {
        setReloadKey((k) => k + 1);
      }
      return;
    }
    // Show the change at once; put the old list back if the save fails.
    const editing = dialogEvent;
    const previous = apiEvents;
    const { google_meet: _meet, repeats: _dates, ...fields } = body;
    const temp = (start_at: string, end_at: string) => ({
      ...fields, start_at, end_at, id: tempId(), meet_url: null, google_html_link: null, synced_to_google: false,
    });
    setApiEvents((rows) =>
      editing
        ? rows.map((row) => (row.id === editing.id ? { ...row, ...fields } : row))
        : [...rows, temp(fields.start_at, fields.end_at), ...repeats.map((r) => temp(r.start_at, r.end_at))],
    );
    setDialogEvent(undefined);
    setDraftSlot(null);
    try {
      const saved = editing
        ? await calendarApi.updateEvent(editing.id, body)
        : await calendarApi.createEvent(body);
      const many = (saved.count ?? 1) > 1 ? `${saved.count} meetings created` : null;
      if (saved.warning) toast.warning(many ? `${many}. ${saved.warning}` : saved.warning);
      else if (saved.meet_url && !editing?.meetUrl)
        toast.success(`${many ?? "Event created"} with a Google Meet link — invites sent`);
      else toast.success(editing ? "Event updated" : (many ?? "Event created"));
    } catch (err) {
      setApiEvents(previous);
      toast.error(friendlyError(err, "Couldn't save the event. Please try again."));
    } finally {
      setReloadKey((k) => k + 1);
    }
  }
  /** The next half hour from now on today's column (or 9:00 on another day). */
  function nextSlot(day: number) {
    if (day !== todayIndex) return 9;
    const wall = wallOf(new Date(), timeZone);
    const now = wall.getUTCHours() + wall.getUTCMinutes() / 60;
    return Math.min(23.5, Math.ceil(now * 2) / 2);
  }
  const [taskOpen, setTaskOpen] = useState(false);
  function createAt(day = selectedDay, hour = nextSlot(day), kind?: CalendarEventKind) {
    setDraftSlot({ day, hour, kind });
    setDialogEvent(null);
  }
  async function deleteEvent(event: OrionCalendarEvent, following = false) {
    const id = event.id;
    const ok = await confirm(
      following
        ? { title: "Delete this and later dates?", description: "This date and every later date of the repeating meeting are removed. Everyone invited gets one email that they're cancelled.", confirmLabel: "Delete dates" }
        : { title: event.seriesId ? "Delete this date?" : "Delete this event?", description: event.seriesId ? "Only this date is removed; the other dates stay. Everyone invited gets an email that it's cancelled." : "Everyone invited gets an email that it's cancelled.", confirmLabel: event.seriesId ? "Delete date" : "Delete event" },
    );
    if (!ok) return;
    const previous = apiEvents;
    const from = event.startAt ?? "";
    setApiEvents((rows) =>
      rows.filter((row) =>
        following && event.seriesId ? !(row.series_id === event.seriesId && row.start_at >= from) : row.id !== id,
      ),
    );
    setDialogEvent(undefined);
    try {
      await calendarApi.deleteEvent(id, following);
      toast.success(following ? "Dates deleted" : event.seriesId ? "Date deleted" : "Event deleted");
    } catch (err) {
      setApiEvents(previous);
      toast.error(friendlyError(err, "Couldn't delete the event. Please try again."));
    } finally {
      setReloadKey((k) => k + 1);
    }
  }
  async function connectGoogle() {
    try {
      const { url } = await calendarApi.googleAuthorize();
      window.location.assign(url);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't start the Google sign-in");
    }
  }
  async function disconnectGoogle() {
    if (!(await confirm({ title: "Disconnect Google Calendar?", description: "Events stop syncing both ways. Existing events stay where they are.", confirmLabel: "Disconnect" }))) return;
    try {
      await calendarApi.googleDisconnect();
      setGoogle((g) => (g ? { ...g, connected: false, account: null } : g));
      toast.success("Google Calendar disconnected");
    } catch (err) {
      toast.error(friendlyError(err, "Couldn't disconnect Google Calendar. Please try again."));
    }
  }
  function toggleKind(kind: CalendarEventKind) {
    setVisibleKinds((current) => {
      const next = new Set(current);
      if (next.has(kind)) next.delete(kind);
      else next.add(kind);
      return next;
    });
  }

  return (
    // The shell leaves 5.5rem under every page for the floating assistant
    // button. The calendar is a fixed-height app view, so it takes back all
    // but 1rem of that; only the side panel needs to clear the button.
    <div className="-mb-[4.5rem] flex h-[calc(100%+4.5rem)] flex-col gap-3">
      <header className="flex shrink-0 items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold text-foreground">Calendar</h1>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Manage your schedule, meetings, and important activities.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <div className="relative">
            <button
              type="button"
              aria-expanded={filterOpen}
              onClick={() => setFilterOpen((open) => !open)}
              className="orion-glass-control flex h-9 items-center gap-2 rounded-lg px-3 text-sm text-foreground"
            >
              <Filter className="h-3.5 w-3.5 text-muted-foreground" />
              Filters
              <ChevronDown
                className={cn(
                  "h-3.5 w-3.5 text-muted-foreground transition-transform",
                  filterOpen && "rotate-180",
                )}
              />
            </button>
            {filterOpen ? (
              <>
                <button
                  type="button"
                  aria-label="Close filters"
                  onClick={() => setFilterOpen(false)}
                  className="fixed inset-0 z-30 cursor-default"
                />
                <div className="neon-panel absolute right-0 top-11 z-40 w-48 rounded-xl p-1.5">
                  {kinds.map((kind) => {
                    const active = visibleKinds.has(kind);
                    return (
                      <button
                        key={kind}
                        type="button"
                        onClick={() => toggleKind(kind)}
                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-foreground transition hover:bg-foreground/[0.06]"
                      >
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: eventKindMeta[kind].color }}
                        />
                        <span className="flex-1">
                          {eventKindMeta[kind].label}
                        </span>
                        {active ? (
                          <Check className="h-3.5 w-3.5 text-primary" />
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() => setTaskOpen(true)}
            className="orion-glass-control flex h-9 shrink-0 items-center gap-2 rounded-lg px-3.5 text-sm font-medium text-foreground"
          >
            <Plus className="h-4 w-4" />
            New task
          </button>
          <button
            type="button"
            onClick={() => createAt(todayIndex >= 0 ? todayIndex : selectedDay)}
            className="flex h-9 shrink-0 items-center gap-2 rounded-lg px-3.5 text-sm font-semibold text-white transition hover:brightness-110 active:scale-[0.98]"
            style={{
              backgroundColor: ACCENT,
            }}
          >
            <Plus className="h-4 w-4" />
            New event
          </button>
        </div>
      </header>
      <div className="grid min-h-0 flex-1 gap-3 xl:grid-cols-[minmax(0,1fr)_260px]">
        <main className="flex min-h-0 min-w-0 flex-col">
          <div className="mb-3 flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setWeekOffset(0)}
              className="orion-glass-control h-8 rounded-lg px-3 text-sm text-foreground"
            >
              Today
            </button>
            <button
              type="button"
              aria-label="Previous period"
              onClick={() => setWeekOffset((value) => value - 1)}
              className="orion-glass-control grid h-8 w-8 place-items-center rounded-lg"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              aria-label="Next period"
              onClick={() => setWeekOffset((value) => value + 1)}
              className="orion-glass-control grid h-8 w-8 place-items-center rounded-lg"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
            {/* The chevron is not decoration: the label zooms out to the month
                grid, which is where you pick a different date. */}
            <button
              type="button"
              onClick={() => setView("month")}
              className="mr-auto flex items-center gap-1.5 rounded-lg px-2 py-1 text-sm font-semibold text-foreground transition hover:bg-foreground/[0.06]"
            >
              {rangeLabel}
              <ChevronDown className="h-4 w-4 text-muted-foreground" />
            </button>

            {/* View switcher. One segmented control rather than four separate
                buttons, so the active view reads as a position, not a colour. */}
            <div
              role="tablist"
              aria-label="Calendar view"
              className="orion-glass-control flex h-8 items-center gap-0.5 rounded-lg p-0.5"
            >
              {(["day", "week", "month", "agenda"] as CalendarView[]).map(
                (option) => (
                  <button
                    key={option}
                    type="button"
                    role="tab"
                    aria-selected={view === option}
                    onClick={() => setView(option)}
                    className={cn(
                      "h-7 rounded-md px-3 text-sm font-medium capitalize transition",
                      view === option
                        ? "text-white"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                    style={
                      view === option
                        ? { backgroundColor: ACCENT }
                        : undefined
                    }
                  >
                    {option}
                  </button>
                ),
              )}
            </div>
          </div>
          <section className="orion-panel flex min-h-0 flex-1 flex-col overflow-hidden">
            {view === "week" ? (
              <TimeGrid
                days={weekDays}
                events={filteredEvents}
                timeZone={timeZone}
                selectedDay={selectedDay}
                onSelectDay={setSelectedDay}
                onEvent={(event) => setDialogEvent(event)}
                onCreate={createAt}
              />
            ) : null}
            {view === "day" ? (
              <TimeGrid
                days={[weekDays[selectedDay]]}
                events={filteredEvents}
                timeZone={timeZone}
                selectedDay={selectedDay}
                onSelectDay={() => {}}
                onEvent={(event) => setDialogEvent(event)}
                onCreate={createAt}
              />
            ) : null}
            {view === "month" ? (
              <div className="grid h-full grid-cols-7 grid-rows-[auto_repeat(6,minmax(0,1fr))] border-l border-t orion-grid-line">
                {WEEKDAY_LABELS.map(
                  (day) => (
                    <div
                      key={day}
                      className="border-b border-r orion-grid-line p-2 text-center text-xs font-medium text-muted-foreground"
                    >
                      {day}
                    </div>
                  ),
                )}
                {monthCells.map(({ date, inMonth, day }, index) => {
                  const dayEvents = [...(eventsByDay.get(dayKey(day)) ?? [])].sort(
                    (a, b) => a.startHour - b.startHour,
                  );
                  const isToday = dayKey(day) === todayKey;
                  // Three chips is what fits at 112px; the rest roll up into a
                  // "+N more" that opens the day.
                  const shown = dayEvents.slice(0, 3);
                  const openDay = () => openDate(day);
                  return (
                    <div
                      key={index}
                      className={cn(
                        "flex min-h-0 flex-col gap-0.5 overflow-hidden border-b border-r orion-grid-line p-1.5",
                        !inMonth && "bg-foreground/[0.02]",
                      )}
                    >
                      <button
                        type="button"
                        onClick={openDay}
                        aria-label={day.toDateString()}
                        className={cn(
                          "grid h-6 w-6 shrink-0 place-items-center self-start rounded-full text-sm transition hover:bg-foreground/[0.08]",
                          !inMonth && "text-muted-foreground/50",
                          isToday &&
                            "bg-primary font-semibold text-primary-foreground hover:bg-primary",
                        )}
                      >
                        {date}
                      </button>
                      {shown.map((event) => (
                        <button
                          key={event.id}
                          data-nova-id={event.id}
                          type="button"
                          onClick={openDay}
                          className="flex w-full items-center gap-1.5 rounded px-1 py-[3px] text-left transition hover:bg-foreground/[0.07]"
                        >
                          <span
                            className="h-1.5 w-1.5 shrink-0 rounded-full"
                            style={{
                              backgroundColor: eventKindMeta[event.kind].color,
                            }}
                          />
                          <span className="shrink-0 text-xs text-muted-foreground">
                            {event.allDay ? "All day" : compactTime(event.startHour)}
                          </span>
                          <span className="truncate text-xs text-foreground">
                            {event.title}
                          </span>
                        </button>
                      ))}
                      {dayEvents.length > shown.length ? (
                        <button
                          type="button"
                          onClick={openDay}
                          className="px-1 text-left text-xs text-primary transition hover:text-primary/80"
                        >
                          +{dayEvents.length - shown.length} more
                        </button>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : null}
            {view === "agenda" ? (
              <div className="h-full divide-y divide-border overflow-y-auto">
                {firstPieces(filteredEvents)
                  .toSorted(
                    (a, b) =>
                      a.dayIndex - b.dayIndex || a.startHour - b.startHour,
                  )
                  .map((event) => (
                    <div
                      key={event.id}
                      data-nova-id={event.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => setDialogEvent(event)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setDialogEvent(event);
                        }
                      }}
                      className="flex w-full cursor-pointer items-center gap-4 p-4 text-left hover:bg-foreground/[0.025]"
                    >
                      <span className="w-16 text-xs text-muted-foreground">
                        {weekDays[event.dayIndex].label}{" "}
                        {weekDays[event.dayIndex].date}
                      </span>
                      <span
                        className="h-9 w-1 rounded-full"
                        style={{
                          backgroundColor: eventKindMeta[event.kind].color,
                        }}
                      />
                      <span className="flex-1">
                        <span className="block text-sm font-medium text-foreground">
                          {event.title}
                        </span>
                        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                          <CompanyBrand
                            company={event.account}
                            className="gap-1.5"
                            iconClassName="h-4 w-4 rounded-[3px]"
                          />
                          · {event.location}
                        </span>
                      </span>
                      {event.meetUrl ? (
                        <a
                          href={event.meetUrl}
                          target="_blank"
                          rel="noreferrer"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (!isSaved(event.id) || !event.meetUrl) return;
                            e.preventDefault();
                            void joinAndOpen(event.id, event.meetUrl);
                          }}
                          className="rounded-md bg-primary/12 px-2 py-1 text-xs font-semibold text-primary"
                        >
                          Join Meet
                        </a>
                      ) : null}
                      <span className="text-xs text-muted-foreground">
                        {event.allDay ? "All day" : `${timeLabel(event.startHour)} · ${durationLabel(event.duration)}`}
                      </span>
                    </div>
                  ))}
              </div>
            ) : null}
          </section>
          <div className="mt-3 flex shrink-0 flex-wrap gap-3">
            {kinds.map((kind) => (
              <span
                key={kind}
                className="flex items-center gap-1.5 text-xs text-muted-foreground"
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: eventKindMeta[kind].color }}
                />
                {eventKindMeta[kind].label}
              </span>
            ))}
          </div>
        </main>
        {/* Scrolls on short screens; the bottom padding lets the last card
            scroll clear of the floating assistant button. */}
        <aside className="min-h-0 space-y-3 overflow-y-auto pb-20 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <MiniMonth
            anchor={addDays(weekStart, Math.max(0, selectedDay))}
            selected={addDays(weekStart, Math.max(0, selectedDay))}
            todayKey={todayKey}
            onPick={openDate}
            onMonth={(day) => setWeekOffset(weeksTo(day))}
          />
          <section className="orion-panel p-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-foreground">
                Upcoming Events
              </h3>
              <button
                type="button"
                onClick={() => setView("agenda")}
                className="text-xs text-primary transition hover:text-primary/80"
              >
                View all
              </button>
            </div>
            <div className="mt-3 space-y-3">
              {!loading && upcomingGroups.length === 0 ? (
                <EmptyState
                  variant="inline"
                  icon={CalendarOff}
                  title="Nothing on this week"
                  description="Add a call, meeting or follow-up, or connect Google Calendar to bring your events in."
                  action={{ label: "New event", onClick: () => createAt() }}
                />
              ) : null}
              {upcomingGroups.map(([dayIndex, dayEvents]) => (
                <div key={dayIndex}>
                  <p className="text-xs text-muted-foreground">
                    {dayHeading(
                      weekDays[dayIndex].label,
                      weekDays[dayIndex].date,
                      monthLabel,
                      todayIndex < 0 ? -1 : dayIndex - todayIndex,
                    )}
                  </p>
                  <div className="mt-1.5 space-y-0.5">
                    {dayEvents.map((event) => (
                      <button
                        key={event.id}
                        data-nova-id={event.id}
                        type="button"
                        onClick={() => setDialogEvent(event)}
                        className="flex w-full items-start gap-2 rounded-lg px-1 py-1 text-left transition hover:bg-foreground/[0.05]"
                      >
                        <span
                          className="mt-[5px] h-2 w-2 shrink-0 rounded-full"
                          style={{
                            backgroundColor: eventKindMeta[event.kind].color,
                          }}
                        />
                        <span className="w-[52px] shrink-0 text-xs text-muted-foreground">
                          {event.allDay ? "All day" : timeLabel(event.startHour)}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm text-foreground">
                            {event.title}
                          </span>
                          {event.account && event.account !== "Internal" ? (
                            <CompanyBrand
                              company={event.account}
                              className="gap-1.5 text-xs text-muted-foreground"
                              iconClassName="h-4 w-4 rounded-[3px]"
                            />
                          ) : null}
                        </span>
                        <span className="shrink-0 text-xs text-muted-foreground">
                          {event.allDay ? null : durationLabel(event.duration)}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>
          <section className="orion-panel p-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-foreground">
                Your Schedule
              </h3>
              <span className="text-xs text-muted-foreground">This week</span>
            </div>
            {(() => {
              const counts = kinds
                .map((kind) => ({
                  kind,
                  n: events.filter((e) => e.kind === kind).length,
                }))
                .filter((row) => row.n > 0);
              // One ring, one arc per event kind, sized by its share.
              const stops = counts
                .map(({ kind, n }, index) => {
                  const before = counts
                    .slice(0, index)
                    .reduce((sum, row) => sum + row.n, 0);
                  const from = (360 * before) / events.length;
                  const to = (360 * (before + n)) / events.length;
                  return `${eventKindMeta[kind].color} ${from}deg ${to}deg`;
                })
                .join(", ");
              return (
                <div className="mt-3 flex items-center gap-4">
                  <div
                    className="grid h-[72px] w-[72px] shrink-0 place-items-center rounded-full p-[5px]"
                    style={{
                      background: stops
                        ? `conic-gradient(${stops})`
                        : "rgba(255,255,255,0.06)",
                    }}
                  >
                    <div className="grid h-full w-full place-items-center rounded-full bg-[#0a1120] text-center">
                      <span>
                        <strong className="block text-lg font-semibold leading-none tabular-nums text-foreground">
                          {events.length}
                        </strong>
                        <span className="mt-0.5 block text-[10px] uppercase tracking-wider text-muted-foreground">
                          {events.length === 1 ? "Event" : "Events"}
                        </span>
                      </span>
                    </div>
                  </div>
                  <div className="min-w-0 flex-1 space-y-1.5">
                    {counts.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        No events this week.
                      </p>
                    ) : null}
                    {counts.map(({ kind, n }) => (
                      <div
                        key={kind}
                        className="flex items-center gap-2 text-xs"
                      >
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: eventKindMeta[kind].color }}
                        />
                        <span className="min-w-0 flex-1 truncate text-muted-foreground">
                          {eventKindMeta[kind].label}
                        </span>
                        <span className="shrink-0 whitespace-nowrap tabular-nums text-foreground">
                          {n}
                          <span className="ml-1.5 text-muted-foreground">
                            {Math.round((100 * n) / events.length)}%
                          </span>
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}
          </section>
          <section className="orion-panel p-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-foreground">
                Connected Calendars
              </h3>
              {loading ? <span className="text-xs text-muted-foreground">Loading…</span> : null}
            </div>
            <div className="mt-3 space-y-2">
              <div className="flex w-full items-center gap-2.5 rounded-lg px-1 py-1">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-white/[0.06] p-1.5">
                  <Image src="/integrations/google.svg" alt="Google Calendar logo" width={20} height={20} className="h-full w-full object-contain" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-foreground">Google Calendar + Meet</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {google?.connected
                      ? google.account ?? "Connected"
                      : google && !google.configured
                        ? "Not set up on this server"
                        : "Meet links and email invites"}
                  </span>
                </span>
                <span
                  className={cn(
                    "shrink-0 rounded-full px-2 py-1 text-xs",
                    google?.connected && google.status !== "error"
                      ? "bg-success/10 text-success"
                      : "bg-foreground/5 text-muted-foreground",
                  )}
                >
                  {google?.connected ? (google.status === "error" ? "Reconnect" : "Synced") : "Off"}
                </span>
              </div>
              {google?.connected && google.status === "error" && google.last_error ? (
                <p className="px-1 text-xs text-destructive">{google.last_error}</p>
              ) : null}
            </div>
            {google?.configured ? (
              google.connected && google.status !== "error" ? (
                <button
                  type="button"
                  onClick={disconnectGoogle}
                  className="mt-3 flex w-full items-center justify-center gap-2 border-t border-border pt-3 text-xs text-muted-foreground transition hover:text-foreground"
                >
                  Disconnect Google Calendar
                </button>
              ) : (
                <button
                  type="button"
                  onClick={connectGoogle}
                  className="mt-3 flex w-full items-center justify-center gap-2 border-t border-border pt-3 text-xs font-semibold text-primary transition hover:text-primary/80"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Connect Google Calendar
                </button>
              )
            ) : null}
          </section>
        </aside>
      </div>
      {taskOpen ? <TaskDialog onClose={() => setTaskOpen(false)} /> : null}
      {dialogEvent !== undefined ? (
        <EventDialog
          event={dialogEvent ?? undefined}
          initial={editingDraft ?? undefined}
          days={weekDays}
          weekStart={weekStart}
          teams={teams}
          googleConnected={Boolean(google?.connected)}
          onClose={() => {
            setDialogEvent(undefined);
            setDraftSlot(null);
          }}
          onSave={saveEvent}
          onDelete={dialogEvent ? (following) => deleteEvent(dialogEvent, following) : undefined}
          key={`${dialogEvent?.id ?? "new"}-${editingDraft?.dayIndex ?? ""}-${editingDraft?.startHour ?? ""}`}
        />
      ) : null}
    </div>
  );
}
