"use client";

import { ArrowLeft, ArrowRight, Check, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { FieldError } from "@/shared/components/ui/field-error";
import { useFormValidation } from "@/shared/hooks/use-form-validation";
import { usePersistedState } from "@/shared/hooks/use-persisted-state";
import { cn } from "@/shared/lib/utils";
import { maxLength, required, rules } from "@/shared/lib/validators";
import { useAuthStore } from "@/store/auth-store";
import { OWNER, useMe } from "@/features/access/api";

/**
 * First sign-in questionnaire: company, team size, what they sell and their
 * main goal. The CRM API has no workspace-profile endpoint yet, so answers are
 * kept on this device per user (read them with useOnboardingProfile). Shown
 * once; skipping counts as done.
 */

export const TEAM_SIZES = ["Just me", "2–10", "11–50", "51–200", "200+"] as const;
export const GOALS = [
  "Find more leads",
  "Close more deals",
  "Keep customers happy",
  "Organise my team",
] as const;

export interface OnboardingProfile {
  status: "pending" | "done" | "skipped";
  company: string;
  teamSize: string;
  sells: string;
  goal: string;
  completedAt?: string;
}

const EMPTY: OnboardingProfile = { status: "pending", company: "", teamSize: "", sells: "", goal: "" };

export function useOnboardingProfile() {
  const userId = useAuthStore((state) => state.user?.id ?? "anon");
  return usePersistedState<OnboardingProfile>(`orion:onboarding:${userId}`, EMPTY);
}

type Answers = Pick<OnboardingProfile, "company" | "teamSize" | "sells" | "goal">;

const STEP_RULES = [
  { company: rules(required("your company name"), maxLength(120, "The company name")) },
  { teamSize: (v: string) => (v ? null : "Pick the size that's closest.") },
  {
    sells: rules(required("what you sell, in a few words"), maxLength(200, "This")),
    goal: (v: string) => (v ? null : "Pick the goal that matters most right now."),
  },
] as const;

export function OnboardingDialog() {
  const me = useMe().data;
  const [profile, setProfile] = useOnboardingProfile();
  // usePersistedState starts from the default until storage is read; wait a tick
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const id = window.setTimeout(() => setReady(true), 0);
    return () => window.clearTimeout(id);
  }, []);

  // Only an Owner sets the company up; people who join one already have it.
  if (me?.level !== OWNER) return null;
  if (!ready || profile.status !== "pending") return null;
  return (
    <Questionnaire
      // The workspace already has a name: start from it instead of a blank box.
      initial={{ ...profile, company: profile.company || me.workspace_name || "" }}
      onFinish={(answers) => {
        setProfile({ ...answers, status: "done", completedAt: new Date().toISOString() });
        toast.success(`Welcome aboard${answers.company ? `, ${answers.company}` : ""}!`);
      }}
      onSkip={() => setProfile((current) => ({ ...current, status: "skipped" }))}
    />
  );
}

