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
/**
 * Straight into a meeting I'm invited to, in one press: the tab opens at once
 * (so the browser doesn't block it), the join is counted, and the call loads in it.
 */
export async function joinDirect(eventId: string): Promise<boolean> {
  const tab = window.open("about:blank", "_blank");
  try {
    const joined = await joinMeeting(eventId);
    announceJoin();
    if (!joined.url) {
      tab?.close();
      toast.success("You’re counted as in the meeting. It has no video link to open.");
      return true;
    }
    if (tab) {
      tab.opener = null;
      tab.location.href = joined.url;
    } else {
      window.location.assign(joined.url);
    }
    toast.success("Joined. ORION shows you as in the meeting until you leave.");
    return true;
  } catch (error) {
    tab?.close();
    toast.error(error instanceof Error ? error.message : "The meeting couldn’t be opened");
    return false;
  }
}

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
