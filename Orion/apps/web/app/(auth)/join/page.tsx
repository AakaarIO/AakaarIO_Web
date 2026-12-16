"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { ArrowRight, ChevronDown, KeyRound, LockKeyhole, UserRound } from "lucide-react";
import {
  pendingInvite,
  previewInvite,
  startJoin,
  verifyJoin,
  type InvitePreview,
} from "@/features/access/api";
import { appBase, finishSignIn } from "@/features/auth/api";
import styles from "@/features/auth/components/auth-screen.module.css";
import { aakaarioUrl } from "@/shared/lib/aakaario";
import { ApiError } from "@/shared/lib/api-client";
import { withBase } from "@/shared/lib/base-path";
import { friendlyError } from "@/shared/lib/friendly-error";

/**
 * Where an invitation link lands. The secret is in the URL fragment: it is
 * read once, wiped from the address bar, and kept for this tab only.
 *
 * Joining: choose a name and password, then type the code ORION emails to
 * the invited address. Nothing is created until the code is right.
 * AakaarIO sign-in stays available under "Other ways to join".
 */
export default function JoinPage() {
  const router = useRouter();
  const ran = useRef(false);
  const token = useRef<string | null>(null);
  const details = useRef<{ name: string; password: string } | null>(null);
  const codeInput = useRef<HTMLInputElement>(null);
  const [invite, setInvite] = useState<InvitePreview | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  // Until React is running, a submit would be a plain browser GET with the
  // password in the address bar: keep the buttons off until then.
  const ready = useSyncExternalStore(noop, () => true, () => false);
  const [challenge, setChallenge] = useState<{ id: string; hint: string } | null>(null);
  const [code, setCode] = useState("");
  const [resendIn, setResendIn] = useState(0);
  const [otherOpen, setOtherOpen] = useState(false);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    const found = new URLSearchParams(window.location.hash.slice(1)).get("invite") ?? pendingInvite.get();
    window.history.replaceState(null, "", window.location.pathname);
    if (!found) {
      queueMicrotask(() => setFatal("This invitation link is incomplete. Open the full link from your email."));
      return;
    }
    token.current = found;
    previewInvite(found)
      .then((preview) => {
        pendingInvite.set(found);
        setInvite(preview);
      })
      .catch((caught: unknown) => {
        pendingInvite.set(null);
        setFatal(messageOf(caught));
      });
  }, []);

  useEffect(() => {
    if (resendIn <= 0) return;
    const timer = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendIn]);

  useEffect(() => {
    if (challenge) codeInput.current?.focus();
  }, [challenge]);

  async function run(task: () => Promise<void>) {
    if (pending) return;
    setError(null);
    setPending(true);
    try {
      await task();
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setPending(false);
    }
  }

  async function sendCode(name: string, password: string) {
    const started = await startJoin({ token: token.current ?? "", name, password });
    details.current = { name, password };
    setChallenge({ id: started.challenge, hint: started.email_hint });
    setCode("");
    setResendIn(started.resend_in);
  }

  function handleDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") ?? "").trim();
    const password = String(form.get("password") ?? "");
    if (password !== String(form.get("confirm") ?? "")) {
      setError("The two passwords don't match.");
      return;
    }
    void run(() => sendCode(name, password));
  }

  function handleCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!challenge || code.length !== 6) return;
    void run(async () => {
      const tokens = await verifyJoin({ challenge: challenge.id, code, app_base: appBase() });
      await finishSignIn(tokens);
      pendingInvite.set(null);
      details.current = null;
      router.replace("/panel");
    });
  }

  function resend() {
    const saved = details.current;
    if (!saved || resendIn > 0) return;
    void run(() => sendCode(saved.name, saved.password));
  }

  return (
    <main className={styles.page}>
      <section className={styles.card} aria-live="polite">
        <div className={styles.brand}>
          <Image src={withBase("/orion/orion-logo.webp")} alt="ORION — Ask more from CRM." width={200} height={70} priority />
          <div><span>by AakaarIO</span></div>
        </div>

        {fatal ? (
          <header className={styles.header}>
            <h1>This invitation can’t be used</h1>
            <p>{fatal}</p>
          </header>
        ) : !invite ? (
          <header className={styles.header}>
            <h1>Checking your invitation…</h1>
          </header>
        ) : (
          <>
            <header className={styles.header}>
              <h1>Join {invite.workspace}</h1>
              <p>
                {invite.invited_by} invited you as {invite.level_name}. You’re joining as{" "}
                <strong>{invite.email}</strong>.
              </p>
            </header>

            {!challenge ? (
              <form method="post" className={styles.form} onSubmit={handleDetails}>
                <label>
                  <span>Your name</span>
                  <span className={styles.input}>
                    <UserRound aria-hidden="true" />
                    <input name="name" autoComplete="name" required maxLength={200} />
                  </span>
                </label>
                <label>
                  <span>Choose a password (10+ characters)</span>
                  <span className={styles.input}>
                    <LockKeyhole aria-hidden="true" />
                    <input type="password" name="password" autoComplete="new-password" required minLength={10} maxLength={72} />
                  </span>
                </label>
                <label>
                  <span>Confirm password</span>
                  <span className={styles.input}>
                    <LockKeyhole aria-hidden="true" />
                    <input type="password" name="confirm" autoComplete="new-password" required minLength={10} maxLength={72} />
                  </span>
                </label>
                {error ? <p role="alert" className={styles.error}>{error}</p> : null}
                <button type="submit" className={styles.primary} disabled={!ready || pending}>
                  {pending ? "Sending code…" : "Verify email"}
                </button>
              </form>
            ) : (
              <form method="post" className={styles.form} onSubmit={handleCode}>
                <p className={styles.codeNote}>
                  We sent a 6-digit code to <strong>{challenge.hint}</strong>. Enter it to finish
                  joining. It expires in 10 minutes.
                </p>
                <label>
                  <span>Confirmation code</span>
                  <span className={styles.input}>
                    <KeyRound aria-hidden="true" />
                    <input
                      ref={codeInput}
                      name="code"
                      className={styles.codeInput}
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      pattern="[0-9]{6}"
                      maxLength={6}
                      placeholder="000000"
                      value={code}
                      onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                      required
                    />
                  </span>
                </label>
                {error ? <p role="alert" className={styles.error}>{error}</p> : null}
                <button type="submit" className={styles.primary} disabled={!ready || pending || code.length !== 6}>
                  {pending ? "Joining…" : `Join ${invite.workspace}`}
                </button>
                <div className={styles.codeActions}>
                  <button type="button" onClick={resend} disabled={pending || resendIn > 0}>
                    {resendIn > 0 ? `Send a new code in ${resendIn}s` : "Send a new code"}
                  </button>
                  <button type="button" onClick={() => { setChallenge(null); setError(null); }} disabled={pending}>
                    Change my details
                  </button>
                </div>
              </form>
            )}

            {!challenge ? (
              <>
                <button
                  type="button"
                  className={styles.adminToggle}
                  aria-expanded={otherOpen}
                  onClick={() => setOtherOpen((open) => !open)}
                >
                  Other ways to join
                  <ChevronDown aria-hidden="true" data-open={otherOpen || undefined} />
                </button>
                {otherOpen ? (
                  <div className={styles.form}>
                    <a className={styles.secondary} href={aakaarioUrl("/workspace/crm?join=1")}>
                      Continue with AakaarIO
                      <ArrowRight aria-hidden="true" />
                    </a>
                    <p className={styles.hint}>Sign in to AakaarIO with {invite.email} to join that way.</p>
                  </div>
                ) : null}
              </>
            ) : null}
          </>
        )}
      </section>
    </main>
  );
}

/** The server's own words (wrong code, tries left, why a link is dead). */
function messageOf(caught: unknown): string {
  if (caught instanceof ApiError && caught.status !== 0) {
    const body = caught.detail as { detail?: unknown } | undefined;
    if (body && typeof body.detail === "string") return body.detail;
  }
  return friendlyError(caught);
}

const noop = () => () => {};
