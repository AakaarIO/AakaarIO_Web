"use client";

import { InviteStatus } from "./invite-status";
import { RepeatPicker } from "./repeat-picker";
import { defaultRule, repeatDates, repeatProblem } from "../repeat";
import { scheduleInRoom, useRooms } from "@/features/team/api";
import { friendlyError } from "@/shared/lib/friendly-error";
import { tempId } from "@/shared/lib/optimistic";
import { joinAndOpen } from "@/features/meetings/join";
import { JoinPrompt } from "./join-prompt";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { type CSSProperties, type FormEvent, type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import {
  AlignLeft,
  ArrowRight,
  Building2,
  CalendarDays,
  CalendarOff,
  CalendarPlus,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Link2,
  List,
  ListTodo,
  type LucideIcon,
  MoreHorizontal,
  PenLine,
  Plus,
  Repeat,
  Search,
  SlidersHorizontal,
  Tag,
  Type,
  UserRound,
  Video,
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
import { CalendarSidebar, type YourEvents } from "./calendar-sidebar";
import { Avatar, AvatarStack, type CalendarPlatform, EventChip, nameOf, PlatformIcon, platformMeta, platformOf, platforms } from "./people";

/** Saved on the server (not a just-added, still-saving copy). */
const isSaved = (id: string) => !id.startsWith("temp-");

/** The whole day; the grid opens scrolled to just before the current hour. */
const HOURS = Array.from({ length: 24 }, (_, index) => index);
const EVENT_START_TIMES = Array.from({ length: 48 }, (_, index) => index * 0.5);
const DURATIONS = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4];
/** The choices plus the current value, so an event at 9:10 keeps 9:10. */
const withValue = (choices: number[], value: number) =>
  choices.includes(value) ? choices : [...choices, value].sort((a, b) => a - b);
/** Tall enough that a one-hour card holds the whole design: band, title, description, team. */
const PX_PER_HOUR = 124;
/** The week shows this many days across; the rest scroll in from the side. */
const VISIBLE_DAYS = 4;
/** The hour labels down the left. */
const GUTTER = 68;
/** Chrome accent for this workspace: aligns calendar controls with Orion teal. */
const ACCENT = "var(--c-main, #ff6b00)"; // AakaarIO brand accent (shared theme)
const kinds = Object.keys(eventKindMeta) as CalendarEventKind[];
/** Named groups of emails that can be invited in one click (the workspace team). */
type TeamGroups = Record<string, string[]>;
/** `key` is the day as "2026-12-31" in the calendar's time zone. */
type WeekDay = { label: string; name: string; date: number; month: string; key: string };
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
    yourRole: e.your_role ?? null,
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
/** The whole event has ended. False until the clock is known, and for unsaved drafts. */
function isOver(event: OrionCalendarEvent, now: number | null) {
  return now !== null && Boolean(event.endAt) && new Date(event.endAt!).getTime() <= now;
}
/** A finished event steps back: paler and greyer, back to full on hover or focus. */
const OVER = "opacity-45 saturate-50 hover:opacity-100 hover:saturate-100 focus-visible:opacity-100 focus-visible:saturate-100";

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
const EVENT_RULES = { title: rules(required("a title for the event"), maxLength(200, "The title")) };

function EventDialog({
  event,
  initial,
  anchor,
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
  /** What was clicked to open it: the form opens beside it. */
  anchor?: Anchor;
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
    "orion-glass-control h-9 w-full rounded-lg px-3 text-sm text-foreground outline-none";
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
  // Opens beside what was clicked (a card, a slot, the Add button), like a
  // popover; on narrow screens it is centred. It is placed by writing the
  // position straight onto the form once it is measured.
  const formRef = useRef<HTMLFormElement>(null);
  useLayoutEffect(() => {
    const form = formRef.current;
    if (!form) return;
    const place = () => {
      const zoom = Number.parseFloat(getComputedStyle(document.documentElement).zoom) || 1;
      const viewW = window.innerWidth / zoom;
      const viewH = window.innerHeight / zoom;
      const width = form.offsetWidth;
      const height = form.offsetHeight;
      let left = (viewW - width) / 2;
      let top = Math.max(8, Math.min(viewH - height - 8, viewH * 0.08));
      if (anchor && viewW >= 900) {
        const gap = 12;
        left = anchor.left + anchor.width + gap;
        if (left + width > viewW - 8) left = anchor.left - gap - width;
        if (left < 8) left = anchor.left + anchor.width / 2 - width / 2;
        top = anchor.top - 24;
      }
      const y = Math.max(8, Math.min(viewH - height - 8, top));
      form.style.left = `${Math.max(8, Math.min(viewW - width - 8, left))}px`;
      form.style.top = `${y}px`;
      // It never moves while open: a control must not slide out from under
      // the pointer. Growing (an error, more invitees) scrolls inside instead.
      form.style.maxHeight = `${viewH - y - 8}px`;
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [anchor]);
  return (
    <div
      className="fixed inset-0 z-50"
      role="dialog"
      aria-modal="true"
      aria-labelledby="event-dialog-title"
    >
      <button
        type="button"
        aria-label="Close event dialog"
        onClick={onClose}
        className="absolute inset-0 bg-black/45 backdrop-blur-[2px]"
      />
      <form
        ref={formRef}
        onSubmit={submit}
        style={{ left: 8, top: 8 }}
        className="orion-event-dialog neon-panel fixed z-10 flex max-h-[calc(100dvh/var(--orion-zoom,1)_-_1rem)] w-[min(468px,calc(100vw/var(--orion-zoom,1)_-_1rem))] flex-col rounded-2xl p-4 shadow-floating"
      >
        <header className="flex items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-border bg-foreground/[0.04] text-foreground">
            {event ? <PenLine className="h-[18px] w-[18px]" /> : <CalendarPlus className="h-[18px] w-[18px]" />}
          </span>
          <div className="min-w-0 flex-1">
            <h2
              id="event-dialog-title"
              className="text-base font-semibold text-foreground"
            >
              {event ? "Edit schedule" : "Create schedule"}
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {event ? "Change the details below, then save." : "Fill in the details below to add it to the calendar."}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close"
            onMouseDown={(e) => e.preventDefault()}
            onClick={onClose}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted-foreground transition hover:bg-foreground/[0.06] hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </header>
        <div className="-mx-4 mt-4 min-h-0 flex-1 space-y-2.5 overflow-y-auto overscroll-contain px-4 pb-1">
          <FormRow icon={Type} label="Title" htmlFor="event-title">
            <input
              id="event-title"
              autoFocus
              value={draft.title}
              placeholder="What is it about?"
              onChange={(e) =>
                setDraft((d) => ({ ...d, title: e.target.value }))
              }
              {...v.field("title")}
              className={`${field} aria-[invalid]:border-destructive/60`}
            />
            <FieldError id={v.errorId("title")} message={v.error("title")} />
          </FormRow>
          <FormRow icon={AlignLeft} label="Description" htmlFor="event-notes">
            <textarea
              id="event-notes"
              rows={2}
              value={draft.notes}
              placeholder="Add a description"
              onChange={(e) =>
                setDraft((d) => ({ ...d, notes: e.target.value }))
              }
              className="orion-glass-control min-h-[60px] w-full resize-none rounded-lg px-3 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground"
            />
          </FormRow>
          <FormRow icon={CalendarDays} label="Date" htmlFor="event-date">
            <div className="flex items-center gap-2">
              <input
                id="event-date"
                type="date"
                value={dayKey(addDays(weekStart, draft.dayIndex))}
                onChange={(e) => {
                  if (!e.target.value) return;
                  const picked = new Date(`${e.target.value}T00:00:00Z`);
                  setDraft((d) => ({ ...d, dayIndex: daysBetween(weekStart, picked) }));
                }}
                className={cn(field, "min-w-0 flex-1")}
              />
              <label className="flex shrink-0 cursor-pointer items-center gap-1.5 text-xs text-foreground">
                <input
                  type="checkbox"
                  checked={draft.allDay}
                  onChange={(e) => setDraft((d) => ({ ...d, allDay: e.target.checked }))}
                  className="accent-[var(--c-main,#ff6b00)]"
                />
                All day
              </label>
            </div>
            {startsInPast ? <span className="mt-1 block text-xs text-warning">This time has already passed. Pick a later time, or save it to record a past event.</span> : null}
          </FormRow>
          {draft.allDay ? null : (
            <FormRow icon={Clock} label="Time" htmlFor="event-start">
              <div className="flex items-center gap-2">
                <select
                  id="event-start"
                  value={draft.startHour}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, startHour: Number(e.target.value) }))
                  }
                  className={cn(field, "min-w-0 flex-1")}
                >
                  {withValue(EVENT_START_TIMES, draft.startHour).map((hour) => (
                    <option key={hour} value={hour}>
                      {timeLabel(hour)}
                    </option>
                  ))}
                </select>
                <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <select
                  aria-label="Ends at"
                  value={draft.duration}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, duration: Number(e.target.value) }))
                  }
                  className={cn(field, "min-w-0 flex-1")}
                >
                  {withValue(DURATIONS, draft.duration).map((hours) => (
                    <option key={hours} value={hours}>
                      {endLabel(draft.startHour, hours)}
                    </option>
                  ))}
                </select>
              </div>
            </FormRow>
          )}
          <FormRow icon={Tag} label="Type">
            <div className="relative">
              <button
                type="button"
                aria-haspopup="listbox"
                aria-expanded={kindOpen}
                aria-label="Event type"
                disabled={Boolean(room)}
                title={room ? "A capsule booking is always a meeting" : undefined}
                onClick={() => setKindOpen((open) => !open)}
                className="orion-glass-control flex h-9 w-full items-center justify-between rounded-lg px-3 text-left text-sm text-foreground outline-none disabled:opacity-60"
              >
                <span className="flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: eventKindMeta[draft.kind].color }} />
                  {eventKindMeta[draft.kind].label}
                </span>
                <ChevronDown className={cn("h-4 w-4 text-muted-foreground transition-transform", kindOpen && "rotate-180")} />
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
          </FormRow>
          {!event && (rooms.data ?? []).length ? (
            <FormRow icon={Video} label="Capsule" htmlFor="event-capsule">
              <select
                id="event-capsule"
                value={draft.roomId}
                onChange={(e) => setDraft((d) => ({ ...d, roomId: e.target.value, ...(e.target.value ? { kind: "meeting" as const } : {}) }))}
                className={field}
              >
                <option value="">No capsule (optional)</option>
                {(rooms.data ?? []).map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} · {r.members.length} {r.members.length === 1 ? "person" : "people"}
                  </option>
                ))}
              </select>
            </FormRow>
          ) : null}
          {room ? (
            <FormRow icon={Users} label="Team">
              <div className="rounded-lg border border-primary/25 bg-primary/[0.06] px-3 py-2.5 text-xs text-muted-foreground">
                <p className="font-medium text-foreground">Booked in {room.name}</p>
                <p className="mt-0.5">
                  Everyone in the capsule ({room.members.map((m) => m.name).join(", ")}) gets the invite. A capsule holds one meeting at a time, so every date must be free.
                </p>
              </div>
            </FormRow>
          ) : (
            <FormRow icon={Users} label="Team" htmlFor="event-invitees">
              {draft.invitees.length ? (
                <div className="mb-1.5 flex flex-wrap gap-1.5">
                  {draft.invitees.map((email) => (
                    <span key={email} title={email} className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-border bg-foreground/[0.04] py-1 pl-1 pr-1.5 text-xs text-foreground">
                      <Avatar email={email} className="h-6 w-6 ring-0" />
                      <span className="truncate">{nameOf(email)}</span>
                      <button type="button" aria-label={`Remove ${email}`} onClick={() => removeInvitee(email)} className="text-muted-foreground transition hover:text-foreground">
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              ) : null}
              <div className="flex items-center gap-1.5">
                <input
                  id="event-invitees"
                  value={inviteeInput}
                  onChange={(e) => setInviteeInput(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); addInviteeInput(); } }}
                  onBlur={addInviteeInput}
                  placeholder="Add an email or a team name"
                  className={cn(field, "min-w-0 flex-1 placeholder:text-muted-foreground")}
                />
                <button
                  type="button"
                  aria-label="Add to the invite list"
                  onClick={addInviteeInput}
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-border text-muted-foreground transition hover:border-primary/50 hover:text-primary"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>
              {Object.keys(teams).length ? (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {Object.keys(teams).map((team) => (
                    <button key={team} type="button" onClick={() => addInvitees([...teams[team]], `${team} (${teams[team].length} members)`)} className="rounded-full border border-border px-2 py-1 text-xs text-muted-foreground transition hover:border-primary/50 hover:text-primary">
                      + {team} · {teams[team].length}
                    </button>
                  ))}
                </div>
              ) : null}
            </FormRow>
          )}
          <FormRow icon={Link2} label="Link" htmlFor="event-location">
            <input
              id="event-location"
              value={draft.location}
              placeholder="Room, address or meeting link"
              onChange={(e) =>
                setDraft((d) => ({ ...d, location: e.target.value }))
              }
              className={cn(field, "placeholder:text-muted-foreground")}
            />
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
                <input
                  type="checkbox"
                  checked={draft.googleMeet}
                  onChange={(e) => setDraft((d) => ({ ...d, googleMeet: e.target.checked }))}
                  className="accent-[var(--c-main,#ff6b00)]"
                />
                Add a Google Meet link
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
              ) : null}
            </div>
            {event?.meetUrl ? null : (
              <p className="mt-1 text-xs text-muted-foreground">
                {googleConnected
                  ? "Everyone invited gets an email with a calendar invite."
                  : "Everyone invited gets an email with a calendar invite. Connect Google Calendar in the side panel to add Meet links."}
              </p>
            )}
          </FormRow>
          <FormRow icon={Building2} label="Account" htmlFor="event-account">
            <input
              id="event-account"
              value={draft.account}
              placeholder="Company or team (optional)"
              onChange={(e) =>
                setDraft((d) => ({ ...d, account: e.target.value }))
              }
              onBlur={() => {
                const team = matchingTeam(draft.account, teams);
                if (team) addInvitees([...teams[team]], `${team} (${teams[team].length} members)`);
              }}
              className={cn(field, "placeholder:text-muted-foreground")}
            />
          </FormRow>
          {!event ? (
            <RepeatPicker
              first={firstKey}
              today={today}
              rule={draft.repeat}
              onChange={(repeat) => setDraft((d) => ({ ...d, repeat }))}
            />
          ) : event.seriesId ? (
            <p className="flex items-center gap-2 rounded-lg border border-border/70 bg-foreground/[0.02] px-3 py-2 text-xs text-muted-foreground">
              <Repeat className="h-3.5 w-3.5 shrink-0 text-primary" />
              Part of a repeating meeting. Changes here apply to this date only.
            </p>
          ) : null}
          {event && event.kind === "meeting" && event.invitees?.length ? <InviteStatus eventId={event.id} className="mt-1" /> : null}
        </div>
        <footer className="-mx-4 mt-3 flex shrink-0 items-center justify-between gap-3 border-t border-border px-4 pt-3">
          <div className="min-w-0">
            {event && onDelete ? (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <button
                  type="button"
                  onClick={() => onDelete(false)}
                  className="flex items-center gap-2 text-xs text-destructive"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {event.seriesId ? "Delete this date" : "Delete"}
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
          <div className="flex shrink-0 gap-2">
            <button
              type="button"
              // Keeps focus where it is, so leaving an empty title does not
              // flash its error on the way out.
              onMouseDown={(e) => e.preventDefault()}
              onClick={onClose}
              className="h-9 rounded-lg border border-border px-5 text-xs font-medium text-foreground transition hover:bg-foreground/[0.05]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || Boolean(repeatIssue)}
              className="h-9 rounded-lg px-5 text-xs font-semibold text-white transition hover:brightness-110 active:scale-[0.98] disabled:opacity-60"
              style={{ backgroundColor: ACCENT }}
            >
              {saving
                ? "Saving…"
                : event
                  ? "Save"
                  : draft.repeat.mode !== "none" && !repeatIssue
                    ? `Save ${repeatDates(firstKey, draft.repeat).length} meetings`
                    : "Save"}
            </button>
          </div>
        </footer>
      </form>
    </div>
  );
}