function Questionnaire({
  initial,
  onFinish,
  onSkip,
}: {
  initial: Answers;
  onFinish: (answers: Answers) => void;
  onSkip: () => void;
}) {
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<Answers>({
    company: initial.company,
    teamSize: initial.teamSize,
    sells: initial.sells,
    goal: initial.goal,
  });
  const titleId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const v = useFormValidation(answers, STEP_RULES[step], `onboarding-${step}`);
  const set = <K extends keyof Answers>(key: K, value: Answers[K]) => setAnswers((a) => ({ ...a, [key]: value }));

  useEffect(() => {
    formRef.current?.querySelector<HTMLElement>("input, [role=radio]")?.focus();
  }, [step]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onSkip();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onSkip]);

  const next = (event: FormEvent) => {
    event.preventDefault();
    if (!v.validateAll()) return;
    if (step < 2) {
      v.reset();
      setStep(step + 1);
    } else {
      onFinish({ ...answers, company: answers.company.trim(), sells: answers.sells.trim() });
    }
  };

  const chip = (selected: boolean) =>
    cn(
      "rounded-lg border px-3 py-2 text-xs transition",
      selected ? "border-primary bg-primary/10 text-primary" : "border-border text-foreground hover:bg-foreground/[0.05]",
    );

  return (
    <div className="fixed inset-0 z-[65] grid place-items-center p-4">
      <div className="absolute inset-0 bg-surface-overlay backdrop-blur-sm" aria-hidden="true" />
      <form
        ref={formRef}
        onSubmit={next}
        noValidate
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative w-full max-w-md rounded-xl border border-border bg-card p-5 shadow-floating"
      >
        <div className="flex items-center justify-between">
          <p className="text-xs text-muted-foreground">Step {step + 1} of 3</p>
          <button type="button" onClick={onSkip} className="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground">
            Skip for now <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
        <div className="mt-2 flex gap-1" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <span key={i} className={cn("h-1 flex-1 rounded-full", i <= step ? "bg-primary" : "bg-foreground/10")} />
          ))}
        </div>

        {step === 0 ? (
          <>
            <h2 id={titleId} className="mt-5 text-base font-semibold text-foreground">Welcome! What&apos;s your company called?</h2>
            <p className="mt-1 text-xs text-muted-foreground">Three quick questions so we can set things up around how you work.</p>
            <label className="mt-4 block text-xs text-muted-foreground">
              Company name
              <input
                value={answers.company}
                onChange={(e) => set("company", e.target.value)}
                {...v.field("company")}
                autoComplete="organization"
                placeholder="e.g. Acme Studio"
                className="orion-glass-control mt-1.5 h-10 w-full rounded-lg px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-primary/50 aria-[invalid]:border-destructive/60"
              />
            </label>
            <FieldError id={v.errorId("company")} message={v.error("company")} />
          </>
        ) : step === 1 ? (
          <fieldset>
            <legend id={titleId} className="mt-5 text-base font-semibold text-foreground">How many people are on your team?</legend>
            <p className="mt-1 text-xs text-muted-foreground">Including you. You can invite them later.</p>
            <div className="mt-4 flex flex-wrap gap-2" role="radiogroup" aria-describedby={v.error("teamSize") ? v.errorId("teamSize") : undefined}>
              {TEAM_SIZES.map((size) => (
                <button key={size} type="button" role="radio" aria-checked={answers.teamSize === size} onClick={() => set("teamSize", size)} className={chip(answers.teamSize === size)}>
                  {size}
                </button>
              ))}
            </div>
            <FieldError id={v.errorId("teamSize")} message={v.error("teamSize")} />
          </fieldset>
        ) : (
          <>
            <h2 id={titleId} className="mt-5 text-base font-semibold text-foreground">What do you sell, and what&apos;s the main goal?</h2>
            <label className="mt-4 block text-xs text-muted-foreground">
              What you sell
              <input
                value={answers.sells}
                onChange={(e) => set("sells", e.target.value)}
                {...v.field("sells")}
                placeholder="e.g. Website design for restaurants"
                className="orion-glass-control mt-1.5 h-10 w-full rounded-lg px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-primary/50 aria-[invalid]:border-destructive/60"
              />
            </label>
            <FieldError id={v.errorId("sells")} message={v.error("sells")} />
            <p className="mt-4 text-xs text-muted-foreground">Main goal right now</p>
            <div className="mt-1.5 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Main goal">
              {GOALS.map((goal) => (
                <button key={goal} type="button" role="radio" aria-checked={answers.goal === goal} onClick={() => set("goal", goal)} className={chip(answers.goal === goal)}>
                  {goal}
                </button>
              ))}
            </div>
            <FieldError id={v.errorId("goal")} message={v.error("goal")} />
          </>
        )}

        <div className="mt-6 flex items-center justify-between">
          {step > 0 ? (
            <button type="button" onClick={() => { v.reset(); setStep(step - 1); }} className="flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground">
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Back
            </button>
          ) : <span />}
          <button type="submit" className="flex h-9 items-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-primary/90 active:scale-[0.98]">
            {step < 2 ? <>Next <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" /></> : <>Finish <Check className="h-3.5 w-3.5" aria-hidden="true" /></>}
          </button>
        </div>
      </form>
    </div>
  );
}
