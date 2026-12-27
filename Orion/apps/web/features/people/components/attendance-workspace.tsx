"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Clock3, LogIn, LogOut, MapPin, Palmtree } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/shared/components/ui/card";
import { Button } from "@/shared/components/ui/button";
import { Badge } from "@/shared/components/ui/badge";
import { Input } from "@/shared/components/ui/input";
import { EmptyState } from "@/shared/components/ui/empty-state";
import { friendlyError } from "@/shared/lib/friendly-error";
import { cn } from "@/shared/lib/utils";
import {
  currentSpot,
  useMyAttendance,
  usePunch,
  useTeamAttendance,
  useToday,
  type Attendance,
  type TeamDay,
} from "../api";

const time = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "–";
const dayLabel = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });

function localDay() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** A clock that ticks every second without re-rendering the whole page. */
function subscribeSecond(cb: () => void) {
  const id = window.setInterval(cb, 1000);
  return () => window.clearInterval(id);
}

function useNow() {
  return useSyncExternalStore(subscribeSecond, () => Math.floor(Date.now() / 1000), () => 0);
}

function Where({ text, map }: { text: string | null; map: string | null }) {
  if (!text) return <span className="text-muted-foreground">–</span>;
  return map ? (
    <a href={map} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-primary hover:underline">
      <MapPin className="h-3 w-3" /> {text}
    </a>
  ) : (
    <span className="text-muted-foreground">{text}</span>
  );
}

export function AttendanceWorkspace() {
  const [tab, setTab] = useState<"mine" | "team">("mine");
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("tab") === "team") queueMicrotask(() => setTab("team"));
  }, []);
  const probe = useTeamAttendance(localDay());
  const manages = probe.data?.manages ?? false;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold tracking-tight">Attendance</h2>
        <p className="text-sm text-muted-foreground">
          Punch in when you start and out when you finish. You and whoever manages you get an email with the time and place.
        </p>
      </div>
      {manages ? (
        <nav className="flex gap-1 border-b border-border" role="tablist" aria-label="Attendance">
          {(["mine", "team"] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={cn(
                "relative px-3 py-2.5 text-sm text-muted-foreground transition hover:text-foreground",
                tab === t && "text-primary after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-primary",
              )}
            >
              {t === "mine" ? "My attendance" : "Team"}
            </button>
          ))}
        </nav>
      ) : null}
      {tab === "team" && manages ? <TeamAttendance /> : <MyAttendance />}
    </div>
  );
}

