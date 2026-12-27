"use client";

import { toast } from "sonner";
import { usePreferences, useSetPreference, type Category } from "@/features/people/api";
import { friendlyError } from "@/shared/lib/friendly-error";
import { cn } from "@/shared/lib/utils";
import { CATEGORY } from "./note-row";

const WHAT: Record<Category, string> = {
  task: "Assigned to you, changed, completed, sent back or overdue",
  leave: "Your requests, and requests waiting for your approval",
  meeting: "Invitations, changes, cancellations and 15-minute reminders",
  attendance: "A receipt each time you punch in or out, with the time and place",
  team: "Leave, attendance and finished or overdue work of people you manage",
  automation: "An automation you saved (or any, for Admins and Owners) failed, was switched off, or is working again",
};

const ORDER: Category[] = ["task", "leave", "meeting", "attendance", "team", "automation"];

/** Email on or off per kind. Notifications always appear in ORION either way. */
export function EmailPreferences() {
  const prefs = usePreferences();
  const set = useSetPreference();
  const shown = ORDER.filter((c) => c !== "team" || prefs.data?.manages_people);

  return (
    <div className="space-y-2.5">
      {shown.map((c) => {
        const on = prefs.data?.email[c] ?? true;
        const meta = CATEGORY[c];
        return (
          <div key={c} className="flex items-center justify-between gap-4 rounded-xl border border-border/60 p-3.5">
            <div className="flex min-w-0 items-start gap-3">
              <span className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-xl", meta.tone)}>
                <meta.icon className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-medium">{meta.label}</p>
                <p className="text-xs text-muted-foreground">{WHAT[c]}</p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={on}
              aria-label={`Email me about ${meta.label.toLowerCase()}`}
              disabled={prefs.isLoading || set.isPending}
              onClick={() =>
                set.mutate(
                  { [c]: !on },
                  {
                    onSuccess: () => toast.success(`${meta.label} emails ${on ? "off" : "on"}`),
                    onError: (e) => toast.error(friendlyError(e)),
                  },
                )
              }
              className={cn(
                "flex h-6 w-11 shrink-0 items-center rounded-full px-0.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60",
                on ? "bg-primary" : "bg-muted",
              )}
            >
              <span className={cn("h-5 w-5 rounded-full bg-white transition-transform", on && "translate-x-5")} />
            </button>
          </div>
        );
      })}
      <p className="pt-1 text-xs text-muted-foreground">
        Turning email off keeps the notification in ORION. Changes save straight away.
      </p>
    </div>
  );
}
