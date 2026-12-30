import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import s from './home.module.css';

// The free Start plan has trial credits but no deployment, so the line must not
// suggest that going live is free (API-Server/app/billing/pricebook.py).
export default function PricingLine() {
  return (
    <section className={s.section} aria-labelledby="pricing-title">
      <div className={s.container}>
        <div className={s.pricingPanel}>
          <h2 id="pricing-title" className={s.h2}>Try it free, and pay when you are ready to go live.</h2>
          <Link href="/pricing" className={s.link}>
            <span className={s.underline}>See pricing</span>
            <ArrowRight className={s.arrow} size={16} aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>
  );
}
