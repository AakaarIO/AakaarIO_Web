"use client";

import { passwordProblem, passwordScore } from "@/features/auth/lib/password-rules";

const LABELS = ["", "Too weak", "Okay", "Good", "Strong"];
const COLORS = ["bg-muted", "bg-destructive", "bg-amber-500", "bg-emerald-500", "bg-emerald-500"];

/** A four-step strength bar with the first rule the password breaks. */
export function PasswordMeter({ password, email, name }: { password: string; email?: string; name?: string }) {
  if (!password) return null;
  const score = passwordScore(password, { email, name });
  const problem = passwordProblem(password, { email, name });
  return (
    <div className="space-y-1.5" aria-live="polite">
      <div className="flex gap-1" aria-hidden>
        {[1, 2, 3, 4].map((step) => (
          <span key={step} className={`h-1.5 flex-1 rounded-full ${step <= score ? COLORS[score] : "bg-muted"}`} />
        ))}
      </div>
      <p className={`text-xs ${problem ? "text-destructive" : "text-muted-foreground"}`}>
        {problem ?? `Strength: ${LABELS[score]}`}
      </p>
    </div>
  );
}
