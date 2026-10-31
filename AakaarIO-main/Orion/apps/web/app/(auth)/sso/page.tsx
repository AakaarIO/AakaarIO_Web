"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { exchangeAakaarioToken } from "@/features/auth/api";
import styles from "@/features/auth/components/auth-screen.module.css";
import { aakaarioUrl } from "@/shared/lib/aakaario";
import { ApiError } from "@/shared/lib/api-client";
import { withBase } from "@/shared/lib/base-path";

/**
 * Landing page of the AakaarIO -> CRM hand-off. AakaarIO redirects here with
 * a 60-second, single-use token in the URL *fragment* (#token=...), which
 * browsers never send to a server. It is read once, wiped from the address
 * bar and history, and exchanged for a CRM session.
 */
export default function SSOPage() {
  const router = useRouter();
  const ran = useRef(false);
  const [state, setState] = useState<{ kind: "working" | "upgrade" | "error"; message?: string }>({
    kind: "working",
  });

  useEffect(() => {
    if (ran.current) return; // strict-mode double effect: the token is single-use
    ran.current = true;
    const token = new URLSearchParams(window.location.hash.slice(1)).get("token");
    window.history.replaceState(null, "", window.location.pathname);
    if (!token) {
      queueMicrotask(() => setState({ kind: "error", message: "This sign-in link is incomplete." }));
      return;
    }
    exchangeAakaarioToken(token)
      .then(() => router.replace("/dashboard"))
      .catch((error: unknown) => {
        if (error instanceof ApiError && error.status === 402) setState({ kind: "upgrade" });
        else setState({ kind: "error", message: error instanceof Error ? error.message : "Sign-in failed." });
      });
  }, [router]);

  return (
    <main className={styles.page}>
      <section className={styles.card} aria-live="polite">
        <div className={styles.brand}>
          <Image src={withBase("/aakaario-mark.png")} alt="" width={44} height={44} priority />
          <div>
            <strong>AakaarIO</strong>
            <span>CRM · Maintenance</span>
          </div>
        </div>
        {state.kind === "working" ? (
          <header className={styles.header}>
            <h1>Opening your CRM…</h1>
            <p>Signing you in with your AakaarIO account.</p>
          </header>
        ) : state.kind === "upgrade" ? (
          <>
            <header className={styles.header}>
              <h1>The CRM is part of Premium</h1>
              <p>Upgrade your AakaarIO plan to manage customers, deals and app health here.</p>
            </header>
            <a className={styles.primary} href={aakaarioUrl("/workspace/crm")}>See Premium</a>
          </>
        ) : (
          <>
            <header className={styles.header}>
              <h1>That link didn’t work</h1>
              <p>{state.message} Sign-in links are single-use and expire after a minute.</p>
            </header>
            <a className={styles.primary} href={aakaarioUrl("/workspace/crm")}>Try again from AakaarIO</a>
          </>
        )}
      </section>
    </main>
  );
}
