/**
 * Repeating meetings. A rule turns the meeting's first date into the list of
 * dates it happens on; each date is saved as its own event (one series).
 *
 * Dates are day keys ("2026-12-31") in the calendar's time zone.
 */

export type RepeatMode = "none" | "daily" | "weekdays" | "weekly" | "dates";

export interface RepeatRule {
  mode: RepeatMode;
  /** Last day of a daily / weekdays / weekly series (inclusive). */
  until: string;
  /** For "weekly": the days it happens on, 0 = Monday … 6 = Sunday. */
  days: number[];
  /** For "dates": the dates picked besides the first. */
  dates: string[];
}

/** The most dates one series can have (the API allows the same). */
export const MAX_DATES = 60;
/** How far past its first date a series may run. */
export const MAX_SPAN_DAYS = 365;

export const REPEAT_MODES: { mode: RepeatMode; label: string }[] = [
  { mode: "none", label: "Does not repeat" },
  { mode: "daily", label: "Every day" },
  { mode: "weekdays", label: "Every weekday (Mon – Fri)" },
  { mode: "weekly", label: "On chosen days of the week" },
  { mode: "dates", label: "On dates I pick" },
];

export const WEEKDAY_LETTERS = ["M", "T", "W", "T", "F", "S", "S"];
export const WEEKDAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

const DAY_MS = 86_400_000;

export const keyDate = (key: string) => new Date(`${key}T00:00:00Z`);
export const dateKey = (d: Date) => d.toISOString().slice(0, 10);
export const shiftKey = (key: string, days: number) => dateKey(new Date(keyDate(key).getTime() + days * DAY_MS));
/** 0 = Monday … 6 = Sunday. */
export const weekdayOf = (key: string) => (keyDate(key).getUTCDay() + 6) % 7;

export function defaultRule(first: string): RepeatRule {
  return { mode: "none", until: shiftKey(first, 27), days: [weekdayOf(first)], dates: [] };
}

/**
 * Every date of the series, first included, sorted. Stops one past MAX_DATES
 * so a too-long rule can be reported without building a huge list.
 */
export function repeatDates(first: string, rule: RepeatRule): string[] {
  if (rule.mode === "none") return [first];
  if (rule.mode === "dates") {
    return [...new Set([first, ...rule.dates])].sort();
  }
  const last = rule.until && rule.until >= first ? rule.until : first;
  const out: string[] = [];
  for (let key = first; key <= last && out.length <= MAX_DATES; key = shiftKey(key, 1)) {
    const day = weekdayOf(key);
    if (rule.mode === "daily" || (rule.mode === "weekdays" && day < 5) || (rule.mode === "weekly" && rule.days.includes(day))) {
      out.push(key);
    }
  }
  return out;
}

/** Why the rule can't be saved, or null when it can. */
export function repeatProblem(first: string, rule: RepeatRule, dates: string[]): string | null {
  if (rule.mode === "none") return null;
  if (rule.mode === "weekly" && rule.days.length === 0) return "Pick at least one day of the week.";
  if (rule.mode !== "dates" && rule.until < first) return "The end date is before the first date.";
  if (dates.length === 0) return "None of those days fall between the first date and the end date.";
  if (dates.length > MAX_DATES) return `That's more than ${MAX_DATES} dates. Pick an earlier end date.`;
  const span = (keyDate(dates.at(-1)!).getTime() - keyDate(dates[0]).getTime()) / DAY_MS;
  if (span > MAX_SPAN_DAYS) return "A repeating meeting can run for at most a year.";
  return null;
}

/** "Mon, 5 Jan" */
export function shortDate(key: string) {
  return keyDate(key).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}
