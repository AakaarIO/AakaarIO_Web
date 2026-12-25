'use client';

// The prompt input with its example ideas, used by the hero and the closing
// section; both show the same text, which survives a reload. Submitting hands
// the text to /prompt-entry exactly as app/page.js does; an empty prompt still
// goes there. `main` (the hero) adds the typed placeholder and the / shortcut.
//
// It is a <form>, so KeyboardAware (root layout) keeps the input above the
// on-screen keyboard.

import { useEffect, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { usePersistedState } from '@/hooks/usePersistedState';
import { useRouter } from '@/lib/navigate';
import { setNavState } from '@/lib/navState';
import { useSingleFlight } from '@/lib/singleFlight';
import { useTypedPlaceholder } from './useTypedPlaceholder';
import s from './home.module.css';

const LABEL = 'Describe what you want to build';
const CHIPS = [
  'A booking site for my salon',
  'An online store for handmade candles',
  'A portfolio with a contact form',
];
const TYPED = [
  'A website for my yoga classes',
  'An order tracker for my bakery',
  'A members area for our club',
];
const GIVE_UP = 10000; // ms, as NavSkeleton: a stalled navigation gives the button back

export default function PromptBox({ main = false }) {
  const inputRef = useRef(null);
  const sentRef = useRef(false);
  const router = useRouter();
  const single = useSingleFlight();
  const [prompt, setPrompt] = usePersistedState('aakaar:home-prompt', '');
  const [busy, setBusy] = useState(false);
  useTypedPlaceholder(inputRef, { ideas: TYPED, rest: LABEL, on: main });

  // Text typed before this code had loaded is in the box but not in the state.
  useEffect(() => {
    const early = inputRef.current.value;
    if (early) setPrompt(early);
  }, [setPrompt]);

  // Once the prompt has been handed over, the saved copy has done its job.
  useEffect(
    () => () => {
      if (sentRef.current) setPrompt('');
    },
    [setPrompt]
  );

  useEffect(() => {
    if (!main) return undefined;
    const onKey = (e) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      e.preventDefault();
      inputRef.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [main]);

  const send = async () => {
    const text = prompt.trim();
    setBusy(true);
    if (text) setNavState('heroPrompt', { prompt: text });
    sentRef.current = true;
    router.push('/prompt-entry');
    await new Promise((resolve) => setTimeout(resolve, GIVE_UP));
    sentRef.current = false;
    setBusy(false);
  };

  const fill = (idea) => {
    setPrompt(idea);
    // on a phone this would open the keyboard over the page
    if (window.matchMedia('(pointer: fine)').matches) inputRef.current?.focus();
  };

  return (
    <div className={s.promptBox}>
      {/* action: where a submit goes if it comes before this code has loaded */}
      <form className={s.prompt} action="/prompt-entry" onSubmit={(e) => single(send, e)}>
        <input
          ref={inputRef}
          type="text"
          className={s.input}
          aria-label={LABEL}
          aria-keyshortcuts={main ? '/' : undefined}
          placeholder={LABEL}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          maxLength={4000}
          autoComplete="off"
          enterKeyHint="go"
        />
        <button type="submit" className={s.button} disabled={busy} aria-busy={busy || undefined}>
          Start building
          {busy ? (
            <span className={s.dots} aria-hidden="true"><i /><i /><i /></span>
          ) : (
            <ArrowRight className={s.arrow} size={16} aria-hidden="true" />
          )}
        </button>
      </form>
      <ul className={s.chips} aria-label="Example ideas">
        {CHIPS.map((idea) => (
          <li key={idea}>
            <button type="button" className={s.chip} onClick={() => fill(idea)}>{idea}</button>
          </li>
        ))}
      </ul>
    </div>
  );
}
