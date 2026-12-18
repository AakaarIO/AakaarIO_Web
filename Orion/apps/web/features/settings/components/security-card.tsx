"use client";

import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { KeyRound, LogOut, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/shared/components/ui/card";
import { Input } from "@/shared/components/ui/input";
import { crmApi, ApiError } from "@/shared/lib/api-client";
import { friendlyError } from "@/shared/lib/friendly-error";
import { useMe } from "@/features/access/api";
import { useAuthStore } from "@/store/auth-store";
import { PasswordMeter } from "@/features/auth/components/password-meter";
import { passwordProblem } from "@/features/auth/lib/password-rules";

function messageOf(caught: unknown): string {
  if (caught instanceof ApiError && caught.status !== 0) {
    const body = caught.detail as { detail?: unknown } | undefined;
    if (body && typeof body.detail === "string") return body.detail;
  }
  return friendlyError(caught);
}

/** Sign-in and security, managed inside ORION. */
export function SecurityCard() {
  const me = useMe().data;
  const client = useQueryClient();
  const router = useRouter();
  const hasPassword = me?.has_password !== false;

  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);

  async function savePassword(event: FormEvent) {
    event.preventDefault();
    setError(null);
    const problem = passwordProblem(next, { email: me?.email, name: me?.full_name });
    if (problem) return setError(problem);
    if (next !== again) return setError("The two new passwords don't match.");
    setBusy(true);
    try {
      const appBase = window.location.origin + (process.env.NEXT_PUBLIC_BASE_PATH ?? "").replace(/\/$/, "");
      // Both end every other session; this one carries on with fresh tokens.
      const tokens = await crmApi<{ access_token: string; refresh_token: string }>(
        hasPassword ? "/api/v1/auth/change-password" : "/api/v1/auth/password/set",
        {
          method: "POST",
          body: hasPassword
            ? { current_password: current, new_password: next, app_base: appBase }
            : { new_password: next, app_base: appBase },
        },
      );
      useAuthStore.setState({ accessToken: tokens.access_token, refreshToken: tokens.refresh_token });
      toast.success(
        hasPassword
          ? "Password changed. You've been signed out everywhere else."
          : "Password set. You can now sign in to ORION with your email and password.",
      );
      setCurrent("");
      setNext("");
      setAgain("");
      await client.invalidateQueries({ queryKey: ["orion", "access", "me"] });
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  }

  async function signOutEverywhere() {
    setBusy(true);
    try {
      await crmApi<void>("/api/v1/auth/logout-all", { method: "POST" });
      useAuthStore.getState().signOut();
      router.replace("/login");
    } catch (caught) {
      toast.error(messageOf(caught));
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader>
          <CardTitle>{hasPassword ? "Change password" : "Set a password"}</CardTitle>
          <CardDescription>
            {hasPassword
              ? "Changing it signs you out on every other device."
              : "You've only signed in through AakaarIO so far. Set a password to sign in to ORION directly."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={savePassword} className="grid max-w-xl gap-4">
            {hasPassword ? (
              <label className="space-y-2">
                <span className="text-xs font-medium text-muted-foreground">Current password</span>
                <Input id="security-current" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
              </label>
            ) : null}
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="space-y-2">
                <span className="text-xs font-medium text-muted-foreground">New password (10+ characters)</span>
                <Input id="security-new" type="password" autoComplete="new-password" minLength={10} maxLength={72} value={next} onChange={(e) => setNext(e.target.value)} required />
                <PasswordMeter password={next} email={me?.email} name={me?.full_name} />
              </label>
              <label className="space-y-2">
                <span className="text-xs font-medium text-muted-foreground">Repeat new password</span>
                <Input id="security-again" type="password" autoComplete="new-password" minLength={10} maxLength={72} value={again} onChange={(e) => setAgain(e.target.value)} required />
              </label>
            </div>
            {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
            <button type="submit" disabled={busy} className="orion-add-widget inline-flex h-10 w-fit items-center gap-2 rounded-lg px-4 text-sm font-semibold text-primary-foreground transition hover:brightness-110 disabled:opacity-50">
              <KeyRound className="h-4 w-4" />
              {busy ? "Saving…" : hasPassword ? "Change password" : "Set password"}
            </button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>How you sign in</CardTitle>
          <CardDescription>ORION confirms every sign-in with a code sent to your email.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p className="flex items-start gap-2.5">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <span>
              <strong className="text-foreground">Email, password and a 6-digit code.</strong>{" "}
              <span className="text-muted-foreground">We email you each time you sign in, so you always know when your account is used.</span>
            </span>
          </p>
          {me?.aakaario_linked ? (
            <p className="flex items-start gap-2.5">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <span className="text-muted-foreground">Your account is also linked to AakaarIO, so &ldquo;Continue with AakaarIO&rdquo; works too.</span>
            </p>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Sign out everywhere</CardTitle>
          <CardDescription>Ends every session on every device, including this one. Use it if you think someone else is signed in.</CardDescription>
        </CardHeader>
        <CardContent>
          {!confirmSignOut ? (
            <button type="button" onClick={() => setConfirmSignOut(true)} className="inline-flex h-10 items-center gap-2 rounded-lg border border-destructive/40 px-4 text-sm font-medium text-destructive transition hover:bg-destructive/10">
              <LogOut className="h-4 w-4" />
              Sign out everywhere
            </button>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm text-foreground">Sign out of every device now?</span>
              <button type="button" disabled={busy} onClick={() => void signOutEverywhere()} className="inline-flex h-10 items-center gap-2 rounded-lg bg-destructive px-4 text-sm font-semibold text-white disabled:opacity-50">
                Yes, sign out everywhere
              </button>
              <button type="button" onClick={() => setConfirmSignOut(false)} className="h-10 px-3 text-sm text-muted-foreground hover:text-foreground">Cancel</button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
