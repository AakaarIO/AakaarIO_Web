"use client";

/**
 * "Estimate your monthly price" — the ORION pricing sheet's calculator with the
 * full add-on catalogue. The plan part (base + extra users) is the subscription;
 * the add-ons can go straight into the cart (store/addon-cart-store), which is
 * paid in AakaarIO billing. Add-ons are billed monthly, so the annual discount
 * applies to the plan only.
 */

import { ArrowUpRight, Minus, Plus, ShoppingCart } from "lucide-react";
import { useMemo, useState } from "react";

import { addonById, addonStatus, planLabel } from "@/features/plan/addon-cart";
import { ADDON_PRICE, ESTIMATOR, ORION_PLANS, inr, type OrionPlanId } from "@/features/plan/orion-pricing";
import { aakaarioUrl } from "@/shared/lib/aakaario";
import { cn } from "@/shared/lib/utils";
import { useAddonCart } from "@/store/addon-cart-store";

function Stepper({ label, value, set, min = 0, max = 99, hint }: { label: string; value: number; set: (n: number) => void; min?: number; max?: number; hint?: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="min-w-0">
        <span className="block text-[12px] text-foreground">{label}</span>
        {hint && <span className="block text-[10.5px] text-muted-foreground">{hint}</span>}
      </span>
      <span className="flex shrink-0 items-center gap-1.5">
        <button type="button" aria-label={`Fewer: ${label}`} onClick={() => set(Math.max(min, value - 1))} disabled={value <= min}
          className="grid h-7 w-7 place-items-center rounded-md border border-border text-foreground transition hover:bg-foreground/[0.06] disabled:opacity-40">
          <Minus className="h-3.5 w-3.5" />
        </button>
        <span className="w-8 text-center text-[13px] font-semibold tabular-nums text-foreground" aria-live="polite">{value}</span>
        <button type="button" aria-label={`More: ${label}`} onClick={() => set(Math.min(max, value + 1))} disabled={value >= max}
          className="grid h-7 w-7 place-items-center rounded-md border border-border text-foreground transition hover:bg-foreground/[0.06] disabled:opacity-40">
          <Plus className="h-3.5 w-3.5" />
        </button>
      </span>
    </div>
  );
}

function Choice({ label, options, value, set, hint }: { label: string; options: string[]; value: string; set: (v: string) => void; hint?: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="min-w-0">
        <span className="block text-[12px] text-foreground">{label}</span>
        {hint && <span className="block text-[10.5px] text-muted-foreground">{hint}</span>}
      </span>
      <span className="flex rounded-lg border border-border p-0.5" role="radiogroup" aria-label={label}>
        {options.map((o) => (
          <button key={o} type="button" role="radio" aria-checked={value === o} onClick={() => set(o)}
            className={cn("rounded-md px-2.5 py-1 text-[11px] font-medium transition", value === o ? "bg-primary/15 text-primary" : "text-muted-foreground hover:text-foreground")}>
            {o}
          </button>
        ))}
      </span>
    </div>
  );
}

const TIER_ID: Record<string, Record<string, string>> = {
  nova: { Pro: "nova_pro", Max: "nova_max" },
  intelligence: { Pro: "intel_pro", Max: "intel_max" },
  storage: { Basic: "storage_basic", Pro: "storage_pro", Max: "storage_max" },
};

