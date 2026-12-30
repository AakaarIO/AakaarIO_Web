"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Plus, X } from "lucide-react";
import { toast } from "sonner";

import { listTeam, updateEvent, type ApiCalendarEvent } from "@/features/calendar/api";
import { friendlyError } from "@/shared/lib/friendly-error";
import { cn } from "@/shared/lib/utils";

const field = "orion-glass-control h-10 w-full rounded-lg px-3 text-sm text-foreground outline-none focus:border-primary/45";
const two = (n: number) => String(n).padStart(2, "0");
/** A moment as the date and the time the person's own clock shows. */
const dayOf = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
const timeOf = (d: Date) => `${two(d.getHours())}:${two(d.getMinutes())}`;
const at = (day: string, time: string) => new Date(`${day}T${time}:00`);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Change a meeting that was made in the Calendar, outside any capsule: its
 * title, when it is, its notes and who is invited. The video link stays as it
 * is. For a repeating meeting only this date changes.
 */
export function CalendarMeetingEdit({ event, onClose }: { event: ApiCalendarEvent; onClose: () => void }) {
  const client = useQueryClient();
  const team = useQuery({ queryKey: ["orion", "calendar", "team"], queryFn: listTeam, staleTime: 60_000 }).data ?? [];
  const start = useMemo(() => new Date(event.start_at), [event.start_at]);
  const end = useMemo(() => new Date(event.end_at), [event.end_at]);
  const [title, setTitle] = useState(event.title);
  const [day, setDay] = useState(dayOf(start));
  const [from, setFrom] = useState(timeOf(start));
  const [to, setTo] = useState(timeOf(end));
  const [notes, setNotes] = useState(event.notes ?? "");
  const [invitees, setInvitees] = useState<string[]>(event.invitees);
  const [extra, setExtra] = useState("");

  const names = new Map(team.map((person) => [person.email.toLowerCase(), person.name]));
  const others = team.filter((person) => !invitees.includes(person.email.toLowerCase()));
  const allDay = Boolean(event.all_day);
  // A timed meeting ends on its own day; one that runs past midnight ends the next day.
  const span = (): [Date, Date] | null => {
    if (!day) return null;
    if (allDay) {
      const moved = at(day, "00:00").getTime() - at(dayOf(start), "00:00").getTime();
      return [new Date(start.getTime() + moved), new Date(end.getTime() + moved)];
    }
    if (!from || !to) return null;
    const [a, b] = [at(day, from), at(day, to)];
    if (b.getTime() <= a.getTime()) b.setDate(b.getDate() + 1);
    return [a, b];
  };
  const times = span();
  const tooLong = times ? times[1].getTime() - times[0].getTime() > 24 * 3_600_000 : false;
  const sameTime = times ? times[0].getTime() === start.getTime() && times[1].getTime() === end.getTime() : true;
  const samePeople = invitees.length === event.invitees.length && invitees.every((email) => event.invitees.includes(email));
  const changed = title.trim() !== event.title || notes.trim() !== (event.notes ?? "").trim() || !sameTime || !samePeople;

  const save = useMutation({
    mutationFn: () =>
      updateEvent(event.id, {
        title: title.trim(),
        kind: event.kind,
        account: event.account,
        location: event.location,
        notes: notes.trim() || null,
        start_at: times![0].toISOString(),
        end_at: times![1].toISOString(),
        invitees,
        google_meet: Boolean(event.meet_url),
        all_day: allDay,
      }),
    onSuccess: (saved) => {
      void client.invalidateQueries({ queryKey: ["orion", "syncup", "calendar-meetings"] });
      void client.invalidateQueries({ queryKey: ["orion", "meetings"] });
      void client.invalidateQueries({ queryKey: ["orion", "calendar", "event", event.id] });
      if (saved.warning) toast.warning(saved.warning);
      else toast.success(samePeople ? "Meeting saved" : "Meeting saved. People added or moved are told by email.");
      onClose();
    },
    onError: (error) => toast.error(friendlyError(error)),
  });

  function addTyped() {
    const email = extra.trim().toLowerCase();
    if (!email) return;
    if (!EMAIL.test(email)) return void toast.error("That doesn't look like an email address.");
    setInvitees((list) => (list.includes(email) ? list : [...list, email]));
    setExtra("");
  }
  const ready = Boolean(title.trim()) && Boolean(times) && !tooLong && changed && !save.isPending;

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-labelledby="meeting-edit-title">
      <form onSubmit={(e) => { e.preventDefault(); if (ready) save.mutate(); }} className="orion-solid flex max-h-[90dvh] w-full max-w-lg flex-col rounded-2xl shadow-floating">
        <header className="flex items-center justify-between border-b border-border px-5 py-4">
          <h2 id="meeting-edit-title" className="text-sm font-semibold text-foreground">Edit this meeting</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground hover:bg-foreground/5"><X className="h-4 w-4" /></button>
        </header>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
          <label className="block text-xs text-muted-foreground">Title<input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} required className={cn(field, "mt-1.5")} /></label>
          <div className={cn("grid gap-3", allDay ? "grid-cols-1" : "grid-cols-3")}>
            <label className="block text-xs text-muted-foreground">Date<input type="date" value={day} onChange={(e) => setDay(e.target.value)} required className={cn(field, "mt-1.5")} /></label>
            {allDay ? null : (
              <>
                <label className="block text-xs text-muted-foreground">Starts<input type="time" value={from} onChange={(e) => setFrom(e.target.value)} required className={cn(field, "mt-1.5")} /></label>
                <label className="block text-xs text-muted-foreground">Ends<input type="time" value={to} onChange={(e) => setTo(e.target.value)} required className={cn(field, "mt-1.5")} /></label>
              </>
            )}
          </div>
          {allDay ? <p className="text-xs text-muted-foreground">An all-day meeting. Its day can be moved here; to give it a time, open it in the Calendar.</p> : null}
          {tooLong ? <p role="alert" className="text-xs text-destructive">A meeting can last at most 24 hours.</p> : null}
          <fieldset>
            <legend className="text-xs text-muted-foreground">Invited · {invitees.length}</legend>
            {invitees.length ? (
              <ul className="mt-1.5 max-h-36 space-y-0.5 overflow-y-auto rounded-lg border border-border p-1.5">
                {invitees.map((email) => (
                  <li key={email} className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-sm">
                    <span className="min-w-0 truncate text-foreground">{names.get(email) ?? email}{names.has(email) ? <span className="ml-2 text-xs text-muted-foreground">{email}</span> : null}</span>
                    <button type="button" onClick={() => setInvitees((list) => list.filter((x) => x !== email))} className="shrink-0 text-xs text-muted-foreground hover:text-destructive">Take off</button>
                  </li>
                ))}
              </ul>
            ) : <p className="mt-1.5 text-xs text-muted-foreground">Nobody is invited yet.</p>}
          </fieldset>
          {others.length ? (
            <fieldset>
              <legend className="text-xs text-muted-foreground">Add people</legend>
              <ul className="mt-1.5 max-h-36 space-y-0.5 overflow-y-auto rounded-lg border border-border p-1.5">
                {others.map((person) => (
                  <li key={person.email}>
                    <button type="button" onClick={() => setInvitees((list) => [...list, person.email.toLowerCase()])} className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm text-foreground hover:bg-foreground/[0.04]">
                      <span className="min-w-0 truncate">{person.name}<span className="ml-2 text-xs text-muted-foreground">{person.email}</span></span>
                      <Plus className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            </fieldset>
          ) : null}
          <div className="flex gap-2">
            <input value={extra} onChange={(e) => setExtra(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addTyped(); } }} type="email" placeholder="Someone else's email" aria-label="Invite by email" className={field} />
            <button type="button" onClick={addTyped} className="orion-glass-control h-10 shrink-0 rounded-lg px-4 text-sm text-foreground">Add</button>
          </div>
          <label className="block text-xs text-muted-foreground">Notes<textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={5000} rows={3} className={cn(field, "mt-1.5 h-auto py-2")} /></label>
          <p className="text-xs text-muted-foreground">
            {event.series_id ? "This meeting repeats. Only this date changes. " : ""}
            {event.meet_url ? "The video link stays the same. " : ""}
            Everyone invited is told when the time changes.
          </p>
        </div>
        <footer className="flex justify-end gap-2 border-t border-border p-4">
          <button type="button" onClick={onClose} className="orion-glass-control h-10 rounded-lg px-4 text-sm text-foreground">Cancel</button>
          <button type="submit" disabled={!ready} className="orion-add-widget flex h-10 items-center gap-2 rounded-lg px-4 text-sm font-semibold disabled:opacity-50">
            {save.isPending ? <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}Save changes
          </button>
        </footer>
      </form>
    </div>
  );
}
