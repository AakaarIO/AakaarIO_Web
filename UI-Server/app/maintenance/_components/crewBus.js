'use client';

// crewBus — how Bolt and Remy talk on the Maintenance.io page: to each other
// ("Remy → Bolt") and to you. A line is said by one mascot (shown in its
// bubble, labelled with who it's for); the one it's addressed to turns toward
// the speaker. Lines only describe what's actually on the page / in the API —
// the bus never invents events.
//
//   crewSay({ from: 'miso', to: 'bolt', text })
//   crewDialog([{ from, to, text, delay }, …])   delays in ms from now
//   onCrew(fn) → unsubscribe

const listeners = new Set();
let seq = 0;

export function onCrew(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function crewSay(line) {
  seq += 1;
  const msg = { id: `${Date.now()}-${seq}`, to: 'user', ...line };
  for (const fn of listeners) fn(msg);
  return msg.id;
}

// ── questions to the user: a line with `ask: { id, options }` shows answer
// buttons; the click comes back here.
const answerListeners = new Set();

export function onCrewAnswer(fn) {
  answerListeners.add(fn);
  return () => answerListeners.delete(fn);
}

export function crewAnswer(id, value) {
  for (const fn of answerListeners) fn({ id, value });
}

let busyUntil = 0;

/** Someone is mid-conversation — small talk waits its turn. */
export const crewBusy = () => Date.now() < busyUntil;

/** A short exchange (each line waits for the one before to be read); returns a cancel function. */
export function crewDialog(lines) {
  let at = 0;
  const timers = lines.map((l, i) => {
    at = l.delay ?? (i ? at + Math.min(10000, Math.max(6500, (lines[i - 1].text || '').length * 70)) : 0);
    return setTimeout(() => crewSay(l), at);
  });
  busyUntil = Math.max(busyUntil, Date.now() + at + 9000);
  return () => timers.forEach(clearTimeout);
}
