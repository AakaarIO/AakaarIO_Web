'use client';

/**
 * Sign in — AakaarIO
 * ------------------------------------------------------------------
 * One dark panel filling the screen: the form on the left; on the right the
 * an ancient temple at night, drawn in orange text characters
 * (components/login/asciiColumns). The form matches it: carved capitals for
 * names, fields as lines cut into an arched stone tablet, the other ways in
 * as two seals, and Kit the fox (a small pixel sprite) sitting on the tablet: it watches the email, covers its eyes for the password, worries at
 * an error and cheers when you are in.
 *
 * Email sign-in posts to NEXT_PUBLIC_API_USER_LOGIN. Google and GitHub
 * redirect to NEXT_PUBLIC_API_GOOGLE_AUTH / _GITHUB_AUTH when set.
 */

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from '@/lib/navigate';
import { AlertCircle, ArrowLeft, ArrowRight, Eye, EyeOff, KeyRound, Mail } from 'lucide-react';
import styles from '@/components/login/loginSplit.module.css';
import { rememberNext, takeNext } from '@/lib/authReturn';
import { useSingleFlight } from '@/lib/singleFlight';
import { friendlyError } from '@/lib/friendlyError';
import FieldError from '@/components/kit/FieldError';
import { LogoMark } from '@/components/common/LogoMark';
import PixelMascot from '@/components/login/PixelMascot';
import { prefersReducedMotion } from '@/lib/userSettings';
import { createAsciiColumns } from '@/components/login/asciiColumns';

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
    <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.56-.29-5.25-1.28-5.25-5.69 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.84 1.19 3.1 0 4.42-2.7 5.39-5.27 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .5z" />
    </svg>
  );
}

