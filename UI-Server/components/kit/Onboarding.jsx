'use client';

// First sign-in questions: what you're building and team size. There is no
// profile endpoint on the API yet, so answers are kept in this browser per
// account (useOnboarding). Shown once, on the app pages only; skipping counts.

import { useEffect, useId, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { ArrowLeft, ArrowRight, Check, X } from 'lucide-react';
import { usePersistedState } from '@/hooks/usePersistedState';
import { useFormValidation } from '@/hooks/useFormValidation';
import { accountId } from '@/lib/account';
import { maxLength } from '@/lib/validators';
import FieldError from './FieldError';
import { toast } from './store';
import s from './kit.module.css';

export const BUILDING = ['A website', 'An online store', 'A web app or SaaS', 'A CRM or internal tool', 'Something else'];
export const TEAM_SIZES = ['Just me', '2–10', '11–50', '51+'];
const APP_PAGES = ['/prompt-entry', '/workspace', '/deployments', '/deployer', '/settings', '/maintenance', '/code'];
// Passing through to ORION: someone invited by their company, or confirming a 2FA code, isn't here to build.
const ORION_PAGES = ['/workspace/crm', '/workspace/orion-plan', '/workspace/verify'];
const EMPTY = { status: 'pending', building: '', details: '', teamSize: '' };

export function useOnboarding() {
  const [uid, setUid] = useState('guest');
  useEffect(() => {
    const t = setTimeout(() => setUid(accountId()), 0);
    return () => clearTimeout(t);
  }, []);
  const [profile, setProfile] = usePersistedState(`aakaar:onboarding:${uid}`, EMPTY);
  return [profile, setProfile, uid];
}

const STEP_RULES = [
  { building: (v) => (v ? null : 'Pick the one that’s closest.'), details: maxLength(200, 'This') },
  { teamSize: (v) => (v ? null : 'Pick the size that’s closest.') },
];

export default function Onboarding() {
  const pathname = usePathname() || '/';
  const [profile, setProfile, uid] = useOnboarding();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setReady(true), 50);
    return () => clearTimeout(t);
  }, []);
  if (!ready || uid === 'guest' || profile.status !== 'pending') return null;
  if (!APP_PAGES.some((p) => pathname.startsWith(p))) return null;
  if (ORION_PAGES.some((p) => pathname.startsWith(p))) return null;
  return (
    <Questions
      initial={profile}
      onSkip={() => setProfile((p) => ({ ...p, status: 'skipped' }))}
      onFinish={(answers) => {
        setProfile({ ...answers, status: 'done', completedAt: Date.now() });
        toast('Thanks — you’re all set.');
      }}
    />
  );
}

function Questions({ initial, onSkip, onFinish }) {
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState({ building: initial.building, details: initial.details, teamSize: initial.teamSize });
  const v = useFormValidation(answers, STEP_RULES[step], `onboarding-${step}`);
  const formRef = useRef(null);
  const titleId = useId();
  const set = (k, val) => setAnswers((a) => ({ ...a, [k]: val }));

  useEffect(() => {
    formRef.current?.querySelector('[role=radio]')?.focus();
  }, [step]);
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onSkip();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onSkip]);

  const next = (e) => {
    e.preventDefault();
    if (!v.validateAll()) return;
    if (step === 0) {
      v.reset();
      setStep(1);
    } else onFinish({ ...answers, details: answers.details.trim() });
  };

  const choices = (key, options) => (
    <div className={s.chips} role="radiogroup" aria-labelledby={titleId}>
      {options.map((o) => (
        <button key={o} type="button" role="radio" aria-checked={answers[key] === o} className={s.chip} onClick={() => set(key, o)}>
          {o}
        </button>
      ))}
    </div>
  );

  return (
    <div className={s.overlay}>
      <div className={s.scrim} aria-hidden="true" />
      <form ref={formRef} onSubmit={next} noValidate role="dialog" aria-modal="true" aria-labelledby={titleId} className={s.dialog} style={{ maxWidth: 460 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span className={s.muted}>Step {step + 1} of 2</span>
          <button type="button" onClick={onSkip} className={s.btn} style={{ minHeight: 30, padding: '0 10px', fontWeight: 500 }}>
            Skip for now <X size={14} aria-hidden="true" />
          </button>
        </div>
        <div className={s.steps} aria-hidden="true">
          <span className={`${s.step} ${s.stepOn}`} />
          <span className={`${s.step} ${step === 1 ? s.stepOn : ''}`} />
        </div>
        {step === 0 ? (
          <>
            <h2 id={titleId} className={s.dialogTitle} style={{ marginTop: 18 }}>Welcome! What are you building?</h2>
            <p className={s.dialogText}>Two quick questions so we can suggest the right starting point.</p>
            {choices('building', BUILDING)}
            <FieldError id={v.errorId('building')} message={v.error('building')} />
            <label className={s.label} style={{ marginTop: 14 }}>
              In a few words <span style={{ opacity: 0.7 }}>(optional)</span>
              <input
                className={s.input}
                style={{ marginTop: 6 }}
                value={answers.details}
                onChange={(e) => set('details', e.target.value)}
                {...v.field('details')}
                placeholder="e.g. Booking site for my yoga studio"
              />
            </label>
            <FieldError id={v.errorId('details')} message={v.error('details')} />
          </>
        ) : (
          <>
            <h2 id={titleId} className={s.dialogTitle} style={{ marginTop: 18 }}>How big is your team?</h2>
            <p className={s.dialogText}>Including you.</p>
            {choices('teamSize', TEAM_SIZES)}
            <FieldError id={v.errorId('teamSize')} message={v.error('teamSize')} />
          </>
        )}
        <div className={s.dialogActions} style={{ justifyContent: 'space-between' }}>
          {step === 1 ? (
            <button type="button" className={s.btn} onClick={() => { v.reset(); setStep(0); }}>
              <ArrowLeft size={14} aria-hidden="true" /> Back
            </button>
          ) : <span />}
          <button type="submit" className={s.btnPrimary}>
            {step === 0 ? <>Next <ArrowRight size={14} aria-hidden="true" /></> : <>Finish <Check size={14} aria-hidden="true" /></>}
          </button>
        </div>
      </form>
    </div>
  );
}

