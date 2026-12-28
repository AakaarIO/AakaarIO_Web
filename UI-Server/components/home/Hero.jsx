import fs from 'node:fs';
import path from 'node:path';
import Atmosphere from './Atmosphere';
import PromptBox from './PromptBox';
import s from './home.module.css';

const TITLE = 'Give your idea a shape.';

// Sarvam's own logo file goes in public/home/partners/ under one of these names
// (from their brand kit; it is not drawn here). Until it is there, the badge
// shows the name in text. Looked for when the page is built: this component
// runs on the server only.
const LOGOS = ['sarvam.svg', 'sarvam.webp', 'sarvam.png'];
const sarvamLogo = () => LOGOS.find((name) => fs.existsSync(path.join(process.cwd(), 'public/home/partners', name)));

export default function Hero() {
  const logo = sarvamLogo();
  return (
    <section className={`${s.section} ${s.hero}`} aria-labelledby="hero-title">
      <Atmosphere />
      <div className={s.container}>
        <div className={`${s.stack} ${s.heroCopy}`}>
          <p className={s.badge}>
            Powered by
            {logo ? <img src={`/home/partners/${logo}`} alt="Sarvam AI" /> : <strong>Sarvam AI</strong>}
          </p>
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
