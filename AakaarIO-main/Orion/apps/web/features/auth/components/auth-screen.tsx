"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ArrowRight, ChevronDown, LockKeyhole, Mail } from "lucide-react";
import { withBase } from "@/shared/lib/base-path";
import { AAKAARIO_APP_URL, aakaarioUrl } from "@/shared/lib/aakaario";
import { login } from "../api";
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
  const [adminOpen, setAdminOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleAdmin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    setError(null);
    setPending(true);
    try {
      await login({
        email: String(form.get("email") ?? "").trim(),
        password: String(form.get("password") ?? ""),
        workspaceId: String(form.get("workspace") ?? "").trim() || undefined,
      });
      router.push("/dashboard");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Something went wrong");
    } finally {
      setPending(false);
    }
  }

  return (
    <main className={styles.page}>
      <BrandEffects />
      <section className={styles.card}>
        <div className={styles.brand}>
          <Image src={withBase("/aakaario-mark.png")} alt="" width={44} height={44} priority />
          <div>
            <strong>AakaarIO</strong>
            <span>CRM · Maintenance</span>
          </div>
        </div>

        <header className={styles.header}>
          <h1>{mode === "register" ? "Your CRM comes with AakaarIO Premium" : "Sign in to your CRM"}</h1>
          <p>
            Use your AakaarIO account. Customers, deals, tasks and the health of every app you
            deploy live here, kept in sync by the Maintenance Agent.
          </p>
        </header>

        <a className={styles.primary} href={aakaarioUrl("/workspace/crm")}>
          Continue with AakaarIO
          <ArrowRight aria-hidden="true" />
        </a>
        <p className={styles.hint}>
          New to AakaarIO? <a href={aakaarioUrl("/signup")}>Create an account</a> — the CRM is
          included with Premium.
        </p>

        <button
          type="button"
          className={styles.adminToggle}
          aria-expanded={adminOpen}
          onClick={() => setAdminOpen((open) => !open)}
        >
          Workspace admin sign-in
          <ChevronDown aria-hidden="true" data-open={adminOpen || undefined} />
        </button>

        {adminOpen ? (
          <form className={styles.form} onSubmit={handleAdmin}>
            <label>
              <span>Email</span>
              <span className={styles.input}>
                <Mail aria-hidden="true" />
                <input type="email" name="email" autoComplete="email" required />
              </span>
            </label>
            <label>
              <span>Password</span>
              <span className={styles.input}>
                <LockKeyhole aria-hidden="true" />
                <input type="password" name="password" autoComplete="current-password" required minLength={8} />
              </span>
            </label>
            <label>
              <span>Workspace ID</span>
              <span className={styles.input}>
                <input name="workspace" placeholder="Printed by shared.bootstrap" autoComplete="off" />
              </span>
            </label>
            {error ? <p role="alert" className={styles.error}>{error}</p> : null}
            <button type="submit" className={styles.secondary} disabled={pending}>
              {pending ? "Signing in…" : "Sign in"}
            </button>
          </form>
        ) : null}
      </section>
      <p className={styles.footer}>
        <a href={AAKAARIO_APP_URL || "/"}>← Back to AakaarIO</a>
      </p>
    </main>
  );
}
