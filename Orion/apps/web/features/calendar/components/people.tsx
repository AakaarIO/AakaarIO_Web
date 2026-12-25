import Image from "next/image";
import { Video } from "lucide-react";
import { cn } from "@/shared/lib/utils";
import { eventKindMeta } from "../constants/events";
import type { OrionCalendarEvent } from "../types";

/** Where an event happens: a Sync-up capsule, a Google Meet call, or ORION only. */
export type CalendarPlatform = "capsule" | "meet" | "orion";

export const platformMeta: Record<CalendarPlatform, { label: string; hint: string }> = {
  meet: { label: "Google Meet", hint: "Events with a Meet video link" },
  capsule: { label: "Sync-up capsules", hint: "Meetings booked in a capsule" },
  orion: { label: "ORION only", hint: "No video link or capsule" },
};

export const platforms = Object.keys(platformMeta) as CalendarPlatform[];

export function platformOf(event: Pick<OrionCalendarEvent, "roomId" | "meetUrl">): CalendarPlatform {
  if (event.roomId) return "capsule";
  if (event.meetUrl) return "meet";
  return "orion";
}

export function PlatformIcon({ platform, className }: { platform: CalendarPlatform; className?: string }) {
  if (platform === "meet")
    return <Image src="/integrations/google.svg" alt="" width={14} height={14} className={cn("h-3.5 w-3.5 object-contain", className)} />;
  if (platform === "capsule") return <Video className={cn("h-3.5 w-3.5 text-primary", className)} />;
  return <span className={cn("grid h-3.5 w-3.5 place-items-center", className)}><span className="h-2 w-2 rounded-full bg-primary" /></span>;
}

/** The label on an event's chip: where it happens, or its type when it is ORION only. */
export function EventChip({ event, light, className }: { event: OrionCalendarEvent; light?: boolean; className?: string }) {
  const platform = platformOf(event);
  const meta = eventKindMeta[event.kind];
  return (
    <span
      className={cn(
        "inline-flex min-w-0 items-center gap-1.5 rounded-lg border px-1.5 py-1 text-xs font-medium leading-none @[150px]:px-2",
        light
          ? "border-black/[0.06] bg-white text-[#101828] shadow-[0_1px_2px_rgba(16,24,40,0.08)]"
          : "border-white/10 bg-popover/85 text-foreground shadow-sm",
        className,
      )}
    >
      {/* Inside a card the icon gives way first, so a narrow week column
          still shows the whole label. */}
      <span className={cn("shrink-0 items-center", light ? "hidden @[150px]:inline-flex" : "inline-flex")}>
        {platform === "orion" ? (
          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: light ? meta.card.ink : meta.color }} />
        ) : (
          <PlatformIcon platform={platform} />
        )}
      </span>
      <span className="truncate">{platform === "capsule" ? "Sync-up" : platform === "meet" ? "Meeting" : meta.label}</span>
    </span>
  );
}

/** Deep enough that white initials pass 4.5:1 on every one, in both themes. */
const SHADES = ["#c2410c", "#0369a1", "#6d28d9", "#047857", "#be185d", "#a16207", "#1d4ed8", "#be123c"];

/** "nia.thomas@acme.io" -> "NT"; one letter when the name has one part. */
export function initialsOf(email: string) {
  const name = email.split("@")[0] ?? email;
  const parts = name.split(/[._\-+\s]+/).filter(Boolean);
  const letters = parts.length > 1 ? `${parts[0][0]}${parts[1][0]}` : name.slice(0, 2);
  return letters.toUpperCase();
}

/** A readable name from an email: "nia.thomas@acme.io" -> "Nia Thomas". */
export function nameOf(email: string) {
  const name = email.split("@")[0] ?? email;
  return name
    .split(/[._\-+]+/)
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join(" ");
}

function shadeOf(email: string) {
  let hash = 0;
  for (const char of email) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return SHADES[Math.abs(hash) % SHADES.length];
}

export function Avatar({ email, className }: { email: string; className?: string }) {
  const shade = shadeOf(email);
  return (
    <span
      title={email}
      className={cn(
        "grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-semibold leading-none text-white ring-2 ring-popover",
        className,
      )}
      style={{ backgroundColor: shade }}
    >
      {initialsOf(email)}
    </span>
  );
}

/** Up to `max` faces, then "+N". `light` is for the light event cards. */
export function AvatarStack({ emails, max = 4, className, size, light }: { emails: string[]; max?: number; className?: string; size?: string; light?: boolean }) {
  if (!emails.length) return null;
  const shown = emails.slice(0, max);
  const rest = emails.length - shown.length;
  return (
    <span className={cn("flex items-center -space-x-1.5", className)} aria-label={`${emails.length} ${emails.length === 1 ? "person" : "people"}`}>
      {shown.map((email) => (
        <Avatar key={email} email={email} className={size} />
      ))}
      {rest > 0 ? (
        <span
          className={cn(
            "grid h-7 min-w-7 place-items-center rounded-full px-1 text-xs font-semibold ring-2",
            light ? "bg-[#eaecf0] text-[#344054] ring-white" : "bg-foreground/15 text-foreground ring-popover",
            size,
          )}
        >
          +{rest}
        </span>
      ) : null}
    </span>
  );
}
