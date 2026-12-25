import PromptBox from './PromptBox';
import s from './home.module.css';

export default function Closing() {
  return (
    <section className={s.section} aria-labelledby="closing-title">
      <div className={`${s.container} ${s.stack}`}>
        <h2 id="closing-title" className={s.h2}>What will you make?</h2>
        <PromptBox />
      </div>
    </section>
  );
}
