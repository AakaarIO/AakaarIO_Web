import { type ReactNode, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, CalendarDays, ChevronLeft, ChevronRight, ChevronUp, MoreVertical, Plus } from "lucide-react";
import { cn } from "@/shared/lib/utils";
import { addDays, dayKey, mondayOf } from "@/shared/lib/timezone";
import { eventKindMeta } from "../constants/events";
import type { GoogleStatus } from "../api";
import type { CalendarEventKind, CalendarView } from "../types";
import { AvatarStack, type CalendarPlatform, PlatformIcon, platformMeta, platforms } from "./people";

const kinds = Object.keys(eventKindMeta) as CalendarEventKind[];

/** One person's numbers for the week in view (events they made or are invited to). */
export interface YourEvents {
  week: number;
  /** Everything on the shared calendar that week, theirs or not. */
  onCalendar: number;
  /** null when today is not in the week being viewed. */
  today: number | null;
  organised: number;
  invited: number;
  hours: string;
  /** `now`: it has begun and not ended. */
  next: { title: string; when: string; day: Date; now: boolean } | null;
}

function Stat({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div title={hint} className="rounded-xl border border-border/60 bg-foreground/[0.03] px-3 py-2">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-0.5 text-lg font-semibold tabular-nums leading-6 text-foreground">{value}</p>
    </div>
  );
}

/** The person's own count, at the top of the panel. */
function YourEventsCard({
  yours,
  weekLabel,
  onlyMine,
  onToggleMine,
  onOpenDay,
}: {
  yours: YourEvents;
  weekLabel: string;
  onlyMine: boolean;
  onToggleMine: () => void;
  onOpenDay: (day: Date) => void;
}) {
  return (
    <section aria-label="Your events" className="rounded-2xl border border-border/70 bg-foreground/[0.02] p-3">
      <header className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-foreground">Your events</h3>
        <span className="truncate text-xs text-muted-foreground">{weekLabel}</span>
      </header>
      <div className="mt-2.5 flex items-end gap-2">
        <span className="text-3xl font-semibold tabular-nums leading-none text-foreground">{yours.week}</span>
        <span className="pb-0.5 text-xs text-muted-foreground">
          {yours.week === 1 ? "event" : "events"} for you · {yours.onCalendar} on the calendar
        </span>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Stat label="Today" value={yours.today ?? "—"} hint={yours.today === null ? "Today isn't in the week you're looking at" : undefined} />
        <Stat label="Booked" value={yours.hours} hint="Time in your events this week (all-day ones not counted)" />
        <Stat label="You organise" value={yours.organised} />
        <Stat label="Invited to" value={yours.invited} />
      </div>
      {yours.next ? (
        <button
          type="button"
          onClick={() => onOpenDay(yours.next!.day)}
          className="mt-2.5 flex w-full items-center gap-2 rounded-xl border border-primary/25 bg-primary/[0.06] px-3 py-2 text-left transition hover:bg-primary/[0.1]"
        >
          <span className="min-w-0 flex-1">
            <span className="block text-xs text-muted-foreground">{yours.next.now ? yours.next.when : `Next up · ${yours.next.when}`}</span>
            <span className="block truncate text-sm font-medium text-foreground">{yours.next.title}</span>
          </span>
          <ArrowRight className="h-4 w-4 shrink-0 text-primary" />
        </button>
      ) : (
        <p className="mt-2.5 text-xs text-muted-foreground">Nothing else coming up for you.</p>
      )}
      <label className="mt-2.5 flex cursor-pointer items-center gap-2 text-xs text-foreground">
        <input type="checkbox" checked={onlyMine} onChange={onToggleMine} className="h-3.5 w-3.5 accent-[var(--c-main,#ff6b00)]" />
        Show only my events
      </label>
    </section>
  );
}

