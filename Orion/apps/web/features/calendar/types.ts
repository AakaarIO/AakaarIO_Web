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
  /** Set for events saved through the API. */
  startAt?: string;
  meetUrl?: string | null;
  googleLink?: string | null;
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
}
