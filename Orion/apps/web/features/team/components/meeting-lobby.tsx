"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, CalendarClock, Copy, Pencil, Play } from "lucide-react";
import { toast } from "sonner";

import { Avatar, AvatarFallback } from "@/shared/components/ui/avatar";
import { cn, getInitials } from "@/shared/lib/utils";
import type { Meeting, Room } from "../api";
import { openMeeting, VIDEO_LABEL, VideoMark } from "./video";

const MINUTE = 60_000;

function status(meeting: Meeting, now: number): { label: string; live: boolean; ended: boolean } {
  const start = +new Date(meeting.start_at);
  const end = +new Date(meeting.end_at);
  if (now >= end) return { label: "Ended", live: false, ended: true };
  if (now >= start) return { label: "Live now", live: true, ended: false };
  const mins = Math.ceil((start - now) / MINUTE);
  if (mins <= 60) return { label: `Starts in ${mins} min`, live: false, ended: false };
  return { label: new Date(start).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" }), live: false, ended: false };
}

function hostOf(url: string | null) {
  try {
    return url ? new URL(url).host : null;
  } catch {
    return null;
  }
}

const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });

/** A capsule meeting's details, then Start: what the organiser and guests see before joining. */
export function MeetingLobby({ room, meeting, onBack, onEdit }: { room: Room; meeting: Meeting; onBack: () => void; onEdit: () => void }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const [starting, setStarting] = useState(false);
  const s = status(meeting, now);
  const video = meeting.video ?? "none";
  const people = new Map(room.members.map((m) => [m.email.toLowerCase(), m.name]));
  const host = meeting.can_edit && video === "zoom";
  const link = hostOf(meeting.meet_url);

  async function start() {
    setStarting(true);
    await openMeeting(room.id, meeting);
    setStarting(false);
  }
  async function copy() {
    if (!meeting.meet_url) return;
    await navigator.clipboard.writeText(meeting.meet_url);
    toast.success("Join link copied");
  }

  return (
    <section className="mt-4 rounded-2xl border border-primary/30 bg-primary/[0.04] p-4" aria-labelledby="lobby-title">
      <button type="button" onClick={onBack} className="flex items-center gap-1.5 text-[10px] text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />Back to {room.name}
      </button>

      <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-semibold",
            s.live ? "bg-success/15 text-success" : s.ended ? "bg-foreground/5 text-muted-foreground" : "bg-primary/15 text-primary")}>
            {s.live ? <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-success" aria-hidden="true" /> : null}{s.label}
          </span>
          <h3 id="lobby-title" className="mt-2 text-lg font-semibold text-foreground">{meeting.title}</h3>
          <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
            <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
            {new Date(meeting.start_at).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })} · {time(meeting.start_at)}–{time(meeting.end_at)} · in {room.name}
          </p>
          <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
            <VideoMark video={video} />{VIDEO_LABEL[video]}{link ? <span className="text-foreground/70">· {link}</span> : video !== "none" ? <span>· no link yet</span> : null}
          </p>
        </div>

        <div className="flex w-full flex-col gap-2 sm:w-56">
          <button type="button" onClick={start} disabled={!meeting.meet_url || s.ended || starting}
            className="orion-add-widget flex h-11 items-center justify-center gap-2 rounded-xl text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50">
            <Play className="h-4 w-4" aria-hidden="true" />
            {starting ? "Opening…" : host ? "Start as host" : s.live || meeting.can_edit ? "Start meeting" : "Join meeting"}
          </button>
          <div className="flex gap-2">
            <button type="button" onClick={copy} disabled={!meeting.meet_url} className="orion-glass-control flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg text-[10px] disabled:opacity-50">
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />Copy link
            </button>
            {meeting.can_edit && !s.ended ? (
              <button type="button" onClick={onEdit} className="orion-glass-control flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg text-[10px]">
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />Edit
              </button>
            ) : null}
          </div>
          {!meeting.meet_url && !s.ended ? (
            <p className="text-[10px] text-muted-foreground">{video === "none" ? "In person — nothing to start." : "No video link yet. Edit the meeting to add one."}</p>
          ) : null}
        </div>
      </div>

      {meeting.agenda ? (
        <div className="mt-4">
          <h4 className="text-[10px] uppercase tracking-wide text-muted-foreground">Agenda</h4>
          <p className="mt-1 whitespace-pre-line text-xs text-foreground">{meeting.agenda}</p>
        </div>
      ) : null}

      <div className="mt-4">
        <h4 className="text-[10px] uppercase tracking-wide text-muted-foreground">Invited ({meeting.invitees.length})</h4>
        <ul className="mt-2 flex flex-wrap gap-1.5">
          {meeting.invitees.map((email) => {
            const name = people.get(email.toLowerCase()) ?? email;
            return (
              <li key={email} className="flex items-center gap-1.5 rounded-full border border-border bg-foreground/[0.03] py-0.5 pl-0.5 pr-2.5" title={email}>
                <Avatar className="h-5 w-5"><AvatarFallback className="text-[7px]">{getInitials(name)}</AvatarFallback></Avatar>
                <span className="text-[10px] text-foreground">{name}</span>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
