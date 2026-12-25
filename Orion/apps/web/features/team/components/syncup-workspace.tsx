"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { BarChart3, CalendarClock, CalendarPlus, ChevronLeft, ChevronRight, ExternalLink, Lock, Pencil, Play, Plus, Repeat, Trash2, Users, Video, X } from "lucide-react";
import { toast } from "sonner";
import { InviteStatus } from "@/features/calendar/components/invite-status";
import { RepeatPicker } from "@/features/calendar/components/repeat-picker";
import { defaultRule, repeatDates, repeatProblem } from "@/features/calendar/repeat";

import { Avatar, AvatarFallback } from "@/shared/components/ui/avatar";
import { cn, getInitials } from "@/shared/lib/utils";
import {
  useMeetingMutations,
  useMeetings,
  useMeetingsBetween,
  usePeople,
  useRoomMutations,
  useRooms,
  useTeams,
  useVideoApps,
  type Meeting,
  type Person,
  type Room,
  type RoomAccess,
  type Team,
} from "../api";
import { CalendarMeetings } from "./calendar-meetings";
import { MeetingLobby } from "./meeting-lobby";
import { PeoplePicker } from "./people-picker";
import { defaultVideo, VIDEO_LABEL, VideoAppsBar, VideoPicker, type VideoChoice } from "./video";
import { useConfirm } from "@/shared/components/ui/confirm-dialog";
import { EmptyState } from "@/shared/components/ui/empty-state";
import { FieldError } from "@/shared/components/ui/field-error";
import { useFormValidation } from "@/shared/hooks/use-form-validation";
import { maxLength, required, rules } from "@/shared/lib/validators";
import { type BarPoint, Gauge, InsightCard, PillBars, PillTabs, StatCard, TargetBar } from "@/shared/components/insights";
import { readScoped, writeScoped } from "@/shared/lib/session-scope";

const field = "orion-glass-control mt-1.5 h-10 w-full rounded-lg px-3 text-sm text-foreground outline-none aria-[invalid]:border-destructive/60";
const CAPSULE_RULES = { name: rules(required("a name for the capsule"), maxLength(80, "The name")) };
const DURATIONS = [15, 30, 45, 60, 90, 120];

/** "Wed, 1 Jan, 10:00", with the year when it isn't this year (QA ORN-37). */
const when = (iso: string) => {
  const at = new Date(iso);
  const otherYear = at.getFullYear() !== new Date().getFullYear();
  return at.toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", ...(otherYear ? { year: "numeric" } : {}), hour: "2-digit", minute: "2-digit" });
};
const MEETING_TABS = [
  { label: "Schedule", value: "schedule" },
  { label: "Upcoming", value: "upcoming" },
  { label: "Past", value: "past" },
] as const;
/** "Fri, 25 Dec" and "23:00": the next meeting's day as the headline, its time beside the title. */
const dayOf = (iso: string) => new Date(iso).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
const countMeetings = (n: number) => `${n.toLocaleString()} ${n === 1 ? "meeting" : "meetings"}`;
const plainNumber = (n: number) => n.toLocaleString();
const errorText = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback);

function Dialog({ title, intro, onClose, onSubmit, saving, submitLabel, children }: {
  title: string; intro: string; onClose: () => void; onSubmit: (e: FormEvent) => void; saving: boolean; submitLabel: string; children: ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4" role="dialog" aria-modal="true" aria-labelledby="syncup-dialog-title">
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-black/70 backdrop-blur-sm" />
      <form onSubmit={onSubmit} className="neon-panel relative z-10 flex max-h-[calc(100dvh-2rem)] w-full max-w-xl flex-col rounded-2xl p-5 shadow-floating">
        <header className="flex items-start justify-between gap-3">
          <div>
            <h2 id="syncup-dialog-title" className="text-base font-semibold text-foreground">{title}</h2>
            <p className="mt-1 text-xs text-muted-foreground">{intro}</p>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="grid h-8 w-8 place-items-center text-muted-foreground"><X className="h-4 w-4" /></button>
        </header>
        <div className="mt-5 min-h-0 space-y-4 overflow-y-auto pr-1">{children}</div>
        <footer className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg border border-border px-4 py-2 text-xs text-muted-foreground">Cancel</button>
          <button type="submit" disabled={saving} className="orion-add-widget rounded-lg px-4 py-2 text-xs font-semibold disabled:opacity-60">{saving ? "Saving…" : submitLabel}</button>
        </footer>
      </form>
    </div>
  );
}

