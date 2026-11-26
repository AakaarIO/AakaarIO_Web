'use client';

// Inline validation in the order people expect: a field stays quiet until it
// is left (blur) or the form is submitted; after that its message updates as
// you type and disappears the moment the value is fixed.
//
//   const v = useFormValidation({ email }, { email: rules(required('your email'), email) });
//   <input {...v.field('email')} />  <FieldError id={v.errorId('email')} message={v.error('email')} />
//   onSubmit: if (!v.validateAll()) return;

import { useMemo, useState } from 'react';

export function useFormValidation(values, fieldRules, formId = 'form') {
  const [touched, setTouched] = useState({});
  const [submitted, setSubmitted] = useState(false);

  const messages = useMemo(() => {
    const out = {};
    for (const key of Object.keys(fieldRules)) {
      const m = fieldRules[key]?.(values[key], values);
      if (m) out[key] = m;
    }
    return out;
  }, [values, fieldRules]);

  const error = (key) => (submitted || touched[key] ? messages[key] : undefined);
  const errorId = (key) => `${formId}-${key}-error`;
  const field = (key) => {
    const m = error(key);
    return {
      name: key,
      onBlur: () => setTouched((t) => (t[key] ? t : { ...t, [key]: true })),
      'aria-invalid': m ? true : undefined,
      'aria-describedby': m ? errorId(key) : undefined,
    };
  };
  const validateAll = () => {
    setSubmitted(true);
    const first = Object.keys(messages)[0];
    if (first) document.querySelector(`[name="${first}"]`)?.focus();
    return !first;
  };
  const reset = () => {
    setTouched({});
    setSubmitted(false);
  };
  return { error, errorId, field, validateAll, reset, isValid: Object.keys(messages).length === 0, messages };
}
