"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { PhoneOff, Radio, Video, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/shared/components/ui/button";
import { friendlyError } from "@/shared/lib/friendly-error";
import { heartbeat, useActiveMeeting, useLeaveMeeting } from "../api";
import { JOINED_EVENT, joinDirect } from "../join";

const BEAT = 30_000;

function subscribeMinute(cb: () => void) {
  const id = window.setInterval(cb, 15_000);
  return () => window.clearInterval(id);
}

/**
 * While you're in a meeting you joined through ORION: tells ORION you're still
 * there every 30 seconds, and shows a bar with Leave. Close ORION, or let your
 * computer sleep, and you count as having left after 90 seconds.
 */
export function MeetingPresence() {
  const qc = useQueryClient();
  const presence = useActiveMeeting().data;
  const active = presence?.active ?? null;
  const next = presence?.next ?? null;
  const [joining, setJoining] = useState(false);
  // "Not now" lasts for this tab, per meeting.
  const [skipped, setSkipped] = useState<string | null>(() => (typeof window === "undefined" ? null : sessionStorage.getItem("orion:meeting-skipped")));
  const leave = useLeaveMeeting();
  const eventId = active?.in_meeting ? active.event_id : null;
  const now = useSyncExternalStore(subscribeMinute, () => Math.floor(Date.now() / 15_000), () => 0);

  useEffect(() => {
    const look = () => qc.invalidateQueries({ queryKey: ["orion", "meetings", "active"] });
    window.addEventListener(JOINED_EVENT, look);
    return () => window.removeEventListener(JOINED_EVENT, look);
  }, [qc]);

  useEffect(() => {
    if (!eventId) return;
    let stopped = false;
    const beat = async () => {
      try {
        const p = await heartbeat(eventId);
        if (!p.in_meeting && !stopped) qc.invalidateQueries({ queryKey: ["orion", "meetings"] });
      } catch {
        // offline for a moment: the next beat tries again
      }
    };
    const id = window.setInterval(beat, BEAT);
    const onVisible = () => {
      if (document.visibilityState === "visible") void beat();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [eventId, qc]);

  if ((!active?.in_meeting || !eventId) && next && next.event_id !== skipped) {
    // Invited, and it is starting: one press and they are in the call.
    const startsIn = now ? Math.max(0, Math.ceil((new Date(next.start_at).getTime() - now * 15_000) / 60_000)) : 0;
    return (
      <div role="alert" className="fixed bottom-5 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-full border border-primary/50 bg-background/95 py-1.5 pl-4 pr-1.5 shadow-floating backdrop-blur">
        <Video className="h-4 w-4 animate-pulse text-primary" aria-hidden="true" />
        <span className="max-w-[300px] truncate text-sm">
          <span className="font-semibold">{next.live || startsIn <= 0 ? "Your meeting has started" : `Your meeting starts in ${startsIn} min`}</span> · {next.title}
        </span>
        <Button size="sm" className="rounded-full" loading={joining} onClick={() => { setJoining(true); void joinDirect(next.event_id).finally(() => setJoining(false)); }}>
          <Video className="h-3.5 w-3.5" /> Join now
        </Button>
        <button type="button" aria-label="Not now" onClick={() => { sessionStorage.setItem("orion:meeting-skipped", next.event_id); setSkipped(next.event_id); }} className="grid h-8 w-8 place-items-center rounded-full text-muted-foreground hover:bg-foreground/5 hover:text-foreground">
          <X className="h-4 w-4" />
        </button>
      </div>
    );
  }
  if (!active?.in_meeting || !eventId) return null;
  const mins = now ? Math.max(0, Math.round((now * 15_000 - new Date(active.joined_at).getTime()) / 60_000)) : 0;

  return (
    <div
      role="status"
      className="fixed bottom-5 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-full border border-success/40 bg-background/90 py-1.5 pl-4 pr-1.5 shadow-floating backdrop-blur"
    >
      <Radio className="h-4 w-4 animate-pulse text-success" aria-hidden="true" />
      <span className="max-w-[260px] truncate text-sm">
        <span className="font-semibold">In meeting</span> · {active.title}
        <span className="text-muted-foreground"> · {mins} min</span>
      </span>
      <Button
        size="sm"
        variant="destructive"
        className="rounded-full"
        loading={leave.isPending}
        onClick={() =>
          leave.mutate(eventId, {
            onSuccess: () => toast.success("You left the meeting"),
            onError: (e) => toast.error(friendlyError(e)),
          })
        }
      >
        <PhoneOff className="h-3.5 w-3.5" /> Leave
      </Button>
    </div>
  );
}
