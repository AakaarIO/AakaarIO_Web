import Link from 'next/link';
import DocPage from '@/components/home/DocPage';
import { CONTACT_EMAIL, LEGAL_UPDATED } from '@/components/home/company';

export const metadata = {
  title: 'Refunds and cancellation — AakaarIO',
  description: 'How to stop an AakaarIO plan, what happens when it ends, and when a payment is refunded.',
};

export default function RefundsPage() {
  return (
    <DocPage
      title="Refunds and cancellation"
      lead="How to stop a plan, what happens when it ends, and when we pay money back."
      updated={LEGAL_UPDATED}
    >
      <h2 id="cancel">1. Cancelling</h2>
      <ul>
        <li>
          A plan bought online is paid in advance for 30 days. ORION bought on its own is paid for 30 days or for a
          year. Nothing renews by itself and we never charge you automatically.
        </li>
        <li>To cancel, do not renew. There is nothing to switch off.</li>
        <li>Your plan stays active until the end of the period you paid for.</li>
        <li>An add-on you cancel also stays active until the end of its period.</li>
      </ul>

      <h2 id="after">2. When a plan ends</h2>
      <p>
        You can renew from 7 days before the end. If the plan is not renewed within 3 days after it ends, the account
        moves to the free Start plan. Download any code you want to keep from the editor before then.
      </p>

      <h2 id="refunds">3. Refunds</h2>
      <p>We refund a payment when:</p>
      <ul>
        <li>you were charged twice for the same thing;</li>
        <li>you were charged the wrong amount;</li>
        <li>you paid and the plan, add-on or credits were not added to your account.</li>
      </ul>
      <p>
        In these cases write to us with the payment ID from your receipt. We will refund the payment or put it
        towards your account, whichever you ask for.
      </p>
      <p>
        Because a plan you cancel stays active to the end of its period, we do not pay back the unused part of a
        period that has started. If something went wrong on our side and the service was not usable, write to us and
        we will look at it.
      </p>

      <h2 id="credits">4. AI credits</h2>
      <ul>
        <li>Credits are not money and are not paid out as money.</li>
        <li>
          If credits were taken for a task that failed because of a fault on our side, or were taken wrongly, write to
          us and we will return them to your account.
        </li>
      </ul>

      <h2 id="how">5. How a refund reaches you</h2>
      <p>
        Refunds go back through Razorpay to the card, account or UPI ID you paid with, including the GST you paid.
        How long it takes to show depends on your bank.
      </p>

      <h2 id="contact">6. Contact</h2>
      <p>
        Billing questions and refund requests: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>. Plans and
        prices are on the <Link href="/pricing">pricing page</Link>; the rest is in the{' '}
        <Link href="/terms">Terms of Service</Link>.
      </p>
    </DocPage>
  );
}
