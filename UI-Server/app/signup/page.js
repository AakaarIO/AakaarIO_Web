'use client';

/**
 * Sign up — Aakaar.io
 * ------------------------------------------------------------------
 * Same centred card and 3D mascot line-up as the sign-in page, with the
 * mascots in a livelier, welcoming mood (they wave hello on arrival):
 *   name / email focus    → they turn and watch the field
 *   password fields       → they close their eyes and look away
 *   sign-up error         → the nearest one or two look confused
 *   account created       → everyone celebrates briefly, then we redirect
 *
 * Validation rules and the request to NEXT_PUBLIC_API_USER_SIGNUP are
 * unchanged from the previous version of this page.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertCircle, ArrowRight, Eye, EyeOff, Lock, Mail, User } from 'lucide-react';
import { LogoMark } from '@/components/landing/sections/Footer';
import { MascotScene } from '@/components/mascots';
import { useUserSettings } from '@/lib/userSettings';
import styles from '@/components/login/login.module.css';
import { caretRect, rectOf } from '@/components/login/authDom';
import { setSession } from '@/lib/auth';

// Same Google mark as the login page.
function GoogleG() {
  return (
    <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden="true">
      <path
        fill="#FFC107"
        d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"
      />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

/* ----------------------------- Helpers ----------------------------- */
const calculatePasswordStrength = (pass) => {
  let score = 0;
  if (pass.length >= 8) score++;
  if (/[A-Z]/.test(pass)) score++;
  if (/[a-z]/.test(pass)) score++;
  if (/[0-9]/.test(pass)) score++;
  if (/[^A-Za-z0-9]/.test(pass)) score++;
  return score;
};
const strengthTone = (score) => (score <= 2 ? 'weak' : score <= 3 ? 'medium' : score <= 4 ? 'strong' : 'great');
const strengthLabel = (score) => (score === 0 ? '' : score <= 2 ? 'Weak' : score <= 3 ? 'Medium' : score <= 4 ? 'Strong' : 'Very strong');

const FIELDS = ['fullName', 'email', 'password', 'confirmPassword'];
const WATCHED = { fullName: 'email', email: 'email', password: 'password', confirmPassword: 'password' };