function GoogleG() {
  return (
    <svg width="21" height="21" viewBox="0 0 48 48" aria-hidden="true">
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

// What Kit, the fox on the tablet, says in each mood.
const KIT_SAYS = {
  idle: 'Welcome back!',
  watch: 'Who goes there?',
  hide: 'I won’t peek.',
  oops: 'Hmm. Try again?',
  cheer: 'Come on in!',
};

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
  const onType = (field, value) => {
    if (field === 'email') setEmail(value);
    else setPassword(value);
    if (invalid.includes(field)) setInvalid(invalid.filter((f) => f !== field));
    if (error) setError('');
  };

  const emailRef = useRef(null);
  const passwordRef = useRef(null);
  const artRef = useRef(null);
  const sideRef = useRef(null);
  const bodyRef = useRef(null);

  // No scrolling: when the window is too short for the form, the form is
  // shown smaller so that everything still fits.
  useEffect(() => {
    const side = sideRef.current;
    const body = bodyRef.current;
    const fit = () => {
      body.style.zoom = 1;
      // how far the last thing in the column runs past the column's inner edge
      const pad = parseFloat(getComputedStyle(side).paddingBottom) || 0;
      const over = side.lastElementChild.getBoundingClientRect().bottom - (side.getBoundingClientRect().bottom - pad);
      if (over > 0) body.style.zoom = Math.max(0.45, (body.offsetHeight - over) / body.offsetHeight);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(side);
    for (const el of body.children) ro.observe(el); // a message appearing makes the form taller
    return () => ro.disconnect();
  }, []);
  // the fox on the tablet: what the form is doing, and a passing reaction on top
  const [focus, setFocus] = useState('idle'); // idle | watch | hide
  const [react, setReact] = useState(null); // oops | cheer
  const mood = react || focus;
  useEffect(() => {
    if (react !== 'oops') return undefined;
    const t = setTimeout(() => setReact(null), 2200);
    return () => clearTimeout(t);
  }, [react]);

  // the picture: drawn on a canvas once the page is up
  useEffect(() => {
    const art = createAsciiColumns(artRef.current, { reducedMotion: prefersReducedMotion() });
    return () => art.dispose();
  }, []);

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

  const single = useSingleFlight(); // repeat clicks while signing in are ignored
  const handleSignIn = async (e) => {
    e.preventDefault();
    setError('');
    const missing = [];
    if (!email) missing.push('email');
    if (!password) missing.push('password');
    if (missing.length) {
      setInvalid(missing);
      setReact('oops');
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
      // the fox cheers briefly before we move on
      setReact('cheer');
      if (!prefersReducedMotion()) await new Promise((r) => setTimeout(r, 900));
      router.replace(data.role === 'admin' || data.isAdmin ? '/admin/dashboard' : takeNext('/prompt-entry'));
    } catch (err) {
      setError(friendlyError(err, 'Sign-in didn’t work. Please try again.'));
      setReact('oops');
    } finally {
      setLoading(false);
    }
  };

  // Social sign-in: redirect to the API's OAuth start route when it is set.
  const startOAuth = (provider, envPath) => {
    setNote('');
    if (envPath) window.location.assign(new URL(envPath, process.env.NEXT_PUBLIC_API_BASE_URL || window.location.origin).toString());
    else setNote(`${provider} sign-in isn’t connected yet — please use your email for now.`);
  };

  return (
    <div className={styles.page}>
      <main className={styles.panel}>
        <div ref={sideRef} className={styles.side}>
          <Link href="/" className={styles.back}>
            <ArrowLeft size={14} aria-hidden="true" />
            Back
          </Link>

          <div ref={bodyRef} className={styles.body}>
            <Link href="/" className={styles.logo} aria-label="AakaarIO home">
              <span className={styles.wordmark}>
                <LogoMark />
                <span>
                  akaar<span className={styles.io}>IO</span>
                </span>
              </span>
            </Link>

            <div className={styles.tablet}>
              {/* Kit sits on the tablet's top edge and reacts to the form */}
              <div className={styles.kit} aria-hidden="true">
                <span key={mood} className={styles.bubble}>
                  {KIT_SAYS[mood]}
                </span>
                <PixelMascot mood={mood} className={styles.kitSprite} />
              </div>
              <p className={styles.plate}>
                <i />
                Sign in
                <i />
              </p>

            <form className={styles.form} onSubmit={(e) => single(handleSignIn, e)} noValidate>
              <label className={styles.label} htmlFor="login-email">
                Email
              </label>
              <div className={styles.field} data-invalid={isBad('email') ? 'true' : undefined}>
                <Mail size={15} strokeWidth={1.6} aria-hidden="true" />
                <input
                  id="login-email"
                  ref={emailRef}
                  type="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => onType('email', e.target.value)}
                  onFocus={() => setFocus('watch')}
                  onBlur={() => { setFocus('idle'); if (email || password) setShown((c) => ({ ...c, email: true })); }}
                  aria-invalid={isBad('email') || undefined}
                  aria-describedby={shownMsg('email') ? 'login-email-error' : undefined}
                />
              </div>
              <FieldError id="login-email-error" message={shownMsg('email')} />

              <label className={`${styles.label} ${styles.gap}`} htmlFor="login-password">
                Password
              </label>
              <div className={styles.field} data-invalid={isBad('password') ? 'true' : undefined}>
                <KeyRound size={15} strokeWidth={1.6} aria-hidden="true" />
                <input
                  id="login-password"
                  ref={passwordRef}
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="Your password"
                  value={password}
                  onChange={(e) => onType('password', e.target.value)}
                  onFocus={() => setFocus('hide')}
                  onBlur={() => { setFocus('idle'); if (email || password) setShown((c) => ({ ...c, password: true })); }}
                  aria-invalid={isBad('password') || undefined}
                  aria-describedby={shownMsg('password') ? 'login-password-error' : undefined}
                />
                <button
                  type="button"
                  className={styles.eye}
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <Eye size={15} strokeWidth={1.6} /> : <EyeOff size={15} strokeWidth={1.6} />}
                </button>
              </div>
              <FieldError id="login-password-error" message={shownMsg('password')} />

              {needTotp && (
                <>
                  <label className={`${styles.label} ${styles.gap}`} htmlFor="login-totp">
                    Authenticator code
                  </label>
                  <div className={styles.field}>
                    <KeyRound size={15} strokeWidth={1.6} aria-hidden="true" />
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

              <div className={styles.row}>
                <Link href="/settings#password" className={styles.link}>
                  Forgot password?
                </Link>
              </div>

              {error && (
                <p className={styles.error} role="alert">
                  <AlertCircle size={15} aria-hidden="true" />
                  {error}
                </p>
              )}

              <button type="submit" className={styles.primary} disabled={loading}>
                {loading ? <span className={styles.spinner} aria-hidden="true" /> : null}
                {loading ? 'Signing in…' : 'Enter'}
                {!loading && <ArrowRight size={15} aria-hidden="true" />}
              </button>
            </form>
            </div>

            <div className={styles.divider}>or enter with</div>

            {/* other ways in, as two seals */}
            <div className={styles.seals}>
              <button type="button" className={styles.seal} onClick={() => startOAuth('GitHub', process.env.NEXT_PUBLIC_API_GITHUB_AUTH)} aria-label="Sign in with GitHub">
                <span>
                  <GithubMark />
                </span>
                GitHub
              </button>
              <button type="button" className={styles.seal} onClick={() => startOAuth('Google', process.env.NEXT_PUBLIC_API_GOOGLE_AUTH)} aria-label="Sign in with Google">
                <span>
                  <GoogleG />
                </span>
                Google
              </button>
            </div>
            {note && (
              <p className={styles.note} role="status">
                {note}
              </p>
            )}

            <p className={styles.signup}>
              New here?{' '}
              <Link href="/signup" className={styles.link}>
                Create an account
              </Link>
            </p>
          </div>

          <p className={styles.foot}>
            <span>© AakaarIO</span>
            <span>
              <Link href="/privacy">Privacy</Link> · <Link href="/terms">Terms</Link>
            </span>
          </p>
        </div>

        <div className={styles.art} role="img" aria-label="An ancient temple at night, lit by two fires and carrying the AakaarIO A on its roof, drawn in small orange characters">
          <canvas ref={artRef} />
        </div>
      </main>
    </div>
  );
}
