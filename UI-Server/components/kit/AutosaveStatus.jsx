import { AlertCircle, Check } from 'lucide-react';
import s from './kit.module.css';

/** "Saving…" / "Saved" beside a form that saves itself. */
export default function AutosaveStatus({ status }) {
  return (
    <span aria-live="polite" className={s.muted} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: 20 }}>
      {status === 'saving' ? 'Saving…' : status === 'saved' ? (
        <><Check size={14} aria-hidden="true" style={{ color: '#22c55e' }} /> Saved</>
      ) : status === 'error' ? (
        <span style={{ color: '#f87171', display: 'inline-flex', gap: 6, alignItems: 'center' }}><AlertCircle size={14} aria-hidden="true" /> Not saved</span>
      ) : 'Changes save automatically'}
    </span>
  );
}
