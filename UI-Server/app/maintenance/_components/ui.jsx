'use client';

// Small shared pieces for Maintenance IO: status badges, loading skeletons,
// empty / error states, and useLoad (fetch + loading + error + reload).

import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Lock, RefreshCw } from 'lucide-react';
import { HEALTH, INCIDENT_STATUS } from '@/lib/maintenance';
import s from '../maintenance.module.css';
import { DotGridLines } from '@/components/common/DotGridSkeleton';

export function HealthBadge({ health, size = 'md' }) {
  const h = HEALTH[health] || HEALTH.not_connected;
  return (
    <span className={s.health} data-tone={h.tone} data-size={size}>
      <i aria-hidden="true" />
      {h.label}
    </span>
  );
}

export function SevPill({ severity }) {
  return (
    <span className={s.sev} data-sev={severity}>
      {severity}
    </span>
  );
}

export function StatusPill({ status }) {
  return (
    <span className={s.status} data-status={status}>
      {INCIDENT_STATUS[status] || status?.replace(/_/g, ' ')}
    </span>
  );
}

// The app-wide dotted-grid loading rows (components/common/DotGridSkeleton).
export function Skeleton({ lines = 3, label = 'Loading…' }) {
  return <DotGridLines lines={lines} label={label} />;
}

export function Empty({ icon: Icon, title, text, children }) {
  return (
    <div className={s.empty}>
      {Icon && <Icon size={22} aria-hidden="true" />}
      <b>{title}</b>
      {text && <p>{text}</p>}
      {children}
    </div>
  );
}

export function ErrorBox({ error, onRetry }) {
  if (!error) return null;
  const forbidden = error.code === 'FORBIDDEN' || error.status === 403;
  return (
    <div className={s.errorBox} role="alert" data-kind={forbidden ? 'forbidden' : 'error'}>
      {forbidden ? <Lock size={14} aria-hidden="true" /> : <AlertTriangle size={14} aria-hidden="true" />}
      <span>{error.message || String(error)}</span>
      {onRetry && !forbidden && (
        <button type="button" onClick={onRetry} className={s.linkBtn}>
          <RefreshCw size={12} /> Retry
        </button>
      )}
    </div>
  );
}

/** Load data, with loading / error / reload — and optional polling. */
export function useLoad(fn, deps, { poll = 0 } = {}) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const fnRef = useRef(fn);
  useEffect(() => {
    fnRef.current = fn;
  });
  const reload = useCallback(async () => {
    try {
      const v = await fnRef.current();
      setData(v);
      setError(null);
      return v;
    } catch (e) {
      setError(e);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    const t = setTimeout(() => {
      setLoading(true);
      reload();
    }, 0);
    const timer = poll ? setInterval(reload, poll) : null;
    return () => {
      clearTimeout(t);
      if (timer) clearInterval(timer);
    };
  }, [...deps, poll, reload]);
  return { data, error, loading, reload, setData };
}

export function Section({ title, sub, actions, children }) {
  return (
    <section className={s.section}>
      {(title || actions) && (
        <header className={s.sectionHead}>
          <div>
            {title && <h2>{title}</h2>}
            {sub && <p>{sub}</p>}
          </div>
          {actions && <div className={s.sectionActions}>{actions}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

/** A button that runs an async action, shows progress, and reports errors via onError. */
export function ActionButton({ onClick, children, className, disabled, onError, title, ...rest }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className={className}
      disabled={disabled || busy}
      title={title}
      aria-busy={busy || undefined}
      onClick={async () => {
        setBusy(true);
        try {
          await onClick();
        } catch (e) {
          onError?.(e);
        } finally {
          setBusy(false);
        }
      }}
      {...rest}
    >
      {busy ? <span className={s.spinner} aria-hidden="true" /> : null}
      {children}
    </button>
  );
}

export const fmtMs = (v) => (v == null ? '—' : v >= 1000 ? `${(v / 1000).toFixed(1)} s` : `${v} ms`);
export const fmtPct = (v) => (v == null ? '—' : `${v}%`);
export const fmtInterval = (sec) => (sec >= 86400 ? `${Math.round(sec / 86400)} d` : sec >= 3600 ? `${Math.round(sec / 3600)} h` : sec >= 60 ? `${Math.round(sec / 60)} min` : `${sec} s`);
