// Phase 4 adds a real screenshot to each of these (plan, open item 3).

import s from './home.module.css';

const PARTS = [
  { title: 'Editor', text: 'Click any part of a page and change it.' },
  { title: 'Deployer', text: 'Put a project online and watch each step.' },
  { title: 'CRM', text: 'Keep leads, deals and customers in one place.' },
];

export default function RealProduct() {
  return (
    <section className={s.section} aria-labelledby="product-title">
      <div className={`${s.container} ${s.stack}`}>
        <h2 id="product-title" className={s.h2}>What you will be using</h2>
        <ul className={s.columns}>
          {PARTS.map(({ title, text }) => (
            <li key={title}>
              <h3 className={s.h3}>{title}</h3>
              <p className={s.body}>{text}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
