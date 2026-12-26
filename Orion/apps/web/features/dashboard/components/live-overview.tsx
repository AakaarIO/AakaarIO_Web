"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo } from "react";
import { AlertTriangle, BriefcaseBusiness, CircleDollarSign, ListChecks, Users } from "lucide-react";
import { fullName, leadStatusToUi, useDealStages, useDeals, useLeads, useTasks } from "@/features/crm/api";
import { type BarPoint, Gauge, InsightCard, monthOverMonth, PillBars, StatCard, TargetBar, TrendCard } from "@/shared/components/insights";
import { cn, formatDate } from "@/shared/lib/utils";
import { OnLeaveCard } from "@/features/people/components/on-leave-card";
import { formatMoney } from "@/shared/lib/money";

const MAINTENANCE = /app down|escalat|deploy failed|credits running low/i;
const compactMoney = (value: number) => formatMoney(value, true);
const countDeals = (n: number) => `${n.toLocaleString()} ${n === 1 ? "deal" : "deals"}`;
const plainNumber = (n: number) => n.toLocaleString();
const DEALS_WON: [string, string] = ["deal won", "deals won"];
const link = "text-xs font-medium text-primary transition hover:text-primary/80";

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="px-4 py-8 text-center text-xs text-muted-foreground">{children}</p>;
}

/**
 * The dashboard's business numbers, from the CRM API. AakaarIO customers,
 * their lifecycle deals and the Maintenance Agent's alerts arrive here
 * through the ingest pipeline within seconds of happening.
 */
