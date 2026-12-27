import Atmosphere from './Atmosphere';
import PromptBox from './PromptBox';
import s from './home.module.css';

const TITLE = 'Give your idea a shape.';

export default function Hero() {
  return (
    <section className={`${s.section} ${s.hero}`} aria-labelledby="hero-title">
      <Atmosphere />
      <div className={s.container}>
        <div className={`${s.stack} ${s.heroCopy}`}>
          <h1 id="hero-title" className={s.display}>
            {TITLE.split(' ').map((word, i) => (
              <span key={word}>
                <span className={s.word} style={{ '--i': i }}>{word}</span>{' '}
              </span>
            ))}
          </h1>
          <p className={s.lead}>
            Describe what you want to build. AakaarIO plans it, designs it, writes the code and puts it
            online.
          </p>
          <PromptBox main />
        </div>
      </div>
    </section>
  );
}