function RoomDialog({ room, teams, people, defaultTeamId, onClose, onSaved }: {
  room: Room | null; teams: Team[]; people: Person[]; defaultTeamId: string | null; onClose: () => void; onSaved: (room: Room) => void;
}) {
  const { create, update } = useRoomMutations();
  const [name, setName] = useState(room?.name ?? "");
  const [description, setDescription] = useState(room?.description ?? "");
  const [teamId, setTeamId] = useState<string>(room?.team?.id ?? defaultTeamId ?? "");
  const [access, setAccess] = useState<RoomAccess>(room?.access ?? (defaultTeamId ? "team" : "members"));
  const [members, setMembers] = useState<string[]>(room?.access === "members" ? room.members.map((m) => m.id) : []);
  const team = teams.find((t) => t.id === teamId) ?? null;
  const v = useFormValidation({ name }, CAPSULE_RULES, "capsule");

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!v.validateAll()) return;
    if (access === "team" && !team) return toast.error("Pick the team this capsule is for");
    if (access === "members" && members.length === 0) return toast.error("Pick at least one person");
    const body = { name: name.trim(), description: description.trim() || null, team_id: team?.id ?? null, access, member_ids: access === "members" ? members : [] };
    if (room) {
      // shows at once; a failed save rolls back with its own toast
      update.mutate({ id: room.id, ...body }, { onSuccess: () => toast.success("Capsule updated") });
      onSaved({ ...room, ...body });
      return;
    }
    try {
      const saved = await create.mutateAsync(body);
      toast.success("Capsule created");
      onSaved(saved);
    } catch (error) {
      toast.error(errorText(error, "Couldn't save the capsule"));
    }
  }

  return (
    <Dialog title={room ? "Edit capsule" : "New Sync-up capsule"} intro="A capsule is where a group meets. Only people with access see it and its meetings."
      onClose={onClose} onSubmit={submit} saving={create.isPending || update.isPending} submitLabel={room ? "Save changes" : "Create capsule"}>
      <label className="block text-xs text-muted-foreground">Capsule name
        <input autoFocus value={name} onChange={(e) => setName(e.target.value)} {...v.field("name")} placeholder="e.g. Sales weekly" className={field} />
        <FieldError id={v.errorId("name")} message={v.error("name")} />
      </label>
      <label className="block text-xs text-muted-foreground">Purpose <span className="opacity-70">(optional)</span>
        <textarea value={description} maxLength={2000} onChange={(e) => setDescription(e.target.value)} className="orion-glass-control mt-1.5 min-h-16 w-full resize-none rounded-lg p-3 text-sm text-foreground outline-none" />
      </label>
      <label className="block text-xs text-muted-foreground">Team <span className="opacity-70">(optional)</span>
        <select value={teamId} onChange={(e) => { setTeamId(e.target.value); if (!e.target.value) setAccess("members"); }} className={field}>
          <option value="">No team</option>
          {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </label>
      <fieldset>
        <legend className="text-xs text-muted-foreground">Who can join</legend>
        <div className="mt-1.5 grid gap-2 sm:grid-cols-2">
          {([["team", "Full team", team ? `Everyone in ${team.name}, now and later` : "Pick a team first"], ["members", "Selected people", "Only the people you choose"]] as const).map(([value, label, hint]) => (
            <button key={value} type="button" role="radio" aria-checked={access === value} disabled={value === "team" && !team} onClick={() => setAccess(value)}
              className={cn("orion-glass-control rounded-lg p-3 text-left disabled:cursor-not-allowed disabled:opacity-50", access === value && "border-primary/60 bg-primary/10")}>
              <span className="flex items-center gap-2 text-xs font-medium text-foreground">{value === "team" ? <Users className="h-3.5 w-3.5" aria-hidden="true" /> : <Lock className="h-3.5 w-3.5" aria-hidden="true" />}{label}</span>
              <span className="mt-1 block text-xs text-muted-foreground">{hint}</span>
            </button>
          ))}
        </div>
      </fieldset>
      {access === "members" ? (
        <div>
          {team ? (
            <button type="button" onClick={() => setMembers([...new Set([...members, ...team.members.map((m) => m.id)])])} className="mb-2 text-xs text-primary">
              + Add the whole {team.name} team ({team.members.length})
            </button>
          ) : null}
          <PeoplePicker people={people} selected={members} onChange={setMembers} label="Members" />
        </div>
      ) : null}
    </Dialog>
  );
}

const pad = (n: number) => String(n).padStart(2, "0");
const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const clock = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });

/** Where a new booking starts: the next whole hour today, 10:00 on a later day. */
function localParts(iso?: string, day?: string) {
  if (!iso && day && day !== dayKey(new Date())) return { date: day, time: "10:00" };
  const d = iso ? new Date(iso) : new Date(Date.now() + 60 * 60 * 1000);
  if (!iso) d.setMinutes(0, 0, 0);
  return { date: dayKey(d), time: `${pad(d.getHours())}:${pad(d.getMinutes())}` };
}

function startOfWeek(d: Date) {
  const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  return monday;
}

const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const longDay = (d: Date) => d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });

