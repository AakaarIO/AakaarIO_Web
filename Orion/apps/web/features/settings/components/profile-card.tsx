"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Check, KeyRound, Mail, Pencil } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/shared/components/ui/card";
import { Input } from "@/shared/components/ui/input";
import { Badge } from "@/shared/components/ui/badge";
import { Avatar, AvatarFallback } from "@/shared/components/ui/avatar";
import { crmApi, ApiError } from "@/shared/lib/api-client";
import { friendlyError } from "@/shared/lib/friendly-error";
import { BASE_PATH } from "@/shared/lib/base-path";
import { useMe, type Me } from "@/features/access/api";
import { useAuthStore } from "@/store/auth-store";

const PLAN_LABEL: Record<string, string> = { orion_basic: "ORION Basic", orion_pro: "ORION Pro" };

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
}

/** The server's own words for code and email problems. */
function messageOf(caught: unknown): string {
  if (caught instanceof ApiError && caught.status !== 0) {
    const body = caught.detail as { detail?: unknown } | undefined;
    if (body && typeof body.detail === "string") return body.detail;
  }
  return friendlyError(caught);
}

/**
 * Your own account, edited right here in ORION: name, and email (confirmed by
 * a code sent to the new address, with a notice to the old one).
 */
export function ProfileCard() {
  const client = useQueryClient();
  const me = useMe().data;
  const user = useAuthStore((s) => s.user);
  const email = me?.email ?? user?.email ?? "";
  const savedName = me?.full_name || (user?.fullName && user.fullName !== email ? user.fullName : "") || "";

  const [first, setFirst] = useState("");
  const [last, setLast] = useState("");
  const [savingName, setSavingName] = useState(false);
  const loaded = useRef(false);

  useEffect(() => {
    if (loaded.current || !me) return;
    loaded.current = true;
    const [f = "", ...rest] = (me.full_name || "").split(/\s+/);
    queueMicrotask(() => {
      setFirst(f);
      setLast(rest.join(" "));
    });
  }, [me]);

  const typedName = `${first.trim()} ${last.trim()}`.trim();
  const nameChanged = typedName.length > 0 && typedName !== savedName;
  const plan = me?.plan ? PLAN_LABEL[me.plan] ?? me.plan : null;

  function remember(next: Me) {
    client.setQueryData(["orion", "access", "me"], next);
    const st = useAuthStore.getState();
    if (st.user) useAuthStore.setState({ user: { ...st.user, fullName: next.full_name || next.email, email: next.email } });
  }

  async function saveName(event: FormEvent) {
    event.preventDefault();
    if (!nameChanged || savingName) return;
    setSavingName(true);
    try {
      remember(await crmApi<Me>("/api/v1/auth/me", { method: "PATCH", body: { full_name: typedName } }));
      toast.success("Name saved");
    } catch (caught) {
      toast.error(messageOf(caught));
    } finally {
      setSavingName(false);
    }
  }

  // ── email change: new address → code → confirmed ──
  const [editingEmail, setEditingEmail] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [challenge, setChallenge] = useState<{ id: string; hint: string } | null>(null);
  const [code, setCode] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function closeEmail() {
    setEditingEmail(false);
    setNewEmail("");
    setChallenge(null);
    setCode("");
    setEmailError(null);
  }

  async function sendCode(event?: FormEvent) {
    event?.preventDefault();
    if (busy) return;
    setEmailError(null);
    setBusy(true);
    try {
      const started = await crmApi<{ challenge: string; email_hint: string }>("/api/v1/auth/email/start", {
        method: "POST",
        body: { new_email: newEmail.trim() },
      });
      setChallenge({ id: started.challenge, hint: started.email_hint });
      setCode("");
    } catch (caught) {
      setEmailError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  }

  async function confirm(event: FormEvent) {
    event.preventDefault();
    if (!challenge || code.length !== 6 || busy) return;
    setEmailError(null);
    setBusy(true);
    try {
      const next = await crmApi<Me>("/api/v1/auth/email/verify", {
        method: "POST",
        body: { challenge: challenge.id, code, app_base: `${window.location.origin}${BASE_PATH}` },
      });
      remember(next);
      toast.success(`Your sign-in email is now ${next.email}`);
      closeEmail();
    } catch (caught) {
      setEmailError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Profile</CardTitle>
        <CardDescription>Your ORION account. Changes here apply everywhere in ORION.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="flex items-center gap-4">
          <Avatar className="h-16 w-16">
            <AvatarFallback className="text-lg">{initials(savedName || email)}</AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <p className="truncate font-medium">{savedName || "Add your name"}</p>
            <p className="truncate text-sm text-muted-foreground">{email || "—"}</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {me?.level_name ? <Badge variant="secondary">{me.level_name}</Badge> : null}
              {plan ? <Badge>{plan}</Badge> : null}
            </div>
          </div>
        </div>

        <form onSubmit={saveName} className="space-y-3">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="space-y-2">
              <span className="text-xs font-medium text-muted-foreground">First name</span>
              <Input id="profile-first-name" value={first} onChange={(e) => setFirst(e.target.value)} maxLength={100} autoComplete="given-name" />
            </label>
            <label className="space-y-2">
              <span className="text-xs font-medium text-muted-foreground">Last name</span>
              <Input id="profile-last-name" value={last} onChange={(e) => setLast(e.target.value)} maxLength={100} autoComplete="family-name" />
            </label>
          </div>
          <button
            type="submit"
            disabled={!nameChanged || savingName}
            className="orion-add-widget inline-flex h-10 items-center gap-2 rounded-lg px-4 text-sm font-semibold text-primary-foreground transition hover:brightness-110 disabled:opacity-50"
          >
            <Check className="h-4 w-4" />
            {savingName ? "Saving…" : "Save name"}
          </button>
        </form>

        <div className="space-y-2 border-t border-border pt-5">
          <span className="text-xs font-medium text-muted-foreground">Email (used to sign in)</span>
          {!editingEmail ? (
            <div className="flex flex-wrap items-center gap-3">
              <Input value={email} readOnly className="max-w-md flex-1" aria-label="Current email" />
              <button
                type="button"
                onClick={() => setEditingEmail(true)}
                className="inline-flex h-10 items-center gap-2 rounded-lg border border-border px-4 text-sm font-medium text-foreground transition hover:bg-foreground/[0.06]"
              >
                <Pencil className="h-4 w-4" />
                Change email
              </button>
            </div>
          ) : !challenge ? (
            <form onSubmit={sendCode} className="space-y-3">
              <div className="flex flex-wrap items-center gap-3">
                <span className="relative max-w-md flex-1">
                  <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    id="profile-new-email"
                    type="email"
                    required
                    autoFocus
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    placeholder="New email address"
                    className="pl-9"
                  />
                </span>
                <button type="submit" disabled={busy} className="orion-add-widget inline-flex h-10 items-center rounded-lg px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50">
                  {busy ? "Sending…" : "Send code"}
                </button>
                <button type="button" onClick={closeEmail} className="h-10 rounded-lg px-3 text-sm text-muted-foreground hover:text-foreground">
                  Cancel
                </button>
              </div>
              <p className="text-xs text-muted-foreground">We&apos;ll email a 6-digit code to the new address to make sure it&apos;s yours.</p>
            </form>
          ) : (
            <form onSubmit={confirm} className="space-y-3">
              <p className="text-sm text-muted-foreground">
                Enter the code we sent to <strong className="text-foreground">{challenge.hint}</strong>.
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <span className="relative w-44">
                  <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    id="profile-email-code"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    autoFocus
                    maxLength={6}
                    placeholder="000000"
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    className="pl-9 font-mono tracking-[0.3em]"
                  />
                </span>
                <button type="submit" disabled={busy || code.length !== 6} className="orion-add-widget inline-flex h-10 items-center rounded-lg px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50">
                  {busy ? "Confirming…" : "Confirm new email"}
                </button>
                <button type="button" onClick={() => void sendCode()} disabled={busy} className="h-10 rounded-lg px-3 text-sm text-primary hover:underline disabled:opacity-50">
                  Send a new code
                </button>
                <button type="button" onClick={closeEmail} className="h-10 rounded-lg px-3 text-sm text-muted-foreground hover:text-foreground">
                  Cancel
                </button>
              </div>
            </form>
          )}
          {emailError ? <p role="alert" className="text-sm text-destructive">{emailError}</p> : null}
        </div>
      </CardContent>
    </Card>
  );
}
