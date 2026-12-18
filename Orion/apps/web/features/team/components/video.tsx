"use client";

import { Link2, MapPin, Video as VideoIcon } from "lucide-react";
import { toast } from "sonner";

import { cn } from "@/shared/lib/utils";
import { googleAuthorize } from "@/features/calendar/api";
import { startMeeting, zoomAuthorize, zoomDisconnect, type AppStatus, type Meeting, type Video } from "../api";
import { useConfirm } from "@/shared/components/ui/confirm-dialog";
import { announceJoin } from "@/features/meetings/join";

export type VideoChoice = Video | "none";

export const VIDEO_LABEL: Record<VideoChoice, string> = {
  google_meet: "Google Meet",
  zoom: "Zoom",
  link: "Meeting link",
  none: "In person",
};

const errorText = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback);

/** Start Google's sign-in straight away; Google returns to /calendar/google. */
async function connectGoogle() {
  try {
    const { url } = await googleAuthorize();
    window.location.assign(url);
  } catch (error) {
    toast.error(errorText(error, "Couldn't start the Google sign-in"));
  }
}

export function VideoMark({ video, className }: { video: VideoChoice; className?: string }) {
  const Icon = video === "link" ? Link2 : video === "none" ? MapPin : VideoIcon;
  return <Icon className={cn("h-3.5 w-3.5", className)} aria-hidden="true" />;
}

export async function connectZoom() {
  try {
    window.location.assign((await zoomAuthorize()).url);
  } catch (error) {
    toast.error(errorText(error, "Couldn't start the Zoom sign-in"));
  }
}

/** A sensible default for a new meeting: whatever the workspace has connected. */
export function defaultVideo(zoom: AppStatus | null, google: AppStatus | null): VideoChoice {
  if (google?.connected) return "google_meet";
  if (zoom?.connected) return "zoom";
  return "google_meet";
}

/** The video choice inside the meeting form. */
export function VideoPicker({ value, onChange, url, onUrl, zoom, google }: {
  value: VideoChoice; onChange: (v: VideoChoice) => void; url: string; onUrl: (v: string) => void;
  zoom: AppStatus | null; google: AppStatus | null;
}) {
  const zoomOff = zoom !== null && !zoom.configured;
  const options: [VideoChoice, string][] = [
    ["google_meet", google?.connected ? "Meet link + invites" : "Needs Google Calendar"],
    ["zoom", zoomOff ? "Not set up on this server" : zoom?.connected ? zoom.account ?? "Connected" : "Connect Zoom first"],
    ["link", "Teams, Webex, any link"],
    ["none", "No video"],
  ];
  return (
    <fieldset>
      <legend className="text-xs text-muted-foreground">Where you meet</legend>
      <div className="mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-label="Where you meet">
        {options.map(([v, hint]) => (
          <button key={v} type="button" role="radio" aria-checked={value === v} disabled={v === "zoom" && zoomOff} onClick={() => onChange(v)}
            className={cn("orion-glass-control rounded-lg p-2.5 text-left disabled:cursor-not-allowed disabled:opacity-50", value === v && "border-primary/60 bg-primary/10")}>
            <span className="flex items-center gap-1.5 text-xs font-medium text-foreground"><VideoMark video={v} />{VIDEO_LABEL[v]}</span>
            <span className="mt-0.5 block truncate text-xs text-muted-foreground">{hint}</span>
          </button>
        ))}
      </div>
      {value === "link" ? (
        <input type="url" inputMode="url" value={url} maxLength={300} onChange={(e) => onUrl(e.target.value)} placeholder="https://teams.microsoft.com/l/meetup-join/…"
          aria-label="Meeting link" className="orion-glass-control mt-2 h-10 w-full rounded-lg px-3 text-sm text-foreground outline-none" />
      ) : null}
      {value === "zoom" && zoom && zoom.configured && !zoom.connected ? (
        <p className="mt-2 text-xs text-muted-foreground">
          Zoom isn&apos;t connected, so this saves without a Zoom link.{" "}
          <button type="button" onClick={connectZoom} className="font-semibold text-primary">Connect Zoom</button>
        </p>
      ) : null}
      {value === "google_meet" && google && !google.connected ? (
        <p className="mt-2 text-xs text-muted-foreground">
          Google Calendar isn&apos;t connected, so this saves without a Meet link.{" "}
          <button type="button" onClick={connectGoogle} className="font-semibold text-primary">Connect Google</button>
        </p>
      ) : null}
    </fieldset>
  );
}

/** Which video apps this workspace has, with connect/disconnect for Zoom. */
export function VideoAppsBar({ zoom, google, onChanged }: { zoom: AppStatus | null; google: AppStatus | null; onChanged: () => void }) {
  const confirm = useConfirm();
  async function disconnect() {
    if (!(await confirm({ title: "Disconnect Zoom?", description: "Existing meetings keep their links; new ones can't use Zoom.", confirmLabel: "Disconnect" }))) return;
    try {
      await zoomDisconnect();
      toast.success("Zoom disconnected");
      onChanged();
    } catch (error) {
      toast.error(errorText(error, "Couldn't disconnect Zoom"));
    }
  }
  const pill = (on: boolean) => cn("rounded-full px-2 py-0.5 text-xs font-semibold", on ? "bg-success/10 text-success" : "bg-foreground/5 text-muted-foreground");
  return (
    <div className="neon-panel flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl px-3 py-2 text-xs" aria-label="Video apps">
      <span className="text-xs uppercase tracking-wide text-muted-foreground">Video apps</span>
      <span className="flex items-center gap-1.5 text-foreground">
        <VideoMark video="google_meet" />Google Meet
        <span className={pill(Boolean(google?.connected))}>{google?.connected ? "Connected" : "Off"}</span>
        {!google?.connected ? <button type="button" onClick={connectGoogle} className="text-xs font-semibold text-primary">Connect Google</button> : null}
      </span>
      <span className="flex items-center gap-1.5 text-foreground">
        <VideoMark video="zoom" />Zoom
        <span className={pill(Boolean(zoom?.connected))}>{zoom?.connected ? zoom.account ?? "Connected" : zoom && !zoom.configured ? "Not set up" : "Off"}</span>
        {zoom?.configured ? (
          zoom.connected ? (
            <button type="button" onClick={disconnect} className="text-xs text-muted-foreground hover:text-foreground">Disconnect</button>
          ) : (
            <button type="button" onClick={connectZoom} className="text-xs font-semibold text-primary">Connect Zoom</button>
          )
        ) : null}
      </span>
      <span className="ml-auto text-xs text-muted-foreground">Any other app: paste its link when you schedule.</span>
    </div>
  );
}

/** Open the meeting in a new tab. The tab is opened on the click itself (so it
 * isn't blocked as a pop-up) and pointed at the link once the server answers. */
export async function openMeeting(roomId: string, meeting: Meeting) {
  const tab = window.open("about:blank", "_blank");
  try {
    const link = await startMeeting(roomId, meeting.id);
    if (link.warning) toast.warning(link.warning);
    if (tab) {
      tab.opener = null;
      tab.location.href = link.url;
    } else {
      window.location.assign(link.url);
    }
    toast.success(link.host ? "Starting as host in a new tab" : "Joining in a new tab");
    announceJoin();
  } catch (error) {
    tab?.close();
    toast.error(errorText(error, "Couldn't start the meeting"));
  }
}
