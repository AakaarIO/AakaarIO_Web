import { AlertCircle, Check, Loader2 } from "lucide-react";

import type { AutosaveStatus } from "@/shared/hooks/use-autosave";
import { cn } from "@/shared/lib/utils";

/** "Saving…" / "Saved" next to a form that saves itself. */
export function AutosaveIndicator({ status, className }: { status: AutosaveStatus; className?: string }) {
  return (
    <span aria-live="polite" className={cn("inline-flex min-h-5 items-center gap-1.5 text-xs text-muted-foreground", className)}>
      {status === "saving" ? (
        <>
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> Saving…
        </>
      ) : status === "saved" ? (
        <>
          <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" /> Saved
        </>
      ) : status === "error" ? (
        <span className="flex items-center gap-1.5 text-destructive">
          <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" /> Not saved
        </span>
      ) : (
        "Changes save automatically"
      )}
    </span>
  );
}
