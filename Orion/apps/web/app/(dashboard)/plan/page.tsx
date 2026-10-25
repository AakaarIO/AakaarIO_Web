"use client";

import { Check, Sparkles } from "lucide-react";
import { toast } from "sonner";

import { cn } from "@/shared/lib/utils";
import {
  isSubscribed,
  useSubscriptionStore,
  type PlanId,
} from "@/store/subscription-store";

const tiers: {
  id: PlanId;
  name: string;
  price: string;
  cadence: string;
  tagline: string;
  features: string[];
  highlight?: boolean;
}[] = [
  {
    id: "free",
    name: "Free",
    price: "$0",
    cadence: "forever",
    tagline: "The CRM core, for a single workspace.",
    features: [
      "Up to 3 seats",
      "Leads, deals, contacts, and tasks",
      "1 connected source",
      "7-day activity history",
    ],
  },
  {
    id: "pro",
    name: "Pro",
    price: "$24",
    cadence: "per seat / month",
    tagline: "Automation and the assistant across your whole workspace.",
    highlight: true,
    features: [
      "Unlimited seats",
      "Nova assistant across every page",
      "Unlimited connected sources",
      "Automations and playbooks",
      "Intelligence Hub with document Q&A",
      "12-month activity history",
    ],
  },
  {
    id: "scale",
    name: "Scale",
    price: "$59",
    cadence: "per seat / month",
    tagline: "The Data Belt, governance, and support commitments.",
    features: [
      "Everything in Pro",
      "Data Belt: pipelines, lakehouse, semantic layer",
      "Schema registry and data-quality SLOs",
      "SSO, audit log, and role-based access",
      "99.9% uptime SLA with priority support",
    ],
  },
];

export default function PlanPage() {
  const plan = useSubscriptionStore((s) => s.plan);
  const setPlan = useSubscriptionStore((s) => s.setPlan);

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h1 className="text-xl font-semibold text-foreground">Plan & billing</h1>
        <p className="mt-0.5 text-[12px] text-muted-foreground">
          You are on the{" "}
          <span className="font-medium text-foreground">
            {tiers.find((tier) => tier.id === plan)?.name}
          </span>{" "}
          plan.
          {isSubscribed(plan)
            ? " Manage or change it below."
            : " Upgrade to unlock automation, the assistant, and the Data Belt."}
        </p>
      </header>

      <section className="grid gap-4 lg:grid-cols-3">
        {tiers.map((tier) => {
          const current = tier.id === plan;
          return (
            <article
              key={tier.id}
              className={cn(
                "orion-panel relative flex flex-col p-5",
                tier.highlight && "ring-1 ring-primary/40",
              )}
            >
              {tier.highlight ? (
                <span className="absolute -top-2.5 left-5 flex items-center gap-1 rounded-full bg-primary px-2.5 py-1 text-[10px] font-bold text-primary-foreground">
                  <Sparkles className="h-3 w-3" />
                  Most popular
                </span>
              ) : null}

              <h2 className="text-[15px] font-semibold text-foreground">
                {tier.name}
              </h2>
              <p className="mt-1 text-[11px] text-muted-foreground">
                {tier.tagline}
              </p>

              <p className="mt-4 flex items-baseline gap-1.5">
                <span className="text-2xl font-semibold text-foreground">
                  {tier.price}
                </span>
                <span className="text-[11px] text-muted-foreground">
                  {tier.cadence}
                </span>
              </p>

              <ul className="mt-4 flex flex-1 flex-col gap-2">
                {tier.features.map((feature) => (
                  <li
                    key={feature}
                    className="flex items-start gap-2 text-[12px] text-muted-foreground"
                  >
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                    {feature}
                  </li>
                ))}
              </ul>

              <button
                type="button"
                disabled={current}
                onClick={() => {
                  setPlan(tier.id);
                  toast.success(
                    tier.id === "free"
                      ? "Switched to the Free plan"
                      : `Now on the ${tier.name} plan`,
                  );
                }}
                className={cn(
                  "mt-5 h-10 rounded-lg text-[12px] font-semibold transition active:scale-[0.99]",
                  current
                    ? "cursor-default border border-border text-muted-foreground"
                    : tier.highlight
                      ? "bg-primary text-primary-foreground hover:brightness-110"
                      : "border border-border text-foreground hover:bg-foreground/[0.06]",
                )}
              >
                {current
                  ? "Current plan"
                  : tier.id === "free"
                    ? "Downgrade"
                    : `Choose ${tier.name}`}
              </button>
            </article>
          );
        })}
      </section>

      {/* Said plainly: there is no billing backend, and the buttons above only
          move local state. Better to state that than imply a charge. */}
      <p className="text-[11px] text-muted-foreground">
        Billing is not connected yet — selecting a plan changes this workspace
        locally so you can preview the gated surfaces. No payment is taken.
      </p>
    </div>
  );
}
