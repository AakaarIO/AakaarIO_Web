// Questions from the current landing page's FAQ. Phase 4 turns the rows into an
// accordion and adds the answers, each checked against what the product does.

import s from './home.module.css';

const QUESTIONS = [
  'What exactly is AakaarIO?',
  'Do I need to know how to code?',
  'How is this different from other website builders?',
  'Can I use my own domain name?',
  'What if I decide to leave the platform?',
  'Is my data and code secure?',
];

export default function Faq() {
  return (
    <section className={s.section} aria-labelledby="faq-title">
      <div className={`${s.container} ${s.stack}`}>
        <h2 id="faq-title" className={s.h2}>Common questions</h2>
        <ul className={s.rows}>
          {QUESTIONS.map((q) => (
            <li key={q} className={s.row}>
              <h3 className={s.h3}>{q}</h3>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