function MyAttendance() {
  const today = useToday();
  const history = useMyAttendance(30);
  const punch = usePunch();
  const [place, setPlace] = useState("");
  const [locating, setLocating] = useState(false);
  const now = useNow();
  const rec = today.data?.record ?? null;
  const which: "in" | "out" | null = !rec ? "in" : rec.out_at ? null : "out";
  // Leave that bears on today's punch: still running, or just ended.
  const leave = !rec ? (today.data?.leave ?? null) : null;
  const onLeave = leave?.state === "on_leave";

  async function go() {
    if (!which) return;
    setLocating(true);
    const spot = await currentSpot();
    setLocating(false);
    punch.mutate(
      { which, spot: { ...spot, place: place.trim() || undefined }, fromLeave: which === "in" && onLeave },
      {
        onSuccess: (r) => {
          toast.success(which === "in" ? (leave ? `Welcome back. Punched in at ${time(r.in_at)}` : `Punched in at ${time(r.in_at)}`) : `Punched out at ${time(r.out_at)}`);
          if (spot.lat === undefined) toast.message("Location wasn't shared, so it's recorded without one.");
        },
        onError: (e) => toast.error(friendlyError(e)),
      },
    );
  }

  const clock = now ? new Date(now * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "";

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      <Card className="lg:col-span-5">
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Clock3 className="h-4 w-4 text-primary" /> Today</CardTitle>
          <CardDescription>{new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-4xl font-bold tabular-nums tracking-tight" suppressHydrationWarning>{clock}</p>
          {rec ? (
            <div className="space-y-1.5 rounded-xl border border-border/60 p-3 text-sm">
              <p><span className="text-muted-foreground">In</span> {time(rec.in_at)} · <Where text={rec.in_where} map={rec.in_map} /></p>
              <p><span className="text-muted-foreground">Out</span> {rec.out_at ? <>{time(rec.out_at)} · <Where text={rec.out_where} map={rec.out_map} /></> : "not yet"}</p>
              <p className="text-muted-foreground">{rec.hours.toFixed(1)} hours{rec.out_at ? "" : " so far"}</p>
            </div>
          ) : leave ? (
            <div className="flex gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm">
              <Palmtree className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" aria-hidden="true" />
              <div className="min-w-0">
                <p className="font-medium text-foreground">
                  {onLeave ? `You're on ${leave.kind_label.toLowerCase()} until ${dayLabel(leave.ends_on)}` : `Your ${leave.kind_label.toLowerCase()} ended on ${dayLabel(leave.ends_on)}`}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {onLeave
                    ? "Back early? Punch in from leave: your leave ends yesterday, today counts as a working day, and whoever looks after you is told."
                    : "Welcome back. Punch in to start your day; whoever looks after you is told you're back."}
                </p>
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">You haven’t punched in today.</p>
          )}
          {which ? (
            <>
              <Input
                placeholder="Place (optional), e.g. Office, Client site, Home"
                maxLength={200}
                value={place}
                onChange={(e) => setPlace(e.target.value)}
              />
              <Button className="w-full" size="lg" loading={locating || punch.isPending} onClick={go}>
                {which === "in" ? <LogIn className="h-4 w-4" /> : <LogOut className="h-4 w-4" />}
                {locating ? "Finding your location…" : which === "in" ? (leave ? "Punch in from leave" : "Punch in") : "Punch out"}
              </Button>
              <p className="text-xs text-muted-foreground">
                Your browser asks to share your location; it’s saved with the punch. Say no and it’s recorded without it.
              </p>
            </>
          ) : (
            <Badge variant="success">Done for today</Badge>
          )}
        </CardContent>
      </Card>

      <Card className="lg:col-span-7">
        <CardHeader>
          <CardTitle>Last 30 days</CardTitle>
          <CardDescription>
            {history.data?.records.length
              ? `${history.data.records.length} ${history.data.records.length === 1 ? "day" : "days"} · ${history.data.records.reduce((s, r) => s + (r.out_at ? r.hours : 0), 0).toFixed(1)} hours`
              : "Your punches will show here."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {history.data && !history.data.records.length ? (
            <EmptyState variant="inline" icon={Clock3} title="No attendance yet" description="Punch in to start your record." />
          ) : (
            <HistoryTable rows={history.data?.records ?? []} />
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function HistoryTable({ rows }: { rows: Attendance[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[520px] text-sm">
        <thead className="text-left text-xs text-muted-foreground">
          <tr className="border-b border-border">
            <th className="py-2 pr-3 font-medium">Day</th>
            <th className="py-2 pr-3 font-medium">In</th>
            <th className="py-2 pr-3 font-medium">Out</th>
            <th className="py-2 pr-3 font-medium">Hours</th>
            <th className="py-2 font-medium">Where</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-b border-border/50">
              <td className="py-2 pr-3">{dayLabel(r.day)}</td>
              <td className="py-2 pr-3 tabular-nums">{time(r.in_at)}</td>
              <td className="py-2 pr-3 tabular-nums">{time(r.out_at)}</td>
              <td className="py-2 pr-3 tabular-nums">{r.out_at ? r.hours.toFixed(1) : "–"}</td>
              <td className="max-w-[220px] truncate py-2 text-xs"><Where text={r.in_where} map={r.in_map} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const STATE: Record<TeamDay["people"][number]["state"], { label: string; tone: "success" | "secondary" | "warning" | "default" }> = {
  in: { label: "In", tone: "success" },
  out: { label: "Punched out", tone: "default" },
  absent: { label: "Not in", tone: "secondary" },
  on_leave: { label: "On leave", tone: "warning" },
};

function TeamAttendance() {
  const [day, setDay] = useState(localDay());
  const team = useTeamAttendance(day);
  const people = team.data?.people ?? [];
  const count = (s: string) => people.filter((p) => p.state === s).length;

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-end justify-between gap-3 space-y-0">
        <div>
          <CardTitle>Team attendance</CardTitle>
          <CardDescription>
            {count("in")} in · {count("out")} punched out · {count("on_leave")} on leave · {count("absent")} not in
          </CardDescription>
        </div>
        <Input type="date" className="w-auto" value={day} max={localDay()} onChange={(e) => setDay(e.target.value || localDay())} />
      </CardHeader>
      <CardContent className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr className="border-b border-border">
              <th className="py-2 pr-3 font-medium">Person</th>
              <th className="py-2 pr-3 font-medium">Status</th>
              <th className="py-2 pr-3 font-medium">In</th>
              <th className="py-2 pr-3 font-medium">Out</th>
              <th className="py-2 font-medium">Where</th>
            </tr>
          </thead>
          <tbody>
            {people.map((p) => (
              <tr key={p.user_id} className="border-b border-border/50">
                <td className="py-2 pr-3 font-medium">{p.name}</td>
                <td className="py-2 pr-3"><Badge variant={STATE[p.state].tone}>{STATE[p.state].label}</Badge></td>
                <td className="py-2 pr-3 tabular-nums">{time(p.record?.in_at ?? null)}</td>
                <td className="py-2 pr-3 tabular-nums">{time(p.record?.out_at ?? null)}</td>
                <td className="max-w-[240px] truncate py-2 text-xs">
                  {p.record ? <Where text={p.record.in_where} map={p.record.in_map} /> : <span className="text-muted-foreground">–</span>}
                </td>
              </tr>
            ))}
            {team.data && !people.length ? (
              <tr><td colSpan={5} className="py-6 text-center text-muted-foreground">Nobody reports to you yet.</td></tr>
            ) : null}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}
