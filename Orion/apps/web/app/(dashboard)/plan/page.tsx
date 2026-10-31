"use client";

/**
 * ORION plans — what "Upgrade to Pro" opens. Plans, a price estimator, the
 * feature matrix and the add-ons, all from the ORION pricing sheet
 * (features/plan/orion-pricing.ts). ORION is billed through AakaarIO, so the
 * plan buttons continue to AakaarIO's pricing at its ORION section.
 */

import { ArrowUpRight, Check, Minus, Sparkles } from "lucide-react";
import { useState } from "react";

import { planName, usePlan } from "@/features/crm/api";
import { OrionAddonShop } from "@/features/plan/addon-cart";
import { PriceEstimator } from "@/features/plan/estimator";
import {
  ESTIMATOR,
  FEATURE_MATRIX,
  ORION_PLANS,
  PRICING_NOTES,
  inr,
  type Cell,
  type OrionPlanId,
} from "@/features/plan/orion-pricing";
import { aakaarioUrl } from "@/shared/lib/aakaario";
import { cn } from "@/shared/lib/utils";

const ORION_BILLING = aakaarioUrl("/pricing#orion");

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
  return <span className="text-[12px] text-foreground">{value}</span>;
}

export default function PlanPage() {
  const { data } = usePlan();
  const current = currentPlanId(data?.plan);
  const [annual, setAnnual] = useState(false);

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-foreground">ORION plans</h1>
          <p className="mt-0.5 text-[12px] text-muted-foreground">
            {current ? (
              <>
                You’re on <span className="font-medium text-foreground">{planName(data?.plan)}</span>.
                {current === "orion_basic"
                  ? " Upgrade to Pro for automation, Google and Microsoft workflows and more seats."
                  : " Add capacity with add-ons whenever you need it."}
              </>
            ) : (
              "Two plans, priced for Indian teams. Billed through your AakaarIO account."
            )}
          </p>
        </div>
        <div className="flex rounded-lg border border-border p-0.5" role="radiogroup" aria-label="Billing period">
          {([["Monthly", false], ["Annual · save 20%", true]] as const).map(([label, value]) => (
            <button key={label} type="button" role="radio" aria-checked={annual === value} onClick={() => setAnnual(value)}
              className={cn("rounded-md px-3 py-1.5 text-[12px] font-medium transition",
                annual === value ? "bg-primary/15 text-primary" : "text-muted-foreground hover:text-foreground")}>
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
          const price = annual ? p.base * (1 - ESTIMATOR.annualDiscount) : p.base;
          return (
            <article key={p.id} className={cn("orion-panel relative flex flex-col p-5", isPro && "ring-1 ring-primary/40")}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="flex flex-wrap items-center gap-2 text-[15px] font-semibold text-foreground">
                    {p.name}
                    {isPro && (
                      <span className="flex items-center gap-1 rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold text-primary-foreground">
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
                <span className="text-2xl font-semibold text-foreground">{annual ? `from ${inr(price)}` : p.priceLabel}</span>
                <span className="text-[11px] text-muted-foreground">/ month · {p.usd} · ex-GST</span>
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                {annual
                  ? `Billed yearly at 20% off list (${p.priceLabel} / month).`
                  : `Base ${inr(p.base)} with ${p.usersIncluded} users; ${inr(p.extraUser)} per extra user.`}
              </p>
              <p className="mt-3 text-[12px] text-foreground/90">{p.offering}</p>

              <ul className="mt-4 flex flex-1 flex-col gap-2">
                {p.highlights.map((f) => (
                  <li key={f} className="flex items-start gap-2 text-[12px] text-muted-foreground">
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
                    {f}
                  </li>
                ))}
              </ul>

              <a
                href={ORION_BILLING}
                className={cn(
                  "mt-5 flex h-10 items-center justify-center gap-1.5 rounded-lg text-[12px] font-semibold transition active:scale-[0.99]",
                  isPro && !isCurrent ? "bg-primary text-primary-foreground hover:brightness-110" : "border border-border text-foreground hover:bg-foreground/[0.06]",
                )}
              >
                {isCurrent ? "Manage in AakaarIO billing" : isPro && current === "orion_basic" ? "Upgrade to ORION Pro" : `Get ${p.name}`}
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </article>
          );
        })}
      </section>

      {/* ── estimator (plan + every add-on → cart) ── */}
      <PriceEstimator current={current} annual={annual} />

      {/* ── feature matrix ── */}
      <section id="compare" className="orion-panel overflow-hidden" aria-labelledby="compare-title">
        <h2 id="compare-title" className="px-5 pt-5 text-[15px] font-semibold text-foreground">Compare plans</h2>
        <div className="overflow-x-auto">
          <table className="mt-3 w-full min-w-[640px] text-left">
            <thead>
              <tr className="border-b border-border text-[11px] uppercase tracking-[0.06em] text-muted-foreground">
                <th className="px-5 py-2.5 font-semibold">Feature</th>
                <th className="w-[130px] px-3 py-2.5 text-center font-semibold">Basic</th>
                <th className="w-[130px] px-3 py-2.5 text-center font-semibold text-primary">Pro</th>
                <th className="px-5 py-2.5 font-semibold">Notes</th>
              </tr>
            </thead>
            <tbody>
              {FEATURE_MATRIX.map((row) => (
                <tr key={row.feature} className="border-b border-border/60 last:border-0">
                  <td className="px-5 py-2.5 text-[12px] text-foreground">{row.feature}</td>
                  <td className="px-3 py-2.5 text-center"><CellMark value={row.basic} /></td>
                  <td className="px-3 py-2.5 text-center"><CellMark value={row.pro} /></td>
                  <td className="px-5 py-2.5 text-[11px] text-muted-foreground">{row.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* ── add-ons + cart ── */}
      <OrionAddonShop current={current} />

      <ul className="flex flex-col gap-1 pb-2 text-[11px] text-muted-foreground">
        {PRICING_NOTES.map((n) => (
          <li key={n}>· {n}</li>
        ))}
      </ul>
    </div>
  );
}
