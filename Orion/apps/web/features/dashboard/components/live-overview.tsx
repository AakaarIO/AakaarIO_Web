"use client";

import { Skeleton } from "@/shared/components/ui/skeleton";
import Link from "next/link";
import { AlertTriangle, BriefcaseBusiness, CircleDollarSign, ListChecks, Users } from "lucide-react";
import { fullName, leadStatusToUi, useDealStages, useDeals, useLeads, useTasks } from "@/features/crm/api";
import { cn, formatDate } from "@/shared/lib/utils";

const MAINTENANCE = /app down|escalat|deploy failed|credits running low/i;

function formatMoney(value: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(value);
}

function Kpi({ label, value, hint, icon: Icon, tone, href }: {
  label: string; value: string | null; hint: string; icon: typeof Users; tone: string; href: string;
}) {
  return (
    <Link href={href} className="orion-panel group flex flex-col gap-2 p-4 transition hover:bg-foreground/[0.03]">
      <span className="flex items-center justify-between text-xs text-muted-foreground">
        {label}
        <span className="orion-glass-icon grid h-7 w-7 place-items-center rounded-lg" style={{ color: tone }}>
          <Icon className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
      </span>
      {value === null ? (
        <Skeleton className="h-8 w-20" />
      ) : (
        <span className="text-2xl font-semibold tabular-nums tracking-tight text-foreground">{value}</span>
      )}
      <span className="text-xs text-muted-foreground">{hint}</span>
    </Link>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="px-4 py-8 text-center text-xs text-muted-foreground">{children}</p>;
}

/**
 * The dashboard's business numbers, from the CRM API. AakaarIO customers,
 * their lifecycle deals and the Maintenance Agent's alerts arrive here
 * through the ingest pipeline within seconds of happening.
 */
export function LiveOverview() {
  const leads = useLeads();
  const deals = useDeals();
  const tasks = useTasks();
  const { dealStageOrder, dealStageMeta } = useDealStages();

  const loading = leads.isLoading || deals.isLoading || tasks.isLoading;
  const error = leads.error ?? deals.error ?? tasks.error;
  const leadRows = leads.data ?? [];
  const dealRows = deals.data ?? [];
  const openTasks = (tasks.data ?? []).filter((t) => t.status === "OPEN");
  const alerts = openTasks.filter((t) => MAINTENANCE.test(t.title));
  const openDeals = dealRows.filter((d) => d.status === "OPEN");
  const pipelineValue = openDeals.reduce((sum, d) => sum + Number(d.amount), 0);
  const fromAakaario = leadRows.filter((l) => l.source === "aakaario").length;

  const byStage = dealStageOrder
    .map((id) => ({ id, meta: dealStageMeta[id], count: dealRows.filter((d) => d.stage_id === id).length }))
    .filter((s) => s.count > 0 || !s.meta.isLost);
  const maxCount = Math.max(1, ...byStage.map((s) => s.count));
  const newest = leadRows.toSorted((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 6);

  if (error) {
    return (
      <section className="orion-panel p-4 text-sm text-destructive" role="alert">
        Could not load CRM data: {error.message}
      </section>
    );
  }

  return (
    <div className="flex flex-col gap-3" aria-busy={loading}>
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Customers & leads" value={loading ? null : String(leadRows.length)} hint={`${fromAakaario} from AakaarIO`} icon={Users} tone="#ff8f36" href="/leads" />
        <Kpi label="Open deals" value={loading ? null : String(openDeals.length)} hint={`${dealRows.length} in total`} icon={BriefcaseBusiness} tone="#6aa9ff" href="/deals" />
        <Kpi label="Open pipeline" value={loading ? null : formatMoney(pipelineValue)} hint="sum of open deal values" icon={CircleDollarSign} tone="#22c55e" href="/deals" />
        <Kpi label="Maintenance alerts" value={loading ? null : String(alerts.length)} hint={`${openTasks.length} open tasks overall`} icon={AlertTriangle} tone={alerts.length ? "#ef4444" : "#a1a1aa"} href="/tasks" />
      </section>

      <section className="grid grid-cols-1 gap-3 xl:grid-cols-3">
        <div className="orion-panel">
          <header className="flex items-center justify-between border-b border-border px-4 py-3">
            <h2 className="text-sm font-semibold text-foreground">Pipeline by stage</h2>
            <Link href="/deals" className="text-xs text-primary">Open deals →</Link>
          </header>
          {byStage.length === 0 ? <Empty>No stages yet — the first AakaarIO signup creates the customer lifecycle.</Empty> : (
            <ul className="space-y-2.5 p-4">
              {byStage.map(({ id, meta, count }) => (
                <li key={id} className="text-xs">
                  <div className="flex justify-between text-foreground"><span>{meta.label}</span><span className="tabular-nums text-muted-foreground">{count}</span></div>
                  <div className="mt-1 h-1.5 rounded-full bg-foreground/[0.06]">
                    <div className="h-1.5 rounded-full" style={{ width: `${(count / maxCount) * 100}%`, background: meta.color }} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="orion-panel">
          <header className="flex items-center justify-between border-b border-border px-4 py-3">
            <h2 className="text-sm font-semibold text-foreground">Newest customers</h2>
            <Link href="/leads" className="text-xs text-primary">All leads →</Link>
          </header>
          {newest.length === 0 ? <Empty>No customers yet. New AakaarIO signups appear here automatically.</Empty> : (
            <ul className="divide-y divide-border">
              {newest.map((lead) => (
                <li key={lead.id} className="flex items-center gap-3 px-4 py-2.5 text-xs">
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-primary/12 text-xs font-semibold text-primary">
                    {lead.first_name.charAt(0).toUpperCase()}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-foreground">{fullName(lead.first_name, lead.last_name)}</span>
                    <span className="block truncate text-xs text-muted-foreground">{lead.email ?? "—"}</span>
                  </span>
                  <span className="text-right">
                    <span className="block capitalize text-foreground">{leadStatusToUi(lead.status)}</span>
                    <span className="block text-xs text-muted-foreground">health {lead.score}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="orion-panel">
          <header className="flex items-center justify-between border-b border-border px-4 py-3">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground"><ListChecks className="h-3.5 w-3.5 text-primary" />Maintenance Agent</h2>
            <Link href="/tasks" className="text-xs text-primary">All tasks →</Link>
          </header>
          {alerts.length === 0 ? <Empty>All clear — no app is down, no deploy failed, nothing escalated.</Empty> : (
            <ul className="divide-y divide-border">
              {alerts.slice(0, 6).map((task) => (
                <li key={task.id} className="px-4 py-2.5 text-xs">
                  <span className="flex items-center gap-2 font-medium text-foreground">
                    <span className={cn("h-1.5 w-1.5 rounded-full", /app down/i.test(task.title) ? "bg-destructive" : "bg-warning")} />
                    {task.title}
                  </span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {task.due_date ? `Due ${formatDate(task.due_date)}` : "No due date"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
