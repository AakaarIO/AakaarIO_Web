import type { RepeatRule } from "./repeat";

export type CalendarView = "day" | "week" | "month" | "agenda";
export type CalendarEventKind = "meeting" | "call" | "task" | "review" | "other";

export interface OrionCalendarEvent {
  id: string;
  title: string;
  account: string;
  dayIndex: number;
  startHour: number;
  duration: number;
  kind: CalendarEventKind;
  attendees: number;
  invitees?: string[];
  location: string;
  notes: string;
  /** Set for events saved through the API: the exact saved start and end. */
  startAt?: string;
  endAt?: string;
  /**
   * The whole event when this is one day's piece of it (dayIndex, startHour
   * and duration above describe just the piece). Edits start from this.
   */
  whole?: { dayIndex: number; startHour: number; duration: number };
  /** A later day's piece of an event that started the day before. */
  continued?: boolean;
  meetUrl?: string | null;
  googleLink?: string | null;
  /** Set for a Sync-up meeting: it is changed in its room, not here. */
  roomId?: string | null;
  /** Fills its whole day: shown in the all-day row, not on the hour grid. */
  allDay?: boolean;
  /** Shared by the dates of one repeating meeting. */
  seriesId?: string | null;
  /** The viewer's part in it; null when it is someone else's on the shared calendar. */
  yourRole?: "organiser" | "invited" | null;
}

export interface CalendarEventDraft {
  title: string;
  account: string;
  dayIndex: number;
  startHour: number;
  duration: number;
  kind: CalendarEventKind;
  attendees: number;
  invitees: string[];
  location: string;
  notes: string;
  /** Create a Google Calendar event with a Meet link (when Google is connected). */
  googleMeet: boolean;
  allDay: boolean;
  /** Book it in this Sync-up capsule ("" = none): everyone in it is invited. */
  roomId: string;
  /** How a new meeting repeats (ignored when editing one date). */
  repeat: RepeatRule;
}
