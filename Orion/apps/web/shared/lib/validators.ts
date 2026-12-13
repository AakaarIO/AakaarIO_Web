/**
 * Plain-words validators for forms. Each returns a message, or null when the
 * value is fine. Combine them with `rules(...)`.
 */

export type Validator<V = string> = (value: V) => string | null;

const text = (value: unknown) => (value == null ? "" : String(value)).trim();

export const required =
  (label: string): Validator<unknown> =>
  (value) =>
    text(value) ? null : `Please enter ${label}.`;

export const email: Validator<unknown> = (value) =>
  !text(value) || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(text(value))
    ? null
    : "That doesn't look like an email address. Check for a missing @ or dot.";

export const url: Validator<unknown> = (value) => {
  const v = text(value);
  if (!v) return null;
  try {
    const parsed = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`);
    return parsed.hostname.includes(".") ? null : "Enter a web address like example.com.";
  } catch {
    return "Enter a web address like example.com.";
  }
};

export const phone: Validator<unknown> = (value) => {
  const v = text(value);
  return !v || (/^[+()\d\s.-]+$/.test(v) && v.replace(/\D/g, "").length >= 7)
    ? null
    : "Enter a phone number with at least 7 digits.";
};

export const maxLength =
  (max: number, label = "This"): Validator<unknown> =>
  (value) =>
    text(value).length > max ? `${label} can be at most ${max} characters (now ${text(value).length}).` : null;

export const numberBetween =
  (min: number, max: number, label = "This"): Validator<unknown> =>
  (value) => {
    if (value === "" || value == null) return null;
    const n = Number(value);
    if (Number.isNaN(n)) return `${label} must be a number.`;
    if (n < min || n > max) return `${label} must be between ${min.toLocaleString()} and ${max.toLocaleString()}.`;
    return null;
  };

/** Run validators in order and return the first message. */
export const rules =
  <V>(...checks: Validator<V>[]): Validator<V> =>
  (value) => {
    for (const check of checks) {
      const message = check(value);
      if (message) return message;
    }
    return null;
  };
