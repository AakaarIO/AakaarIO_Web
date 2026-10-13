'use client';

// Deployment widgets shared by Deployer.io and the Code section's Deploy tab:
// status pill, pipeline steps, build log, pre-flight check, run card and a
// confirm dialog. Styled with deployUi.module.css on the shared design tokens
// (--c-ink, --c-line, --c-accent, …) that both pages define.

import { useEffect, useRef } from 'react';
import { AlertTriangle, Check, CheckCircle2, ExternalLink, Globe, Loader2, TerminalSquare, X, XCircle } from 'lucide-react';
import { IN_PROGRESS, formatBytes } from '@/lib/sitehost';
import u from './deployUi.module.css';

export const ENVS = [
  { id: 'preview', label: 'Preview', hint: 'A private link to check a change' },
  { id: 'staging', label: 'Staging', hint: 'Tested before it goes public' },
  { id: 'production', label: 'Production', hint: 'What your visitors see' },
];

export const STATUS_LABEL = {
  QUEUED: 'Queued', BUILDING: 'Building', VERIFYING: 'Verifying', LIVE: 'Live', SUPERSEDED: 'Previous',
  ROLLING_BACK: 'Rolling back', FAILED: 'Failed', CANCELLED: 'Cancelled',
};

// The pipeline as the engine runs it (status + stage → step).
export const STEPS = [
  { id: 'queued', label: 'Queued' },
  { id: 'validate', label: 'Detect' },
  { id: 'scan', label: 'Secret check' },
  { id: 'build', label: 'Build' },
  { id: 'package', label: 'Package' },
  { id: 'verify', label: 'Verify' },
  { id: 'live', label: 'Live' },
];

export function stepIndex(dep) {
  if (!dep) return -1;
  if (dep.status === 'QUEUED') return 0;
  if (dep.status === 'LIVE' || dep.status === 'SUPERSEDED') return STEPS.length - 1;
  if (dep.status === 'VERIFYING' || dep.status === 'ROLLING_BACK') return 5;
  const i = STEPS.findIndex((st) => st.id === dep.stage);
  return i > 0 ? i : 1;
}

export function StatusPill({ status }) {
  return (
    <span className={u.pill} data-status={status}>
      {IN_PROGRESS.has(status) ? <Loader2 size={11} className={u.spin} aria-hidden="true" /> : <span className={u.dot} aria-hidden="true" />}
      {STATUS_LABEL[status] || status}
    </span>
  );
}

export function StepTracker({ dep }) {
  if (!dep || dep.status === 'ROLLING_BACK') return null;
  const step = stepIndex(dep);
  return (
    <ol className={u.steps}>
      {STEPS.map((st, i) => {
        const failed = (dep.status === 'FAILED' || dep.status === 'CANCELLED') && i === step;
        const state = failed ? 'failed' : i < step || (i === step && ['LIVE', 'SUPERSEDED'].includes(dep.status)) ? 'done' : i === step ? 'active' : 'todo';
        return (
          <li key={st.id} data-state={state}>
            <span className={u.stepIcon}>
              {state === 'done' ? <Check size={11} strokeWidth={3} /> : state === 'failed' ? <X size={11} strokeWidth={3} /> : state === 'active' ? <Loader2 size={11} className={u.spin} /> : i + 1}
            </span>
            {st.label}
          </li>
        );
      })}
    </ol>
  );
}

