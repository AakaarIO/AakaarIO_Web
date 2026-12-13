"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { friendlyError } from "@/shared/lib/friendly-error";
import { useDebouncedValue } from "@/shared/hooks/use-debounced-value";

export type AutosaveStatus = "idle" | "saving" | "saved" | "error";

/**
 * Save a form by itself shortly after the user stops typing. The first value
 * counts as already saved; nothing is sent while `enabled` is false (e.g. the
 * form has an error). Pair with <AutosaveIndicator status={status} />.
 */
export function useAutosave<T>({
  value,
  save,
  enabled = true,
  delay = 800,
  failMessage = "Couldn't save your changes. We'll try again when you edit.",
  toastOnError = true,
}: {
  value: T;
  save: (value: T) => Promise<unknown>;
  enabled?: boolean;
  delay?: number;
  failMessage?: string;
  /** Turn off when `save` already reports its own errors (e.g. an optimistic mutation). */
  toastOnError?: boolean;
}) {
  const [status, setStatus] = useState<AutosaveStatus>("idle");
  const debounced = useDebouncedValue(value, delay);
  const lastSaved = useRef(JSON.stringify(value));
  const saveRef = useRef(save);
  const latest = useRef({ value, enabled });
  useEffect(() => {
    saveRef.current = save;
    latest.current = { value, enabled };
  });

  // closing the form inside the debounce window still saves the last edit
  useEffect(
    () => () => {
      const { value: last, enabled: ok } = latest.current;
      const serialized = JSON.stringify(last);
      if (ok && serialized !== lastSaved.current) {
        lastSaved.current = serialized;
        void saveRef.current(last).catch(() => undefined);
      }
    },
    [],
  );

  useEffect(() => {
    const serialized = JSON.stringify(debounced);
    if (!enabled || serialized === lastSaved.current) return;
    let cancelled = false;
    setStatus("saving");
    saveRef
      .current(debounced)
      .then(() => {
        lastSaved.current = serialized;
        if (!cancelled) setStatus("saved");
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setStatus("error");
        if (toastOnError) toast.error(friendlyError(error, failMessage));
      });
    return () => {
      cancelled = true;
    };
  }, [debounced, enabled, failMessage, toastOnError]);

  return { status };
}
