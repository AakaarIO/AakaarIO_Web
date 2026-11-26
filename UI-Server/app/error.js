'use client';

// Error-recovery screen for any page that crashes while rendering.

import { useEffect } from 'react';
import Link from 'next/link';
import s from '@/components/kit/kit.module.css';

export default function Error({ error, retry, reset }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  const tryAgain = retry || reset;
  return (
    <main className={s.page}>
      <div className={s.pageCard}>
        <p className={s.pageCode}>Something went wrong</p>
        <h1 className={s.pageTitle}>This page hit a problem</h1>
        <p className={s.pageText}>
          It’s on our side, not something you did. Your work saved so far is safe. Try again, and if it keeps happening, go back to the home page.
        </p>
        {error?.digest ? <p className={s.muted} style={{ marginTop: 8 }}>Reference: {error.digest}</p> : null}
        <div className={s.pageActions}>
          <button type="button" className={s.btnPrimary} onClick={() => tryAgain?.()}>Try again</button>
          <Link href="/" className={s.btn}>Go to the home page</Link>
        </div>
      </div>
    </main>
  );
}
