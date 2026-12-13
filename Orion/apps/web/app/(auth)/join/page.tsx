"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";
import { pendingInvite, previewInvite, type InvitePreview } from "@/features/access/api";
import styles from "@/features/auth/components/auth-screen.module.css";
import { aakaarioUrl } from "@/shared/lib/aakaario";
import { withBase } from "@/shared/lib/base-path";
import { friendlyError } from "@/shared/lib/friendly-error";

/**
 * Where an invitation link lands. The secret is in the URL fragment: it is
 * read once, wiped from the address bar, and kept for this tab while the
 * person signs in on AakaarIO. /sso then uses it to join the workspace.
 */
export default function JoinPage() {
  const ran = useRef(false);
  const [invite, setInvite] = useState<InvitePreview | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    const token = new URLSearchParams(window.location.hash.slice(1)).get("invite") ?? pendingInvite.get();
    window.history.replaceState(null, "", window.location.pathname);
    if (!token) {
      queueMicrotask(() => setError("This invitation link is incomplete. Open the full link you were sent."));
      return;
    }
    previewInvite(token)
      .then((found) => {
        pendingInvite.set(token);
        setInvite(found);
      })
      .catch((caught: unknown) => {
        pendingInvite.set(null);
        setError(friendlyError(caught));
      });
  }, []);

  return (
    <main className={styles.page}>
      <section className={styles.card} aria-live="polite">
        <div className={styles.brand}>
          <Image src={withBase("/orion/orion-logo.webp")} alt="ORION — Ask more from CRM." width={200} height={70} priority />
          <div><span>by AakaarIO</span></div>
        </div>
        {error ? (
          <header className={styles.header}>
            <h1>This invitation can’t be used</h1>
            <p>{error}</p>
          </header>
        ) : invite ? (
          <>
            <header className={styles.header}>
              <h1>Join {invite.workspace}</h1>
              <p>
                {invite.invited_by} invited you as {invite.level_name}. Sign in to AakaarIO, or create a free
                account, with <strong>{invite.email}</strong>.
              </p>
            </header>
            <a className={styles.primary} href={aakaarioUrl("/workspace/crm?join=1")}>
              Continue with AakaarIO
              <ArrowRight aria-hidden="true" />
            </a>
          </>
        ) : (
          <header className={styles.header}>
            <h1>Checking your invitation…</h1>
          </header>
        )}
      </section>
    </main>
  );
}
