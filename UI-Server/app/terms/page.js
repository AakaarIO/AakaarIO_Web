import Link from 'next/link';
import DocPage from '@/components/home/DocPage';
import { CONTACT_EMAIL, LEGAL_UPDATED, OPERATOR } from '@/components/home/company';

export const metadata = {
  title: 'Terms of Service — AakaarIO',
  description: 'The terms for using AakaarIO: your account, what you make, acceptable use, plans and payment.',
};

export default function TermsPage() {
  return (
    <DocPage
      title="Terms of Service"
      lead="The rules for using AakaarIO, in plain words. Using the service means you agree to them."
      updated={LEGAL_UPDATED}
    >
      <h2 id="who">1. Who we are</h2>
      <p>
        {OPERATOR} (“we”, “us”) runs aakaario.com and the tools on it: the builder that plans, designs, writes and
        deploys software from your description, and ORION, a CRM. These terms are an agreement between you and us.
        If you use the service for a company, you agree on its behalf.
      </p>

      <h2 id="account">2. Your account</h2>
      <ul>
        <li>You must be 18 or older.</li>
        <li>Give a real name and an email address you can read, and keep them up to date.</li>
        <li>Keep your password to yourself. You are responsible for what is done from your account.</li>
        <li>Tell us straight away if you think someone else has used it.</li>
      </ul>

      <h2 id="yours">3. What you make is yours</h2>
      <p>
        The code and content AakaarIO generates for your projects are yours. You may use them, change them, download
        them and host them somewhere else. You let us store and process what you give us and what is generated for
        you, only so far as running the service for you needs it.
      </p>
      <p>
        You are responsible for what you build and publish: that you have the right to use the text, pictures and
        data you put in, and that your site or app follows the law where it is used. If your app collects data from
        its own users, that includes having your own privacy notice.
      </p>

      <h2 id="ai">4. Work done by AI</h2>
      <p>
        Plans, designs, code and answers are produced by AI models. They can be wrong, incomplete or insecure, and two
        people who ask for similar things may get similar results. Check what you are given before you rely on it,
        and test before you put anything in front of customers. Nothing the service produces is legal, financial or
        other professional advice.
      </p>

      <h2 id="use">5. What you may not do</h2>
      <ul>
        <li>Build or host anything illegal, or anything meant to deceive or harm people, such as phishing pages or malware.</li>
        <li>Use material you have no right to use.</li>
        <li>Try to break into the service or other people’s projects, get round its limits, or overload it.</li>
        <li>Put other people’s passwords, keys or personal data into the service without the right to.</li>
        <li>Resell access to the service without a written agreement with us.</li>
      </ul>
      <p>We may pause or remove a project, or suspend an account, that breaks these rules.</p>

      <h2 id="plans">6. Plans, credits and payment</h2>
      <ul>
        <li>
          What each plan includes and what it costs is on the <Link href="/pricing">pricing page</Link>. The page as
          it stands when you pay is what applies to that payment.
        </li>
        <li>
          Paid plans bought online are paid in advance for 30 days. They do not renew by themselves and we do not
          charge you automatically: you renew when you choose to.
        </li>
        <li>
          If a plan is not renewed within 3 days after it ends, the account moves to the free Start plan.
        </li>
        <li>
          Prices exclude tax. GST at 18% is added at checkout. ORION Basic and ORION Pro bought on their own already
          include GST.
        </li>
        <li>Payments are handled by Razorpay. We do not receive or store your card or bank details.</li>
        <li>
          AI credits measure how much AI work a task takes. They are not money, cannot be exchanged for money and
          cannot be passed to another account.
        </li>
        <li>
          Refunds and cancelling are covered by the <Link href="/refunds">refund and cancellation policy</Link>.
        </li>
      </ul>

      <h2 id="hosting">7. Apps we host for you</h2>
      <p>
        When you deploy through AakaarIO we host your app. We work to keep hosted apps running, but we do not promise
        a level of uptime unless we have agreed one with you in writing. Keep your own copy of anything you cannot
        afford to lose; you can download your project’s code from the editor.
      </p>

      <h2 id="others">8. Services you connect</h2>
      <p>
        You can connect services run by others, such as GitHub, Cloudflare or Google. Their own terms apply to what
        you do with them, and we are not responsible for them.
      </p>

      <h2 id="ours">9. What stays ours</h2>
      <p>
        The service itself, its design, the AakaarIO name and logo and the mascots belong to us. These terms do not
        give you any right to them beyond using the service.
      </p>

      <h2 id="ending">10. Ending</h2>
      <p>
        You can stop using the service at any time. We may suspend or close an account that breaks these terms or
        puts the service or other people at risk. Where we can, we will tell you first and give you time to download
        your code.
      </p>

      <h2 id="liability">11. What we are not responsible for</h2>
      <p>
        The service is provided as it is. As far as the law allows, we are not liable for lost profit, lost data or
        other indirect loss from using it, and our total liability to you is limited to what you paid us in the 12
        months before the claim. Nothing here limits liability that the law does not allow to be limited.
      </p>

      <h2 id="changes">12. Changes to these terms</h2>
      <p>
        We may change these terms. The new version is posted here with its date. If a change matters to how you use
        the service, we will tell you by email before it takes effect.
      </p>

      <h2 id="law">13. Law</h2>
      <p>These terms are governed by the laws of India.</p>

      <h2 id="contact">14. Contact</h2>
      <p>
        Questions about these terms: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
      </p>
    </DocPage>
  );
}
