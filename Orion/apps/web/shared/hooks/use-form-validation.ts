"use client";

import { useCallback, useMemo, useState } from "react";

/**
 * Inline validation in the order people expect: a field stays quiet until it
 * is left (blur) or the form is submitted; from then on its message updates
 * while typing, so it disappears the moment the value is fixed.
 *
 *   const v = useFormValidation(draft, { name: required("a name"), email });
 *   <input {...v.field("name")} />  <FieldError id={v.errorId("name")} message={v.error("name")} />
 *   onSubmit: if (!v.validateAll()) return;
 */

export type FieldRules<T> = { [K in keyof T]?: (value: T[K], all: T) => string | null };

export function useFormValidation<T extends object>(values: T, fieldRules: FieldRules<T>, formId = "form") {
  const [touched, setTouched] = useState<Partial<Record<keyof T, boolean>>>({});
  const [submitted, setSubmitted] = useState(false);

  const messages = useMemo(() => {
    const out: Partial<Record<keyof T, string>> = {};
    for (const key of Object.keys(fieldRules) as (keyof T)[]) {
      const message = fieldRules[key]?.(values[key], values);
      if (message) out[key] = message;
    }
    return out;
  }, [values, fieldRules]);

  const error = useCallback(
    (key: keyof T) => (submitted || touched[key] ? messages[key] : undefined),
    [messages, submitted, touched],
  );
  const errorId = (key: keyof T) => `${formId}-${String(key)}-error`;

  /** Props for the input: marks it touched on blur and wires up the message for screen readers. */
  const field = (key: keyof T) => {
    const message = error(key);
    return {
      name: String(key),
      onBlur: () => setTouched((current) => (current[key] ? current : { ...current, [key]: true })),
      "aria-invalid": message ? true : undefined,
      "aria-describedby": message ? errorId(key) : undefined,
    };
  };

  /** Show every message; true when the form is fine. Focuses the first problem. */
  const validateAll = () => {
    setSubmitted(true);
    const first = (Object.keys(messages) as (keyof T)[])[0];
    if (first !== undefined && typeof document !== "undefined") {
      document.querySelector<HTMLElement>(`[aria-describedby="${errorId(first)}"], [name="${String(first)}"]`)?.focus();
    }
    return first === undefined;
  };

  const reset = () => {
    setTouched({});
    setSubmitted(false);
  };

  return { error, errorId, field, validateAll, reset, isValid: Object.keys(messages).length === 0, messages };
}
