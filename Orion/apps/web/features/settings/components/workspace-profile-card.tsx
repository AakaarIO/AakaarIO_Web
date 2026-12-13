"use client";

import { useState } from "react";

import { GOALS, TEAM_SIZES, useOnboardingProfile, type OnboardingProfile } from "@/features/onboarding/onboarding-dialog";
import { AutosaveIndicator } from "@/shared/components/ui/autosave-indicator";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/shared/components/ui/card";
import { FieldError } from "@/shared/components/ui/field-error";
import { useAutosave } from "@/shared/hooks/use-autosave";
import { useFormValidation } from "@/shared/hooks/use-form-validation";
import { maxLength, required, rules } from "@/shared/lib/validators";

/** The onboarding answers, editable later. Saves itself; no Save button. */

type Draft = Pick<OnboardingProfile, "company" | "teamSize" | "sells" | "goal">;

const RULES = {
  company: rules(required("your company name"), maxLength(120, "The company name")),
  sells: maxLength(200, "This"),
};

const input =
  "orion-glass-control mt-1.5 h-10 w-full rounded-lg px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-primary/50 aria-[invalid]:border-destructive/60";

export function WorkspaceProfileCard() {
  const [profile, setProfile] = useOnboardingProfile();
  return <Editor key={profile.completedAt ?? profile.status} profile={profile} onSave={(draft) => setProfile((p) => ({ ...p, ...draft, status: p.status === "pending" ? "done" : p.status }))} />;
}

function Editor({ profile, onSave }: { profile: OnboardingProfile; onSave: (draft: Draft) => void }) {
  const [draft, setDraft] = useState<Draft>({
    company: profile.company,
    teamSize: profile.teamSize,
    sells: profile.sells,
    goal: profile.goal,
  });
  const v = useFormValidation(draft, RULES, "workspace");
  const { status } = useAutosave({
    value: draft,
    enabled: v.isValid,
    save: async (value) => onSave({ ...value, company: value.company.trim(), sells: value.sells.trim() }),
  });
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-3">
        <div>
          <CardTitle>Your business</CardTitle>
          <CardDescription>Helps Orion suggest the right next steps. Stored on this device for now.</CardDescription>
        </div>
        <AutosaveIndicator status={v.isValid ? status : "idle"} />
      </CardHeader>
      <CardContent className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="block text-xs text-muted-foreground">
            Company name
            <input value={draft.company} onChange={(e) => set("company", e.target.value)} {...v.field("company")} autoComplete="organization" className={input} />
          </label>
          <FieldError id={v.errorId("company")} message={v.error("company")} />
        </div>
        <label className="block text-xs text-muted-foreground">
          Team size
          <select value={draft.teamSize} onChange={(e) => set("teamSize", e.target.value)} className={input}>
            <option value="">Not set</option>
            {TEAM_SIZES.map((size) => <option key={size}>{size}</option>)}
          </select>
        </label>
        <div>
          <label className="block text-xs text-muted-foreground">
            What you sell
            <input value={draft.sells} onChange={(e) => set("sells", e.target.value)} {...v.field("sells")} className={input} />
          </label>
          <FieldError id={v.errorId("sells")} message={v.error("sells")} />
        </div>
        <label className="block text-xs text-muted-foreground">
          Main goal
          <select value={draft.goal} onChange={(e) => set("goal", e.target.value)} className={input}>
            <option value="">Not set</option>
            {GOALS.map((goal) => <option key={goal}>{goal}</option>)}
          </select>
        </label>
      </CardContent>
    </Card>
  );
}