export function LiveOverview() {
  const router = useRouter();
  const leads = useLeads();
  const deals = useDeals();
  const tasks = useTasks();
  const { dealStageOrder, dealStageMeta } = useDealStages();

  const loading = leads.isLoading || deals.isLoading || tasks.isLoading;
  const error = leads.error ?? deals.error ?? tasks.error;
  const leadRows = useMemo(() => leads.data ?? [], [leads.data]);
  const dealRows = useMemo(() => deals.data ?? [], [deals.data]);
  const openTasks = (tasks.data ?? []).filter((t) => t.status === "OPEN");
  const alerts = openTasks.filter((t) => MAINTENANCE.test(t.title));
  const openDeals = dealRows.filter((d) => d.status === "OPEN");
  const pipelineValue = openDeals.reduce((sum, d) => sum + Number(d.amount), 0);
  const fromAakaario = leadRows.filter((l) => l.source === "aakaario").length;
  const wonDeals = useMemo(() => dealRows.filter((d) => d.status === "WON"), [dealRows]);
  const lostCount = dealRows.filter((d) => d.status === "LOST").length;
  const closedCount = wonDeals.length + lostCount;
  // Of the deals that have ended, the share won: the same sum every page uses.
  const winRate = closedCount ? wonDeals.length / closedCount : null;
  const wonValue = wonDeals.reduce((sum, d) => sum + Number(d.realized_revenue ?? d.amount), 0);
  const wonByDate = useMemo(() => wonDeals.map((d) => ({ at: d.closed_at, value: Number(d.realized_revenue ?? d.amount) })), [wonDeals]);
  const newLeads = monthOverMonth(leadRows.map((l) => l.created_at));
  const newDeals = monthOverMonth(dealRows.map((d) => d.created_at));

  const byStage = dealStageOrder
    .map((id) => ({ id, meta: dealStageMeta[id], count: dealRows.filter((d) => d.stage_id === id).length }))
    .filter((s) => s.count > 0 || !s.meta.isLost);
  const stageBars = byStage.map<BarPoint>((s) => ({ label: s.meta.label, title: s.meta.label, value: s.count }));
  const newest = leadRows.toSorted((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 6);
  const wait = (value: string) => (loading ? "…" : value);

  if (error) {
    return (
      <section className="orion-panel rounded-[20px] p-4 text-sm text-destructive" role="alert">
        Could not load CRM data: {error.message}
      </section>
    );
  }

  return (
    <div className="flex flex-col gap-4" aria-busy={loading}>
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Business numbers">
        <StatCard icon={Users} label="Customers & leads" value={wait(leadRows.length.toLocaleString())} delta={loading ? null : newLeads.change} caption={`+${newLeads.current} this month · ${fromAakaario} from AakaarIO`} info="Every lead in the CRM. The change compares leads added this month so far with the same days of last month." onClick={() => router.push("/leads")} />
        <StatCard icon={BriefcaseBusiness} label="Open deals" value={wait(openDeals.length.toLocaleString())} delta={loading ? null : newDeals.change} caption={`${dealRows.length.toLocaleString()} in total · +${newDeals.current} this month`} info="Deals that are neither won nor lost. The change compares deals created this month so far with the same days of last month." onClick={() => router.push("/deals")} />
        <StatCard icon={CircleDollarSign} label="Open pipeline" value={wait(formatMoney(pipelineValue, true))} caption="Sum of open deal values" info="The value of every open deal added up." onClick={() => router.push("/deals")} />
        <StatCard icon={AlertTriangle} label="Maintenance alerts" value={wait(alerts.length.toLocaleString())} caption={`${openTasks.length.toLocaleString()} open tasks overall`} info="Open tasks raised by the Maintenance Agent: an app down, a failed deploy, an escalation or low credits." onClick={() => router.push("/tasks")} />
      </section>

      <section className="grid gap-4 xl:grid-cols-[minmax(0,2.2fr)_minmax(300px,1fr)]" aria-label="Sales insights">
        <TrendCard title="Revenue insights" items={wonByDate} asOf={deals.dataUpdatedAt} format={compactMoney} what="won" each={DEALS_WON} onSelect={() => router.push("/deals")} />
        <InsightCard title="Sales overview" subtitle="All time" bodyClassName="flex flex-col justify-between gap-5 px-5 pb-5 pt-2">
          <Gauge share={winRate} value={winRate === null ? "—" : `${(winRate * 100).toFixed(1)}%`} label={winRate === null ? "No deals closed yet" : "Win rate"} />
          <TargetBar label="Revenue won" value={formatMoney(wonValue, true)} targetLabel="Won + open pipeline" target={formatMoney(wonValue + pipelineValue, true)} share={wonValue + pipelineValue ? wonValue / (wonValue + pipelineValue) : null} />
        </InsightCard>
      </section>

      <OnLeaveCard />

      <section className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <InsightCard title="Pipeline by stage" action={<Link href="/deals" className={link}>Open deals →</Link>}>
          {byStage.length === 0 ? <Empty>No stages yet — the first AakaarIO signup creates the customer lifecycle.</Empty> : (
            <PillBars data={stageBars} format={countDeals} tickFormat={plainNumber} height={292} ariaLabel="Deals in each pipeline stage" onSelect={(_, index) => router.push(`/deals?stage=${byStage[index].id}`)} empty="No deals yet." />
          )}
        </InsightCard>

        <InsightCard title="Newest leads" action={<Link href="/leads" className={link}>All leads →</Link>} bodyClassName="pt-1">
          {newest.length === 0 ? <Empty>No leads yet. New AakaarIO signups appear here automatically.</Empty> : (
            <ul className="divide-y divide-border/60">
              {newest.map((lead) => (
                <li key={lead.id} className="flex items-center gap-3 px-5 py-2.5 text-sm">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-primary/12 text-xs font-semibold text-primary">
                    {lead.first_name.charAt(0).toUpperCase()}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-foreground">{fullName(lead.first_name, lead.last_name)}</span>
                    <span className="block truncate text-xs text-muted-foreground">{lead.email ?? "—"}</span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block text-xs capitalize text-foreground">{leadStatusToUi(lead.status)}</span>
                    <span className="block text-xs text-muted-foreground">Score {lead.score}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </InsightCard>

        <InsightCard title="Maintenance Agent" action={<Link href="/tasks" className={link}>All tasks →</Link>} bodyClassName="pt-1">
          {alerts.length === 0 ? (
            <div className="flex h-full min-h-40 flex-col items-center justify-center gap-2 px-5 pb-6 text-center">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-success/10 text-success"><ListChecks className="h-5 w-5" /></span>
              <p className="text-sm font-medium text-foreground">All clear</p>
              <p className="max-w-[26ch] text-xs text-muted-foreground">No app is down, no deploy failed, nothing escalated.</p>
            </div>
          ) : (
            <ul className="divide-y divide-border/60">
              {alerts.slice(0, 6).map((task) => (
                <li key={task.id} className="px-5 py-2.5 text-sm">
                  <span className="flex items-center gap-2 font-medium text-foreground">
                    <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", /app down/i.test(task.title) ? "bg-destructive" : "bg-warning")} />
                    <span className="truncate">{task.title}</span>
                  </span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {task.due_date ? `Due ${formatDate(task.due_date)}` : "No due date"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </InsightCard>
      </section>
    </div>
  );
}