export default function SignUpPage() {
  const router = useRouter();

  /* ----------------------------- State ----------------------------- */
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [agreeToTerms, setAgreeToTerms] = useState(false);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [invalidFields, setInvalidFields] = useState([]);
  // the plan chosen while creating the account (Start is free); the list comes from the price book
  const [plans, setPlans] = useState([]);
  const [planId, setPlanId] = useState('start');
  const [formData, setFormData] = useState({ fullName: '', email: '', password: '', confirmPassword: '' });

  const stage = useRef(null);
  const settings = useUserSettings(); // /settings: sign-in mascots on/off
  const [googleTouched, setGoogleTouched] = useState(0);

  // "Continue with Google" — the same OAuth route as the login page; it
  // signs in an existing account or creates a new one.
  const handleGoogle = () => {
    setError('');
    setGoogleTouched((n) => n + 1);
    stage.current?.react('google');
    const path = process.env.NEXT_PUBLIC_API_GOOGLE_AUTH;
    setTimeout(
      () => {
        if (path) window.location.assign(new URL(path, process.env.NEXT_PUBLIC_API_BASE_URL || window.location.origin).toString());
        else setError('Google sign-in isn’t set up yet — please use your email for now.');
      },
      path ? 1200 : 400,
    );
  };
  const cardRef = useRef(null);
  const centerRef = useRef(null);
  const inputs = { fullName: useRef(null), email: useRef(null), password: useRef(null), confirmPassword: useRef(null) };
  const focused = useRef(null);

  const strengthScore = calculatePasswordStrength(formData.password);

  /* ------------------------- Mascot targets ------------------------- */
  // The mascots' "email" target is whichever text field has focus, so
  // they watch the name field the same way they watch the email field.
  const syncTargets = useCallback(() => {
    const s = stage.current;
    if (!s) return;
    s.setTarget('card', rectOf(cardRef.current));
    const textField = focused.current === 'fullName' ? 'fullName' : 'email';
    s.setTarget('email', rectOf(inputs[textField].current));
    s.setTarget('password', rectOf((focused.current === 'confirmPassword' ? inputs.confirmPassword : inputs.password).current));
    const active = document.activeElement;
    if (FIELDS.some((f) => inputs[f].current === active)) s.setTarget('caret', caretRect(active));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    syncTargets();
    const t = setTimeout(syncTargets, 400); // after fonts settle
    window.addEventListener('resize', syncTargets);
    return () => {
      clearTimeout(t);
      window.removeEventListener('resize', syncTargets);
    };
  }, [syncTargets]);

  // Fit logo + card into the space above the mascots (same as sign-in).
  useEffect(() => {
    const el = centerRef.current;
    if (!el) return undefined;
    const fit = () => {
      el.style.setProperty('--fit', '1');
      const room = window.innerHeight * 0.73 - 32;
      el.style.setProperty('--fit', String(Math.min(1, room / (el.offsetHeight * (el.currentCSSZoom || 1))))); // on-screen height (zoomed on desktop)
      syncTargets();
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    window.addEventListener('resize', fit);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', fit);
    };
  }, [syncTargets]);

  useEffect(() => {
    syncTargets();
  }, [error, invalidFields, formData.password, syncTargets]);

  const focusField = (field) => {
    focused.current = field;
    syncTargets();
    stage.current?.lookAt(WATCHED[field]);
  };
  const blurField = () => {
    requestAnimationFrame(() => {
      const a = document.activeElement;
      if (!FIELDS.some((f) => inputs[f].current === a)) {
        focused.current = null;
        stage.current?.lookAt('none');
      }
    });
  };

  /* ----------------------------- Handlers ----------------------------- */
  const handleInputChange = (field, value) => {
    setFormData({ ...formData, [field]: value });
    // Remove field from invalidFields when user starts typing/correcting
    if (invalidFields.includes(field)) {
      setInvalidFields(invalidFields.filter((f) => f !== field));
    }
    if (error) setError('');
    requestAnimationFrame(() => {
      const el = inputs[field].current;
      if (el) stage.current?.setTarget('caret', caretRect(el));
      stage.current?.typing();
    });
  };

  useEffect(() => {
    const apiBase = (process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:8000').replace(/\/$/, '');
    // arriving from a Pricing button: that plan is already picked (?next=/pricing?select=<plan>)
    try {
      const q = new URLSearchParams(window.location.search);
      const fromNext = new URL(q.get('next') || '/', window.location.origin).searchParams.get('select');
      const wanted = q.get('plan') || fromNext;
      if (wanted) setPlanId(wanted);
    } catch {
      /* keep Start */
    }
    fetch(`${apiBase}/api/v1/app/pricing/book?currency=INR&interval=month`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((b) => setPlans(b.plans || []))
      .catch(() => setPlans([]));
  }, []);

  const handleCreateAccount = async (e) => {
    e.preventDefault();
    setError('');

    const newInvalidFields = [];

    // RegEx Patterns
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    // any symbol counts (@ # $ ! % * ? & - _ . …), not just a fixed few
    const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d\s]).{8,}$/;

    // Validate form inputs
    if (!formData.fullName) newInvalidFields.push('fullName');
    if (!formData.email || !emailRegex.test(formData.email)) newInvalidFields.push('email');
    if (!formData.password || !passwordRegex.test(formData.password)) newInvalidFields.push('password');
    if (!formData.confirmPassword || formData.password !== formData.confirmPassword) newInvalidFields.push('confirmPassword');
    if (!agreeToTerms) newInvalidFields.push('agreeToTerms');

    if (newInvalidFields.length > 0) {
      setInvalidFields(newInvalidFields);
      // say what is wrong instead of only outlining the field
      if (newInvalidFields.includes('fullName')) setError('Please enter your name.');
      else if (newInvalidFields.includes('email')) setError('Please enter a valid email address.');
      else if (newInvalidFields.includes('password')) setError('Password needs 8+ characters with upper and lower case, a number and a symbol.');
      else if (newInvalidFields.includes('confirmPassword')) setError('The two passwords don’t match.');
      else if (newInvalidFields.includes('agreeToTerms')) setError('Please accept the Terms of Service and Privacy Policy.');
      const first = FIELDS.find((f) => newInvalidFields.includes(f));
      if (first) inputs[first].current?.focus();
      return;
    }

    setIsLoading(true);

    try {
      // FormData body (the API expects multipart, not JSON)
      const form = new FormData();
      form.append('fullname', formData.fullName);
      form.append('email', formData.email);
      if (formData.password && formData.confirmPassword && formData.password === formData.confirmPassword) {
        form.append('password', formData.password);
      }

      // Don't set Content-Type: the browser adds it with the boundary
      const response = await fetch(`${process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:8000'}${process.env.NEXT_PUBLIC_API_USER_SIGNUP || '/api/v1/app/user/auth/signup'}`, {
        method: 'POST',
        body: form,
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.message || `Signup failed: ${response.statusText}`);
      }

      const data = await response.json();

      // Store the session (token + profile) so the account is remembered in this browser
      if (data.token) setSession({ token: data.token, uid: data.uid, email: formData.email, fullname: formData.fullName });

      // Apply the chosen plan now. Without a payment gateway it is active straight away; with one,
      // a paid plan goes to Pricing to be paid for (it only becomes active once the payment is verified).
      let dest = '/prompt-entry'; // a new account lands on Build, like signing in
      if (planId !== 'start' && data.token) {
        try {
          const apiBase = (process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:8000').replace(/\/$/, '');
          const pr = await fetch(`${apiBase}/api/v1/app/pricing/plan`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${data.token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ plan_id: planId, interval: 'month' }),
          });
          const pj = await pr.json().catch(() => ({}));
          if (pj.mode === 'payment' || pj?.error?.code === 'SALES_ONLY') dest = `/pricing?select=${encodeURIComponent(planId)}`;
          else if (pj.mode === 'activated') setSession({ token: data.token, uid: data.uid, email: formData.email, fullname: formData.fullName, plan: planId });
        } catch {
          /* the account exists on Start; the plan can be chosen later on Pricing */
        }
      }

      // a short celebration from the mascots, then on to the editor
      stage.current?.react('success');
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      await new Promise((r) => setTimeout(r, reduced ? 0 : 1100));
      router.push(dest);
    } catch (error) {
      setError(/fetch/i.test(error.message) ? 'We couldn’t reach the server. Check your connection and try again.' : error.message || 'An unexpected error occurred. Please try again.');
      stage.current?.react('error');
    } finally {
      setIsLoading(false);
    }
  };

  const bad = (f) => (invalidFields.includes(f) ? 'true' : undefined);

  /* ----------------------------- Render ----------------------------- */
  return (
    <div className={styles.page}>
      <div className={styles.backdrop} aria-hidden="true" />

      <main className={styles.main}>
        <div ref={centerRef} className={styles.center} data-mascot-block>
          <Link href="/" className={styles.logo} aria-label="Aakaar.io home">
            <span className={styles.wordmark}>
              <LogoMark />
              <span>
                akaar<span className={styles.io}>.io</span>
              </span>
            </span>
          </Link>

          <div ref={cardRef} className={styles.card}>
            <h1 className={styles.title}>
              Create your <span>account</span>
            </h1>
            <p className={styles.subtitle}>Start building with AakaarIO in minutes.</p>

            <div className={styles.social}>
              <button
                type="button"
                className={styles.socialBtn}
                onClick={handleGoogle}
                data-touched={googleTouched ? 'true' : undefined}
                key={googleTouched}
              >
                <GoogleG />
                Continue with Google
              </button>
            </div>

            <div className={styles.divider}>
              <span>OR</span>
            </div>

            <form className={styles.form} onSubmit={handleCreateAccount} noValidate>
              <label className={styles.label} htmlFor="signup-name">
                Full name
              </label>
              <div className={styles.field} data-invalid={bad('fullName')}>
                <User size={15} aria-hidden="true" />
                <input
                  id="signup-name"
                  ref={inputs.fullName}
                  type="text"
                  autoComplete="name"
                  placeholder="Ada Lovelace"
                  value={formData.fullName}
                  onChange={(e) => handleInputChange('fullName', e.target.value)}
                  onFocus={() => focusField('fullName')}
                  onBlur={blurField}
                  aria-invalid={invalidFields.includes('fullName') || undefined}
                />
              </div>

              <label className={`${styles.label} ${styles.labelGap}`} htmlFor="signup-email">
                Email
              </label>
              <div className={styles.field} data-invalid={bad('email')}>
                <Mail size={15} aria-hidden="true" />
                <input
                  id="signup-email"
                  ref={inputs.email}
                  type="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                  value={formData.email}
                  onChange={(e) => handleInputChange('email', e.target.value)}
                  onFocus={() => focusField('email')}
                  onBlur={blurField}
                  aria-invalid={invalidFields.includes('email') || undefined}
                />
              </div>

              <label className={`${styles.label} ${styles.labelGap}`} htmlFor="signup-password">
                Password
              </label>
              <div className={styles.field} data-invalid={bad('password')}>
                <Lock size={15} aria-hidden="true" />
                <input
                  id="signup-password"
                  ref={inputs.password}
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  placeholder="Create a password"
                  value={formData.password}
                  onChange={(e) => handleInputChange('password', e.target.value)}
                  onFocus={() => focusField('password')}
                  onBlur={blurField}
                  aria-invalid={invalidFields.includes('password') || undefined}
                  aria-describedby="signup-password-hint"
                />
                <button type="button" className={styles.eye} onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? 'Hide password' : 'Show password'}>
                  {showPassword ? <Eye size={15} /> : <EyeOff size={15} />}
                </button>
              </div>
              {formData.password && (
                <div className={styles.strength} aria-live="polite">
                  <div className={styles.strengthBars} aria-hidden="true">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <span key={n} data-on={n <= strengthScore ? strengthTone(strengthScore) : undefined} />
                    ))}
                  </div>
                  <span className={styles.strengthLabel}>{strengthLabel(strengthScore)}</span>
                </div>
              )}
              <p id="signup-password-hint" className={styles.hint}>
                At least 8 characters, with upper and lower case, a number and a symbol (like @ # $ ! - _).
              </p>

              <label className={`${styles.label} ${styles.labelGap}`} htmlFor="signup-confirm">
                Confirm password
              </label>
              <div className={styles.field} data-invalid={bad('confirmPassword')}>
                <Lock size={15} aria-hidden="true" />
                <input
                  id="signup-confirm"
                  ref={inputs.confirmPassword}
                  type={showConfirmPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  placeholder="Repeat your password"
                  value={formData.confirmPassword}
                  onChange={(e) => handleInputChange('confirmPassword', e.target.value)}
                  onFocus={() => focusField('confirmPassword')}
                  onBlur={blurField}
                  aria-invalid={invalidFields.includes('confirmPassword') || undefined}
                />
                <button type="button" className={styles.eye} onClick={() => setShowConfirmPassword((v) => !v)} aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}>
                  {showConfirmPassword ? <Eye size={15} /> : <EyeOff size={15} />}
                </button>
              </div>

              <label className={`${styles.label} ${styles.labelGap}`} htmlFor="signup-plan">
                Plan
              </label>
              <div className={styles.field}>
                <select
                  id="signup-plan"
                  value={planId}
                  onChange={(e) => setPlanId(e.target.value)}
                  style={{ flex: 1, minWidth: 0, background: 'transparent', color: 'inherit', border: 0, outline: 0, font: 'inherit', colorScheme: 'dark' }}
                >
                  {!plans.some((p) => p.id === 'start') && <option value="start">Start — Free</option>}
                  {plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} — {p.quote?.free ? 'Free' : `₹${Math.round(p.quote?.per_month || 0).toLocaleString('en-IN')}/month${p.quote?.from ? '+' : ''}`}
                    </option>
                  ))}
                </select>
              </div>
              <p className={styles.hint}>You can change your plan any time on the Pricing page.</p>

              <label className={styles.terms} data-invalid={bad('agreeToTerms')}>
                <input
                  type="checkbox"
                  checked={agreeToTerms}
                  onChange={(e) => {
                    setAgreeToTerms(e.target.checked);
                    if (invalidFields.includes('agreeToTerms')) setInvalidFields(invalidFields.filter((f) => f !== 'agreeToTerms'));
                  }}
                  aria-invalid={invalidFields.includes('agreeToTerms') || undefined}
                />
                <span>I agree to the Terms of Service and Privacy Policy.</span>
              </label>

              {error && (
                <p className={styles.error} role="alert">
                  <AlertCircle size={15} aria-hidden="true" />
                  {error}
                </p>
              )}

              <button type="submit" className={styles.primary} disabled={isLoading}>
                {isLoading ? <span className={styles.spinner} aria-hidden="true" /> : null}
                {isLoading ? 'Creating account…' : 'Create account'}
                {!isLoading && <ArrowRight size={15} aria-hidden="true" />}
              </button>
            </form>

            <p className={styles.footer}>
              Already have an account? <Link href="/login">Sign in</Link>
            </p>
          </div>
        </div>
      </main>

      {settings.authMascots && <MascotScene ref={stage} energy="lively" />}
    </div>
  );
}
