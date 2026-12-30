import Link from 'next/link';
import DocPage from '@/components/home/DocPage';
import Social from '@/components/home/Social';
import { CONTACT_EMAIL } from '@/components/home/company';
import d from '@/components/home/doc.module.css';

export const metadata = {
  title: 'Contact — AakaarIO',
  description: 'How to reach AakaarIO: support, billing and refunds, sales and security reports.',
};

const mail = (subject) => `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}`;

const REASONS = [
  { label: 'Help with a project or your account', subject: 'Support' },
  { label: 'Billing and refunds', subject: 'Billing' },
  { label: 'Privacy and your data', subject: 'Privacy' },
  { label: 'Reporting a security problem', subject: 'Security report' },
];

export default function ContactPage() {
  return (
    <DocPage title="Contact" lead="One address for everything. Say what it is about and we will get it to the right person.">
      <div className={d.card}>
        <span>Email</span>
        <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
      </div>

      <h2>What to write about</h2>
      <div className={d.cards}>
        {REASONS.map(({ label, subject }) => (
          <div key={subject} className={d.card}>
            <span>{label}</span>
            <a href={mail(subject)}>Write to us</a>
          </div>
        ))}
      </div>
      <ul>
        <li>For billing, include the payment ID from your receipt.</li>
        <li>For a security problem, say what you found and how to see it. Please give us time to fix it before telling anyone else.</li>
        <li>
          For Enterprise and Ecosystem plans, use the request form on the <Link href="/pricing#advanced">pricing page</Link>.
        </li>
      </ul>

      <h2>Elsewhere</h2>
      <Social />
    </DocPage>
  );
}