/** One line of the form: an icon and label on the left, the control on the right. */
function FormRow({
  icon: Icon,
  label,
  htmlFor,
  children,
}: {
  icon: LucideIcon;
  label: string;
  htmlFor?: string;
  children: ReactNode;
}) {
  const caption = (
    <>
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      {label}
    </>
  );
  return (
    <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-[108px_minmax(0,1fr)] sm:gap-3">
      {htmlFor ? (
        <label htmlFor={htmlFor} className="flex items-center gap-2 text-xs text-muted-foreground sm:h-9">
          {caption}
        </label>
      ) : (
        <span className="flex items-center gap-2 text-xs text-muted-foreground sm:h-9">{caption}</span>
      )}
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** "10:30 AM · 1h 30m": where an event of `hours` from `start` ends. */
function endLabel(start: number, hours: number) {
  const end = start + hours;
  return `${timeLabel(end % 24)}${end >= 24 ? " (next day)" : ""} · ${durationLabel(hours)}`;
}

/** A box on screen in CSS pixels (the app is zoomed, so client pixels are divided out). */
export type Anchor = { left: number; top: number; width: number; height: number };

function zoomOf() {
  return Number.parseFloat(getComputedStyle(document.documentElement).zoom) || 1;
}

function anchorOf(el: Element): Anchor {
  const rect = el.getBoundingClientRect();
  const zoom = zoomOf();
  return { left: rect.left / zoom, top: rect.top / zoom, width: rect.width / zoom, height: rect.height / zoom };
}

/** A point the person clicked, as a zero-size anchor. */
function anchorAt(clientX: number, clientY: number): Anchor {
  const zoom = zoomOf();
  return { left: clientX / zoom, top: clientY / zoom, width: 0, height: 0 };
}

function TimeGrid({
  days,
  events,
  timeZone,
  selectedDay,
  onSelectDay,
  onEvent,
  onCreate,
  onDelete,
}: {
  days: WeekDay[];
  timeZone: string;
  events: OrionCalendarEvent[];
  selectedDay: number;
  onSelectDay: (day: number) => void;
  onEvent: (event: OrionCalendarEvent, at: Anchor) => void;
  onCreate: (day: number, hour: number, at: Anchor) => void;
  onDelete: (event: OrionCalendarEvent) => void;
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
  const firstKey = days[0]?.key ?? "";
  const shownWeek = useRef<string | null>(null);
  useEffect(() => {
    const el = scroller.current;
    if (!el || days.length <= VISIBLE_DAYS) return;
    const column = (el.clientWidth - GUTTER) / VISIBLE_DAYS;
    const left = selectedDay * column;
    const inSight = left >= el.scrollLeft - 1 && left + column <= el.scrollLeft + el.clientWidth - GUTTER + 1;
    if (shownWeek.current === firstKey && inSight) return;
    const opening = shownWeek.current === null;
    shownWeek.current = firstKey;
    el.scrollTo({
      left: Math.min(selectedDay, days.length - VISIBLE_DAYS) * column,
      behavior: opening ? "auto" : "smooth",
    });
  }, [firstKey, selectedDay, days.length]);
  useEffect(() => {
    if (!scroller.current) return;
    const hour = wallOf(new Date(), timeZone).getUTCHours();
    scroller.current.scrollTop = Math.max(0, Math.min(23, hour - 1)) * PX_PER_HOUR;
  }, [timeZone]);
  // The ⋯ menu of one card. It is drawn on the page, not in the card, so the
  // card's rounded clipping cannot cut it off.
  const [menu, setMenu] = useState<{ event: OrionCalendarEvent; card: Anchor; top: number; left: number } | null>(null);
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [menu]);
  function openMenu(event: OrionCalendarEvent, button: HTMLElement) {
    const zoom = zoomOf();
    const rect = button.getBoundingClientRect();
    const width = 208;
    const height = 172;
    const viewW = window.innerWidth / zoom;
    const viewH = window.innerHeight / zoom;
    const left = Math.max(8, Math.min(viewW - width - 8, rect.right / zoom - width));
    const below = rect.bottom / zoom + 4;
    const top = below + height > viewH - 8 ? Math.max(8, rect.top / zoom - 4 - height) : below;
    const card = button.closest("[data-nova-id]");
    setMenu({ event, card: card ? anchorOf(card) : anchorOf(button), top, left });
  }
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
  const menuButton = (event: OrionCalendarEvent, className?: string) => (
    <button
      type="button"
      aria-label={`More for ${event.title}`}
      aria-haspopup="menu"
      onClick={(e) => {
        e.stopPropagation();
        openMenu(event, e.currentTarget);
      }}
      // Enter and Space press this button, not the card under it.
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") e.stopPropagation();
      }}
      className={cn(
        "grid h-6 w-6 shrink-0 place-items-center rounded-lg text-[#344054] transition hover:bg-black/[0.06] hover:text-[#101828] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black/30",
        className,
      )}
    >
      <MoreHorizontal className="h-4 w-4" />
    </button>
  );

  return (
    // A width container, so the week can be four columns of whatever width it
    // has: the grid is as wide as all seven, and scrolls sideways.
    <div ref={scroller} className="h-full overflow-auto [container-type:inline-size]">
      <div
        style={{
          width:
            days.length > VISIBLE_DAYS
              ? `max(calc(${GUTTER}px + ${days.length} * ((100cqw - ${GUTTER}px) / ${VISIBLE_DAYS})), ${GUTTER + days.length * 190}px)`
              : "100%",
        }}
      >
        <div
          className="sticky top-0 z-40 grid grid-cols-[68px_repeat(var(--days),1fr)] border-b bg-popover/95 orion-grid-line backdrop-blur-sm"
          style={{ "--days": days.length } as CSSProperties}
        >
          {/* "GMT" over the offset: one line does not fit the 68px gutter. */}
          <div className="sticky left-0 z-10 flex flex-col items-end justify-center bg-popover pr-3 text-right text-xs font-medium leading-tight text-muted-foreground">
            {(() => {
              const zone = offsetLabel(timeZone, now ?? undefined);
              const match = zone.match(/^([A-Z]+)(.*)$/);
              return match && match[2] ? (
                <>
                  <span className="text-muted-foreground/70">{match[1]}</span>
                  <span className="tabular-nums">{match[2]}</span>
                </>
              ) : (
                <span>{zone}</span>
              );
            })()}
          </div>
          {days.map((day, index) => {
            const isToday = day.key === todayKey;
            const isSelected = days.length > 1 && index === selectedDay && !isToday;
            return (
              <button
                key={day.key}
                type="button"
                onClick={() => onSelectDay(index)}
                aria-label={`${day.name} ${day.month} ${day.date}`}
                className="border-l orion-grid-line px-1.5 py-2 text-center transition hover:bg-foreground/[0.03]"
              >
                {/* Today is a raised box with a filled date, the way the image
                    marks it; any other day is a name and a ringed date. */}
                <span
                  className={cn(
                    "mx-auto flex h-10 max-w-[190px] items-center justify-center gap-2 rounded-xl px-2 text-[13px]",
                    isToday
                      ? "border border-border bg-foreground/[0.06] font-semibold text-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
                      : isSelected
                        ? "bg-foreground/[0.04] font-medium text-foreground"
                        : "font-medium text-muted-foreground",
                  )}
                >
                  <span className="truncate">{day.name}</span>
                  <span
                    className={cn(
                      "grid h-6 min-w-6 shrink-0 place-items-center rounded-full px-1.5 text-xs font-semibold tabular-nums",
                      isToday ? "bg-primary text-primary-foreground" : "border border-border text-foreground",
                    )}
                  >
                    {day.date}
                  </span>
                </span>
              </button>
            );
          })}
          {allDay.length ? (
            <>
              <div className="sticky left-0 z-10 flex items-start justify-end whitespace-nowrap border-t bg-popover orion-grid-line pr-3 pt-2 text-[11px] font-medium text-muted-foreground/80">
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
                          onClick={(e) => onEvent(event, anchorOf(e.currentTarget))}
                          title={`${event.title}\nAll day`}
                          className={cn("flex min-w-0 items-center gap-1.5 rounded-lg border px-2 py-1 text-left text-xs font-semibold text-[#101828] transition hover:brightness-95", isOver(event, now ? now.getTime() : null) && OVER)}
                          style={{ backgroundColor: meta.card.band, borderColor: meta.card.border }}
                        >
                          <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: meta.card.ink }} />
                          <span className="truncate">{event.title}</span>
                          {event.seriesId ? <Repeat className="ml-auto h-3 w-3 shrink-0 text-[#475467]" aria-label="Repeats" /> : null}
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
              nudged up by half a line-height rather than centred in the row.
              It stays put while the days scroll sideways under it. */}
          <div
            className="sticky left-0 z-30 border-r bg-popover orion-grid-line"
            style={{ height: gridHeight }}
          >
            {showCurrentTime ? (
              <span
                className="absolute right-1 z-10 whitespace-nowrap rounded-full bg-foreground px-1.5 py-0.5 text-xs font-semibold tabular-nums text-background shadow-[0_4px_12px_-4px_rgba(0,0,0,.6)]"
                style={{ top: currentTimeTop - 11 }}
              >
                {currentTimeLabel}
              </span>
            ) : null}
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
                    ? "bg-foreground/[0.025]"
                    : isWeekend
                      ? "bg-white/[0.012]"
                      : "",
                )}
                style={{
                  height: gridHeight,
                  // Hour rules, and fainter half-hour ones, drawn as a
                  // background so events and labels have a line to sit on.
                  backgroundImage: `repeating-linear-gradient(to bottom, rgba(255,255,255,0.07) 0 1px, transparent 1px ${PX_PER_HOUR / 2}px, rgba(255,255,255,0.03) ${PX_PER_HOUR / 2}px ${PX_PER_HOUR / 2 + 1}px, transparent ${PX_PER_HOUR / 2 + 1}px ${PX_PER_HOUR}px)`,
                }}
                title="Double-click to add a schedule"
                onDoubleClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const zoom = zoomOf();
                  const hour = Math.min(
                    HOURS.at(-1)! + 0.5,
                    Math.max(
                      HOURS[0],
                      Math.round(
                        (HOURS[0] + (e.clientY - rect.top) / zoom / PX_PER_HOUR) * 2,
                      ) / 2,
                    ),
                  );
                  onCreate(actualDay, hour, anchorAt(e.clientX, e.clientY));
                }}
              >
                {dayEvents.map((event) => {
                  const meta = eventKindMeta[event.kind];
                  const tone = meta.card;
                  const top = (event.startHour - HOURS[0]) * PX_PER_HOUR + 2;
                  const height = Math.min(
                    gridHeight - top - 2,
                    Math.max(66, event.duration * PX_PER_HOUR - 4),
                  );
                  // The design's card: a light body in the event's hue, a deeper
                  // band holding a white label chip and the ⋯ menu, a dark title,
                  // a grey description and a "Team" row with faces. Rows are
                  // added as the card gets taller, never squeezed.
                  const compact = height < 76;
                  // Under an hour and a quarter the card is tight: one line of
                  // title and one of description, so all four parts still fit.
                  const tight = height < 150;
                  const people = event.invitees ?? [];
                  const about = event.notes || event.location;
                  const showDetails = !compact && height >= 112;
                  const aboutLines = height >= 230 ? "line-clamp-3" : height >= 180 ? "line-clamp-2" : "line-clamp-1";
                  const over = isOver(event, now ? now.getTime() : null);
                  const team =
                    event.account && event.account !== "Internal"
                      ? event.account
                      : people.length
                        ? "Team"
                        : "Just you";
                  return (
                    <div
                      key={`${event.id}-${event.dayIndex}`}
                      data-nova-id={event.id}
                      role="button"
                      tabIndex={0}
                      onClick={(e) => onEvent(event, anchorOf(e.currentTarget))}
                      onDoubleClick={(e) => e.stopPropagation()}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          onEvent(event, anchorOf(e.currentTarget));
                        }
                      }}
                      title={`${event.title}\n${timeRange(event.startHour, event.duration)}${over ? "\nFinished" : ""}`}
                      data-over={over || undefined}
                      className="data-[over]:opacity-45 data-[over]:saturate-50 data-[over]:hover:opacity-100 data-[over]:hover:saturate-100 data-[over]:focus-visible:opacity-100 @container group absolute left-1.5 right-1.5 z-10 flex cursor-pointer flex-col overflow-hidden rounded-2xl border text-left text-[#101828] transition-[transform,box-shadow,opacity,filter] duration-200 hover:z-20 hover:-translate-y-px hover:shadow-[0_16px_32px_-16px_rgba(0,0,0,0.75)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--card-ink)] focus-visible:ring-offset-2 focus-visible:ring-offset-popover"
                      style={{
                        top,
                        height,
                        backgroundColor: tone.body,
                        borderColor: tone.border,
                        boxShadow: "0 1px 2px rgba(16,24,40,0.06), 0 8px 20px -14px rgba(0,0,0,0.6)",
                        ["--card-ink" as string]: tone.ink,
                      }}
                    >
                      {compact ? (
                        <div className="flex min-h-0 flex-1 flex-col justify-center px-3 py-1.5" style={{ backgroundColor: tone.band }}>
                          <span className="flex min-w-0 items-center gap-1">
                            <span className="min-w-0 flex-1 truncate text-sm font-semibold text-[#101828]">
                              {event.title}
                            </span>
                            {event.seriesId ? <Repeat className="h-3 w-3 shrink-0 text-[#475467]" aria-label="Repeats" /> : null}
                            {menuButton(event, "-mr-1.5")}
                          </span>
                          <span className="whitespace-nowrap text-xs font-semibold tabular-nums" style={{ color: tone.ink }}>
                            {timeRange(event.startHour, event.duration)}
                          </span>
                        </div>
                      ) : (
                        <>
                          <div className={cn("flex shrink-0 items-center gap-1 px-2 @[150px]:gap-1.5 @[150px]:px-2.5", tight ? "h-[34px]" : "h-10")} style={{ backgroundColor: tone.band }}>
                            <EventChip event={event} light />
                            {event.seriesId ? <Repeat className="h-3.5 w-3.5 shrink-0 text-[#475467]" aria-label="Repeats" /> : null}
                            <span className="min-w-0 flex-1" />
                            {menuButton(event, "-mr-1")}
                          </div>
                          <div className={cn("flex min-h-0 flex-1 flex-col px-3", tight ? "py-2" : "pb-2.5 pt-2.5")}>
                            <span className={cn("break-words text-sm font-semibold leading-5 tracking-[-0.01em] text-[#101828]", tight ? "line-clamp-1" : "line-clamp-2")}>
                              {event.title}
                            </span>
                            {showDetails ? (
                              <span className={cn("mt-0.5 text-xs leading-[18px]", about ? "text-[#667085]" : "italic text-[#667085]", aboutLines)}>
                                {about || "No description added"}
                              </span>
                            ) : null}
                            {showDetails ? (
                              <span className={cn("mt-auto flex min-w-0 items-center gap-2 border-t border-black/[0.06]", tight ? "pt-1.5" : "pt-2.5")}>
                                <span className="min-w-0 flex-1 truncate text-sm font-medium text-[#101828]">{team}</span>
                                <AvatarStack emails={people} max={4} light size={tight ? "h-6 w-6 min-w-6 ring-white" : "h-7 w-7 min-w-7 ring-white"} />
                              </span>
                            ) : null}
                          </div>
                        </>
                      )}
                    </div>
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
              className="pointer-events-none absolute left-[68px] right-0 z-0 h-px bg-foreground/70"
              style={{ top: currentTimeTop }}
            />
          ) : null}
        </div>
      </div>
      {menu
        ? createPortal(
            <>
              <button type="button" aria-label="Close menu" onClick={() => setMenu(null)} className="fixed inset-0 z-[60] cursor-default" />
              <div role="menu" aria-label={menu.event.title} className="neon-panel fixed z-[61] w-[208px] rounded-xl p-1.5 shadow-floating" style={{ top: menu.top, left: menu.left }}>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const { event, card } = menu;
                    setMenu(null);
                    onEvent(event, card);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-foreground transition hover:bg-foreground/[0.06]"
                >
                  <PenLine className="h-3.5 w-3.5 text-muted-foreground" />
                  {menu.event.roomId ? "Open in Sync-up" : "Open details"}
                </button>
                {menu.event.meetUrl && isSaved(menu.event.id) ? (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      const { event } = menu;
                      setMenu(null);
                      void joinAndOpen(event.id, event.meetUrl!);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-foreground transition hover:bg-foreground/[0.06]"
                  >
                    <Video className="h-3.5 w-3.5 text-muted-foreground" />
                    Join video call
                  </button>
                ) : null}
                {menu.event.googleLink ? (
                  <a
                    role="menuitem"
                    href={menu.event.googleLink}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() => setMenu(null)}
                    className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-foreground transition hover:bg-foreground/[0.06]"
                  >
                    <ExternalLink className="h-3.5 w-3.5 text-muted-foreground" />
                    Open in Google Calendar
                  </a>
                ) : null}
                {!menu.event.roomId && isSaved(menu.event.id) ? (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      const { event } = menu;
                      setMenu(null);
                      onDelete(event);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-destructive transition hover:bg-destructive/10"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {menu.event.seriesId ? "Delete this date" : "Delete"}
                  </button>
                ) : null}
              </div>
            </>,
            document.body,
          )
        : null}
    </div>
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
  const linked = useSearchParams();
  const linkedDay = linked.get("day"); // ?day=YYYY-MM-DD opens that week
  const linkedEvent = linked.get("event"); // ?event=<id>: the Join card, as emails link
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
  const [moreOpen, setMoreOpen] = useState(false);
  const [visibleKinds, setVisibleKinds] = useState<Set<CalendarEventKind>>(
    () => new Set(kinds),
  );
  const [visiblePlatforms, setVisiblePlatforms] = useState<Set<CalendarPlatform>>(
    () => new Set(platforms),
  );
  const [search, setSearch] = useState("");
  /** Just the events this person made or is invited to. */
  const [onlyMine, setOnlyMine] = useState(false);
  // The clock for "next up", filled in after mount so the server and the
  // first client render agree.
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const interval = window.setInterval(tick, 60_000);
    return () => window.clearInterval(interval);
  }, []);
  /** What was clicked to open the form, so it opens beside it. */
  const [dialogAnchor, setDialogAnchor] = useState<Anchor | null>(null);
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
          name: date.toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" }),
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
  /** The type and platform boxes, and the search box, all at once. */
  const shows = useCallback(
    (event: OrionCalendarEvent) => {
      if (!visibleKinds.has(event.kind) || !visiblePlatforms.has(platformOf(event))) return false;
      if (onlyMine && !event.yourRole) return false;
      const query = search.trim().toLocaleLowerCase();
      if (!query) return true;
      return [event.title, event.notes, event.location, event.account, ...(event.invitees ?? [])]
        .some((text) => text?.toLocaleLowerCase().includes(query));
    },
    [visibleKinds, visiblePlatforms, search, onlyMine],
  );
  const filteredEvents = useMemo(() => events.filter(shows), [events, shows]);
  /** How many of this week's events each box would show, before filtering. */
  const { kindCounts, platformCounts } = useMemo(() => {
    const byKind = Object.fromEntries(kinds.map((kind) => [kind, 0])) as Record<CalendarEventKind, number>;
    const byPlatform = Object.fromEntries(platforms.map((platform) => [platform, 0])) as Record<CalendarPlatform, number>;
    for (const event of firstPieces(events)) {
      byKind[event.kind] += 1;
      byPlatform[platformOf(event)] += 1;
    }
    return { kindCounts: byKind, platformCounts: byPlatform };
  }, [events]);
  const hidden = kinds.length - visibleKinds.size + platforms.length - visiblePlatforms.size + (onlyMine ? 1 : 0);
  // Which column is actually today, or -1 when the user has paged to another
  // week. The grid and the upcoming list both key off this, so they agree.
  const todayKey = useTodayKey(timeZone);
  const todayIndex = useMemo(
    () => weekDays.findIndex((day) => day.key === todayKey),
    [weekDays, todayKey],
  );
  /**
   * This person's own numbers for the week in view: the calendar is shared,
   * so only events they made or are invited to count (`yourRole`).
   */
  const yours = useMemo<YourEvents>(() => {
    const all = firstPieces(events);
    const mine = all.filter((event) => event.yourRole);
    const seenToday = new Set<string>();
    for (const piece of events) if (piece.yourRole && piece.dayIndex === todayIndex) seenToday.add(piece.id);
    const hours = events
      .filter((piece) => piece.yourRole && !piece.allDay)
      .reduce((sum, piece) => sum + piece.duration, 0);
    // Next up: the first of theirs that has not ended yet, across all that is
    // loaded; one that has already begun is shown as happening now.
    const next =
      now === null
        ? undefined
        : apiEvents
            .filter((e) => e.your_role && new Date(e.end_at).getTime() > now)
            .sort((a, b) => a.start_at.localeCompare(b.start_at))[0];
    const nextWall = next ? wallOf(new Date(next.start_at), timeZone) : null;
    const running = Boolean(next && now !== null && new Date(next.start_at).getTime() <= now);
    const endWall = next ? wallOf(new Date(next.end_at), timeZone) : null;
    return {
      week: mine.length,
      onCalendar: all.length,
      today: todayIndex >= 0 ? seenToday.size : null,
      organised: mine.filter((event) => event.yourRole === "organiser").length,
      invited: mine.filter((event) => event.yourRole === "invited").length,
      hours: hours ? durationLabel(Math.round(hours * 4) / 4) : "0h",
      next:
        next && nextWall
          ? {
              title: next.title,
              now: running,
              when: running
                ? next.all_day || !endWall
                  ? "Happening now · all day"
                  : `Happening now · until ${timeLabel(hoursOf(endWall))}`
                : `${nextWall.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" })} · ${next.all_day ? "All day" : timeLabel(hoursOf(nextWall))}`,
              day: startOfDay(nextWall),
            }
          : null,
    };
  }, [events, apiEvents, todayIndex, now, timeZone]);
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
      // Every day the event touches, in the calendar's zone.
      const monday = mondayOf(wallOf(new Date(e.start_at), timeZone));
      for (const piece of toGridEvents(e, monday, timeZone)) {
        if (!shows(piece)) continue;
        const key = dayKey(addDays(monday, piece.dayIndex));
        const bucket = map.get(key);
        if (bucket) bucket.push(piece);
        else map.set(key, [piece]);
      }
    }
    return map;
  }, [apiEvents, shows, timeZone]);
  /** Weeks from this week to the one holding `day` (a wall date). */
  const weeksTo = (day: Date) =>
    Math.round(daysBetween(mondayOf(wallOf(new Date(), timeZone)), mondayOf(day)) / 7);
  function openDate(day: Date) {
    setWeekOffset(weeksTo(day));
    setSelectedDay((day.getUTCDay() + 6) % 7);
    setView("day");
  }
  /** A date picked in the side panel: show it in the view that is open. */
  function pickDate(day: Date) {
    setWeekOffset(weeksTo(day));
    setSelectedDay((day.getUTCDay() + 6) % 7);
    if (view === "agenda") setView("week");
  }
  /** Back or forward one day, week or month, whichever view is open. */
  function step(by: -1 | 1) {
    if (view === "day") {
      const next = selectedDay + by;
      if (next < 0 || next > 6) setWeekOffset((value) => value + by);
      setSelectedDay((next + 7) % 7);
      return;
    }
    if (view === "month") {
      setWeekOffset(weeksTo(new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + by, 1))));
      return;
    }
    setWeekOffset((value) => value + by);
  }
  function goToday() {
    setWeekOffset(0);
    setSelectedDay((wallOf(new Date(), timeZone).getUTCDay() + 6) % 7);
  }
  /** A linked meeting was found: turn the calendar to its day. */
  const showLinked = useCallback(
    (startIso: string) => {
      const wall = wallOf(new Date(startIso), timeZone);
      setWeekOffset(Math.round(daysBetween(mondayOf(wallOf(new Date(), timeZone)), mondayOf(wall)) / 7));
      setSelectedDay((wall.getUTCDay() + 6) % 7);
    },
    [timeZone],
  );
  function openEvent(event: OrionCalendarEvent, at?: Anchor) {
    setDialogAnchor(at ?? null);
    setDialogEvent(event);
  }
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
  function createAt(day = selectedDay, hour = nextSlot(day), kind?: CalendarEventKind, at?: Anchor) {
    setDialogAnchor(at ?? null);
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
  function togglePlatform(platform: CalendarPlatform) {
    setVisiblePlatforms((current) => {
      const next = new Set(current);
      if (next.has(platform)) next.delete(platform);
      else next.add(platform);
      return next;
    });
  }

  return (
    // The shell leaves 5.5rem under every page for the floating assistant
    // button. The calendar is a fixed-height app view, so it takes back all
    // but 1rem of that; only the side panel needs to clear the button.
    <div className="-mb-[4.5rem] flex h-[calc(100%+4.5rem)] flex-col">
      <div className="orion-panel flex min-h-0 flex-1 overflow-hidden">
        <main className="flex min-h-0 min-w-0 flex-1 flex-col">
          {/* The toolbar: views and dates on the left, find and add on the right.
              It sits above the grid's sticky day header (z-40), so its Filter
              and ⋯ menus open over the header instead of under it. */}
          <div className="relative z-50 flex shrink-0 flex-wrap items-center gap-2 border-b border-border/70 px-3 py-2.5">
            <div
              role="tablist"
              aria-label="Calendar view"
              className="flex h-9 items-center gap-0.5 rounded-xl border border-border/70 bg-foreground/[0.03] p-1"
            >
              {(["day", "week", "month"] as CalendarView[]).map((option) => (
                <button
                  key={option}
                  type="button"
                  role="tab"
                  aria-selected={view === option}
                  onClick={() => setView(option)}
                  className={cn(
                    "h-7 min-w-[64px] rounded-lg px-3 text-sm font-medium capitalize transition",
                    view === option
                      ? "bg-popover text-foreground shadow-[0_1px_0_rgba(255,255,255,0.06),0_4px_12px_-6px_rgba(0,0,0,0.7)] ring-1 ring-border"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {option}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Previous period"
                onClick={() => step(-1)}
                className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground transition hover:bg-foreground/[0.06] hover:text-foreground"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Next period"
                onClick={() => step(1)}
                className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground transition hover:bg-foreground/[0.06] hover:text-foreground"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              <h2 className="ml-1 whitespace-nowrap text-sm font-semibold text-foreground">{rangeLabel}</h2>
              <button
                type="button"
                onClick={goToday}
                className="ml-2 h-7 rounded-lg border border-border/70 px-2.5 text-xs font-medium text-foreground transition hover:bg-foreground/[0.05]"
              >
                Today
              </button>
              {loading ? <span className="ml-2 text-xs text-muted-foreground">Loading…</span> : null}
            </div>
            <div className="ml-auto flex items-center gap-2">
              <label className="relative hidden md:block">
                <span className="sr-only">Search the calendar</span>
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search events, notes or people…"
                  className="orion-glass-control h-9 w-[240px] rounded-lg pl-8 pr-3 text-sm text-foreground outline-none placeholder:text-muted-foreground lg:w-[280px]"
                />
              </label>
              <div className="relative">
                <button
                  type="button"
                  aria-expanded={filterOpen}
                  onClick={() => setFilterOpen((open) => !open)}
                  className={cn(
                    "orion-glass-control flex h-9 items-center gap-2 rounded-lg px-3 text-sm text-foreground",
                    hidden > 0 && "ring-1 ring-primary/50",
                  )}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5 text-muted-foreground" />
                  Filter
                  {hidden > 0 ? (
                    <span className="grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1 text-xs font-semibold text-primary-foreground">{hidden}</span>
                  ) : null}
                </button>
                {filterOpen ? (
                  <>
                    <button
                      type="button"
                      aria-label="Close filters"
                      onClick={() => setFilterOpen(false)}
                      className="fixed inset-0 z-30 cursor-default"
                    />
                    <div className="neon-panel absolute right-0 top-11 z-40 w-56 rounded-xl p-1.5">
                      <button
                        type="button"
                        onClick={() => setOnlyMine((value) => !value)}
                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-foreground transition hover:bg-foreground/[0.06]"
                      >
                        <UserRound className="h-3.5 w-3.5 text-muted-foreground" />
                        <span className="flex-1">Only my events</span>
                        {onlyMine ? <Check className="h-3.5 w-3.5 text-primary" /> : null}
                      </button>
                      <p className="px-2.5 pb-1 pt-2.5 text-xs font-medium text-muted-foreground">Type</p>
                      {kinds.map((kind) => (
                        <button
                          key={kind}
                          type="button"
                          onClick={() => toggleKind(kind)}
                          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-foreground transition hover:bg-foreground/[0.06]"
                        >
                          <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: eventKindMeta[kind].color }} />
                          <span className="flex-1">{eventKindMeta[kind].label}</span>
                          {visibleKinds.has(kind) ? <Check className="h-3.5 w-3.5 text-primary" /> : null}
                        </button>
                      ))}
                      <p className="px-2.5 pb-1 pt-2.5 text-xs font-medium text-muted-foreground">Platform</p>
                      {platforms.map((platform) => (
                        <button
                          key={platform}
                          type="button"
                          onClick={() => togglePlatform(platform)}
                          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-foreground transition hover:bg-foreground/[0.06]"
                        >
                          <PlatformIcon platform={platform} />
                          <span className="flex-1">{platformMeta[platform].label}</span>
                          {visiblePlatforms.has(platform) ? <Check className="h-3.5 w-3.5 text-primary" /> : null}
                        </button>
                      ))}
                      {hidden > 0 ? (
                        <button
                          type="button"
                          onClick={() => {
                            setVisibleKinds(new Set(kinds));
                            setVisiblePlatforms(new Set(platforms));
                            setOnlyMine(false);
                          }}
                          className="mt-1 w-full border-t border-border px-2.5 pt-2 text-left text-xs text-primary transition hover:text-primary/80"
                        >
                          Show everything
                        </button>
                      ) : null}
                    </div>
                  </>
                ) : null}
              </div>
              <div className="relative">
                <button
                  type="button"
                  aria-label="More calendar options"
                  aria-expanded={moreOpen}
                  onClick={() => setMoreOpen((open) => !open)}
                  className="orion-glass-control grid h-9 w-9 place-items-center rounded-lg text-foreground"
                >
                  <MoreHorizontal className="h-4 w-4" />
                </button>
                {moreOpen ? (
                  <>
                    <button
                      type="button"
                      aria-label="Close options"
                      onClick={() => setMoreOpen(false)}
                      className="fixed inset-0 z-30 cursor-default"
                    />
                    <div role="menu" className="neon-panel absolute right-0 top-11 z-40 w-60 rounded-xl p-1.5">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMoreOpen(false);
                          setView("agenda");
                        }}
                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-foreground transition hover:bg-foreground/[0.06]"
                      >
                        <List className="h-3.5 w-3.5 text-muted-foreground" />
                        Agenda list
                        {view === "agenda" ? <Check className="ml-auto h-3.5 w-3.5 text-primary" /> : null}
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMoreOpen(false);
                          setTaskOpen(true);
                        }}
                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-foreground transition hover:bg-foreground/[0.06]"
                      >
                        <ListTodo className="h-3.5 w-3.5 text-muted-foreground" />
                        New task
                      </button>
                      {google?.configured ? (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMoreOpen(false);
                            if (google.connected && google.status !== "error") void disconnectGoogle();
                            else void connectGoogle();
                          }}
                          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-foreground transition hover:bg-foreground/[0.06]"
                        >
                          <Image src="/integrations/google.svg" alt="" width={14} height={14} className="h-3.5 w-3.5 object-contain" />
                          {google.connected && google.status !== "error" ? "Disconnect Google Calendar" : "Connect Google Calendar"}
                        </button>
                      ) : null}
                    </div>
                  </>
                ) : null}
              </div>
              <button
                type="button"
                onClick={(e) => createAt(todayIndex >= 0 ? todayIndex : selectedDay, undefined, undefined, anchorOf(e.currentTarget))}
                className="flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-3.5 text-sm font-semibold text-white transition hover:brightness-110 active:scale-[0.98]"
                style={{ backgroundColor: ACCENT }}
              >
                <Plus className="h-4 w-4" />
                Add new
              </button>
            </div>
          </div>
          {search.trim() ? (
            <p className="shrink-0 border-b border-border/70 px-4 py-1.5 text-xs text-muted-foreground">
              {filteredEvents.length ? `${firstPieces(filteredEvents).length} shown this ${view === "month" ? "week and month" : "week"} for “${search.trim()}”.` : `Nothing this week matches “${search.trim()}”.`}{" "}
              <button type="button" onClick={() => setSearch("")} className="text-primary transition hover:text-primary/80">Clear</button>
            </p>
          ) : null}
          <section className="flex min-h-0 flex-1 flex-col overflow-hidden">
            {view === "week" ? (
              <TimeGrid
                days={weekDays}
                events={filteredEvents}
                timeZone={timeZone}
                selectedDay={selectedDay}
                onSelectDay={setSelectedDay}
                onEvent={openEvent}
                onCreate={(day, hour, at) => createAt(day, hour, undefined, at)}
                onDelete={(event) => void deleteEvent(event)}
              />
            ) : null}
            {view === "day" ? (
              <TimeGrid
                days={[weekDays[selectedDay]]}
                events={filteredEvents}
                timeZone={timeZone}
                selectedDay={selectedDay}
                onSelectDay={() => {}}
                onEvent={openEvent}
                onCreate={(day, hour, at) => createAt(day, hour, undefined, at)}
                onDelete={(event) => void deleteEvent(event)}
              />
            ) : null}
            {view === "month" ? (
              <div className="grid h-full grid-cols-7 grid-rows-[auto_repeat(6,minmax(0,1fr))]">
                {WEEKDAY_LABELS.map((day) => (
                  <div
                    key={day}
                    className="border-b border-r orion-grid-line p-2 text-center text-xs font-medium text-muted-foreground last:border-r-0"
                  >
                    {day}
                  </div>
                ))}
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
                        "flex min-h-0 flex-col gap-0.5 overflow-hidden border-b border-r orion-grid-line p-1.5 [&:nth-child(7n)]:border-r-0",
                        !inMonth && "bg-foreground/[0.02]",
                      )}
                    >
                      <button
                        type="button"
                        onClick={openDay}
                        aria-label={day.toDateString()}
                        className={cn(
                          "grid h-6 min-w-6 shrink-0 place-items-center self-start rounded-full px-1 text-xs font-semibold tabular-nums transition hover:bg-foreground/[0.08]",
                          !inMonth && "text-muted-foreground/50",
                          isToday && "bg-primary text-primary-foreground hover:bg-primary",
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
                          className={cn("flex w-full items-center gap-1.5 rounded-md border px-1.5 py-[3px] text-left transition hover:brightness-95", isOver(event, now) && OVER)}
                          style={{ backgroundColor: eventKindMeta[event.kind].card.body, borderColor: eventKindMeta[event.kind].card.border }}
                        >
                          <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: eventKindMeta[event.kind].card.ink }} />
                          <span className="shrink-0 text-xs font-medium" style={{ color: eventKindMeta[event.kind].card.ink }}>
                            {event.allDay ? "All day" : compactTime(event.startHour)}
                          </span>
                          <span className="truncate text-xs font-medium text-[#101828]">{event.title}</span>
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
                {!loading && firstPieces(filteredEvents).length === 0 ? (
                  <div className="p-6">
                    <EmptyState
                      variant="inline"
                      icon={CalendarOff}
                      title="Nothing on this week"
                      description="Add a call, meeting or follow-up, or connect Google Calendar to bring your events in."
                      action={{ label: "Add new", onClick: () => createAt() }}
                    />
                  </div>
                ) : null}
                {firstPieces(filteredEvents)
                  .toSorted((a, b) => a.dayIndex - b.dayIndex || a.startHour - b.startHour)
                  .map((event) => (
                    <div
                      key={event.id}
                      data-nova-id={event.id}
                      role="button"
                      tabIndex={0}
                      onClick={(e) => openEvent(event, anchorOf(e.currentTarget))}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          openEvent(event, anchorOf(e.currentTarget));
                        }
                      }}
                      className="flex w-full cursor-pointer items-center gap-4 p-4 text-left hover:bg-foreground/[0.025]"
                    >
                      <span className="w-20 text-xs text-muted-foreground">
                        {weekDays[event.dayIndex].label} {weekDays[event.dayIndex].month} {weekDays[event.dayIndex].date}
                      </span>
                      <span className="h-9 w-1 rounded-full" style={{ backgroundColor: eventKindMeta[event.kind].color }} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className="truncate text-sm font-medium text-foreground">{event.title}</span>
                          <EventChip event={event} />
                        </span>
                        <span className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                          {event.account && event.account !== "Internal" ? (
                            <CompanyBrand company={event.account} className="gap-1.5" iconClassName="h-4 w-4 rounded-[3px]" />
                          ) : null}
                          {event.location ? <span className="truncate">{event.location}</span> : null}
                        </span>
                      </span>
                      <AvatarStack emails={event.invitees ?? []} max={3} />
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
                      <span className="w-32 text-right text-xs text-muted-foreground">
                        {event.allDay ? "All day" : `${timeLabel(event.startHour)} · ${durationLabel(event.duration)}`}
                      </span>
                    </div>
                  ))}
              </div>
            ) : null}
          </section>
        </main>
        <CalendarSidebar
          anchor={addDays(weekStart, Math.max(0, selectedDay))}
          selected={addDays(weekStart, Math.max(0, selectedDay))}
          weekStart={weekStart}
          view={view}
          todayKey={todayKey}
          zoneLabel={offsetLabel(timeZone)}
          onPick={pickDate}
          onMonth={(day) => setWeekOffset(weeksTo(day))}
          kindCounts={kindCounts}
          visibleKinds={visibleKinds}
          onToggleKind={toggleKind}
          platformCounts={platformCounts}
          visiblePlatforms={visiblePlatforms}
          onTogglePlatform={togglePlatform}
          google={google}
          onConnectGoogle={() => void connectGoogle()}
          onDisconnectGoogle={() => void disconnectGoogle()}
          team={team}
          onCreate={() => createAt()}
          yours={yours}
          weekLabel={rangeLabel}
          onlyMine={onlyMine}
          onToggleMine={() => setOnlyMine((value) => !value)}
        />
      </div>
      {taskOpen ? <TaskDialog onClose={() => setTaskOpen(false)} /> : null}
      {linkedEvent && /^[0-9a-f-]{36}$/i.test(linkedEvent) ? (
        <JoinPrompt
          eventId={linkedEvent}
          timeZone={timeZone}
          now={now}
          onFound={showLinked}
          onDetails={(id) => {
            const found = events.find((event) => event.id === id);
            if (found) openEvent(found);
          }}
          onClose={() => router.replace("/calendar")}
        />
      ) : null}
      {dialogEvent !== undefined ? (
        <EventDialog
          event={dialogEvent ?? undefined}
          initial={editingDraft ?? undefined}
          anchor={dialogAnchor ?? undefined}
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
