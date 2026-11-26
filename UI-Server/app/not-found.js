import Link from 'next/link';
import s from '@/components/kit/kit.module.css';

export const metadata = { title: 'Page not found — AakaarIO' };

export default function NotFound() {
  return (
    <main className={s.page}>
      <div className={s.pageCard}>
        <p className={s.pageCode}>404</p>
        <h1 className={s.pageTitle}>We couldn’t find that page</h1>
        <p className={s.pageText}>The link may be old, or the page may have moved. Check the address, or pick up where you left off.</p>
        <div className={s.pageActions}>
          <Link href="/prompt-entry" className={s.btnPrimary}>Start a project</Link>
          <Link href="/" className={s.btn}>Go to the home page</Link>
        </div>
      </div>
    </main>
  );
}
