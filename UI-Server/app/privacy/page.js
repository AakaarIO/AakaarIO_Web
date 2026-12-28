import Link from 'next/link';
import DocPage from '@/components/home/DocPage';
import { CONTACT_EMAIL, LEGAL_UPDATED, OPERATOR } from '@/components/home/company';

export const metadata = {
  title: 'Privacy Policy — AakaarIO',
  description: 'What AakaarIO collects, why, who else handles it, how long it is kept and what you can ask for.',
};

export default function PrivacyPage() {
  return (
    <DocPage
      title="Privacy Policy"
      lead="What we collect when you use AakaarIO, what we do with it, and what you can ask of us."
      updated={LEGAL_UPDATED}
    >
      <h2 id="who">1. Who this is from</h2>
      <p>
        {OPERATOR} (“we”) runs aakaario.com, the builder and ORION. This page covers all three. It does not cover the
        apps you build with AakaarIO: for those, you decide what is collected and you answer to your own users.
      </p>

      <h2 id="collect">2. What we collect</h2>
      <ul>
        <li>
          <strong>Your account.</strong> Your name and email address, and your password, which we store only as a
          hash that cannot be turned back into the password. If you turn on two-factor sign-in, its secret is stored
          encrypted. If you sign in with Google, Google gives us your name and email address.
        </li>
        <li>
          <strong>What you make.</strong> The descriptions you type, the plans and code generated from them, the
          source and logs of what you deploy, and canvases you share. Much of a project in progress is kept in your
          own browser and not on our servers.
        </li>
        <li>
          <strong>Payments.</strong> A record of each order: what was bought, the amount and whether it was paid.
          Your card and bank details go to Razorpay; we never receive or store them.
        </li>
        <li>
          <strong>Messages to us.</strong> When you send a pricing enquiry: your name, email address, company, team
          size and what you wrote.
        </li>
        <li>
          <strong>ORION.</strong> What you and your team put into the CRM: leads and contacts, deals, tasks, files,
          conversations with Nova, and attendance records, which can include a location if your company turns that
          on. Your company decides what goes in and is responsible for it.
        </li>
        <li>
          <strong>Technical data.</strong> Your IP address and basic request details, used to keep the service
          secure and to limit abuse.
        </li>
      </ul>

      <h2 id="use">3. What we use it for</h2>
      <ul>
        <li>To run the service: sign you in, build what you ask for, host what you deploy.</li>
        <li>To take payment and keep the records the law requires.</li>
        <li>To send you messages the service needs, such as sign-in codes.</li>
        <li>To answer you when you write to us.</li>
        <li>
          To look after customers: we keep a record of sign-ups and plan changes in our own customer system, which
          runs on ORION.
        </li>
        <li>To keep the service safe and find faults.</li>
      </ul>
      <p>
        We do not sell your data. The site has no advertising trackers and no analytics scripts from other
        companies.
      </p>

      <h2 id="ai">4. AI models</h2>
      <p>
        To produce a plan, a design, code or an answer, we send your description and the parts of your project that
        are needed to an AI model run by another company. The builder uses Google (Gemini) and OpenRouter, which
        passes requests on to the maker of the model. In ORION, Nova can use Sarvam AI, OpenAI or Google. How those
        companies handle what they receive is set by their own terms.
      </p>
      <p>Do not put passwords, keys or sensitive personal details into a description or a chat.</p>

      <h2 id="others">5. Others who handle your data</h2>
      <ul>
        <li><strong>Razorpay</strong>, for payments.</li>
        <li><strong>Amazon Web Services</strong>, where our servers run, in its Sydney region.</li>
        <li><strong>An email delivery service</strong>, for the messages we send you.</li>
        <li><strong>Google</strong>, if you choose to sign in with Google, and for the fonts the site loads.</li>
        <li>
          <strong>Libraries the editor loads from</strong>, for icons, pictures and code packages (for example
          Unsplash, Openverse, Iconify, unpkg and cdnjs). Like any website you visit, they see your IP address.
        </li>
        <li>
          <strong>Services you connect yourself</strong>, such as GitHub, Cloudflare, Slack, Google Calendar, Zoom
          or HubSpot. We send them only what the connection is for.
        </li>
      </ul>
      <p>We also give out data when the law requires us to.</p>

      <h2 id="browser">6. What is kept in your browser</h2>
      <ul>
        <li>Your sign-in, so you stay signed in.</li>
        <li>Your settings, recent descriptions and unfinished work, so they are there when you come back.</li>
        <li>One short-lived cookie while you sign in with Google.</li>
      </ul>
      <p>
        We set no advertising cookies. Razorpay may set its own cookies in its payment window. Clearing your
        browser’s site data removes everything in this list.
      </p>

      <h2 id="keep">7. How long we keep it</h2>
      <ul>
        <li>Your account and what you made: for as long as the account exists.</li>
        <li>A sign-in: 7 days, or 30 if you chose to be remembered. Codes we email you: 10 minutes.</li>
        <li>Preview deployments: 7 days. Health and monitoring records: 7 to 30 days.</li>
        <li>Order records: as long as tax and accounting law requires.</li>
        <li>
          Backups: we keep the 14 most recent backups of the database. Something you delete can stay in a backup
          until that backup is replaced.
        </li>
      </ul>

      <h2 id="security">8. How we protect it</h2>
      <ul>
        <li>Every connection to the service uses HTTPS.</li>
        <li>Passwords are stored as hashes. Two-factor sign-in is available.</li>
        <li>Secret keys you add for a deployment and tokens for connected services are encrypted before they are stored.</li>
        <li>Sign-in and AI requests are rate-limited.</li>
      </ul>
      <p>No system is perfectly secure. If we learn of a breach that affects you, we will tell you.</p>

      <h2 id="rights">9. What you can ask for</h2>
      <ul>
        <li><strong>A copy.</strong> You can download your project’s code from the editor. For anything else we hold about you, write to us.</li>
        <li><strong>A correction.</strong> Write to us and we will fix what is wrong.</li>
        <li>
          <strong>Deletion.</strong> There is no button for this yet. Write to us from the email address on your
          account and we will delete the account and what it holds, apart from records the law requires us to keep.
        </li>
        <li><strong>To complain.</strong> Write to us first; we will answer. You may also go to the data protection authority where you live.</li>
      </ul>

      <h2 id="where">10. Where your data is</h2>
      <p>
        Our servers are in Australia. The companies named above may handle data in other countries, including India
        and the United States.
      </p>

      <h2 id="children">11. Children</h2>
      <p>The service is for people aged 18 or older. We do not knowingly collect data from anyone younger.</p>

      <h2 id="changes">12. Changes</h2>
      <p>
        When this policy changes, the new version is posted here with its date. If the change is significant, we
        will tell you by email.
      </p>

      <h2 id="contact">13. Contact</h2>
      <p>
        Questions and requests about your data: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>. See also the{' '}
        <Link href="/terms">Terms of Service</Link>.
      </p>
    </DocPage>
  );
}
