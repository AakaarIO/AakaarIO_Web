/**
 * Wall-clock time in a named IANA zone, independent of the browser's zone.
 *
 * A "wall" Date is a plain container whose UTC fields hold the wall-clock
 * reading in the zone (year, month, day, hour, minute). Do day arithmetic on
 * it with the UTC getters/setters and format it with `timeZone: "UTC"`; turn
 * it back into a real instant with `instantOf`.
 */

export const DEFAULT_TIME_ZONE = "Asia/Kolkata";

export function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || DEFAULT_TIME_ZONE;
  } catch {
    return DEFAULT_TIME_ZONE;
  }
}

let preferred: string | null = null;

/** Remember the signed-in person's zone for plain (non-hook) helpers. */
export function setPreferredTimeZone(name: string | null | undefined) {
  preferred = name && isTimeZone(name) ? name : null;
}

/** The person's zone once known, else this browser's. */
export function preferredTimeZone(): string {
  return preferred ?? browserTimeZone();
}

/** "2026-12-31": today in the person's zone. */
export function todayIn(tz = preferredTimeZone()): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: tz });
}

export function isTimeZone(name: string | null | undefined): name is string {
  if (!name) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: name });
    return true;
  } catch {
    return false;
  }
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function partsFormatter(tz: string) {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    formatters.set(tz, f);
  }
  return f;
}

/** The wall-clock reading of `instant` in `tz`, as a wall Date. */
export function wallOf(instant: Date, tz: string): Date {
  const p: Record<string, number> = {};
  for (const { type, value } of partsFormatter(tz).formatToParts(instant)) {
    if (type !== "literal") p[type] = Number(value);
  }
  return new Date(
    Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second, instant.getUTCMilliseconds()),
  );
}

/** The real instant a wall Date in `tz` stands for (DST gaps move forward). */
export function instantOf(wall: Date, tz: string): Date {
  const target = wall.getTime();
  const offset = (at: number) => wallOf(new Date(at), tz).getTime() - at;
  const first = target - offset(target);
  const second = target - offset(first);
  if (first === second || wallOf(new Date(second), tz).getTime() === target) return new Date(second);
  if (wallOf(new Date(first), tz).getTime() === target) return new Date(first);
  // The wall time doesn't exist (clocks jumped forward): use the later reading.
  return new Date(Math.max(first, second));
}

/** Wall Date at midnight of the wall day containing `wall`. */
export function startOfDay(wall: Date): Date {
  return new Date(Date.UTC(wall.getUTCFullYear(), wall.getUTCMonth(), wall.getUTCDate()));
}

export function addDays(wall: Date, days: number): Date {
  const d = new Date(wall);
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

/** Monday 00:00 of the week containing the wall day. */
export function mondayOf(wall: Date): Date {
  const d = startOfDay(wall);
  return addDays(d, -((d.getUTCDay() + 6) % 7));
}

/** "2026-12-31" for a wall Date. */
export function dayKey(wall: Date): string {
  return wall.toISOString().slice(0, 10);
}

/** Whole days from `a` to `b` (both wall Dates). */
export function daysBetween(a: Date, b: Date): number {
  return Math.round((startOfDay(b).getTime() - startOfDay(a).getTime()) / 86_400_000);
}

/** "GMT+5:30", "GMT-4" ... for the zone at `instant`. */
export function offsetLabel(tz: string, instant = new Date()): string {
  try {
    const part = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "shortOffset" })
      .formatToParts(instant)
      .find((p) => p.type === "timeZoneName");
    return part?.value ?? tz;
  } catch {
    return tz;
  }
}

/** Every zone the browser knows, for a picker (falls back to a short list). */
export function allTimeZones(): string[] {
  const intl = Intl as unknown as { supportedValuesOf?: (key: string) => string[] };
  const list = intl.supportedValuesOf?.("timeZone") ?? [];
  const extra = ["UTC", DEFAULT_TIME_ZONE, browserTimeZone()];
  return [...new Set([...list, ...extra])].sort();
}
