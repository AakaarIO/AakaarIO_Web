"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { ArrowRight, Building2, ChevronDown, KeyRound, LockKeyhole, Mail } from "lucide-react";
import { withBase } from "@/shared/lib/base-path";
import { AAKAARIO_APP_URL, aakaarioUrl } from "@/shared/lib/aakaario";
import { ApiError } from "@/shared/lib/api-client";
import { startReset, finishReset, startLogin, verifyLogin, type WorkspaceOption } from "../api";
import styles from "./auth-screen.module.css";
import { BrandEffects } from "@/shared/components/brand/brand-effects";

type AuthMode = "login" | "register";

/**
 * The CRM is part of AakaarIO: people sign in with their AakaarIO account
 * (same email, no second password) and AakaarIO hands them over with a
 * one-time SSO link. The email/password form below is only for workspace
 * admins created by an operator (`python -m shared.bootstrap`).
 */
export function AuthScreen({ mode }: { mode: AuthMode }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [recovering, setRecovering] = useState(false);
  const [resetId, setResetId] = useState("");
  const [resetDone, setResetDone] = useState(false);
  const [workspaces, setWorkspaces] = useState<Pick<WorkspaceOption, "id" | "name">[]>([]);

  function switchReset(open: boolean) {
    setRecovering(open);
    setResetId("");
    setWorkspaces([]);
    setResetDone(false);
    setError(null);
  }

  function handleReset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void run(async () => {
      if (!resetId) {
        setResetId((await startReset(email)).challenge);
        return;
      }
      const password = String(data.get("newPassword"));
      if (password !== data.get("repeat")) throw new Error("Passwords don’t match.");
      const result = await finishReset({
        challenge: resetId,
        code: String(data.get("code")),
        new_password: password,
        workspace_id: data.get("workspace")?.toString(),
      });
      if (result.choose.length) return setWorkspaces(result.choose);
      switchReset(false);
      setResetDone(true);
    });
  }
  const [adminOpen, setAdminOpen] = useState(false);
  const [pending, setPending] = useState(false);
  // Until React is running, a submit would be a plain browser GET with the
  // password in the address bar: keep the buttons off until then.
  const ready = useSyncExternalStore(noop, () => true, () => false);
  const [error, setError] = useState<string | null>(null);
  // Step 2 state: the challenge from the server, never the code itself.
  const [challenge, setChallenge] = useState<{ id: string; hint: string } | null>(null);
  const [code, setCode] = useState("");
  const [choices, setChoices] = useState<WorkspaceOption[]>([]);
  const [resendIn, setResendIn] = useState(0);
  // Kept only to ask for a new code; cleared on sign-in or "Use a different account".
  const credentials = useRef<{ email: string; password: string } | null>(null);
  const codeInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (resendIn <= 0) return;
    const timer = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendIn]);

  useEffect(() => {
    if (challenge) codeInput.current?.focus();
  }, [challenge]);

  async function sendCode(email: string, password: string) {
    const started = await startLogin({ email, password });
    credentials.current = { email, password };
    setChallenge({ id: started.challenge, hint: started.email_hint });
    setCode("");
    setChoices([]);
    setResendIn(started.resend_in);
  }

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

  function handleAdmin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void run(() =>
      sendCode(String(form.get("email") ?? "").trim(), String(form.get("password") ?? "")),
    );
  }

  function finish(workspaceId?: string) {
    if (!challenge) return;
    void run(async () => {
      const result = await verifyLogin({ challenge: challenge.id, code, workspaceId });
      if (!result.signedIn) {
        setChoices(result.choose);
        return;
      }
      credentials.current = null;
      router.push("/panel");
    });
  }

  function handleCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (code.length === 6) finish();
  }

  function resend() {
    const saved = credentials.current;
    if (!saved || resendIn > 0) return;
    void run(() => sendCode(saved.email, saved.password));
  }

  function startOver() {
    credentials.current = null;
    setChallenge(null);
    setChoices([]);
    setCode("");
    setError(null);
  }

  return (
    <main className={styles.page}>
      <BrandEffects />
      <section className={styles.card}>
        <div className={styles.brand}>
          <Image src={withBase("/orion/orion-logo.webp")} alt="ORION — Ask more from CRM." width={200} height={70} priority />
          <div>
            <span>by AakaarIO</span>
          </div>
        </div>

        {recovering ? (
          <form method="post" className={styles.form} onSubmit={handleReset}>
            <header className={styles.header}>
              <h1>Reset your ORION password</h1>
              <p>{resetId
                ? "If this email has an ORION password, we sent a six-digit code. Check your spam folder too."
                : "Enter your work email to request a reset code. If you only use AakaarIO, continue with AakaarIO instead."}</p>
            </header>
            <label>
              Email
              <span className={styles.input}>
                <Mail aria-hidden="true" />
                <input type="email" required autoComplete="email" value={email} readOnly={!!resetId || pending} onChange={(e) => setEmail(e.target.value)} />
              </span>
            </label>
            {resetId && <>
              <label>Reset code
                <span className={styles.input}>
                  <input name="code" required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} />
                </span>
              </label>
              <label>New password (10+ characters)
                <span className={styles.input}>
                  <input name="newPassword" type="password" required minLength={10} maxLength={72} autoComplete="new-password" />
                </span>
              </label>
              <label>Repeat new password
                <span className={styles.input}>
                  <input name="repeat" type="password" required autoComplete="new-password" />
                </span>
              </label>
              {workspaces.length > 0 && <label>Choose a workspace
                <select name="workspace" required defaultValue="">
                  <option value="" disabled>Select a company</option>
                  {workspaces.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                </select>
              </label>}
            </>}
            {error && <p role="alert" className={styles.error}>{error}</p>}
            <button className={styles.primary} disabled={pending || !ready}>
              {pending ? "Please wait…" : resetId ? "Reset password" : "Send reset code"}
            </button>
            <div className={styles.codeActions}>
              <button type="button" disabled={pending} onClick={() => switchReset(false)}>Back to sign in</button>
              {resetId && <button type="button" disabled={pending} onClick={() => switchReset(true)}>Start over</button>}
            </div>
          </form>
        ) : <>
        <header className={styles.header}>
          <h1>{mode === "register" ? "Your CRM comes with AakaarIO Premium" : "Sign in to ORION"}</h1>
          <p>
            {challenge
              ? "Check your email. We sent you a code to confirm it’s really you."
              : "Use your work email and password. We’ll email you a code to confirm it’s you."}
          </p>
        </header>

        {!challenge ? (
          <form method="post" className={styles.form} onSubmit={handleAdmin}>
            <label>
              <span>Email</span>
              <span className={styles.input}>
                <Mail aria-hidden="true" />
                <input type="email" name="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
              </span>
            </label>
            <label>
              <span>Password</span>
              <span className={styles.input}>
                <LockKeyhole aria-hidden="true" />
                <input type="password" name="password" autoComplete="current-password" required minLength={8} />
              </span>
            </label>
            <div className={styles.codeActions}>
              <button type="button" disabled={pending} onClick={() => switchReset(true)}>Forgot password?</button>
            </div>
            {resetDone && <p role="status" className={styles.codeNote}>Password reset. Sign in with your new password.</p>}
            {error ? <p role="alert" className={styles.error}>{error}</p> : null}
            <button type="submit" className={styles.primary} disabled={!ready || pending}>
              {pending ? "Checking…" : "Verify"}
            </button>
          </form>
        ) : null}

        {challenge && choices.length === 0 ? (
          <form method="post" className={styles.form} onSubmit={handleCode}>
            <p className={styles.codeNote}>
              We sent a 6-digit code to <strong>{challenge.hint}</strong>. It works once and
              expires in 10 minutes.
            </p>
            <label>
              <span>Sign-in code</span>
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
              {pending ? "Signing in…" : "Sign in to ORION"}
            </button>
            <div className={styles.codeActions}>
              <button type="button" onClick={resend} disabled={pending || resendIn > 0}>
                {resendIn > 0 ? `Send a new code in ${resendIn}s` : "Send a new code"}
              </button>
              <button type="button" onClick={startOver} disabled={pending}>
                Use a different account
              </button>
            </div>
          </form>
        ) : null}

        {challenge && choices.length > 0 ? (
          <div className={styles.form}>
            <p className={styles.codeNote}>Your account is in more than one company. Which one?</p>
            {choices.map((choice) => (
              <button
                key={choice.id}
                type="button"
                className={styles.secondary}
                disabled={pending}
                onClick={() => finish(choice.id)}
              >
                <Building2 aria-hidden="true" />
                {choice.name} · {choice.level_name}
              </button>
            ))}
            {error ? <p role="alert" className={styles.error}>{error}</p> : null}
            <div className={styles.codeActions}>
              <button type="button" onClick={startOver} disabled={pending}>
                Use a different account
              </button>
            </div>
          </div>
        ) : null}

        {!challenge ? (
          <>
            <button
              type="button"
              className={styles.adminToggle}
              aria-expanded={adminOpen}
              onClick={() => setAdminOpen((open) => !open)}
            >
              Other ways to sign in
              <ChevronDown aria-hidden="true" data-open={adminOpen || undefined} />
            </button>
            {adminOpen ? (
              <div className={styles.form}>
                <a className={styles.secondary} href={aakaarioUrl("/workspace/crm")}>
                  Continue with AakaarIO
                  <ArrowRight aria-hidden="true" />
                </a>
                <p className={styles.hint}>
                  New to AakaarIO? <a href={aakaarioUrl("/signup")}>Create an account</a>. The CRM
                  is included with Premium.
                </p>
              </div>
            ) : null}
          </>
        ) : null}
        </>}
      </section>
      <p className={styles.footer}>
        <a href={AAKAARIO_APP_URL || "/"}>← Back to AakaarIO</a>
      </p>
    </main>
  );
}

/** The server's own words for sign-in problems (wrong code, tries left,
 * wait N seconds); the generic API messages hide them for 401/429/503. */
function messageOf(caught: unknown): string {
  if (caught instanceof ApiError) {
    const body = caught.detail as { detail?: unknown } | undefined;
    if (body && typeof body.detail === "string" && caught.status !== 0) {
      if (caught.status === 401 && body.detail === "Invalid credentials") {
        return "That email and password don't match.";
      }
      return body.detail;
    }
    return caught.message;
  }
  return caught instanceof Error ? caught.message : "Something went wrong";
}

const noop = () => () => {};
