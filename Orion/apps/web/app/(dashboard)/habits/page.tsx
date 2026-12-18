"use client";

import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, Check, Flame, Heart, Plus, Trophy } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/shared/components/ui/card";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import { EmptyState } from "@/shared/components/ui/empty-state";
import { crmApi } from "@/shared/lib/api-client";
import { friendlyError } from "@/shared/lib/friendly-error";
import { cn } from "@/shared/lib/utils";
import { useAuthStore } from "@/store/auth-store";

/** Your own habits, saved on the server. Nobody else can see them. */

interface Habit {
  id: string;
  name: string;
  color: string;
  done_today: boolean;
  streak: number;
  best: number;
  this_week: number;
  recent: string[];
  total: number;
}

interface HabitData {
  today: string;
  habits: Habit[];
  heatmap: { from: string; days: Record<string, number>; habits: number };
}

const COLORS: Record<string, string> = {
  primary: "bg-primary",
  info: "bg-info",
  success: "bg-success",
  warning: "bg-warning",
  rose: "bg-rose-500",
  violet: "bg-violet-500",
};
const H = "/api/v1/habits";
const key = ["orion", "habits"];

function addDays(iso: string, n: number) {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export default function HabitsPage() {
  const enabled = useAuthStore((s) => Boolean(s.accessToken));
  const qc = useQueryClient();
  const data = useQuery({ queryKey: key, queryFn: () => crmApi<HabitData>(H), enabled });
  const refresh = () => qc.invalidateQueries({ queryKey: key });
  const fail = (e: unknown) => toast.error(friendlyError(e));
  const [name, setName] = useState("");
  const [color, setColor] = useState("primary");

  const add = useMutation({ mutationFn: () => crmApi(H, { method: "POST", body: { name, color } }), onSuccess: () => { setName(""); refresh(); toast.success("Habit added"); }, onError: fail });
  const mark = useMutation({
    mutationFn: ({ id, day, done }: { id: string; day: string; done: boolean }) => crmApi(`${H}/${id}/days/${day}`, { method: done ? "DELETE" : "POST" }),
    onSuccess: refresh,
    onError: fail,
  });
  const archive = useMutation({ mutationFn: (id: string) => crmApi(`${H}/${id}`, { method: "PATCH", body: { archived: true } }), onSuccess: () => { refresh(); toast.success("Habit archived"); }, onError: fail });

  const d = data.data;
  const habits = d?.habits ?? [];
  const week = d ? Array.from({ length: 7 }, (_, i) => addDays(d.today, i - 6)) : [];
  const best = habits.reduce((m, h) => Math.max(m, h.best), 0);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (name.trim()) add.mutate();
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold tracking-tight">Habits</h2>
        <p className="text-sm text-muted-foreground">Track routines that compound into better workdays. Only you can see your habits.</p>
      </div>

      <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
        <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="New habit, e.g. Deep work before noon" className="min-w-[240px] flex-1" aria-label="Habit name" />
        <div className="flex gap-1.5" role="radiogroup" aria-label="Colour">
          {Object.entries(COLORS).map(([c, cls]) => (
            <button key={c} type="button" role="radio" aria-checked={color === c} aria-label={c} onClick={() => setColor(c)} className={cn("h-6 w-6 rounded-full ring-offset-2 ring-offset-background", cls, color === c && "ring-2 ring-foreground")} />
          ))}
        </div>
        <Button type="submit" loading={add.isPending} disabled={!name.trim()}><Plus className="h-4 w-4" /> Add habit</Button>
      </form>

      {data.isLoading ? <p className="text-sm text-muted-foreground">Loading…</p> : null}
      {d && !habits.length ? (
        <EmptyState icon={Heart} title="No habits yet" description="Add a routine above, then tick it off each day to build a streak." />
      ) : null}

      {habits.length ? (
        <div className="grid gap-4 lg:grid-cols-12">
          <Card className="lg:col-span-8">
            <CardHeader>
              <CardTitle>This week</CardTitle>
              <CardDescription>Tick a day to mark it done; tick again to undo.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {habits.map((h) => {
                const done = new Set(h.recent);
                return (
                  <div key={h.id} className="flex flex-wrap items-center gap-3 rounded-2xl border border-border/60 p-3">
                    <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-xl text-white", COLORS[h.color] ?? COLORS.primary)}>
                      {h.done_today ? <Check className="h-4 w-4" /> : <Heart className="h-4 w-4" />}
                    </span>
                    <span className="min-w-[140px] flex-1">
                      <span className="block text-sm font-semibold">{h.name}</span>
                      <span className="text-xs text-muted-foreground">
                        {h.streak ? `${h.streak} day streak` : "No streak yet"} · best {h.best} · {h.this_week} this week
                      </span>
                    </span>
                    <span className="flex gap-1">
                      {week.map((day) => {
                        const on = done.has(day);
                        const label = new Date(`${day}T00:00:00`).toLocaleDateString(undefined, { weekday: "short" });
                        return (
                          <button
                            key={day}
                            type="button"
                            aria-pressed={on}
                            aria-label={`${h.name} on ${label}`}
                            disabled={mark.isPending}
                            onClick={() => mark.mutate({ id: h.id, day, done: on })}
                            className={cn("grid h-8 w-8 place-items-center rounded-lg border text-[10px] transition", on ? cn("border-transparent text-white", COLORS[h.color] ?? COLORS.primary) : "border-border text-muted-foreground hover:bg-glass-hover", day === d?.today && !on && "border-primary/60")}
                          >
                            {on ? <Check className="h-3.5 w-3.5" /> : label.slice(0, 2)}
                          </button>
                        );
                      })}
                    </span>
                    <button type="button" aria-label={`Archive ${h.name}`} onClick={() => archive.mutate(h.id)} className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground hover:bg-glass-hover hover:text-foreground">
                      <Archive className="h-4 w-4" />
                    </button>
                  </div>
                );
              })}
            </CardContent>
          </Card>

          <Card className="lg:col-span-4">
            <CardHeader>
              <CardTitle>Consistency</CardTitle>
              <CardDescription>Habits done each day, last 12 weeks.</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid grid-flow-col grid-rows-7 gap-1" role="img" aria-label="Habits done per day over 12 weeks">
                {d ? Array.from({ length: 84 }, (_, i) => addDays(d.heatmap.from, i)).map((day) => {
                  const n = d.heatmap.days[day] ?? 0;
                  const share = d.heatmap.habits ? n / d.heatmap.habits : 0;
                  return <span key={day} title={`${day}: ${n}`} className="h-3.5 w-3.5 rounded-sm bg-primary" style={{ opacity: n ? 0.25 + 0.75 * share : 0.08 }} />;
                }) : null}
              </div>
              <div className="mt-5 grid grid-cols-2 gap-2">
                <div className="rounded-2xl bg-primary/10 p-3">
                  <p className="flex items-center gap-1.5 text-primary"><Flame className="h-4 w-4" /><span className="text-lg font-semibold tabular-nums">{Math.max(0, ...habits.map((h) => h.streak))}</span></p>
                  <p className="text-xs text-muted-foreground">longest current streak</p>
                </div>
                <div className="rounded-2xl bg-primary/10 p-3">
                  <p className="flex items-center gap-1.5 text-primary"><Trophy className="h-4 w-4" /><span className="text-lg font-semibold tabular-nums">{best}</span></p>
                  <p className="text-xs text-muted-foreground">best streak ever</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
