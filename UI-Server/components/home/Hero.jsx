import PromptBox from './PromptBox';
import s from './home.module.css';

export default function Hero() {
  return (
    <section className={s.section} aria-labelledby="hero-title">
      <div className={`${s.container} ${s.stack}`}>
        <h1 id="hero-title" className={s.display}>Give your idea a shape.</h1>
        <p className={s.lead}>
          Describe what you want to build. AakaarIO plans it, designs it, writes the code and puts it
          online.
        </p>
        <PromptBox />
      </div>
    </section>
  );
}
