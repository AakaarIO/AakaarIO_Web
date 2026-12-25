// The prompt input with its example ideas, used by the hero and the closing
// section. Phase 0: looks only. `inert` keeps it out of the tab order until
// Phase 1 adds the typing, the chips and the handoff to /prompt-entry.

import { ArrowRight } from 'lucide-react';
import s from './home.module.css';

const IDEAS = [
  'A booking site for my salon',
  'An online store for handmade candles',
  'A portfolio with a contact form',
];

export default function PromptBox() {
  return (
    <div className={s.promptBox} inert>
      <div className={s.prompt}>
        <input
          type="text"
          className={s.input}
          aria-label="Describe what you want to build"
          placeholder="Describe what you want to build"
        />
        <button type="button" className={s.button}>
          Start building
          <ArrowRight className={s.arrow} size={16} aria-hidden="true" />
        </button>
      </div>
      <ul className={s.chips} aria-label="Example ideas">
        {IDEAS.map((idea) => (
          <li key={idea}>
            <button type="button" className={s.chip}>{idea}</button>
          </li>
        ))}
      </ul>
    </div>
  );
}