/** A month of wall dates, Monday first like the grid, with the shown week marked. */
function MonthPicker({
  anchor,
  selected,
  weekStart,
  view,
  todayKey,
  onPick,
  onMonth,
}: {
  anchor: Date;
  selected: Date;
  weekStart: Date;
  view: CalendarView;
  todayKey: string;
  onPick: (day: Date) => void;
  onMonth: (firstOfMonth: Date) => void;
}) {
  // Wall dates (see shared/lib/timezone): read with the UTC getters.
  const first = new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth(), 1));
  const start = mondayOf(first);
  const cells = Array.from({ length: 42 }, (_, index) => addDays(start, index));
  const weeks = Array.from({ length: 6 }, (_, row) => cells.slice(row * 7, row * 7 + 7));
  const label = first.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
  const shownWeek = dayKey(weekStart);
  const step = (months: number) => onMonth(new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + months, 1)));
  return (
    <section className="rounded-2xl border border-border/70 bg-foreground/[0.02] p-2.5">
      <header className="flex items-center justify-between rounded-xl bg-foreground/[0.04] p-1">
        <button type="button" aria-label="Previous month" onClick={() => step(-1)} className="grid h-7 w-7 place-items-center rounded-lg border border-border/70 bg-popover text-muted-foreground transition hover:text-foreground">
          <ChevronLeft className="h-4 w-4" />
        </button>
        <h3 className="text-sm font-semibold text-foreground">{label}</h3>
        <button type="button" aria-label="Next month" onClick={() => step(1)} className="grid h-7 w-7 place-items-center rounded-lg border border-border/70 bg-popover text-muted-foreground transition hover:text-foreground">
          <ChevronRight className="h-4 w-4" />
        </button>
      </header>
      <div className="mt-2 grid grid-cols-7 text-center">
        {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((day) => (
          <span key={day} className="py-1.5 text-xs font-medium text-muted-foreground">
            {day}
          </span>
        ))}
      </div>
      <div className="space-y-0.5">
        {weeks.map((week) => {
          const isShownWeek = view === "week" && dayKey(week[0]) === shownWeek;
          return (
            <div key={dayKey(week[0])} className={cn("grid grid-cols-7 rounded-full", isShownWeek && "bg-foreground/[0.06]")}>
              {week.map((day) => {
                const key = dayKey(day);
                const inMonth = day.getUTCMonth() === first.getUTCMonth();
                const isSelected = key === dayKey(selected);
                const isToday = key === todayKey;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => onPick(day)}
                    aria-label={day.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" })}
                    aria-current={isToday ? "date" : undefined}
                    className={cn(
                      "mx-auto my-0.5 grid h-8 w-8 place-items-center rounded-full text-xs tabular-nums transition",
                      isSelected
                        ? "bg-primary font-semibold text-primary-foreground shadow-[0_6px_16px_-6px_var(--c-main,#ff6b00)]"
                        : isToday
                          ? "font-semibold text-primary ring-1 ring-primary/60"
                          : inMonth
                            ? "text-foreground hover:bg-foreground/[0.08]"
                            : "text-muted-foreground/45 hover:bg-foreground/[0.05]",
                    )}
                  >
                    {day.getUTCDate()}
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: { label: string; onClick: () => void };
  children: ReactNode;
}) {
  const [open, setOpen] = useState(true);
  return (
    <section className="border-t border-border/70 pt-3">
      <header className="flex items-center justify-between">
        <h3 className="text-xs font-semibold text-foreground">{title}</h3>
        <div className="flex items-center gap-1">
          {action ? (
            <button type="button" aria-label={action.label} title={action.label} onClick={action.onClick} className="grid h-6 w-6 place-items-center rounded-md border border-border/70 text-muted-foreground transition hover:text-foreground">
              <Plus className="h-3.5 w-3.5" />
            </button>
          ) : null}
          <button
            type="button"
            aria-label={open ? `Hide ${title}` : `Show ${title}`}
            aria-expanded={open}
            onClick={() => setOpen((value) => !value)}
            className="grid h-6 w-6 place-items-center rounded-md border border-border/70 text-muted-foreground transition hover:text-foreground"
          >
            <ChevronUp className={cn("h-3.5 w-3.5 transition-transform", !open && "rotate-180")} />
          </button>
        </div>
      </header>
      {open ? <div className="mt-2 space-y-1">{children}</div> : null}
    </section>
  );
}

function CheckRow({
  checked,
  onToggle,
  icon,
  label,
  hint,
  count,
}: {
  checked: boolean;
  onToggle: () => void;
  icon: ReactNode;
  label: string;
  hint?: string;
  count: number;
}) {
  return (
    <label title={hint} className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-border/60 bg-foreground/[0.025] px-2.5 py-2 text-sm text-foreground transition hover:bg-foreground/[0.05]">
      <input type="checkbox" checked={checked} onChange={onToggle} className="h-3.5 w-3.5 shrink-0 accent-[var(--c-main,#ff6b00)]" />
      <span className="grid w-4 shrink-0 place-items-center">{icon}</span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{count}</span>
    </label>
  );
}

export function CalendarSidebar({
  anchor,
  selected,
  weekStart,
  view,
  todayKey,
  zoneLabel,
  onPick,
  onMonth,
  kindCounts,
  visibleKinds,
  onToggleKind,
  platformCounts,
  visiblePlatforms,
  onTogglePlatform,
  google,
  onConnectGoogle,
  onDisconnectGoogle,
  team,
  onCreate,
  yours,
  weekLabel,
  onlyMine,
  onToggleMine,
}: {
  anchor: Date;
  selected: Date;
  weekStart: Date;
  view: CalendarView;
  todayKey: string;
  zoneLabel: string;
  onPick: (day: Date) => void;
  onMonth: (firstOfMonth: Date) => void;
  kindCounts: Record<CalendarEventKind, number>;
  visibleKinds: Set<CalendarEventKind>;
  onToggleKind: (kind: CalendarEventKind) => void;
  platformCounts: Record<CalendarPlatform, number>;
  visiblePlatforms: Set<CalendarPlatform>;
  onTogglePlatform: (platform: CalendarPlatform) => void;
  google: GoogleStatus | null;
  onConnectGoogle: () => void;
  onDisconnectGoogle: () => void;
  team: string[];
  onCreate: () => void;
  yours: YourEvents;
  weekLabel: string;
  onlyMine: boolean;
  onToggleMine: () => void;
}) {
  const googleOk = Boolean(google?.connected && google.status !== "error");
  return (
    // The bottom padding lets the last row scroll clear of the floating assistant button.
    <aside className="hidden min-h-0 w-[292px] shrink-0 flex-col border-l border-border/70 xl:flex">
      <header className="flex items-center gap-2.5 border-b border-border/70 px-4 py-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/15 text-primary">
          <CalendarDays className="h-[18px] w-[18px]" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-sm font-semibold text-foreground">Calendar</h1>
          <p className="truncate text-xs text-muted-foreground">Your schedule · {zoneLabel}</p>
        </div>
      </header>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3 pb-20 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <MonthPicker anchor={anchor} selected={selected} weekStart={weekStart} view={view} todayKey={todayKey} onPick={onPick} onMonth={onMonth} />
        <YourEventsCard yours={yours} weekLabel={weekLabel} onlyMine={onlyMine} onToggleMine={onToggleMine} onOpenDay={onPick} />
        <Section title="My calendars" action={{ label: "New event", onClick: onCreate }}>
          {kinds.map((kind) => (
            <CheckRow
              key={kind}
              checked={visibleKinds.has(kind)}
              onToggle={() => onToggleKind(kind)}
              icon={<span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: eventKindMeta[kind].color }} />}
              label={eventKindMeta[kind].label}
              count={kindCounts[kind]}
            />
          ))}
        </Section>
        <Section
          title="Platforms"
          action={google?.configured && !googleOk ? { label: "Connect Google Calendar", onClick: onConnectGoogle } : undefined}
        >
          {platforms.map((platform) => (
            <CheckRow
              key={platform}
              checked={visiblePlatforms.has(platform)}
              onToggle={() => onTogglePlatform(platform)}
              icon={<PlatformIcon platform={platform} />}
              label={platformMeta[platform].label}
              hint={platformMeta[platform].hint}
              count={platformCounts[platform]}
            />
          ))}
          <div className="flex items-center gap-2.5 px-1 pt-1.5">
            <Image src="/integrations/google.svg" alt="" width={16} height={16} className="h-4 w-4 shrink-0 object-contain" />
            <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
              {googleOk
                ? `Google Calendar · ${google?.account ?? "connected"}`
                : google?.connected
                  ? "Google Calendar needs reconnecting"
                  : google && !google.configured
                    ? "Google Calendar isn't set up on this server"
                    : "Google Calendar is off"}
            </span>
            {google?.configured ? (
              <button
                type="button"
                onClick={googleOk ? onDisconnectGoogle : onConnectGoogle}
                className={cn("shrink-0 text-xs transition", googleOk ? "text-muted-foreground hover:text-foreground" : "font-semibold text-primary hover:text-primary/80")}
              >
                {googleOk ? "Disconnect" : google.connected ? "Reconnect" : "Connect"}
              </button>
            ) : null}
          </div>
          {googleOk && google?.instant_join === false ? (
            <p className="px-1 text-xs text-muted-foreground">
              Invited people may still have to ask to join a Meet call.{" "}
              <button type="button" onClick={onConnectGoogle} className="font-semibold text-primary hover:text-primary/80">Reconnect Google</button>{" "}
              to let them straight in.
            </p>
          ) : null}
          {google?.connected && google.status === "error" && google.last_error ? (
            <p className="px-1 text-xs text-destructive">{google.last_error}</p>
          ) : null}
        </Section>
      </div>
      <footer className="flex items-center gap-2 border-t border-border/70 py-3 pl-4 pr-16">
        {team.length ? (
          <>
            <AvatarStack emails={team} max={4} />
            <span title="People you can invite" className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
              {team.length} {team.length === 1 ? "person" : "people"}
            </span>
          </>
        ) : (
          <span className="min-w-0 flex-1 text-xs text-muted-foreground">No one to invite yet</span>
        )}
        <Link href="/team" aria-label="Open Team" title="Open Team" className="grid h-7 w-7 shrink-0 place-items-center rounded-md border border-border/70 text-muted-foreground transition hover:text-foreground">
          <MoreVertical className="h-3.5 w-3.5" />
        </Link>
      </footer>
    </aside>
  );
}