export function PriceEstimator({ current, annual }: { current: OrionPlanId | null; annual: boolean }) {
  const [estPlan, setEstPlan] = useState<OrionPlanId>(current ?? "orion_pro");
  const plan = ORION_PLANS.find((p) => p.id === estPlan)!;
  const [users, setUsers] = useState(plan.usersIncluded);
  const [std, setStd] = useState(0);
  const [prem, setPrem] = useState(0);
  const [mcp, setMcp] = useState(0);
  const [automation, setAutomation] = useState(0);
  const [wf10, setWf10] = useState(0);
  const [wf25, setWf25] = useState(0);
  const [wf50, setWf50] = useState(0);
  const [nova, setNova] = useState("None");
  const [intel, setIntel] = useState("None");
  const [storage, setStorage] = useState("None");
  const [whatsapp, setWhatsapp] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const { set: setCart, setOpen } = useAddonCart();

  const basic = estPlan === "orion_basic";
  // which tiers the sheet offers on each plan (Pro already includes Nova Pro and Intelligence Pro)
  const novaOptions = basic ? ["None", "Pro"] : ["None", "Max"];
  const intelOptions = basic ? ["None", "Pro"] : ["None", "Max"];
  const storageOptions = basic ? ["None", "Basic", "Pro"] : ["None", "Basic", "Pro", "Max"];
  const novaPick = novaOptions.includes(nova) ? nova : "None";
  const intelPick = intelOptions.includes(intel) ? intel : "None";
  const storagePick = storageOptions.includes(storage) ? storage : "None";

  const pickPlan = (id: OrionPlanId) => {
    const p = ORION_PLANS.find((x) => x.id === id)!;
    setEstPlan(id);
    setUsers((u) => Math.min(p.maxUsers, Math.max(p.usersIncluded, u)));
    setNote(null);
  };
  const touch = <T,>(fn: (v: T) => void) => (v: T) => {
    fn(v);
    setNote(null);
  };

  // the add-ons as billing lines (id → quantity) — what goes in the cart
  const addons = useMemo(() => {
    const lines: [string, number][] = [];
    if (std + mcp > 0) lines.push(["conn_std", std + mcp]);
    if (prem > 0) lines.push(["conn_prem", prem]);
    if (automation > 0) lines.push(["automation", automation]);
    if (wf10 > 0) lines.push(["wf_10", wf10]);
    if (wf25 > 0) lines.push(["wf_25", wf25]);
    if (wf50 > 0) lines.push(["wf_50", wf50]);
    if (novaPick !== "None") lines.push([TIER_ID.nova[novaPick], 1]);
    if (intelPick !== "None") lines.push([TIER_ID.intelligence[intelPick], 1]);
    if (storagePick !== "None") lines.push([TIER_ID.storage[storagePick], 1]);
    if (whatsapp) lines.push(["whatsapp", 1]);
    return lines;
  }, [std, mcp, prem, automation, wf10, wf25, wf50, novaPick, intelPick, storagePick, whatsapp]);

  const extraUsers = Math.max(0, users - plan.usersIncluded);
  const planMonthly = plan.base + extraUsers * plan.extraUser;
  const planBilled = annual ? planMonthly * (1 - ESTIMATOR.annualDiscount) : planMonthly;
  const addonsMonthly = addons.reduce((t, [id, q]) => t + (ADDON_PRICE[id] ?? 0) * q, 0);
  const total = planBilled + addonsMonthly;
  const gst = total * ESTIMATOR.gst;

  const addToCart = () => {
    const skipped: string[] = [];
    const take: [string, number][] = [];
    for (const [id, q] of addons) {
      const st = addonStatus(addonById[id], current);
      if (st.ok) take.push([id, q]);
      else skipped.push(`${addonById[id].name} (${st.text})`);
    }
    if (take.length) {
      setCart((c) => {
        const next = { ...c };
        for (const [id, q] of take) {
          const tier = addonById[id].tier;
          if (tier) for (const k of Object.keys(next)) if (addonById[k]?.tier === tier) delete next[k]; // one tier at a time
          next[id] = Math.min(addonById[id].maxQty, q);
        }
        return next;
      });
    }
    setNote(
      take.length
        ? `${take.length} add-on${take.length === 1 ? "" : "s"} added to your cart.${skipped.length ? ` Not added: ${skipped.join("; ")}.` : ""}`
        : `Nothing added — ${skipped.join("; ")}.`,
    );
    if (take.length) setOpen(true);
  };

  const conn = plan.connectorsIncluded;
  return (
    <section id="estimate" className="orion-panel grid gap-6 p-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)]" aria-labelledby="estimate-title">
      <div className="flex flex-col gap-3.5">
        <div>
          <h2 id="estimate-title" className="text-[15px] font-semibold text-foreground">Estimate your monthly price</h2>
          <p className="mt-0.5 text-[11.5px] text-muted-foreground">The pricing sheet’s calculator, with every ORION add-on. Add your choices to the cart when you’re ready.</p>
        </div>

        <p className="mt-1 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Plan &amp; team</p>
        <Choice label="Plan" options={["ORION Basic", "ORION Pro"]} value={plan.name} set={(v) => pickPlan(v === "ORION Basic" ? "orion_basic" : "orion_pro")} />
        <Stepper label="CRM users" value={users} set={touch(setUsers)} min={plan.usersIncluded} max={plan.maxUsers} hint={`${plan.usersIncluded} included · ${inr(plan.extraUser)} per extra user · up to ${plan.maxUsers}`} />

        <p className="mt-2 border-t border-border pt-3 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Add-ons</p>
        <Stepper label="Standard connectors" value={std} set={touch(setStd)} max={20 - mcp} hint={`Slack, Notion and similar · ₹499 each · beyond the plan’s ${conn}`} />
        <Stepper label="Premium connectors" value={prem} set={touch(setPrem)} max={20} hint="Jira, Salesforce, Tally-class APIs · ₹999 each" />
        <Stepper label="MCP connectors" value={mcp} set={touch(setMcp)} max={20 - std} hint="Billed as a standard connector · ₹499 each" />
        <Stepper label="Automation packs" value={automation} set={touch(setAutomation)} max={20} hint={plan.automationPacksIncluded ? "10,000 runs each · ₹1,499 · Pro already includes 1" : "10,000 runs each · ₹1,499"} />
        <Stepper label="Workforce +10 seats" value={wf10} set={touch(setWf10)} max={10} hint="₹1,000 per pack" />
        <Stepper label="Workforce +25 seats" value={wf25} set={touch(setWf25)} max={10} hint="₹2,000 per pack" />
        <Stepper label="Workforce +50 seats" value={wf50} set={touch(setWf50)} max={10} hint="₹3,000 per pack" />
        <Choice label="Nova AI" options={novaOptions} value={novaPick} set={touch(setNova)} hint={basic ? "Pro: +1,000 queries · ₹1,000" : "Pro is included · Max: +2,000 queries · ₹2,500"} />
        <Choice label="Intelligence" options={intelOptions} value={intelPick} set={touch(setIntel)} hint={basic ? "Pro: 10–15 reports · ₹599" : "Pro is included · Max: unlimited · ₹999"} />
        <Choice label="Storage optimisation" options={storageOptions} value={storagePick} set={touch(setStorage)} hint="₹599 / ₹999 / ₹1,799" />
        <label className="flex cursor-pointer items-center justify-between gap-3">
          <span>
            <span className="block text-[12px] text-foreground">WhatsApp Business</span>
            <span className="block text-[10.5px] text-muted-foreground">₹999 · Meta message fees on top at cost +15%</span>
          </span>
          <input type="checkbox" checked={whatsapp} onChange={(e) => touch(setWhatsapp)(e.target.checked)} className="h-4 w-4 accent-[var(--color-primary)]" />
        </label>
        <p className="text-[10.5px] text-muted-foreground">
          Data Belt (from ₹25,000 / month, ORION Pro) is priced after scoping —{" "}
          <a href={aakaarioUrl("/pricing#addons")} className="font-medium text-primary">request a quote</a>.
        </p>
      </div>

      <div className="flex flex-col rounded-xl border border-border bg-foreground/[0.02] p-4">
        <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Price build · per month</p>

        <p className="mt-3 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">Plan</p>
        <ul className="mt-1.5 flex flex-col gap-1.5">
          <li className="flex justify-between gap-3 text-[12px]"><span className="text-muted-foreground">{plan.name} ({plan.usersIncluded} users)</span><span className="tabular-nums text-foreground">{inr(plan.base)}</span></li>
          {extraUsers > 0 && <li className="flex justify-between gap-3 text-[12px]"><span className="text-muted-foreground">Extra users × {extraUsers}</span><span className="tabular-nums text-foreground">{inr(extraUsers * plan.extraUser)}</span></li>}
          {annual && <li className="flex justify-between gap-3 text-[12px]"><span className="text-muted-foreground">Annual billing −20%</span><span className="tabular-nums text-primary">−{inr(planMonthly - planBilled)}</span></li>}
        </ul>

        <p className="mt-3 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">Add-ons</p>
        {addons.length === 0 ? (
          <p className="mt-1.5 text-[11.5px] text-muted-foreground">None yet — pick some on the left.</p>
        ) : (
          <ul className="mt-1.5 flex flex-col gap-1.5">
            {addons.map(([id, q]) => {
              const st = addonStatus(addonById[id], current);
              return (
                <li key={id} className="flex justify-between gap-3 text-[12px]">
                  <span className="text-muted-foreground">
                    {addonById[id].name}{q > 1 ? ` × ${q}` : ""}
                    {!st.ok && <span className="ml-1.5 text-[10.5px] text-amber-400">· {st.text}</span>}
                  </span>
                  <span className="tabular-nums text-foreground">{inr((ADDON_PRICE[id] ?? 0) * q)}</span>
                </li>
              );
            })}
          </ul>
        )}

        <div className="mt-3 border-t border-border pt-3">
          <div className="flex justify-between text-[11.5px] text-muted-foreground"><span>Plan</span><span className="tabular-nums">{inr(planBilled)}</span></div>
          <div className="flex justify-between text-[11.5px] text-muted-foreground"><span>Add-ons</span><span className="tabular-nums">{inr(addonsMonthly)}</span></div>
          <div className="mt-1 flex items-baseline justify-between">
            <span className="text-[12px] text-foreground">Total, ex-GST</span>
            <span className="text-2xl font-semibold tabular-nums text-foreground" aria-live="polite">{inr(total)}</span>
          </div>
          <div className="mt-1 flex justify-between text-[11.5px] text-muted-foreground"><span>GST 18%</span><span className="tabular-nums">{inr(gst)}</span></div>
          <div className="flex justify-between text-[11.5px] text-muted-foreground"><span>Total incl. GST</span><span className="tabular-nums">{inr(total + gst)}</span></div>
          <div className="flex justify-between text-[11.5px] text-muted-foreground"><span>Per user</span><span className="tabular-nums">{inr(total / users)}</span></div>
        </div>
        {annual && <p className="mt-2 text-[10.5px] text-muted-foreground">Add-ons are billed monthly; the annual discount applies to the plan.</p>}

        {note && <p className="mt-3 rounded-lg border border-primary/30 bg-primary/[0.07] px-3 py-2 text-[11.5px] text-foreground" role="status">{note}</p>}

        <div className="mt-4 flex flex-col gap-2">
          <button type="button" onClick={addToCart} disabled={!addons.length}
            className="flex h-10 items-center justify-center gap-1.5 rounded-lg border border-primary/50 text-[12px] font-semibold text-foreground transition hover:bg-primary/10 disabled:cursor-not-allowed disabled:opacity-50">
            <ShoppingCart className="h-3.5 w-3.5" aria-hidden="true" /> Add these add-ons to cart
          </button>
          <a href={aakaarioUrl("/pricing#orion")} className="flex h-10 items-center justify-center gap-1.5 rounded-lg bg-primary text-[12px] font-semibold text-primary-foreground transition hover:brightness-110">
            {current && current !== estPlan ? `Change to ${planLabel(estPlan)}` : `Continue with ${plan.name}`} <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </div>
      </div>
    </section>
  );
}
