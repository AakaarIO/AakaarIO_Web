// What the product looks like, in words until there are real screenshots (plan,
// open item 3). To add one: put it in public/home/shots/ as webp, 1600px wide,
// and give the part its `shot`; the layout makes room for it.
//   shot: { src: '/home/shots/editor.webp', width: 1600, height: 1000, alt: '…' }

import Mark from './Mark';
import s from './home.module.css';

const PARTS = [
  { title: 'Editor', text: 'Click any part of a page and change it, or say what you want changed.' },
  { title: 'Deployer', text: 'Put a project online, watch each step, and go back to an earlier version if you need to.' },
  { title: 'CRM', text: 'Keep leads, deals and customers in one place, with the tasks that go with them.' },
];

export default function RealProduct() {
  return (
    <section className={s.section} aria-labelledby="product-title">
      <div className={`${s.container} ${s.stack}`}>
        <Mark shape="arch" color="sky" />
        <h2 id="product-title" className={s.h2}>What you will be using</h2>
        <ul className={s.parts}>
          {PARTS.map(({ title, text, shot }) => (
            <li key={title} className={s.part}>
              <div>
                <h3 className={s.h3}>{title}</h3>
                <p className={s.body}>{text}</p>
              </div>
              {shot && (
                <img
                  className={s.shot}
                  src={shot.src}
                  width={shot.width}
                  height={shot.height}
                  alt={shot.alt}
                  loading="lazy"
                  decoding="async"
                />
              )}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