export function LogView({ logs, running, onCancel, title = 'Build log', maxHeight = 320 }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 80) el.scrollTop = el.scrollHeight;
  }, [logs]);
  return (
    <div className={u.terminal}>
      <div className={u.terminalHead}>
        <TerminalSquare size={13} aria-hidden="true" /> {title}
        {running && <span className={u.liveTag}>live</span>}
        {onCancel && (
          <button type="button" className={u.linkBtn} onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
      <div ref={ref} className={u.log} style={{ maxHeight }} role="log" aria-live="off" tabIndex={0}>
        {logs.length === 0 ? (
          <span className={u.logEmpty}>{running ? 'Waiting for output…' : 'No log lines.'}</span>
        ) : (
          logs.map((l) => (
            <div key={l.seq} className={u.logLine} data-stream={l.stream}>
              <span className={u.logTime}>{new Date(l.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
              <span>{l.line}</span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

/** The engine's pre-flight analysis of a source: framework, size, blockers. */
export function Preflight({ analysis, analyzing }) {
  if (analyzing || !analysis) {
    return (
      <span className={u.analyzing}>
        <Loader2 size={13} className={u.spin} aria-hidden="true" /> Checking your files…
      </span>
    );
  }
  if (analysis.error) {
    return (
      <div className={u.blocker}>
        <XCircle size={15} aria-hidden="true" />
        <span>{analysis.error.message}</span>
      </div>
    );
  }
  return (
    <>
      <div className={u.chips}>
        <span className={u.chip}>{analysis.plan.framework === 'static' ? 'Static site' : analysis.plan.framework}</span>
        <span className={u.chip}>{analysis.plan.mode === 'build' ? 'Needs a build' : analysis.plan.mode === 'runtime' ? 'Needs a server' : 'No build step'}</span>
        <span className={u.chip}>
          {analysis.files} files · {formatBytes(analysis.total_bytes)}
        </span>
        {analysis.plan.spa && <span className={u.chip}>Single-page app</span>}
      </div>
      {analysis.ok ? (
        <div className={u.ready}>
          <CheckCircle2 size={15} aria-hidden="true" />
          <span>Ready to deploy — no secrets found in the files that will be public.</span>
        </div>
      ) : (
        analysis.blockers.map((b) => (
          <div key={b.code} className={u.blocker}>
            <AlertTriangle size={15} aria-hidden="true" />
            <span>{b.message}</span>
          </div>
        ))
      )}
    </>
  );
}

const TITLES = { LIVE: 'Your site is live', FAILED: 'This deployment didn’t go live', CANCELLED: 'Deployment cancelled', SUPERSEDED: 'A previous release', ROLLING_BACK: 'Rolling back…' };

/** Header, steps, live link, error and log for one deployment. */
export function RunCard({ run, onCancel, className = '' }) {
  const dep = run?.current;
  if (!dep) return null;
  return (
    <section className={`${u.card} ${className}`} aria-labelledby="deploy-run-title">
      <div className={u.runHead}>
        <div>
          <span className={u.eyebrow}>{dep.env}</span>
          <h2 id="deploy-run-title">{TITLES[dep.status] || 'Deploying…'}</h2>
        </div>
        <StatusPill status={dep.status} />
      </div>
      <StepTracker dep={dep} />
      {dep.url && (
        <a className={u.liveLink} href={dep.url} target="_blank" rel="noopener noreferrer">
          <Globe size={15} /> {dep.url.replace(/^https?:\/\//, '')} <ExternalLink size={13} />
        </a>
      )}
      {dep.error && (
        <div className={u.blocker}>
          <AlertTriangle size={15} aria-hidden="true" />
          <span>
            <b>{dep.error.message}</b>
            <small className={u.code}>{dep.error.code}</small>
          </span>
        </div>
      )}
      <LogView logs={run.logs} running={run.running} onCancel={IN_PROGRESS.has(dep.status) && dep.status !== 'ROLLING_BACK' && onCancel ? () => onCancel(dep) : null} />
    </section>
  );
}

export function Confirm({ title, body, action, danger, onCancel, onConfirm }) {
  const ref = useRef(null);
  useEffect(() => {
    ref.current?.focus();
    const onKey = (e) => e.key === 'Escape' && onCancel();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onCancel]);
  return (
    <div className={u.modalBackdrop} onMouseDown={onCancel}>
      <div className={u.modal} role="alertdialog" aria-modal="true" aria-labelledby="deploy-confirm-title" onMouseDown={(e) => e.stopPropagation()}>
        <h2 id="deploy-confirm-title">{title}</h2>
        <p>{body}</p>
        <div className={u.modalActions}>
          <button type="button" className={u.btnGhost} onClick={onCancel}>
            Cancel
          </button>
          <button ref={ref} type="button" className={danger ? u.btnDanger : u.btnPrimary} onClick={onConfirm}>
            {action}
          </button>
        </div>
      </div>
    </div>
  );
}
