'use client';

// /workspace/crm — the door from AakaarIO into its CRM (Agent 6, Maintenance).
//
// Premium accounts get a one-time sign-in link from the API and land in the
// CRM already signed in, with the same email (no second password). Everyone
// else sees what the CRM does and how to get it. The CRM itself is a separate
// app served on this same domain under /crm.

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, BriefcaseBusiness, HeartPulse, Rocket, Users } from 'lucide-react';
import { apiFetch, getToken, loginRedirect, PaymentRequiredError } from '@/lib/auth';
import styles from './crm.module.css';

const FEATURES = [
  { Icon: Users, title: 'Your customers', copy: 'Leads, contacts and deals for the apps you launch, in one place.' },
  { Icon: HeartPulse, title: 'App health', copy: 'The Maintenance Agent watches every deployed app and opens a task when one needs you.' },
  { Icon: Rocket, title: 'Automations', copy: 'Workflows and 12+ connectors — Slack, Gmail, GitHub, HubSpot and more.' },
];

export default function CrmLauncher() {
  const [state, setState] = useState({ kind: 'working' });
  const [trialBusy, setTrialBusy] = useState(false);
  const started = useRef(false);

  const openCrm = () =>
    apiFetch('/api/v1/app/orion/sso', { method: 'POST' })
      .then(({ redirect }) => window.location.assign(redirect))
      .catch((e) => setState(e instanceof PaymentRequiredError ? { kind: 'upgrade' } : { kind: 'error', message: e.message }));

  const startTrial = async () => {
    setTrialBusy(true);
    try {
      await apiFetch('/api/v1/app/billing/trial', { method: 'POST' });
      setState({ kind: 'working' });
      await openCrm();
    } catch (e) {
      // Trial already used: the pricing page has the paid plans.
      window.location.assign(e.status === 409 ? '/pricing' : '/workspace/crm');
    } finally {
      setTrialBusy(false);
    }
  };

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (!getToken()) {
      loginRedirect();
      return;
    }
    openCrm();
  }, []);

  return (
    <main className={styles.page}>
      <section className={styles.card} aria-live="polite">
        <span className={styles.icon} aria-hidden="true">
          <BriefcaseBusiness size={22} />
        </span>
        {state.kind === 'working' && (
          <>
            <h1>Opening your CRM…</h1>
            <p>Signing you in with your AakaarIO account.</p>
          </>
        )}
        {state.kind === 'upgrade' && (
          <>
            <h1>Your CRM is one click away</h1>
            <p>Everything that happens after launch — customers, deals, app health and automations — managed for you.</p>
            <ul className={styles.features}>
              {FEATURES.map(({ Icon, title, copy }) => (
                <li key={title}>
                  <Icon size={18} aria-hidden="true" />
                  <span>
                    <b>{title}</b>
                    {copy}
                  </span>
                </li>
              ))}
            </ul>
            <button type="button" className={styles.primary} onClick={startTrial} disabled={trialBusy}>
              {trialBusy ? 'Starting your trial…' : 'Start 14-day free trial — no card'} <ArrowRight size={16} aria-hidden="true" />
            </button>
            <Link href="/pricing" className={styles.back}>See ORION Basic &amp; Pro pricing →</Link>
          </>
        )}
        {state.kind === 'error' && (
          <>
            <h1>We couldn’t open the CRM</h1>
            <p>{state.message}</p>
            <button type="button" className={styles.primary} onClick={() => window.location.reload()}>
              Try again
            </button>
          </>
        )}
        <Link href="/prompt-entry" className={styles.back}>
          ← Back to the builder
        </Link>
      </section>
    </main>
  );
}
