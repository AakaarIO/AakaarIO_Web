import { AlertCircle } from 'lucide-react';
import s from './kit.module.css';

/** The plain-words message under a field. Renders nothing when the field is fine. */
export default function FieldError({ id, message }) {
  if (!message) return null;
  return (
    <p id={id} role="alert" className={s.fieldError}>
      <AlertCircle size={14} aria-hidden="true" style={{ flexShrink: 0, marginTop: 1 }} />
      <span>{message}</span>
    </p>
  );
}