/** The capsule's week: one column a day, bookings in time order, a "+" to book. */
function WeekSchedule({ room, onBook, onOpen }: { room: Room; onBook: (day: string) => void; onOpen: (meeting: Meeting) => void }) {
  const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date()));
  const query = useMeetingsBetween(room.id, weekStart, addDays(weekStart, 7));
  // "now" lives in state (ticking each minute) so rendering stays pure
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const today = dayKey(new Date(now));
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const byDay = new Map<string, Meeting[]>();
  for (const m of query.data ?? []) {
    const key = dayKey(new Date(m.start_at));
    byDay.set(key, [...(byDay.get(key) ?? []), m]);
  }
  const short = { day: "numeric", month: "short" } as const;
  const label = `${weekStart.toLocaleDateString(undefined, short)} – ${addDays(weekStart, 6).toLocaleDateString(undefined, { ...short, year: "numeric" })}`;
  const booked = (query.data ?? []).length;
  const nav = "orion-glass-control grid h-7 w-7 place-items-center rounded-lg text-muted-foreground hover:text-foreground";

  return (
    <div className="mt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => setWeekStart(addDays(weekStart, -7))} aria-label="Previous week" className={nav}><ChevronLeft className="h-3.5 w-3.5" /></button>
          <button type="button" onClick={() => setWeekStart(startOfWeek(new Date()))} className="orion-glass-control h-7 rounded-lg px-3 text-xs text-foreground">This week</button>
          <button type="button" onClick={() => setWeekStart(addDays(weekStart, 7))} aria-label="Next week" className={nav}><ChevronRight className="h-3.5 w-3.5" /></button>
          <h3 className="ml-2 text-xs font-medium text-foreground" aria-live="polite">{label}</h3>
        </div>
        <p className="text-xs text-muted-foreground">{query.isLoading ? "Loading…" : `${booked} ${booked === 1 ? "booking" : "bookings"} · one meeting at a time`}</p>
      </div>
      {query.isError ? (
        <p role="alert" className="mt-4 text-xs text-muted-foreground">{errorText(query.error, "Couldn't load the schedule.")}</p>
      ) : (
        <ol className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-7" aria-busy={query.isLoading}>
          {days.map((day) => {
            const key = dayKey(day);
            const past = key < today;
            const items = byDay.get(key) ?? [];
            return (
              <li key={key} className={cn("orion-glass-control flex min-h-36 flex-col rounded-xl p-2.5", key === today && "ring-1 ring-primary/60", past && "opacity-60")}>
                <div className="flex items-center justify-between">
                  <span className="text-xs uppercase tracking-wide text-muted-foreground">
                    {day.toLocaleDateString(undefined, { weekday: "short" })} <b className={cn("ml-0.5 text-xs", key === today ? "text-primary" : "text-foreground")}>{day.getDate()}</b>
                  </span>
                  {!past ? (
                    <button type="button" onClick={() => onBook(key)} aria-label={`Book ${room.name} on ${longDay(day)}`}
                      className="grid h-6 w-6 place-items-center rounded-md text-muted-foreground hover:bg-primary/10 hover:text-primary"><Plus className="h-3.5 w-3.5" /></button>
                  ) : null}
                </div>
                <ul className="mt-2 flex-1 space-y-1.5">
                  {items.map((m) => (
                    <li key={m.id}>
                      <button type="button" onClick={() => onOpen(m)} disabled={!m.can_edit || +new Date(m.end_at) < now}
                        className="w-full rounded-lg border border-primary/25 bg-primary/10 px-2 py-1.5 text-left transition enabled:hover:border-primary/60 disabled:cursor-default">
                        <span className="flex items-center gap-1 text-xs font-semibold text-primary">
                          {m.all_day ? "All day" : `${clock(m.start_at)}–${clock(m.end_at)}`}
                          {m.meet_url ? <Video className="h-3 w-3" aria-label="Has a Meet link" /> : null}
                          {m.series_id ? <Repeat className="h-3 w-3" aria-label="Repeats" /> : null}
                        </span>
                        <span className="block truncate text-xs text-foreground">{m.title}</span>
                        <span className="block text-xs text-muted-foreground">{m.invitees.length} invited</span>
                      </button>
                    </li>
                  ))}
                </ul>
                {items.length === 0 ? <p className="mt-auto pt-2 text-center text-xs text-muted-foreground">{past ? "—" : "Free all day"}</p> : null}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

function MeetingDialog({ room, meeting, day, onClose }: { room: Room; meeting: Meeting | null; day?: string; onClose: () => void }) {
  const { schedule, reschedule, cancelFollowing } = useMeetingMutations(room.id);
  const confirm = useConfirm();
  const start = localParts(meeting?.start_at, day);
  const [title, setTitle] = useState(meeting?.title ?? `${room.name} sync`);
  const [agenda, setAgenda] = useState(meeting?.agenda ?? "");
  const [date, setDate] = useState(start.date);
  const [time, setTime] = useState(start.time);
  const [minutes, setMinutes] = useState(meeting ? Math.round((+new Date(meeting.end_at) - +new Date(meeting.start_at)) / 60000) : 30);
  const invited = new Set(meeting?.invitees ?? []);
  const everyoneInvited = !meeting || room.members.every((m) => invited.has(m.email.toLowerCase()));
  const [everyone, setEveryone] = useState(everyoneInvited);
  const [attendees, setAttendees] = useState<string[]>(everyoneInvited ? room.members.map((m) => m.id) : room.members.filter((m) => invited.has(m.email.toLowerCase())).map((m) => m.id));
  const apps = useVideoApps();
  const [video, setVideo] = useState<VideoChoice>(meeting ? meeting.video ?? "none" : defaultVideo(apps.zoom, apps.google));
  const [videoUrl, setVideoUrl] = useState(meeting?.video === "link" ? meeting.meet_url ?? "" : "");
  const [allDay, setAllDay] = useState(Boolean(meeting?.all_day));
  const [repeat, setRepeat] = useState(() => defaultRule(start.date));
  const keys = meeting ? [date] : repeatDates(date, repeat);
  const repeatIssue = meeting ? null : repeatProblem(date, repeat, keys);
  /** Local start and end of the meeting on one date. */
  const spanOn = (key: string): [Date, Date] => {
    if (allDay) {
      const from = new Date(`${key}T00:00`);
      return [from, new Date(from.getFullYear(), from.getMonth(), from.getDate() + 1)];
    }
    const from = new Date(`${key}T${time}`);
    return [from, new Date(+from + minutes * 60000)];
  };
  async function cancelLater() {
    if (!meeting) return;
    if (!(await confirm({ title: "Cancel this and later dates?", description: "This date and every later date of the repeating meeting are cancelled. Everyone invited gets one email.", confirmLabel: "Cancel dates", cancelLabel: "Keep them" }))) return;
    cancelFollowing.mutate(meeting.id, {
      onSuccess: () => toast.success("Dates cancelled"),
      onError: (error) => toast.error(errorText(error, "Couldn't cancel the dates")),
    });
    onClose();
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (repeatIssue) return toast.error(repeatIssue);
    const [begins, ends] = spanOn(keys[0] ?? date);
    if (Number.isNaN(+begins)) return toast.error("Pick a date and time");
    // an invitation is for later; moving a past meeting only to a time ahead
    if (begins.getTime() < Date.now() - 5 * 60_000 && (!meeting || begins.getTime() !== new Date(meeting.start_at).getTime())) return toast.error("Pick a future time. That one has already passed.");
    if (!everyone && attendees.length === 0) return toast.error("Pick at least one attendee");
    if (video === "link" && !/^https:\/\/\S+$/i.test(videoUrl.trim())) return toast.error("Paste the meeting's https:// link");
    const body = {
      title: title.trim() || `${room.name} sync`,
      agenda: agenda.trim() || null,
      start_at: begins.toISOString(),
      end_at: ends.toISOString(),
      attendee_ids: everyone ? null : attendees,
      video,
      video_url: video === "link" ? videoUrl.trim() : null,
      all_day: allDay,
      ...(keys.length > 1
        ? { repeats: keys.slice(1).map((key) => { const [from, to] = spanOn(key); return { start_at: from.toISOString(), end_at: to.toISOString() }; }) }
        : {}),
    };
    if (meeting) {
      // shows at once; a failed save rolls back with its own toast
      reschedule.mutate({ id: meeting.id, ...body }, {
        onSuccess: (saved) => (saved.warning ? toast.warning(saved.warning) : toast.success("Meeting updated")),
      });
      onClose();
      return;
    }
    try {
      const saved = await schedule.mutateAsync(body);
      const many = (saved.count ?? 1) > 1 ? `${saved.count} meetings scheduled` : null;
      if (saved.warning) toast.warning(many ? `${many}. ${saved.warning}` : saved.warning);
      else if (many) toast.success(many);
      else toast.success(saved.meet_url && saved.video ? (saved.video === "link" ? "Meeting scheduled with your link" : `Meeting scheduled with a ${VIDEO_LABEL[saved.video]} link`) : "Meeting scheduled");
      onClose();
    } catch (error) {
      toast.error(errorText(error, "Couldn't save the meeting"));
    }
  }

  return (
    <Dialog title={meeting ? "Edit meeting" : "Schedule a meeting"} intro={`In ${room.name}. Everyone you pick from this capsule gets an email with a calendar invite and an alert in ORION.`}
      onClose={onClose} onSubmit={submit} saving={schedule.isPending || reschedule.isPending} submitLabel={meeting ? "Save changes" : keys.length > 1 && !repeatIssue ? `Schedule ${keys.length} meetings` : "Schedule"}>
      <label className="block text-xs text-muted-foreground">Title
        <input autoFocus value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} className={field} />
      </label>
      <div className={cn("grid gap-3", !allDay && "sm:grid-cols-3")}>
        <div className="block text-xs text-muted-foreground">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="meeting-date">Date</label>
            <label className="flex cursor-pointer items-center gap-1.5 text-foreground">
              <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} className="accent-[hsl(var(--primary))]" />
              All day
            </label>
          </div>
          <input id="meeting-date" type="date" value={date} min={new Date().toLocaleDateString("en-CA")} onChange={(e) => setDate(e.target.value)} className={field} />
        </div>
        {allDay ? null : (
          <>
            <label className="block text-xs text-muted-foreground">Start<input type="time" value={time} onChange={(e) => setTime(e.target.value)} className={field} /></label>
            <label className="block text-xs text-muted-foreground">Length
              <select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} className={field}>
                {[...new Set([...DURATIONS, minutes])].sort((a, b) => a - b).map((m) => <option key={m} value={m}>{m < 60 ? `${m} min` : `${m / 60} h`}</option>)}
              </select>
            </label>
          </>
        )}
      </div>
      {!meeting ? (
        <RepeatPicker first={date} today={new Date().toLocaleDateString("en-CA")} rule={repeat} onChange={setRepeat} />
      ) : meeting.series_id ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 bg-foreground/[0.02] px-3 py-2 text-xs text-muted-foreground">
          <span className="flex items-center gap-2"><Repeat className="h-3.5 w-3.5 shrink-0 text-primary" />Part of a repeating meeting. Changes apply to this date only.</span>
          <button type="button" onClick={cancelLater} className="text-red-400 underline-offset-2 hover:underline">Cancel this and later dates</button>
        </div>
      ) : null}
      <label className="block text-xs text-muted-foreground">Agenda <span className="opacity-70">(optional)</span>
        <textarea value={agenda} maxLength={5000} onChange={(e) => setAgenda(e.target.value)} className="orion-glass-control mt-1.5 min-h-20 w-full resize-none rounded-lg p-3 text-sm text-foreground outline-none" />
      </label>
      <fieldset>
        <legend className="text-xs text-muted-foreground">Attendees</legend>
        <label className="mt-1.5 flex items-center gap-2 text-xs text-foreground">
          <input type="checkbox" checked={everyone} onChange={(e) => setEveryone(e.target.checked)} className="accent-[hsl(var(--primary))]" />
          Everyone in the capsule ({room.members.length})
        </label>
        {!everyone ? <div className="mt-2"><PeoplePicker people={room.members} selected={attendees} onChange={setAttendees} label="Attendees" /></div> : null}
      </fieldset>
      <VideoPicker value={video} onChange={setVideo} url={videoUrl} onUrl={setVideoUrl} zoom={apps.zoom} google={apps.google} />
    </Dialog>
  );
}

function MeetingRow({ meeting, past, onOpen, onEdit, onCancel }: { meeting: Meeting; past: boolean; onOpen: () => void; onEdit: () => void; onCancel: () => void }) {
  const [showInvites, setShowInvites] = useState(false);
  return (
    <li className="orion-glass-control flex flex-wrap items-center gap-3 rounded-xl p-3">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary"><CalendarClock className="h-4 w-4" aria-hidden="true" /></span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-xs font-medium text-foreground">{meeting.title}</span>
        <span className="block text-xs text-muted-foreground">{meeting.all_day ? `${new Date(meeting.start_at).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })} · All day` : when(meeting.start_at)}{meeting.series_id ? " · Repeats" : ""} · {meeting.can_edit && meeting.invitees.length ? <button type="button" onClick={() => setShowInvites((v) => !v)} aria-expanded={showInvites} className="underline-offset-2 hover:text-foreground hover:underline">{meeting.invitees.length} invited</button> : `${meeting.invitees.length} invited`}{meeting.video ? ` · ${VIDEO_LABEL[meeting.video]}` : ""}{meeting.synced_to_google ? " · on Google Calendar" : ""}</span>
      </span>
      <span className="flex items-center gap-1">
        {!past ? (
          <button type="button" onClick={onOpen} className="orion-add-widget flex h-7 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold"><Play className="h-3.5 w-3.5" aria-hidden="true" />Start</button>
        ) : null}
        {meeting.google_html_link ? (
          <a href={meeting.google_html_link} target="_blank" rel="noopener noreferrer" aria-label={`Open ${meeting.title} in Google Calendar`} className="grid h-7 w-7 place-items-center rounded-lg text-muted-foreground hover:text-foreground"><ExternalLink className="h-3.5 w-3.5" /></a>
        ) : null}
        {meeting.can_edit && !past ? (
          <>
            <button type="button" onClick={onEdit} aria-label={`Edit ${meeting.title}`} className="grid h-7 w-7 place-items-center rounded-lg text-muted-foreground hover:text-foreground"><Pencil className="h-3.5 w-3.5" /></button>
            <button type="button" onClick={onCancel} aria-label={`Cancel ${meeting.title}`} className="grid h-7 w-7 place-items-center rounded-lg text-muted-foreground hover:text-red-400"><Trash2 className="h-3.5 w-3.5" /></button>
          </>
        ) : null}
      </span>
      {showInvites ? <InviteStatus eventId={meeting.id} className="w-full" /> : null}
    </li>
  );
}

function RoomDetail({ room, focusId, onFocus, onEdit, onDeleted }: {
  room: Room; focusId: string | null; onFocus: (meetingId: string | null) => void; onEdit: () => void; onDeleted: () => void;
}) {
  const confirm = useConfirm();
  const [tab, setTab] = useState<"schedule" | "upcoming" | "past">("schedule");
  const meetingsQuery = useMeetings(tab === "schedule" ? null : room.id, tab === "past" ? "past" : "upcoming");
  const [bookDay, setBookDay] = useState<string | undefined>(undefined);
  const focusQuery = useMeetings(focusId ? room.id : null, "upcoming");
  const focused = focusId ? (focusQuery.data ?? []).find((m) => m.id === focusId) : undefined;
  const { cancel } = useMeetingMutations(room.id);
  const { remove } = useRoomMutations();
  const [editing, setEditing] = useState<Meeting | null | undefined>(undefined);
  const book = (day?: string) => {
    setBookDay(day);
    setEditing(null);
  };

  async function cancelMeeting(meeting: Meeting) {
    if (!(await confirm({ title: `Cancel “${meeting.title}”?`, description: "Everyone invited gets an email that it's cancelled.", confirmLabel: "Cancel meeting", cancelLabel: "Keep it" }))) return;
    cancel.mutate(meeting.id, { onSuccess: () => toast.success("Meeting cancelled") });
  }
  async function deleteRoom() {
    if (!(await confirm({ title: `Delete “${room.name}”?`, description: "Its meetings are cancelled and invitees are told.", confirmLabel: "Delete capsule" }))) return;
    remove.mutate(room.id, { onSuccess: () => toast.success("Capsule deleted") });
    onDeleted();
  }

  return (
    <section className="neon-panel min-w-0 rounded-2xl p-4" aria-labelledby="room-title">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="room-title" className="truncate text-base font-semibold text-foreground">{room.name}</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {room.access === "team" && room.team ? `Full team · ${room.team.name}` : `${room.members.length} selected ${room.members.length === 1 ? "person" : "people"}${room.team ? ` · ${room.team.name}` : ""}`}
          </p>
          {room.description ? <p className="mt-2 text-xs text-muted-foreground">{room.description}</p> : null}
        </div>
        <div className="flex gap-2">
          {room.can_manage ? (
            <>
              <button type="button" onClick={onEdit} className="orion-glass-control flex h-8 items-center gap-2 rounded-lg px-3 text-xs"><Pencil className="h-3.5 w-3.5" aria-hidden="true" />Edit capsule</button>
              <button type="button" onClick={deleteRoom} aria-label={`Delete ${room.name}`} className="orion-glass-control grid h-8 w-8 place-items-center rounded-lg text-muted-foreground hover:text-red-400"><Trash2 className="h-3.5 w-3.5" /></button>
            </>
          ) : null}
          <button type="button" onClick={() => setEditing(null)} className="orion-add-widget flex h-8 items-center gap-2 rounded-lg px-4 text-xs font-semibold"><CalendarPlus className="h-3.5 w-3.5" aria-hidden="true" />Schedule meeting</button>
        </div>
      </header>

      <ul className="mt-4 flex flex-wrap gap-1.5" aria-label="Capsule members">
        {room.members.map((m) => (
          <li key={m.id} className="flex items-center gap-1.5 rounded-full border border-border bg-foreground/[0.03] py-0.5 pl-0.5 pr-2.5">
            <Avatar className="h-5 w-5"><AvatarFallback className="text-xs">{getInitials(m.name)}</AvatarFallback></Avatar>
            <span className="text-xs text-foreground">{m.name}</span>
          </li>
        ))}
      </ul>

      {focusId ? (
        focusQuery.isLoading ? (
          <div className="orion-glass-control mt-4 h-48 animate-pulse rounded-2xl" aria-busy="true" />
        ) : focused ? (
          <MeetingLobby room={room} meeting={focused} onBack={() => onFocus(null)} onEdit={() => { setBookDay(undefined); setEditing(focused); }} />
        ) : (
          <div className="mt-4 rounded-2xl border border-border p-4 text-center">
            <p className="text-xs text-foreground">This meeting has ended or was cancelled.</p>
            <button type="button" onClick={() => onFocus(null)} className="mt-2 text-xs text-primary">Back to {room.name}</button>
          </div>
        )
      ) : (
      <>
      <div className="mt-5">
        <PillTabs tabs={MEETING_TABS} value={tab} onChange={setTab} label="Meetings" />
      </div>
      {tab === "schedule" ? (
        <WeekSchedule room={room} onBook={book} onOpen={(m) => onFocus(m.id)} />
      ) : meetingsQuery.isLoading ? (
        <div className="mt-3 space-y-2" aria-busy="true">{[0, 1].map((i) => <div key={i} className="orion-glass-control h-14 animate-pulse rounded-xl" />)}</div>
      ) : meetingsQuery.isError ? (
        <p role="alert" className="mt-4 text-xs text-muted-foreground">{errorText(meetingsQuery.error, "Couldn't load meetings.")}</p>
      ) : (meetingsQuery.data ?? []).length === 0 ? (
        <EmptyState variant="inline" icon={CalendarPlus} title={tab === "upcoming" ? "Nothing scheduled" : "No past meetings yet"}
          description={tab === "upcoming" ? "Schedule the first meeting for this capsule." : "Meetings show up here once they have happened."}
          action={tab === "upcoming" ? { label: "Schedule meeting", icon: CalendarPlus, onClick: () => setEditing(null) } : { label: "See the week", onClick: () => setTab("schedule") }} />
      ) : (
        <ul className="mt-3 space-y-2">
          {(meetingsQuery.data ?? []).map((m) => <MeetingRow key={m.id} meeting={m} past={tab === "past"} onOpen={() => onFocus(m.id)} onEdit={() => setEditing(m)} onCancel={() => cancelMeeting(m)} />)}
        </ul>
      )}
      </>
      )}
      {editing !== undefined ? <MeetingDialog room={room} meeting={editing} day={bookDay} onClose={() => { setEditing(undefined); setBookDay(undefined); }} /> : null}
    </section>
  );
}

export function SyncUpWorkspace() {
  const params = useSearchParams();
  const teamFilter = params.get("team");
  const roomsQuery = useRooms();
  const teams = useTeams().data ?? [];
  const people = usePeople().data ?? [];
  const router = useRouter();
  const capsuleParam = params.get("capsule");
  const meetingParam = params.get("meeting");
  const apps = useVideoApps();
  const [editing, setEditing] = useState<Room | null | undefined>(undefined);
  // the URL is the selection, so a meeting can be linked to and started from anywhere
  const go = (capsule: string | null, meeting?: string | null) => {
    const q = new URLSearchParams();
    if (teamFilter) q.set("team", teamFilter);
    if (capsule) q.set("capsule", capsule);
    if (meeting) q.set("meeting", meeting);
    router.push(`/sync-up${q.size ? `?${q}` : ""}`);
  };

  const allRooms = roomsQuery.data ?? [];
  const rooms = teamFilter ? allRooms.filter((r) => r.team?.id === teamFilter) : allRooms;
  // a room that disappears (deleted, access removed) falls back to the first one
  const selected = rooms.find((r) => r.id === capsuleParam) ?? rooms[0] ?? null;
  const focusId = selected && selected.id === capsuleParam ? meetingParam : null;
  const filteredTeam = teams.find((t) => t.id === teamFilter) ?? null;

  // The page's numbers, from the capsules this person can open.
  const upcomingTotal = rooms.reduce((sum, r) => sum + r.upcoming, 0);
  const scheduled = rooms.filter((r) => r.upcoming > 0).length;
  const teamCapsules = rooms.filter((r) => r.access !== "members").length;
  const everyone = new Set(rooms.flatMap((r) => r.members.map((m) => m.id))).size;
  const next = rooms
    .filter((r) => r.next_meeting)
    .toSorted((a, b) => a.next_meeting!.start_at.localeCompare(b.next_meeting!.start_at))[0];
  const busiest = rooms.toSorted((a, b) => b.upcoming - a.upcoming).slice(0, 12);
  const bars = busiest.map<BarPoint>((r) => ({ label: r.name, title: r.name, value: r.upcoming, note: r.team ? r.team.name : "No team" }));
  // The charts need something to compare: at least two capsules and a meeting
  // ahead. Until then they would be an empty box above the schedule.
  const chartable = rooms.length >= 2 && upcomingTotal > 0;
  // They can also be put away: this is a working page first.
  const [showInsights, setShowInsights] = useState(() => readScoped("syncup-insights", true));
  function toggleInsights() {
    setShowInsights((shown) => {
      writeScoped("syncup-insights", !shown);
      return !shown;
    });
  }

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">Sync-up</h1>
          <p className="mt-1 text-sm text-muted-foreground">Meeting capsules for your teams. Each capsule decides who can join; only they see its meetings.</p>
        </div>
        <div className="flex items-center gap-2">
          {chartable ? (
            <button type="button" onClick={toggleInsights} aria-pressed={showInsights} title={showInsights ? "Hide the charts" : "Show the charts"} className="orion-glass-control flex h-10 items-center gap-2 rounded-xl px-3.5 text-sm font-medium text-foreground"><BarChart3 className="h-4 w-4 text-muted-foreground" />{showInsights ? "Hide insights" : "Show insights"}</button>
          ) : null}
          <button type="button" onClick={() => setEditing(null)} className="orion-add-widget flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold text-primary-foreground transition hover:brightness-110 active:scale-[0.98]"><Plus className="h-4 w-4" />New capsule</button>
        </div>
      </header>
      <VideoAppsBar zoom={apps.zoom} google={apps.google} onChanged={apps.refetch} />
      {filteredTeam ? (
        <p className="text-xs text-muted-foreground">Showing capsules for <b className="text-foreground">{filteredTeam.name}</b> · <a href="?" className="text-primary">Show all capsules</a></p>
      ) : null}

      {roomsQuery.isLoading ? (
        <div className="grid gap-3 lg:grid-cols-[300px_minmax(0,1fr)]" aria-busy="true">
          <div className="neon-panel h-64 animate-pulse rounded-2xl" /><div className="neon-panel h-64 animate-pulse rounded-2xl" />
        </div>
      ) : roomsQuery.isError ? (
        <div role="alert" className="neon-panel rounded-2xl p-4 text-center text-xs text-muted-foreground">
          {errorText(roomsQuery.error, "Couldn't load capsules.")}
          <button type="button" onClick={() => roomsQuery.refetch()} className="ml-2 text-primary">Try again</button>
        </div>
      ) : rooms.length === 0 ? (
        <EmptyState icon={Video} title="No capsules you can join yet" description="Create a capsule for a team, or for a few people, and schedule meetings in it."
          action={{ label: "New capsule", onClick: () => setEditing(null) }} />
      ) : (
        <>
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Sync-up numbers">
          <StatCard icon={Video} label="Capsules" value={rooms.length.toLocaleString()} caption={`${teamCapsules} for a full team · ${rooms.length - teamCapsules} for chosen people`} info="The capsules you can open. Others may exist that you are not in." />
          <StatCard icon={CalendarClock} label="Upcoming meetings" value={upcomingTotal.toLocaleString()} caption={scheduled === rooms.length ? "Every capsule has one" : `${rooms.length - scheduled} ${rooms.length - scheduled === 1 ? "capsule has" : "capsules have"} none`} info="Meetings scheduled from now on, across your capsules." />
          <StatCard icon={CalendarPlus} label="Next meeting" value={next?.next_meeting ? dayOf(next.next_meeting.start_at) : "—"} caption={next?.next_meeting ? `${timeOf(next.next_meeting.start_at)} · ${next.next_meeting.title} · ${next.name}` : "Nothing scheduled"} info="The soonest meeting in any of your capsules. Click to open it." onClick={next?.next_meeting ? () => go(next.id, next.next_meeting!.id) : undefined} />
          <StatCard icon={Users} label="People" value={everyone.toLocaleString()} caption={`across ${rooms.length} ${rooms.length === 1 ? "capsule" : "capsules"}`} info="Different people who are in at least one of your capsules." />
        </section>

        {chartable && showInsights ? (
          <section className="grid gap-4 xl:grid-cols-[minmax(0,2.2fr)_minmax(300px,1fr)]" aria-label="Sync-up insights">
            <InsightCard title="Upcoming by capsule" subtitle={rooms.length > busiest.length ? `The ${busiest.length} busiest of ${rooms.length} capsules` : "Meetings scheduled from now on"}>
              <PillBars data={bars} format={countMeetings} tickFormat={plainNumber} height={236} ariaLabel="Upcoming meetings by capsule" onSelect={(_, index) => go(busiest[index].id)} empty="No meetings are scheduled yet. Pick a capsule and schedule one." />
            </InsightCard>
            <InsightCard title="Coverage" subtitle="Capsules with a meeting ahead" bodyClassName="flex flex-col justify-between gap-5 px-5 pb-5 pt-2">
              <Gauge share={rooms.length ? scheduled / rooms.length : null} value={`${Math.round((100 * scheduled) / Math.max(rooms.length, 1))}%`} label={`${scheduled} of ${rooms.length} scheduled`} />
              <TargetBar label="Full-team capsules" value={teamCapsules.toLocaleString()} targetLabel="All capsules" target={rooms.length.toLocaleString()} share={rooms.length ? teamCapsules / rooms.length : null} />
            </InsightCard>
          </section>
        ) : null}

        <div className="grid gap-4 lg:grid-cols-[300px_minmax(0,1fr)]">
          <ul className="space-y-2" aria-label="Capsules">
            {rooms.map((r) => (
              <li key={r.id}>
                <button type="button" aria-current={selected?.id === r.id} onClick={() => go(r.id)}
                  className={cn("neon-panel w-full rounded-2xl p-3.5 text-left transition", selected?.id === r.id ? "ring-1 ring-primary/60" : "hover:ring-1 hover:ring-border")}>
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-semibold text-foreground">{r.name}</span>
                    {r.access === "members" ? <Lock className="h-3 w-3 shrink-0 text-muted-foreground" aria-label="Selected people only" /> : <Users className="h-3 w-3 shrink-0 text-muted-foreground" aria-label="Full team" />}
                  </span>
                  <span className="mt-1 block truncate text-xs text-muted-foreground">{r.team ? r.team.name : "No team"} · {r.members.length} {r.members.length === 1 ? "person" : "people"}</span>
                  <span className="mt-1 block truncate text-xs text-primary/90">{r.next_meeting ? `Next: ${when(r.next_meeting.start_at)}` : "No meeting scheduled"}</span>
                </button>
              </li>
            ))}
          </ul>
          {selected ? <RoomDetail key={selected.id} room={selected} focusId={focusId} onFocus={(id) => go(selected.id, id)} onEdit={() => setEditing(selected)} onDeleted={() => go(null)} /> : null}
        </div>
        </>
      )}

      {teamFilter ? null : <CalendarMeetings />}

      {editing !== undefined ? (
        <RoomDialog room={editing} teams={teams} people={people} defaultTeamId={editing ? null : teamFilter}
          onClose={() => setEditing(undefined)} onSaved={(room) => { setEditing(undefined); go(room.id); }} />
      ) : null}
    </div>
  );
}
