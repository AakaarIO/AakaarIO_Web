'use client';

/**
 * Sign in — AakaarIO
 * ------------------------------------------------------------------
 * A clean centred card, with ten 3D AakaarIO mascots living along the
 * bottom of the screen (components/login). The form stays the focus; the
 * mascots react to it:
 *   email focus / typing  → they stop, turn and watch the field
 *   password focus        → they close their eyes and look away
 *   Continue with Google  → the nearest free mascot walks to the card and
 *   / GitHub                presents that provider's logo card from its pocket
 *   sign-in error         → the nearest one or two look confused
 *   signed in             → everyone celebrates briefly, then we redirect
 *
 * Email sign-in posts to NEXT_PUBLIC_API_USER_LOGIN as before. Google and
 * GitHub redirect to NEXT_PUBLIC_API_GOOGLE_AUTH / _GITHUB_AUTH when set.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from '@/lib/navigate';
import { AlertCircle, ArrowRight, Eye, EyeOff, Lock, Mail } from 'lucide-react';
import { LogoMark } from '@/components/landing/sections/Footer';
import { MascotScene } from '@/components/mascots';
import { useUserSettings } from '@/lib/userSettings';
import styles from '@/components/login/login.module.css';
import { caretRect, rectOf } from '@/components/login/authDom';
import { rememberNext, takeNext } from '@/lib/authReturn';
import { useSingleFlight } from '@/lib/singleFlight';
import { friendlyError } from '@/lib/friendlyError';
import FieldError from '@/components/kit/FieldError';

// Why a Google sign-in bounced back here (the API sets ?error=<code>).
const OAUTH_ERRORS = {
  google_not_configured: 'Google sign-in isn’t set up on this server yet — please use your email for now.',
  google_cancelled: 'Google sign-in was cancelled.',
  google_state: 'That Google sign-in link expired or was already used. Please try again.',
  google_exchange: 'Google couldn’t confirm your sign-in. Please try again.',
  google_profile: 'We couldn’t read your Google profile. Please try again.',
  google_unverified: 'That Google account’s email isn’t verified, so we can’t use it to sign in.',
  google_unreachable: 'We couldn’t reach Google. Check your connection and try again.',
  google_account: 'We couldn’t create your account. Please try again.',
};

function GithubMark() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.56-.29-5.25-1.28-5.25-5.69 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.84 1.19 3.1 0 4.42-2.7 5.39-5.27 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .5z" />
    </svg>
  );
}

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

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  // Asked for once the server says this account has 2FA on (TOTP_REQUIRED).
  const [needTotp, setNeedTotp] = useState(false);
  const [totp, setTotp] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [invalid, setInvalid] = useState([]);
  // inline messages: shown once a field has been left or the form submitted
  const [shown, setShown] = useState({});
  const fieldMsg = (f) =>
    f === 'email'
      ? !email.trim() ? 'Please enter your email address.' : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ? null : 'That doesn’t look like an email address. Check for a missing @ or dot.'
      : password ? null : 'Please enter your password.';
  const shownMsg = (f) => (shown[f] ? fieldMsg(f) : null);
  const isBad = (f) => Boolean(shownMsg(f) || invalid.includes(f));
  const [loading, setLoading] = useState(false);
  const [touched, setTouched] = useState(0);
  const [ghTouched, setGhTouched] = useState(0);

  const stage = useRef(null);
  const settings = useUserSettings(); // /settings: sign-in mascots on/off
  const cardRef = useRef(null);
  const centerRef = useRef(null);
  const emailRef = useRef(null);
  const passwordRef = useRef(null);
  const googleRef = useRef(null);
  const githubRef = useRef(null);

  // Tell the mascots where the form is.
  const syncTargets = useCallback(() => {
    const s = stage.current;
    if (!s) return;
    s.setTarget('card', rectOf(cardRef.current));
    s.setTarget('email', rectOf(emailRef.current));
    s.setTarget('password', rectOf(passwordRef.current));
    s.setTarget('google', rectOf(googleRef.current));
    s.setTarget('github', rectOf(githubRef.current));
    const active = document.activeElement;
    if (active === emailRef.current || active === passwordRef.current) s.setTarget('caret', caretRect(active));
  }, []);

  useEffect(() => {
    syncTargets();
    const t = setTimeout(syncTargets, 400); // after fonts settle
    window.addEventListener('resize', syncTargets);
    window.addEventListener('scroll', syncTargets, { passive: true });
    return () => {
      clearTimeout(t);
      window.removeEventListener('resize', syncTargets);
      window.removeEventListener('scroll', syncTargets);
    };
  }, [syncTargets]);

  // Fit logo + card into the space above the mascots; shrink it on short
  // windows instead of letting the page scroll.
  useEffect(() => {
    const el = centerRef.current;
    if (!el) return undefined;
    const fit = () => {
      el.style.setProperty('--fit', '1');
      const room = window.innerHeight * 0.73 - 32;
      const need = el.offsetHeight * (el.currentCSSZoom || 1); // on-screen height (the block is zoomed on desktop)
      el.style.setProperty('--fit', String(Math.min(1, room / need)));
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

  // Remember ?next=… (e.g. back to the editor), and explain a bounced Google
  // sign-in. Done after mount, so the static page renders the same everywhere.
  useEffect(() => {
    rememberNext();
    const q = new URLSearchParams(window.location.search);
    const code = q.get('error');
    const t = setTimeout(() => {
      // back from "Forgot password": the email is filled in, the password field waits
      if (q.get('reset') === '1') {
        if (q.get('email')) setEmail(q.get('email'));
        setNote('Your password was changed — sign in with the new one.');
        passwordRef.current?.focus();
      }
      if (code) setError(OAUTH_ERRORS[code] || 'Sign-in didn’t complete. Please try again.');
    }, 0);
    return () => clearTimeout(t);
  }, []);

  // Messages change the card's height, which moves the fields and button.
  useEffect(() => {
    syncTargets();
  }, [note, error, syncTargets]);

  const focusField = (field) => {
    syncTargets();
    stage.current?.setMode(field);
  };
  const blurField = () => {
    // Moving straight from one field to the other shouldn't flicker.
    requestAnimationFrame(() => {
      const a = document.activeElement;
      if (a !== emailRef.current && a !== passwordRef.current) stage.current?.setMode('normal');
    });
  };
  const onType = (field, value) => {
    if (field === 'email') setEmail(value);
    else setPassword(value);
    if (invalid.includes(field)) setInvalid(invalid.filter((f) => f !== field));
    if (error) setError('');
    requestAnimationFrame(() => {
      const el = field === 'email' ? emailRef.current : passwordRef.current;
      if (el) stage.current?.setTarget('caret', caretRect(el));
      stage.current?.typing();
    });
  };

  const single = useSingleFlight(); // repeat clicks while signing in are ignored
  const handleSignIn = async (e) => {
    e.preventDefault();
    setError('');
    const missing = [];
    if (!email) missing.push('email');
    if (!password) missing.push('password');
    if (missing.length) {
      setInvalid(missing);
      setShown({ email: true, password: true });
      (missing[0] === 'email' ? emailRef : passwordRef).current?.focus();
      return;
    }
    setLoading(true);
    try {
      const formData = new FormData();
      formData.append('email', email);
      formData.append('password', password);
      if (needTotp) formData.append('totp', totp.trim());
      const response = await fetch(`${process.env.NEXT_PUBLIC_API_BASE_URL}${process.env.NEXT_PUBLIC_API_USER_LOGIN}`, {
        method: 'POST',
        body: formData,
      });
      if (!response.ok) {
        const body = await response.clone().json().catch(() => ({}));
        if (body.code === 'TOTP_REQUIRED' || body.code === 'TOTP_INVALID') {
          setNeedTotp(true);
          throw new Error(body.code === 'TOTP_REQUIRED' ? 'Enter the 6-digit code from your authenticator app.' : 'That code isn’t right — try the current one.');
        }
        // an unknown email gets the same answer as a wrong password (no account probing)
        if (response.status === 401 || response.status === 404) throw new Error('That email and password don’t match.');
        if (response.status === 429) throw new Error('Too many attempts — please wait a minute and try again.');
        throw Object.assign(new Error('sign-in failed'), { status: response.status, body });
      }
      const data = await response.json();
      if (data.token) localStorage.setItem('authToken', data.token);
      // a short celebration from the mascots before moving on
      stage.current?.react('success');
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      await new Promise((r) => setTimeout(r, reduced ? 0 : 1100));
      router.replace(data.role === 'admin' || data.isAdmin ? '/admin/dashboard' : takeNext('/prompt-entry'));
    } catch (err) {
      setError(friendlyError(err, 'Sign-in didn’t work. Please try again.'));
      stage.current?.react('error');
    } finally {
      setLoading(false);
    }
  };

  // Social sign-in: redirect to the API's OAuth start route when it is set.
  const startOAuth = (provider, envPath, delay) => {
    setNote('');
    setTimeout(
      () => {
        if (envPath) window.location.assign(new URL(envPath, process.env.NEXT_PUBLIC_API_BASE_URL || window.location.origin).toString());
        else setNote(`${provider} sign-in isn’t connected yet — please use your email for now.`);
      },
      envPath ? delay : delay + 1200
    );
  };

  const handleGoogle = () => {
    syncTargets();
    // the nearest mascot presents a Google card from its hoodie pocket
    stage.current?.react('google');
    startOAuth('Google', process.env.NEXT_PUBLIC_API_GOOGLE_AUTH, 1400);
  };

  const handleGithub = () => {
    syncTargets();
    stage.current?.react('github');
    startOAuth('GitHub', process.env.NEXT_PUBLIC_API_GITHUB_AUTH, 1400);
  };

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
              Welcome <span>back</span>
            </h1>
            <p className={styles.subtitle}>Sign in to continue building with AakaarIO.</p>

            <div className={styles.social}>
              <button
                ref={googleRef}
                type="button"
                className={styles.socialBtn}
                onClick={handleGoogle}
                data-touched={touched ? 'true' : undefined}
                key={touched}
              >
                <GoogleG />
                Continue with Google
              </button>
              <button
                ref={githubRef}
                type="button"
                className={styles.socialBtn}
                onClick={handleGithub}
                data-touched={ghTouched ? 'true' : undefined}
                key={`gh-${ghTouched}`}
              >
                <GithubMark />
                Continue with GitHub
              </button>
            </div>
            {note && (
              <p className={styles.note} role="status">
                {note}
              </p>
            )}

            <div className={styles.divider}>
              <span>OR</span>
            </div>

            <form className={styles.form} onSubmit={(e) => single(handleSignIn, e)} noValidate>
              <label className={styles.label} htmlFor="login-email">
                Email
              </label>
              <div className={styles.field} data-invalid={isBad('email') ? 'true' : undefined}>
                <Mail size={15} aria-hidden="true" />
                <input
                  id="login-email"
                  ref={emailRef}
                  type="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => onType('email', e.target.value)}
                  onFocus={() => focusField('email')}
                  onBlur={() => { blurField(); if (email || password) setShown((c) => ({ ...c, email: true })); }}
                  onSelect={() => emailRef.current && stage.current?.setTarget('caret', caretRect(emailRef.current))}
                  aria-invalid={isBad('email') || undefined}
                  aria-describedby={shownMsg('email') ? 'login-email-error' : undefined}
                />
              </div>
              <FieldError id="login-email-error" message={shownMsg('email')} />

              <label className={`${styles.label} ${styles.labelGap}`} htmlFor="login-password">
                Password
              </label>
              <div className={styles.field} data-invalid={isBad('password') ? 'true' : undefined}>
                <Lock size={15} aria-hidden="true" />
                <input
                  id="login-password"
                  ref={passwordRef}
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => onType('password', e.target.value)}
                  onFocus={() => focusField('password')}
                  onBlur={() => { blurField(); if (email || password) setShown((c) => ({ ...c, password: true })); }}
                  aria-invalid={isBad('password') || undefined}
                  aria-describedby={shownMsg('password') ? 'login-password-error' : undefined}
                />
                <button
                  type="button"
                  className={styles.eye}
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <Eye size={15} /> : <EyeOff size={15} />}
                </button>
              </div>
              <FieldError id="login-password-error" message={shownMsg('password')} />
              {needTotp && (
                <>
                  <label className={`${styles.label} ${styles.labelGap}`} htmlFor="login-totp">
                    Authenticator code
                  </label>
                  <div className={styles.field}>
                    <Lock size={15} aria-hidden="true" />
                    <input
                      id="login-totp"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      placeholder="123456"
                      value={totp}
                      onChange={(e) => setTotp(e.target.value.replace(/\D/g, ''))}
                      autoFocus
                    />
                  </div>
                </>
              )}
              <Link href="/settings#password" className={styles.forgot}>
                Forgot password?
              </Link>

              {error && (
                <p className={styles.error} role="alert">
                  <AlertCircle size={15} aria-hidden="true" />
                  {error}
                </p>
              )}

              <button type="submit" className={styles.primary} disabled={loading}>
                {loading ? <span className={styles.spinner} aria-hidden="true" /> : null}
                {loading ? 'Signing in…' : 'Sign in'}
                {!loading && <ArrowRight size={15} aria-hidden="true" />}
              </button>
            </form>

            <p className={styles.footer}>
              Don’t have an account? <Link href="/signup">Sign up</Link>
            </p>
          </div>
        </div>
      </main>

      {settings.authMascots && (
        <MascotScene
          ref={stage}
          energy="calm"
          onGoogleTouch={() => setTouched((n) => n + 1)}
          onSocialPresent={(provider) => provider === 'github' && setGhTouched((n) => n + 1)}
        />
      )}
    </div>
  );
}
