'use client';

/**
 * Sign up — AakaarIO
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
import { useRouter } from '@/lib/navigate';
import { AlertCircle, ArrowRight, Eye, EyeOff, Layers, Lock, Mail, User } from 'lucide-react';
import { LogoMark } from '@/components/landing/sections/Footer';
import { MascotScene } from '@/components/mascots';
import { useUserSettings } from '@/lib/userSettings';
import styles from '@/components/login/login.module.css';
import { caretRect, rectOf } from '@/components/login/authDom';
import { rememberNext, takeNext } from '@/lib/authReturn';
import { useSingleFlight } from '@/lib/singleFlight';
import FieldError from '@/components/kit/FieldError';
import { friendlyError } from '@/lib/friendlyError';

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
  // inline messages: a field speaks up once it's been left or the form submitted
  const [shown, setShown] = useState({});
  const reveal = (field) => setShown((cur) => (cur[field] ? cur : { ...cur, [field]: true }));
  const [formData, setFormData] = useState({ fullName: '', email: '', password: '', confirmPassword: '' });
  // The plan picked while signing up. Start is free; a paid plan goes on to
  // checkout after the account exists, and is only active once paid for.
  const [plans, setPlans] = useState([]);
  const [planId, setPlanId] = useState('start');

  const stage = useRef(null);
  const settings = useUserSettings(); // /settings: sign-in mascots on/off
  const [googleTouched, setGoogleTouched] = useState(0);

  // Remember ?next=… so signing up (email or Google) returns there.
  useEffect(() => {
    rememberNext();
    // From a Pricing button: ?plan=<id>, or ?next=/pricing?select=<id>
    try {
      const q = new URLSearchParams(window.location.search);
      const wanted = q.get('plan') || new URL(q.get('next') || '/', window.location.origin).searchParams.get('select');
      if (wanted) setPlanId(wanted);
    } catch {
      /* keep Start */
    }
    const api = (process.env.NEXT_PUBLIC_API_BASE_URL || '').replace(/\/$/, '');
    fetch(`${api}/api/v1/app/pricing/book?currency=INR&interval=month`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      // what can be started from here: free, buy online, or talk to sales
      .then((b) => setPlans((b.plans || []).filter((p) => p.cta?.action === 'signup' || p.buy_online || p.cta?.action === 'sales')))
      .catch(() => setPlans([]));
  }, []);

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

  const single = useSingleFlight(); // repeat clicks while signing up are ignored
  const handleCreateAccount = async (e) => {
    e.preventDefault();
    setError('');

    const newInvalidFields = [];

    // RegEx Patterns
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    // any symbol counts (@ # $ ! - _ . …), the same rule as the server
    const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d\s])\S{8,128}$/;

    // Validate form inputs
    if (!formData.fullName) newInvalidFields.push('fullName');
    if (!formData.email || !emailRegex.test(formData.email)) newInvalidFields.push('email');
    if (!formData.password || !passwordRegex.test(formData.password)) newInvalidFields.push('password');
    if (!formData.confirmPassword || formData.password !== formData.confirmPassword) newInvalidFields.push('confirmPassword');
    if (!agreeToTerms) newInvalidFields.push('agreeToTerms');

    if (newInvalidFields.length > 0) {
      setInvalidFields(newInvalidFields);
      // say what is wrong under each field, in plain words
      setShown(Object.fromEntries([...FIELDS, 'agreeToTerms'].map((f) => [f, true])));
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
      const response = await fetch(`${process.env.NEXT_PUBLIC_API_BASE_URL}${process.env.NEXT_PUBLIC_API_USER_SIGNUP}`, {
        method: 'POST',
        body: form,
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        if (response.status === 409) throw new Error('An account with that email already exists. Sign in instead, or use another email.');
        throw Object.assign(new Error('signup failed'), { status: response.status, body: { message: errorData.message || errorData.detail?.message } });
      }

      const data = await response.json();

      // Store auth token if provided
      if (data.token) {
        localStorage.setItem('authToken', data.token);
      }

      // a short celebration from the mascots, then on to the editor
      stage.current?.react('success');
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      await new Promise((r) => setTimeout(r, reduced ? 0 : 1100));
      // Start: on to Build. A paid plan: its checkout (or the sales form) on Pricing.
      router.push(planId && planId !== 'start' ? `/pricing?select=${encodeURIComponent(planId)}` : takeNext('/prompt-entry'));
    } catch (error) {
      setError(friendlyError(error, 'We couldn’t create your account. Please try again.'));
      stage.current?.react('error');
    } finally {
      setIsLoading(false);
    }
  };

  const fieldMsg = (f) => {
    const v = formData[f];
    if (f === 'fullName') return v.trim() ? null : 'Please enter your name.';
    if (f === 'email') return !v.trim() ? 'Please enter your email address.' : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? null : 'That doesn’t look like an email address. Check for a missing @ or dot.';
    if (f === 'password') {
      if (!v) return 'Please choose a password.';
      if (/\s/.test(v)) return 'Passwords can’t contain spaces.';
      const missing = [v.length < 8 && '8+ characters', !/[a-z]/.test(v) && 'a lower-case letter', !/[A-Z]/.test(v) && 'an upper-case letter', !/\d/.test(v) && 'a number', !/[^A-Za-z\d\s]/.test(v) && 'a symbol'].filter(Boolean);
      return missing.length ? `Add ${missing.join(', ').replace(/, ([^,]*)$/, ' and $1')}.` : null;
    }
    if (f === 'confirmPassword') return !v ? 'Please type your password again.' : v === formData.password ? null : 'The two passwords don’t match yet.';
    if (f === 'agreeToTerms') return agreeToTerms ? null : 'Please accept the Terms of Service and Privacy Policy to continue.';
    return null;
  };
  const shownMsg = (f) => (shown[f] ? fieldMsg(f) : null);
  const bad = (f) => (shownMsg(f) || invalidFields.includes(f) ? 'true' : undefined);

  /* ----------------------------- Render ----------------------------- */
  return (
    <div className={styles.page}>
      <div className={styles.backdrop} aria-hidden="true" />

      <main className={styles.main}>
        <div ref={centerRef} className={styles.center} data-mascot-block>
          <Link href="/" className={styles.logo} aria-label="AakaarIO home">
            <span className={styles.wordmark}>
              <LogoMark />
              <span>
                akaar<span className={styles.io}>IO</span>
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

            <form className={styles.form} onSubmit={(e) => single(handleCreateAccount, e)} noValidate>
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
                  onBlur={() => { blurField(); reveal('fullName'); }}
                  aria-invalid={bad('fullName') ? true : undefined}
                  aria-describedby={shownMsg('fullName') ? 'signup-fullName-error' : undefined}
                />
              </div>
              <FieldError id="signup-fullName-error" message={shownMsg('fullName')} />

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
                  onBlur={() => { blurField(); reveal('email'); }}
                  aria-invalid={bad('email') ? true : undefined}
                  aria-describedby={shownMsg('email') ? 'signup-email-error' : undefined}
                />
              </div>
              <FieldError id="signup-email-error" message={shownMsg('email')} />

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
                  onBlur={() => { blurField(); reveal('password'); }}
                  aria-invalid={bad('password') ? true : undefined}
                  aria-describedby={shownMsg('password') ? 'signup-password-error signup-password-hint' : 'signup-password-hint'}
                />
                <button type="button" className={styles.eye} onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? 'Hide password' : 'Show password'}>
                  {showPassword ? <Eye size={15} /> : <EyeOff size={15} />}
                </button>
              </div>
              <FieldError id="signup-password-error" message={shownMsg('password')} />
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
                  onBlur={() => { blurField(); reveal('confirmPassword'); }}
                  aria-invalid={bad('confirmPassword') ? true : undefined}
                  aria-describedby={shownMsg('confirmPassword') ? 'signup-confirmPassword-error' : undefined}
                />
                <button type="button" className={styles.eye} onClick={() => setShowConfirmPassword((v) => !v)} aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}>
                  {showConfirmPassword ? <Eye size={15} /> : <EyeOff size={15} />}
                </button>
              </div>
              <FieldError id="signup-confirmPassword-error" message={shownMsg('confirmPassword')} />

              {plans.length > 1 && (
                <>
                  <label className={`${styles.label} ${styles.labelGap}`} htmlFor="signup-plan">
                    Plan
                  </label>
                  <div className={styles.field}>
                    <Layers size={15} aria-hidden="true" />
                    <select id="signup-plan" className={styles.select} value={planId} onChange={(e) => setPlanId(e.target.value)} aria-describedby="signup-plan-hint">
                      {plans.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                          {p.cta?.action === 'signup' ? ' (free)' : p.cta?.action === 'sales' ? ' (talk to sales)' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                  <p id="signup-plan-hint" className={styles.hint}>
                    {planId === 'start' ? 'Free to start. You can upgrade any time on Pricing.' : 'Your account is created first, then you go to checkout. The plan starts once payment goes through.'}
                  </p>
                </>
              )}

              <label className={styles.terms} data-invalid={bad('agreeToTerms')}>
                <input
                  type="checkbox"
                  checked={agreeToTerms}
                  onChange={(e) => {
                    setAgreeToTerms(e.target.checked);
                    if (invalidFields.includes('agreeToTerms')) setInvalidFields(invalidFields.filter((f) => f !== 'agreeToTerms'));
                  }}
                  aria-invalid={bad('agreeToTerms') ? true : undefined}
                />
                <span>I agree to the Terms of Service and Privacy Policy.</span>
              </label>
              <FieldError id="signup-terms-error" message={shownMsg('agreeToTerms')} />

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
