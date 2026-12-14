"use client";

/**
 * ORION plans — what "Upgrade to Pro" opens. The two plans, a price
 * estimator, the feature matrix and the add-ons (features/plan/orion-pricing.ts).
 * ORION is billed through AakaarIO, so the Owner's plan buttons continue to
 * AakaarIO's ORION checkout; everyone else is told to ask the Owner.
 */

import { ArrowUpRight, Check, Minus, Sparkles } from "lucide-react";
import { useState } from "react";

import { OWNER, useMe } from "@/features/access/api";
import { planName, usePlan } from "@/features/crm/api";
import { OrionAddonShop } from "@/features/plan/addon-cart";
import { PriceEstimator } from "@/features/plan/estimator";
import {
  FEATURE_MATRIX,
  ORION_PLANS,
  PRICING_NOTES,
  inr,
  type Cell,
  type OrionPlanId,
  type Period,
} from "@/features/plan/orion-pricing";
import { aakaarioUrl } from "@/shared/lib/aakaario";
import { cn } from "@/shared/lib/utils";

const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });

function currentPlanId(plan: string | null | undefined): OrionPlanId | null {
  if (plan === "orion_pro" || plan === "premium") return "orion_pro";
  if (plan === "orion_basic" || plan === "orion_trial") return "orion_basic";
  return null;
}

function CellMark({ value }: { value: Cell }) {
  if (value === "yes") return <Check className="mx-auto h-4 w-4 text-primary" aria-label="Included" />;
  if (value === "no") return <Minus className="mx-auto h-4 w-4 text-muted-foreground/60" aria-label="Not available" />;
  if (value === "addon")
    return <span className="rounded-full border border-primary/30 px-2 py-0.5 text-[10.5px] font-medium text-primary">Add-on</span>;
  return <span className="text-sm text-foreground">{value}</span>;
}

export default function PlanPage() {
  const { data } = usePlan();
  const current = currentPlanId(data?.plan);
  const [per, setPer] = useState<Period>("year");
  const { data: me } = useMe();
  const isOwner = me?.level === OWNER;
  const until = data?.plan_expires_at ?? null;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-foreground">ORION plans</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {current ? (
              <>
                You’re on <span className="font-medium text-foreground">{planName(data?.plan)}</span>{until && `, paid until ${day(until)}`}.
                {current === "orion_basic"
                  ? " Upgrade to Pro for automation, Google and Microsoft workflows and more seats."
                  : " Add capacity with add-ons whenever you need it."}
              </>
            ) : (
              "Two plans for your whole company. GST is included in the price."
            )}
          </p>
        </div>
        <div className="flex rounded-lg border border-border p-0.5" role="group" aria-label="Pay by">
          {([["month", "Monthly"], ["year", "Yearly, 2 months free"]] as const).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={per === id} onClick={() => setPer(id)}
              className={cn("rounded-md px-3 py-1.5 text-sm font-medium transition",
                per === id ? "bg-primary/15 text-primary" : "text-muted-foreground hover:text-foreground")}>
              {label}
            </button>
          ))}
        </div>
      </header>

      {/* ── the two plans ── */}
      <section id="plans" className="grid gap-4 lg:grid-cols-2" aria-label="Plans">
        {ORION_PLANS.map((p) => {
          const isCurrent = p.id === current;
          const isPro = p.id === "orion_pro";
          return (
            <article key={p.id} className={cn("orion-panel relative flex flex-col p-5", isPro && "ring-1 ring-primary/40")}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="flex flex-wrap items-center gap-2 text-[15px] font-semibold text-foreground">
                    {p.name}
                    {isPro && (
                      <span className="flex items-center gap-1 rounded-full bg-primary px-2 py-0.5 text-xs font-bold text-primary-foreground">
                        <Sparkles className="h-3 w-3" aria-hidden="true" /> Recommended
                      </span>
                    )}
                  </h2>
                  <p className="mt-1 text-[11.5px] text-muted-foreground">{p.audience}</p>
                </div>
                {isCurrent && (
                  <span className="shrink-0 rounded-full border border-primary/40 bg-primary/10 px-2.5 py-1 text-[10.5px] font-semibold text-primary">Current plan</span>
                )}
              </div>

              <p className="mt-4 flex flex-wrap items-baseline gap-x-1.5">
                <span className="text-2xl font-semibold text-foreground">{inr(p.price[per])}</span>
                <span className="text-xs text-muted-foreground">a {per} · GST included</span>
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                One price for your whole company, with {p.usersIncluded} people included.
              </p>
              <p className="mt-3 text-sm text-foreground/90">{p.offering}</p>

              <ul className="mt-4 flex flex-1 flex-col gap-2">
                {p.highlights.map((f) => (
                  <li key={f} className="flex items-start gap-2 text-sm text-muted-foreground">
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
                    {f}
                  </li>
                ))}
              </ul>

              {isOwner ? (
                <a
                  href={aakaarioUrl(`/workspace/orion-plan?plan=${p.id}&per=${per}`)}
                  className={cn(
                    "mt-5 flex h-10 items-center justify-center gap-1.5 rounded-lg text-sm font-semibold transition active:scale-[0.99]",
                    isPro && !isCurrent ? "bg-primary text-primary-foreground hover:brightness-110" : "border border-border text-foreground hover:bg-foreground/[0.06]",
                  )}
                >
                  {isCurrent ? "View or renew" : isPro && current === "orion_basic" ? "Upgrade to ORION Pro" : `Get ${p.name}`}
                  <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              ) : (
                me && (
                  <p className="mt-5 text-sm text-muted-foreground">
                    {isCurrent ? "Your workspace’s Owner manages this plan." : "Ask your workspace’s Owner to change the plan."}
                  </p>
                )
              )}
            </article>
          );
        })}
      </section>

      {/* ── estimator (plan + every add-on → cart) ── */}
      <PriceEstimator current={current} per={per} />

      {/* ── feature matrix ── */}
      <section id="compare" className="orion-panel overflow-hidden" aria-labelledby="compare-title">
        <h2 id="compare-title" className="px-5 pt-5 text-[15px] font-semibold text-foreground">Compare plans</h2>
        <div className="overflow-x-auto">
          <table className="mt-3 w-full min-w-[640px] text-left">
            <thead>
              <tr className="border-b border-border text-xs uppercase tracking-[0.06em] text-muted-foreground">
                <th className="px-5 py-2.5 font-semibold">Feature</th>
                <th className="w-[130px] px-3 py-2.5 text-center font-semibold">Basic</th>
                <th className="w-[130px] px-3 py-2.5 text-center font-semibold text-primary">Pro</th>
                <th className="px-5 py-2.5 font-semibold">Notes</th>
              </tr>
            </thead>
            <tbody>
              {FEATURE_MATRIX.map((row) => (
                <tr key={row.feature} className="border-b border-border/60 last:border-0">
                  <td className="px-5 py-2.5 text-sm text-foreground">{row.feature}</td>
                  <td className="px-3 py-2.5 text-center"><CellMark value={row.basic} /></td>
                  <td className="px-3 py-2.5 text-center"><CellMark value={row.pro} /></td>
                  <td className="px-5 py-2.5 text-xs text-muted-foreground">{row.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* ── add-ons + cart ── */}
      <OrionAddonShop current={current} />

      <ul className="flex flex-col gap-1 pb-2 text-xs text-muted-foreground">
        {PRICING_NOTES.map((n) => (
          <li key={n}>· {n}</li>
        ))}
      </ul>
    </div>
  );
}
