"use client";

import { useEffect, useRef, useState, use } from "react";
import { PhoneOff, Radio, Video } from "lucide-react";
import { CRM_API_URL } from "@/shared/lib/api-client";

/**
 * Where a meeting email's Join link lands (QA: joining from the email wasn't
 * counted). The link is signed for one person and one meeting, so no sign-in
 * is needed. Opening it counts the join; the call opens in a new tab; while
 * this tab stays open the time keeps counting, as with ORION's own Join
 * button. Close it, or press Leave, and ORION records when they left.
 */

interface Joined {
  url: string | null;
  title: string;
  start_at: string | null;
  end_at: string | null;
  counted: boolean;
  reason?: string;
  in_meeting: boolean;
  joined_at?: string;
}

const BEAT = 30_000;
const keyFor = (id: string) => `orion:meet:${id}`;
const at = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";

async function call(id: string, step: "join" | "heartbeat" | "leave", token: string, keepalive = false) {
  const response = await fetch(`${CRM_API_URL}/api/v1/meetings/${id}/link/${step}?t=${encodeURIComponent(token)}`, {
    method: "POST",
    keepalive,
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.detail ?? "Something went wrong. Try the link again.");
  return body;
}

export default function MeetPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const token = useRef<string | null>(null);
  const ran = useRef(false);
  const [meeting, setMeeting] = useState<Joined | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [left, setLeft] = useState(false);
  const [minutes, setMinutes] = useState(0);

  // The secret is after "#": read it once, wipe it from the address bar, keep it for this tab.
  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    const fromLink = new URLSearchParams(window.location.hash.slice(1)).get("t");
    if (fromLink) {
      sessionStorage.setItem(keyFor(id), fromLink);
      window.history.replaceState(window.history.state, "", window.location.pathname);
    }
    token.current = fromLink ?? sessionStorage.getItem(keyFor(id));
    if (!token.current) {
      setError("This page needs the Join link from your meeting email.");
      return;
    }
    call(id, "join", token.current)
      .then((m: Joined) => {
        setMeeting(m);
        // Try to open the call straight away; a blocked pop-up leaves the button below.
        if (m.url) {
          const tab = window.open(m.url, "_blank", "noopener");
          if (tab) tab.opener = null;
        }
      })
      .catch((e: Error) => setError(e.message));
  }, [id]);

  // "Still here" every 30 seconds while in the meeting, and once more on coming back to the tab.
  useEffect(() => {
    if (!meeting?.counted || left || !token.current) return;
    const t = token.current;
    const beat = () => call(id, "heartbeat", t).then((p: Joined) => { if (!p.in_meeting) setLeft(true); }).catch(() => {});
    const timer = window.setInterval(beat, BEAT);
    const onVisible = () => { if (document.visibilityState === "visible") void beat(); };
    // closing this tab counts as leaving now (keepalive lets the request finish)
    const onHide = () => { void call(id, "leave", t, true).catch(() => {}); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pagehide", onHide);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pagehide", onHide);
    };
  }, [id, meeting?.counted, left]);

  // minutes in the meeting, for the screen
  useEffect(() => {
    if (!meeting?.joined_at || left) return;
    const tick = () => setMinutes(Math.max(0, Math.round((Date.now() - new Date(meeting.joined_at!).getTime()) / 60_000)));
    tick();
    const timer = window.setInterval(tick, 15_000);
    return () => window.clearInterval(timer);
  }, [meeting?.joined_at, left]);

  async function leave() {
    if (!token.current) return;
    try {
      await call(id, "leave", token.current);
    } finally {
      setLeft(true);
    }
  }

  return (
    <main className="grid min-h-dvh place-items-center bg-background p-4 text-foreground">
      <section className="orion-panel w-full max-w-md p-6 text-center" aria-live="polite">
        <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-primary/10 text-primary">
          {meeting?.counted && !left ? <Radio className="h-6 w-6 animate-pulse" aria-hidden="true" /> : <Video className="h-6 w-6" aria-hidden="true" />}
        </span>
        {error ? (
          <>
            <h1 className="mt-4 text-lg font-semibold">Couldn&apos;t open this meeting</h1>
            <p className="mt-2 text-sm text-muted-foreground">{error}</p>
          </>
        ) : !meeting ? (
          <p className="mt-4 text-sm text-muted-foreground">Opening your meeting…</p>
        ) : (
          <>
            <h1 className="mt-4 text-lg font-semibold">{meeting.title}</h1>
            <p className="mt-1 text-xs text-muted-foreground">
              {at(meeting.start_at)}{meeting.end_at ? ` – ${at(meeting.end_at)}` : ""}
            </p>
            {meeting.counted && !left ? (
              <p className="mt-3 text-sm text-success">You&apos;re in the meeting · {minutes} min. Keep this tab open so your time is counted.</p>
            ) : left ? (
              <p className="mt-3 text-sm text-muted-foreground">You left the meeting. ORION has your joining and leaving time.</p>
            ) : (
              <p className="mt-3 text-sm text-muted-foreground">{meeting.reason ?? "This join wasn't counted."}</p>
            )}
            {meeting.url && !left ? (
              <a href={meeting.url} target="_blank" rel="noopener noreferrer" className="orion-add-widget mt-5 inline-flex h-10 items-center gap-2 rounded-lg px-5 text-sm font-semibold text-primary-foreground">
                <Video className="h-4 w-4" aria-hidden="true" /> Open the meeting
              </a>
            ) : null}
            {meeting.counted && !left ? (
              <button type="button" onClick={() => void leave()} className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg border border-border px-4 py-2 text-sm text-muted-foreground hover:text-foreground">
                <PhoneOff className="h-4 w-4" aria-hidden="true" /> Leave meeting
              </button>
            ) : null}
            {!meeting.url ? <p className="mt-4 text-xs text-muted-foreground">This meeting has no video link. Your joining time is counted.</p> : null}
          </>
        )}
      </section>
    </main>
  );
}
