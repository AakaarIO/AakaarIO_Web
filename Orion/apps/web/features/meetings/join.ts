"use client";

import { toast } from "sonner";
import { joinMeeting } from "./api";

/** Tells the "In meeting" bar to look again after any Join button. */
export const JOINED_EVENT = "orion:meeting-joined";

export function announceJoin() {
  window.dispatchEvent(new Event(JOINED_EVENT));
}

/**
 * ORION's Join button for a calendar meeting: count the join, then open the
 * call in a new tab. If ORION can't count it (not invited, too early), the call
 * still opens.
 */
export async function joinAndOpen(eventId: string, url: string) {
  const tab = window.open("about:blank", "_blank");
  let counted = false;
  try {
    await joinMeeting(eventId);
    counted = true;
    announceJoin();
  } catch {
    // not counted; still open the call
  }
  if (tab) {
    tab.opener = null;
    tab.location.href = url;
  } else {
    window.location.assign(url);
  }
  if (counted) toast.success("Joined. ORION shows you as in the meeting until you leave.");
}
