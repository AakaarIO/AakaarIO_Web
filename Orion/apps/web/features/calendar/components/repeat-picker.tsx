"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight, Repeat, X } from "lucide-react";
import { cn } from "@/shared/lib/utils";
import {
  REPEAT_MODES,
  WEEKDAY_LETTERS,
  WEEKDAY_NAMES,
  dateKey,
  keyDate,
  repeatDates,
  repeatProblem,
  shiftKey,
  shortDate,
  weekdayOf,
  type RepeatMode,
  type RepeatRule,
} from "../repeat";

const field = "orion-glass-control mt-1.5 h-10 w-full rounded-lg px-3 text-sm text-foreground outline-none";

/** How often a new meeting happens: once, every day, chosen weekdays, or picked dates. */
export function RepeatPicker({
  first,
  today,
  rule,
  onChange,
}: {
  /** The meeting's date ("2026-12-31"), from the Date field. */
  first: string;
  /** Today in the calendar's zone, to grey out the past when picking dates. */
  today: string;
  rule: RepeatRule;
  onChange: (rule: RepeatRule) => void;
}) {
  const dates = repeatDates(first, rule);
  const problem = repeatProblem(first, rule, dates);
  const setMode = (mode: RepeatMode) =>
    onChange({
      ...rule,
      mode,
      days: mode === "weekly" && rule.days.length === 0 ? [weekdayOf(first)] : rule.days,
      until: rule.until < first ? shiftKey(first, 27) : rule.until,
    });
  const toggleDay = (day: number) =>
    onChange({
      ...rule,
      days: rule.days.includes(day) ? rule.days.filter((d) => d !== day) : [...rule.days, day].sort(),
    });
  const toggleDate = (key: string) =>
    onChange({
      ...rule,
      dates: rule.dates.includes(key) ? rule.dates.filter((d) => d !== key) : [...rule.dates, key].sort(),
    });

  return (
    <div className="sm:col-span-2 rounded-xl border border-border/70 bg-foreground/[0.02] p-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <Repeat className="h-3.5 w-3.5" />
            Repeat
          </span>
          <select value={rule.mode} onChange={(e) => setMode(e.target.value as RepeatMode)} className={field}>
            {REPEAT_MODES.map((m) => (
              <option key={m.mode} value={m.mode}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
        {rule.mode === "daily" || rule.mode === "weekdays" || rule.mode === "weekly" ? (
          <label className="text-xs text-muted-foreground">
            Until
            <input
              type="date"
              value={rule.until}
              min={first}
              max={shiftKey(first, 365)}
              onChange={(e) => e.target.value && onChange({ ...rule, until: e.target.value })}
              className={field}
            />
          </label>
        ) : null}
      </div>

      {rule.mode === "weekly" ? (
        <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Days of the week">
          {WEEKDAY_LETTERS.map((letter, day) => {
            const on = rule.days.includes(day);
            return (
              <button
                key={day}
                type="button"
                aria-pressed={on}
                aria-label={WEEKDAY_NAMES[day]}
                title={WEEKDAY_NAMES[day]}
                onClick={() => toggleDay(day)}
                className={cn(
                  "grid h-8 w-8 place-items-center rounded-full border text-xs font-semibold transition",
                  on
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border text-muted-foreground hover:border-primary/50 hover:text-foreground",
                )}
              >
                {letter}
              </button>
            );
          })}
        </div>
      ) : null}

      {rule.mode === "dates" ? <DatePicker first={first} today={today} picked={rule.dates} onToggle={toggleDate} /> : null}

      {rule.mode !== "none" ? (
        <div className="mt-3 border-t border-border/60 pt-2.5">
          {problem ? (
            <p className="text-xs text-warning">{problem}</p>
          ) : (
            <>
              <p className="text-xs text-foreground">
                <span className="font-semibold">{dates.length} meetings</span>
                <span className="text-muted-foreground">
                  {" "}
                  · {shortDate(dates[0])} – {shortDate(dates.at(-1)!)}
                </span>
              </p>
              <div className="mt-2 flex max-h-[4.5rem] flex-wrap gap-1 overflow-y-auto">
                {dates.map((key) => (
                  <span
                    key={key}
                    className="inline-flex items-center gap-1 rounded-md bg-primary/10 px-1.5 py-0.5 text-[11px] tabular-nums text-primary"
                  >
                    {shortDate(key)}
                    {rule.mode === "dates" && key !== first ? (
                      <button type="button" aria-label={`Remove ${shortDate(key)}`} onClick={() => toggleDate(key)}>
                        <X className="h-3 w-3" />
                      </button>
                    ) : null}
                  </span>
                ))}
              </div>
              <p className="mt-2 text-[11px] text-muted-foreground">
                Each date is its own meeting: you can move or cancel one later without touching the rest. Invitees get one email listing every date.
              </p>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}

/** A month to click dates on; the meeting's own date is always in. */
function DatePicker({
  first,
  today,
  picked,
  onToggle,
}: {
  first: string;
  today: string;
  picked: string[];
  onToggle: (key: string) => void;
}) {
  const [month, setMonth] = useState(() => first.slice(0, 7));
  const start = keyDate(`${month}-01`);
  const lead = weekdayOf(`${month}-01`);
  const daysIn = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate();
  const cells = [...Array(lead).fill(null), ...Array.from({ length: daysIn }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`)];
  const step = (by: number) =>
    setMonth(dateKey(new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + by, 1))).slice(0, 7));
  const last = shiftKey(first, 365);
  return (
    <div className="mt-3 max-w-[18rem]">
      <div className="flex items-center justify-between">
        <button type="button" aria-label="Previous month" onClick={() => step(-1)} className="grid h-7 w-7 place-items-center rounded-md text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground">
          <ChevronLeft className="h-4 w-4" />
        </button>
        <span className="text-xs font-semibold text-foreground">
          {start.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })}
        </span>
        <button type="button" aria-label="Next month" onClick={() => step(1)} className="grid h-7 w-7 place-items-center rounded-md text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground">
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
      <div className="mt-1.5 grid grid-cols-7 gap-0.5 text-center">
        {WEEKDAY_LETTERS.map((l, i) => (
          <span key={i} className="py-1 text-[10px] font-medium text-muted-foreground/70">
            {l}
          </span>
        ))}
        {cells.map((key, i) => {
          if (!key) return <span key={`blank-${i}`} />;
          const isFirst = key === first;
          const on = isFirst || picked.includes(key);
          const off = (today && key < today) || key > last;
          return (
            <button
              key={key}
              type="button"
              disabled={isFirst || Boolean(off)}
              aria-pressed={on}
              aria-label={shortDate(key)}
              title={isFirst ? "The meeting's date (change it in Date above)" : undefined}
              onClick={() => onToggle(key)}
              className={cn(
                "grid h-8 place-items-center rounded-md text-xs tabular-nums transition",
                on ? "bg-primary font-semibold text-primary-foreground" : "text-foreground hover:bg-foreground/[0.07]",
                isFirst && "ring-2 ring-primary/40 ring-offset-1 ring-offset-transparent",
                off && !on && "cursor-not-allowed text-muted-foreground/35 hover:bg-transparent",
              )}
            >
              {Number(key.slice(8))}
            </button>
          );
        })}
      </div>
      <p className="mt-1.5 text-[11px] text-muted-foreground">Click dates to add or remove them.</p>
    </div>
  );
}
