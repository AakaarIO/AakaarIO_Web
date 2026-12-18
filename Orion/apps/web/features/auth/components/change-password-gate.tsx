"use client";

import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { KeyRound } from "lucide-react";

import { ApiError, crmApi } from "@/shared/lib/api-client";
import { friendlyError } from "@/shared/lib/friendly-error";
import { useAuthStore } from "@/store/auth-store";
import { useMe } from "@/features/access/api";
import { PasswordMeter } from "@/features/auth/components/password-meter";
import { passwordProblem } from "@/features/auth/lib/password-rules";

/**
 * Shown instead of the workspace while someone still uses the starting
 * password an admin gave them. The server clears the flag and issues fresh
 * tokens (every other session ends).
 */

const field =
  "orion-glass-control mt-1.5 h-10 w-full rounded-lg px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-primary";

export function ChangePasswordGate() {
  const client = useQueryClient();
  const signOut = useAuthStore((s) => s.signOut);
  const me = useMe().data;
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    const problem = passwordProblem(next, { email: me?.email, name: me?.full_name });
    if (problem) return setError(problem);
    if (next !== again) return setError("The two new passwords don't match.");
    setBusy(true);
    try {
      const tokens = await crmApi<{ access_token: string; refresh_token: string }>("/api/v1/auth/change-password", {
        method: "POST",
        body: {
          current_password: current,
          new_password: next,
          app_base: window.location.origin + (process.env.NEXT_PUBLIC_BASE_PATH ?? "").replace(/\/$/, ""),
        },
      });
      useAuthStore.setState({ accessToken: tokens.access_token, refreshToken: tokens.refresh_token });
      await client.invalidateQueries();
    } catch (err) {
      const body = err instanceof ApiError ? (err.detail as { detail?: unknown } | undefined) : undefined;
      setError(typeof body?.detail === "string" ? body.detail : friendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="orion-space orion-dashboard flex min-h-dvh items-center justify-center p-4">
      <form onSubmit={submit} className="orion-panel w-full max-w-sm space-y-4 p-6">
        <div className="flex items-center gap-2">
          <KeyRound className="h-5 w-5 text-primary" />
          <h1 className="text-lg font-semibold text-foreground">Choose your password</h1>
        </div>
        <p className="text-sm text-muted-foreground">
          You signed in with a starting password. Pick your own to continue.
        </p>
        <label className="block text-xs text-muted-foreground">
          Starting password
          <input type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} className={field} />
        </label>
        <label className="block text-xs text-muted-foreground">
          New password (10+ characters)
          <input type="password" autoComplete="new-password" required minLength={10} maxLength={72} value={next} onChange={(e) => setNext(e.target.value)} className={field} />
        </label>
        <PasswordMeter password={next} email={me?.email} name={me?.full_name} />
        <label className="block text-xs text-muted-foreground">
          New password again
          <input type="password" autoComplete="new-password" required value={again} onChange={(e) => setAgain(e.target.value)} className={field} />
        </label>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <button type="submit" disabled={busy} className="h-10 w-full rounded-lg bg-primary text-sm font-medium text-primary-foreground transition hover:opacity-90 disabled:opacity-50">
          {busy ? "Saving…" : "Save and continue"}
        </button>
        <button type="button" onClick={signOut} className="w-full text-xs text-muted-foreground hover:text-foreground">
          Sign out
        </button>
      </form>
    </div>
  );
}
