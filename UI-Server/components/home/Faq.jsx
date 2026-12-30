// Native <details>, so the answers open without scripts and "find in page" sees
// them. Every answer is checked against docs/brain/features.md and the price
// book (API-Server/app/billing/pricebook.py); check again when those change.

import Mark from './Mark';
import s from './home.module.css';

const QUESTIONS = [
  {
    q: 'What exactly is AakaarIO?',
    a: 'A place to make software by describing it. You say what you want, and AakaarIO plans it, designs it, writes the code and puts it online. There are also tools to look after what you made, and larger plans include a CRM called ORION.',
  },
  {
    q: 'Do I need to know how to code?',
    a: 'No. You describe what you want in plain words and change the result by clicking on it. If you do code, you can open the files and edit them yourself.',
  },
  {
    q: 'How is this different from other website builders?',
    a: 'It starts with a plan instead of an empty page: the features, the users and the data your idea needs. Then it writes real code from that plan. On the Pro plan that includes the database, the API and sign-in, not only the pages.',
  },
  {
    q: 'Can I use my own domain name?',
    a: 'Yes, on the Pro plan and above. You add two records where you bought the domain, and we set up HTTPS once they are found. On smaller paid plans your app gets an address from us.',
  },
  {
    q: 'What if I decide to leave the platform?',
    a: 'The code is yours. You can download it and host it somewhere else.',
  },
  {
    q: 'How are my data and code protected?',
    a: 'Every connection uses HTTPS, and you can turn on two-factor sign-in for your account. Secret keys you add for a deployment are encrypted before they are stored, and are never shown again in full.',
  },
];

export default function Faq() {
  return (
    <section className={s.section} aria-labelledby="faq-title">
      <div className={`${s.container} ${s.faq}`}>
        <div className={s.stack}>
          <Mark shape="halfDisc" color="butter" />
          <h2 id="faq-title" className={s.h2}>Common questions</h2>
        </div>
        <div className={s.rows}>
          {QUESTIONS.map(({ q, a }) => (
            <details key={q} className={s.row}>
              <summary className={s.question}>
                <h3 className={s.h3}>{q}</h3>
                <span className={s.plus} aria-hidden="true" />
              </summary>
              <div className={s.answer}>
                <div>
                  <p className={s.body}>{a}</p>
                </div>
              </div>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
