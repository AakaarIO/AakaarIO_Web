"use client";

import { AlertTriangle } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { friendlyError } from "@/shared/lib/friendly-error";
import { cn } from "@/shared/lib/utils";

/**
 * Destructive-action protection.
 *
 *   const confirm = useConfirm();
 *   if (!(await confirm({ title: "Delete this team?", confirmLabel: "Delete" }))) return;
 *
 *   undoToast({ message: "Rule deleted", commit: () => remove.mutateAsync(id), onUndo: restoreRow });
 */

export interface ConfirmOptions {
  title: string;
  description?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Red confirm button. Default true: this is for destructive actions. */
  destructive?: boolean;
}

type Pending = ConfirmOptions & { resolve: (ok: boolean) => void };

const ConfirmContext = createContext<((options: ConfirmOptions) => Promise<boolean>) | null>(null);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<Pending | null>(null);
  const confirm = useCallback(
    (options: ConfirmOptions) =>
      new Promise<boolean>((resolve) => {
        setPending((current) => {
          current?.resolve(false);
          return { ...options, resolve };
        });
      }),
    [],
  );
  const close = (ok: boolean) => {
    pending?.resolve(ok);
    setPending(null);
  };
  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {pending ? <ConfirmDialog {...pending} onClose={close} /> : null}
    </ConfirmContext.Provider>
  );
}

/** Ask before doing something that can't be undone. Resolves true on confirm. */
export function useConfirm() {
  const confirm = useContext(ConfirmContext);
  if (!confirm) throw new Error("useConfirm needs a <ConfirmProvider> above it");
  return confirm;
}

export function ConfirmDialog({
  title,
  description,
  confirmLabel = "Delete",
  cancelLabel = "Cancel",
  destructive = true,
  onClose,
}: ConfirmOptions & { onClose: (ok: boolean) => void }) {
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    // the safe choice has focus, so a stray Enter never deletes anything
    cancelRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeRef.current(false);
      } else if (event.key === "Tab" && dialogRef.current) {
        // keep focus inside the dialog
        const items = dialogRef.current.querySelectorAll<HTMLElement>("button");
        const first = items[0];
        const last = items[items.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => {
      window.removeEventListener("keydown", onKey, { capture: true });
      previous?.focus?.();
    };
  }, []);

  return (
    <div className="fixed inset-0 z-[70] grid place-items-center p-4">
      <div className="absolute inset-0 bg-surface-overlay backdrop-blur-sm" onClick={() => onClose(false)} aria-hidden="true" />
      <div
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        className="relative w-full max-w-sm rounded-xl border border-border bg-card p-5 shadow-floating"
      >
        <div className="flex gap-3">
          {destructive ? (
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-destructive/10 text-destructive">
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            </span>
          ) : null}
          <div className="min-w-0">
            <h2 id={titleId} className="text-sm font-semibold text-foreground">{title}</h2>
            {description ? (
              <div id={descriptionId} className="mt-1 text-xs leading-relaxed text-muted-foreground">{description}</div>
            ) : null}
          </div>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button
            ref={cancelRef}
            type="button"
            onClick={() => onClose(false)}
            className="h-8 rounded-lg border border-border px-3 text-xs text-foreground hover:bg-foreground/[0.05]"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={() => onClose(true)}
            className={cn(
              "h-8 rounded-lg px-3 text-xs font-semibold",
              destructive ? "bg-destructive text-white hover:bg-destructive/90" : "bg-primary text-primary-foreground hover:bg-primary/90",
            )}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Delete with a grace period: the item disappears now (do that before calling,
 * or in `onStart`), a toast offers Undo, and `commit` runs only once the toast
 * times out. Undo calls `onUndo`; a failed commit calls `onUndo` too and shows
 * a friendly error.
 */
export function undoToast({
  message,
  commit,
  onUndo,
  duration = 5000,
  failMessage = "Couldn't delete that. It has been put back.",
}: {
  message: string;
  commit: () => Promise<unknown> | unknown;
  onUndo?: () => void;
  duration?: number;
  failMessage?: string;
}) {
  let undone = false;
  let done = false;
  const run = async () => {
    if (undone || done) return;
    done = true;
    try {
      await commit();
    } catch (error) {
      onUndo?.();
      toast.error(friendlyError(error, failMessage));
    }
  };
  // run even if the page is left before the toast closes
  const timer = window.setTimeout(run, duration);
  const flush = () => { window.clearTimeout(timer); void run(); };
  window.addEventListener("pagehide", flush, { once: true });
  toast(message, {
    duration,
    action: {
      label: "Undo",
      onClick: () => {
        if (done) return;
        undone = true;
        window.clearTimeout(timer);
        window.removeEventListener("pagehide", flush);
        onUndo?.();
      },
    },
  });
}
