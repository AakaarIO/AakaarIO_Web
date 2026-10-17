'use client';

// Maintenance.io's two mascots, sitting on the top edge of its side panels
// the way Bolt sits on the builder's prompt box and Pip on Deployer.io's
// deploy box (same 3D stage, boltStage.js):
//
//   Bolt  the robot — Lead Developer — on the Projects panel (left): keeps
//         watch over all your projects, and announces his task updates
//         (approach proposed, attempts, quality gate, published).
//   Remy  the cat, on the Monitoring panel (right) — the selected project:
//         what's down, what's waiting for approval, what to add next; jumps
//         up when a new incident opens, cheers when incidents are resolved,
//         and announces her findings and health-gate results on tasks.
//
// Both: explain what you hover in their areas (Remy: monitoring, health,
// incidents, costs · Bolt: projects, fixes, tasks — crewExplain.js), looking
// at it while they talk; talk to each other and to you (crewBus.js: "Remy →
// Bolt") about what's actually happening; look worried while something is
// critical; left alone they rest,
// stroll along the panel's edge, work on the laptop, do jumping jacks, skate
// along the edge and back, and listen to music (♪ notes float over them). Click one for a tip; × hides the bubble, and so
// does moving the pointer off them. /settings turns each off (nothing loads)
// or just their idle activities; "Reduce motion" rebuilds them calm.
// Desktop only (below 1024px the panels stack). Uses Bolt's styles
// (prompt-entry.module.css).

import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { mio } from '@/lib/maintenance';
import { crewAnswer, crewBusy, crewDialog, onCrew } from './crewBus';
import { findExplain } from './crewExplain';
import { useUserSettings, prefersReducedMotion } from '@/lib/userSettings';
import pe from '../../prompt-entry/prompt-entry.module.css';
import s from '../maintenance.module.css';

// Same scale as Bolt (100px canvas for 2.37 world units); as tall as Pip's
// (150px) so heads and ears clear the edge when they stand, jump or skate.
const H = 150;
const VIEW_TOP = 2.05; // boltStage's VIEW_TOP / VIEW_BOTTOM (not imported: that pulls in Three.js)
const VIEW_BOTTOM = -0.32;
const SCALE = 100 / (VIEW_TOP - VIEW_BOTTOM);
const PANEL_VIEW_TOP = VIEW_BOTTOM + H / SCALE;
const SEAT = Math.floor(PANEL_VIEW_TOP * SCALE); // canvas px from its top to the panel edge
const HOME = 56;
const SHOW_FOR = 9000;
const AFTER_HOLD = 4000;
const HOVER_DELAY = 450;
const WHO = { user: 'You', bolt: 'Bolt', miso: 'Remy' };
const readTime = (text) => Math.min(7000, Math.max(2500, String(text).length * 55));
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const pick = (xs) => xs[Math.floor(Math.random() * xs.length)];

const MISO_TIPS = [
  'Tip: I diagnose and recommend — when something needs a code change, “Send to Bolt” on the incident and he builds and checks it.',
  'Tip: “Analyse website” on the Overview builds a maintenance blueprint and recommends components that fit your site.',
  'Tip: every incident has a diagnosis — facts first, then likely causes with how confident I am.',
  'Tip: repairs never run on their own. An admin approves them in the Fix Center, and I verify the fix afterwards.',
  'Tip: set daily and monthly budgets in API Usage — I’ll warn you before the bill does.',
  'Tip: add Slack, Teams or email under Alerts so problems reach you when you’re not here.',
  'Tip: Customise the Overview — widgets only show data, they never install anything.',
  'Tip: a heartbeat component tells you when a cron job or backup quietly stops running.',
];
const BOLT_TIPS = [
  'Tip: I never publish a fix that failed my checks — and production always waits for an admin’s approval.',
  'Tip: every app you deploy to production with Deployer.io shows up here automatically.',
  'Tip: the switch next to a project pauses or resumes all of its checks at once.',
  'Tip: the coloured dot is each project’s health — red means a critical incident is open.',
  'Tip: “Not monitored yet” lists your other apps — activate one and I’ll start watching it.',
  'Tip: invite your team in a project’s Settings — viewers see, admins approve repairs.',
];

// Banter when one of them starts an activity — friends hanging out between
// incidents. Never claims anything about your apps.
const MISO_BANTER = {
  jacks: [
    [{ from: 'miso', to: 'bolt', text: 'Hey Bolt! 👋 Jumping jacks break — join me?', wave: true }, { from: 'bolt', to: 'miso', text: 'Bro, my joints are servos. I’ll count for you — one, two… 😄' }],
    [{ from: 'miso', to: 'bolt', text: 'Stretching between checks. Monitoring is a lot of sitting.' }, { from: 'bolt', to: 'miso', text: 'Respect. I’ll hold the fort.' }],
  ],
  skate: [
    [{ from: 'miso', to: 'bolt', text: 'Hey Bolt! 👋 Watch this — kickflip incoming 🛹', wave: true }, { from: 'bolt', to: 'miso', text: 'Clean! Don’t fall off the panel, I’m not writing that incident report.' }, { from: 'miso', to: 'bolt', text: 'Cats always land on their feet. Mostly.' }],
  ],
  music: [
    [{ from: 'miso', to: 'bolt', text: 'Lo-fi beats to monitor uptime to 🎧' }, { from: 'bolt', to: 'miso', text: 'Turn it up a little. Quiet dashboards deserve a soundtrack.' }],
  ],
  laptop: [
    [{ from: 'miso', to: 'bolt', text: 'Reading through the latest check results, Bolt.' }, { from: 'bolt', to: 'miso', text: 'Ping me if anything looks off — I’m right here.' }],
  ],
};
const BOLT_BANTER = {
  skate: [
    [{ from: 'bolt', to: 'miso', text: 'Hey Remy! 👋 Skateboard time 🛹', wave: true }, { from: 'miso', to: 'bolt', text: 'Show-off. Mind the edge, bro.' }, { from: 'bolt', to: 'miso', text: 'Gyroscopes, Remy. I literally can’t fall.' }],
    [{ from: 'bolt', to: 'miso', text: 'Testing my balance algorithm on a skateboard.' }, { from: 'miso', to: 'bolt', text: 'That’s not testing, that’s fun with extra steps 😹' }],
  ],
  jacks: [
    [{ from: 'bolt', to: 'miso', text: 'Ten jumping jacks. For science.' }, { from: 'miso', to: 'bolt', text: 'You’re making the whole panel shake, Bolt 😂' }],
  ],
  music: [
    [{ from: 'bolt', to: 'miso', text: 'Headphones on. Wake me if something turns red.' }, { from: 'miso', to: 'bolt', text: 'Deal. I’ve got eyes on everything.' }],
    [{ from: 'bolt', to: 'miso', text: 'Remy, synthwave or lo-fi?' }, { from: 'miso', to: 'bolt', text: 'Lo-fi. Obviously. You have the taste of a toaster.' }, { from: 'bolt', to: 'miso', text: 'Rude. Accurate, but rude.' }],
  ],
  laptop: [
    [{ from: 'bolt', to: 'miso', text: 'Reviewing some code while it’s quiet.' }, { from: 'miso', to: 'bolt', text: 'Workaholic. Take a break sometime, bro.' }],
  ],
};

// ── the shared mascot ───────────────────────────────────────────────────────
function PanelMascot({ stageRef, speaker, peerDir, species, name, role, tips, routine, width, walkRoom, bubble = 'left', banter, candidates, mood, hidden, routineOn, explainOn, calm }) {
  const hostRef = useRef(null);
  const rootRef = useRef(null);
  const hitRef = useRef(null);
  const notesRef = useRef(null);
  const [ready, setReady] = useState(false);
  const [activity, setActivity] = useState(null);
  const [dismissed, setDismissed] = useState([]);
  const [expired, setExpired] = useState([]); // every bubble that has had its time — never shown again
  const [extra, setExtra] = useState(null);
  const [held, setHeld] = useState(false);
  const [hoverTip, setHoverTip] = useState(null);
  const [busLine, setBusLine] = useState(null);
  const tipIndex = useRef(0);
  const robotX = useRef(width - HOME);
  const bubbleRef = useRef(null);
  const queue = useRef([]); // crew lines waiting for the current one to be read
  const lineUntil = useRef(0); // the current line may not be replaced before this
  const queueTimer = useRef(0);

  // Boot the 3D stage (lazy chunk; no WebGL → no mascot).
  useEffect(() => {
    let disposed = false;
    import('../../prompt-entry/_components/boltStage')
      .then(({ createBoltStage }) => {
        if (disposed || !hostRef.current) return;
        try {
          stageRef.current = createBoltStage(hostRef.current, {
            species,
            viewTop: PANEL_VIEW_TOP,
            routine,
            reducedMotion: prefersReducedMotion(),
            homeFromRight: HOME,
            onActivity: setActivity,
            onFrame: (px) => {
              robotX.current = px;
              if (bubbleRef.current) bubbleRef.current.style.translate = `${Math.round(px - (width - HOME))}px 0`;
              if (hitRef.current) hitRef.current.style.left = `${Math.round(px - 26)}px`;
              if (notesRef.current) notesRef.current.style.left = `${Math.round(px + 4)}px`;
            },
          });
          stageRef.current.setWalkRoom(walkRoom);
          setReady(true);
          setTimeout(() => stageRef.current?.react('wave'), 700);
        } catch (err) {
          console.warn(`[${name.toLowerCase()}] 3D ${species} unavailable:`, err);
        }
      })
      .catch(() => {});
    return () => {
      disposed = true;
      stageRef.current?.dispose();
      stageRef.current = null;
    };
  }, [calm, species, name, routine, walkRoom, stageRef]);

  useEffect(() => {
    stageRef.current?.setRoutine(routineOn);
  }, [routineOn, ready, calm, stageRef]);

  useEffect(() => {
    stageRef.current?.setState(mood);
  }, [mood, ready, stageRef]);

  // Starting an activity sometimes sparks a bit of banter with the other one.
  const lastBanter = useRef(0);
  const cancelBanter = useRef(null);
  useEffect(() => {
    const lines = banter?.[activity];
    if (!lines?.length || hidden || crewBusy() || Date.now() - lastBanter.current < 30000 || Math.random() > 0.85) return;
    lastBanter.current = Date.now();
    // (not returned as the effect's cleanup: talking interrupts the activity,
    // and that must not cancel the other one's reply)
    cancelBanter.current = crewDialog(lines[Math.floor(Math.random() * lines.length)]);
  }, [activity, banter, hidden]);
  useEffect(() => () => cancelBanter.current?.(), []);

  // Hover explanations: the closest [data-explain] owned by this mascot.
  useEffect(() => {
    if (!ready || hidden || !explainOn) return undefined;
    let showT = 0;
    let clearT = 0;
    let current = null;
    let currentText = '';
    let shownAt = 0;
    const stop = () => {
      clearTimeout(showT);
      if (!current) return;
      clearTimeout(clearT);
      const wait = Math.max(3500, readTime(currentText) - (Date.now() - shownAt)); // time to finish reading
      clearT = setTimeout(() => {
        current = null;
        setHoverTip(null);
        stageRef.current?.lookAt(null);
      }, wait);
    };
    const onOver = (e) => {
      if (e.pointerType === 'touch') return;
      if (rootRef.current?.contains(e.target)) {
        clearTimeout(clearT); // on the mascot or its bubble: keep it
        return;
      }
      const found = findExplain(e.target);
      if (!found || found.by !== speaker || !found.text) {
        stop();
        return;
      }
      if (found.id === current) {
        clearTimeout(clearT);
        return;
      }
      clearTimeout(showT);
      showT = setTimeout(() => {
        if (!found.el.isConnected) return;
        clearTimeout(clearT);
        current = found.id;
        currentText = found.text;
        shownAt = Date.now();
        setHoverTip({ id: `hover-${found.id}-${shownAt}`, text: found.text, explain: true });
        const box = found.el.getBoundingClientRect();
        const me = rootRef.current?.getBoundingClientRect();
        if (me) stageRef.current?.lookAt({ x: box.left + box.width / 2 - (me.left + robotX.current), y: box.top + box.height / 2 - (me.bottom - 60) });
      }, HOVER_DELAY);
    };
    const onLeavePage = () => stop();
    document.addEventListener('pointerover', onOver, { passive: true });
    document.documentElement.addEventListener('pointerleave', onLeavePage);
    return () => {
      clearTimeout(showT);
      clearTimeout(clearT);
      document.removeEventListener('pointerover', onOver);
      document.documentElement.removeEventListener('pointerleave', onLeavePage);
      stageRef.current?.lookAt(null);
    };
  }, [ready, hidden, explainOn, speaker, stageRef]);

  // Talking with the other mascot (and you): lines from the crew bus.
  useEffect(() => {
    const look = (on) => stageRef.current?.lookAt(on ? { x: peerDir * 1600, y: -40 } : null);
    let t = 0;
    let waveBack = 0;
    // Browsers delay timers when busy (3D, background tabs) and then fire
    // several at once — show queued lines one by one, each long enough to read.
    const pump = () => {
      clearTimeout(queueTimer.current);
      const wait = lineUntil.current - Date.now();
      if (wait > 0) {
        queueTimer.current = setTimeout(pump, wait);
        return;
      }
      const next = queue.current.shift();
      if (!next) return;
      lineUntil.current = Date.now() + Math.max(3500, Math.min(8000, next.text.length * 60));
      setBusLine(next);
      if (queue.current.length) queueTimer.current = setTimeout(pump, lineUntil.current - Date.now());
    };
    const off = onCrew((line) => {
      if (line.from === speaker) {
        queue.current.push({ id: `bus-${line.id}`, text: line.text, to: line.to, ask: line.ask });
        pump();
        const toPeer = line.to !== 'user';
        // a hand wave when calling out (“Hey Bolt! 👋”), now and then mid-chat, or to greet you
        stageRef.current?.react(line.wave || (toPeer && Math.random() < 0.35) ? 'wave' : 'nod');
        if (toPeer) look(true);
      } else if (line.to === speaker) {
        look(true); // turn toward whoever is talking to me…
        if (line.wave) {
          clearTimeout(waveBack);
          waveBack = setTimeout(() => stageRef.current?.react('wave'), 900); // …and wave back
        }
      } else return;
      clearTimeout(t);
      t = setTimeout(() => look(false), 2600);
    });
    return () => {
      off();
      clearTimeout(t);
      clearTimeout(waveBack);
      clearTimeout(queueTimer.current);
    };
  }, [speaker, peerDir, stageRef]);
  useEffect(() => {
    if (!busLine) return undefined;
    const t = setTimeout(() => setBusLine((b) => (b?.id === busLine.id ? null : b)), busLine.ask ? 60000 : readTime(busLine.text) + 6000);
    return () => clearTimeout(t);
  }, [busLine]);

  // server problems first, then what you're pointing at, then the
  // conversation and fresh events, then a tip you asked for (clicking the
  // mascot), then the current state of things
  const fatal = candidates.filter((c) => c.id.startsWith('fatal-'));
  const events = candidates.filter((c) => c.id.startsWith('event-'));
  const order = [...fatal, ...(hoverTip ? [hoverTip] : []), ...events, ...(extra ? [extra] : []), ...(busLine ? [busLine] : []), ...candidates.filter((c) => !fatal.includes(c) && !events.includes(c))];
  const tip = order.find((c) => !expired.includes(c.id) && !dismissed.includes(c.id));

  // Moving the pointer away never hides a bubble — it keeps its reading time
  // (at least AFTER_HOLD more); only × dismisses it early.
  const leave = () => setHeld(false);

  // Each bubble stays long enough to read and never hides under the pointer.
  const shownAt = useRef(0);
  useEffect(() => {
    shownAt.current = Date.now();
  }, [tip?.id]);
  const sticky = tip?.id?.startsWith('fatal-') || tip?.explain || Boolean(tip?.ask);
  useEffect(() => {
    if (!tip || sticky || held) return undefined;
    const life = Math.max(SHOW_FOR, readTime(tip.text) + 4000);
    const wait = Math.max(AFTER_HOLD, life - (Date.now() - shownAt.current));
    const t = setTimeout(() => setExpired((xs) => [...xs, tip.id].slice(-60)), wait);
    return () => clearTimeout(t);
  }, [tip?.id, tip?.text, held, sticky]);

  const speaking = ready && !hidden && tip && !dismissed.includes(tip.id) && !expired.includes(tip.id);

  const nextTip = () => {
    const text = tips[tipIndex.current % tips.length];
    tipIndex.current += 1;
    const id = `extra-${tipIndex.current}`;
    setExtra({ id, text });
    stageRef.current?.react('nod');
    setTimeout(() => setExtra((e) => (e?.id === id ? null : e)), Math.max(20000, readTime(text) + 12000));
  };

  return (
    <div ref={rootRef} className={`${pe.bolt} ${s.panelMascot}`} data-hidden={hidden || !ready ? 'true' : undefined} style={{ width, height: H, top: -SEAT }}>
      <div ref={hostRef} className={pe.boltCanvas} />
      {activity === 'music' && (
        <span ref={notesRef} className={pe.boltNotes} aria-hidden="true">
          <span>♪</span>
          <span>♫</span>
          <span>♪</span>
        </span>
      )}
      <button
        ref={hitRef}
        type="button"
        className={pe.boltHit}
        onClick={nextTip}
        onMouseEnter={() => {
          stageRef.current?.setHover(true);
          setHeld(true);
        }}
        onMouseLeave={(e) => {
          stageRef.current?.setHover(false);
          leave(e);
        }}
        onFocus={() => stageRef.current?.setHover(true)}
        onBlur={() => stageRef.current?.setHover(false)}
        aria-label={`${name}, ${role} — click for a tip`}
        title={`${name} — click for a tip`}
      />
      {speaking && (
        <div key={tip.id} ref={bubbleRef} className={`${pe.boltBubble} ${bubble === 'right' ? s.bubbleRight : ''}`} onMouseEnter={() => setHeld(true)} onMouseLeave={leave} {...(tip.explain ? { 'data-explain-bubble': 'true' } : { role: 'status', 'aria-live': 'polite' })}>
          <span className={pe.boltName}>{name}{tip.to ? ` → ${WHO[tip.to] || tip.to}` : ''}</span>
          <span className={pe.boltText}>{tip.text}</span>
          {tip.ask && (
            <span className={s.askRow}>
              {tip.ask.options.map(([value, label], i) => (
                <button key={value} type="button" className={i ? s.askAlt : s.askMain} onClick={() => { crewAnswer(tip.ask.id, value); setBusLine(null); setHeld(false); }}>
                  {label}
                </button>
              ))}
            </span>
          )}
          <button
            type="button"
            className={pe.boltClose}
            onClick={() => {
              setDismissed((d) => [...d, tip.id].slice(-40));
              setHeld(false);
            }}
            aria-label="Hide this tip"
          >
            <X size={12} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}

/** Say a Bolt / Remy task update once, when it's new (not on first load). */
function useTaskVoice(latest, stageRef, setEvent) {
  const seen = useRef(undefined);
  const latestRef = useRef(latest);
  useEffect(() => {
    latestRef.current = latest;
  });
  const key = latest?.key || null;
  useEffect(() => {
    const latest = latestRef.current;
    if (seen.current === undefined) {
      seen.current = key; // what was already there when the page opened
      return undefined;
    }
    if (!key || key === seen.current) return undefined;
    seen.current = key;
    stageRef.current?.react(latest.status === 'BLOCKED' || latest.kind === 'health' && /still/i.test(latest.text) ? 'surprised' : latest.status === 'COMPLETE' || /recovered|passed|good news/i.test(latest.text) ? 'cheer' : 'nod');
    const t = setTimeout(() => setEvent({ id: `event-task-${key}`, text: latest.text.length > 260 ? `${latest.text.slice(0, 257)}…` : latest.text }), 0);
    return () => clearTimeout(t);
  }, [key, stageRef, setEvent]);
}

/** A one-off announcement that clears itself after it's been read. */
function useAnnouncement() {
  const [event, setEvent] = useState(null);
  useEffect(() => {
    if (!event) return undefined;
    const t = setTimeout(() => setEvent((e) => (e?.id === event.id ? null : e)), Math.max(12000, readTime(event.text) + 6000));
    return () => clearTimeout(t);
  }, [event]);
  return [event, setEvent];
}

function fatalTip(fatal) {
  if (fatal?.code === 'NOT_INSTALLED') return { id: 'fatal-ni', text: 'The API server needs a restart to load Maintenance IO — Ctrl+C in its terminal, then start it again.' };
  if (fatal?.code === 'OFFLINE') return { id: 'fatal-off', text: 'I can’t reach the API server. Start it and I’ll pick up where we left off.' };
  if (fatal?.code === 'SIGNED_OUT') return { id: 'fatal-so', text: 'Sign in and I’ll keep an eye on your apps.' };
  return null;
}

// ── Remy: the selected project (Monitoring panel) ───────────────────────────
const MISO_ROUTINE = ['rest', 'stroll', 'laptop', 'rest', 'jacks', 'music', 'rest', 'skate', 'rest'];

export default function MisoGuide(props) {
  const settings = useUserSettings();
  if (!settings.miso) return null;
  return <Remy {...props} routineOn={settings.misoRoutine} explainOn={settings.misoExplain} calm={settings.reduceMotion} />;
}

function Remy({ projectId, current, fatal, hidden, latest, routineOn, explainOn, calm }) {
  const stageRef = useRef(null);
  const [event, setEvent] = useAnnouncement();
  useTaskVoice(latest, stageRef, setEvent);

  // Incidents opening / resolving, components added — for the same project.
  const prev = useRef({ id: null, open: 0, comps: 0 });
  useEffect(() => {
    if (!current) return undefined;
    const p = prev.current;
    prev.current = { id: current.id, open: current.open_incidents, comps: current.components };
    if (p.id !== current.id) return undefined; // switched project: no announcement
    let next = null;
    let off = false;
    if (current.open_incidents > p.open) {
      stageRef.current?.react('surprised');
      mio.incidents(projectId, { status: 'open' })
        .then((r) => {
          const inc = r.incidents?.[0];
          if (off) return;
          setEvent({ id: `event-inc-${Date.now()}`, text: inc ? `Uh-oh — new incident: ${inc.title}. The diagnosis is in Incidents.` : 'A new incident just opened — have a look in Incidents.' });
          if (inc) {
            crewDialog([
              { from: 'miso', to: 'bolt', text: `Bolt, heads-up: “${inc.title}” just opened on ${current.name}. I'm on the diagnosis.`, delay: 7000 },
              { from: 'bolt', to: 'miso', text: 'Thanks, Remy. If it needs a code change, send it to me from the incident — I’ll check your evidence and propose a fix.' },
            ]);
          }
        })
        .catch(() => {});
    } else if (current.open_incidents < p.open) {
      stageRef.current?.react('cheer');
      next = { id: `event-res-${Date.now()}`, text: current.open_incidents ? `One sorted! ${current.open_incidents} still open.` : 'All incidents resolved — everything’s purring again. 🐾' };
    } else if (current.components > p.comps) {
      stageRef.current?.react('nod');
      next = { id: `event-comp-${current.components}`, text: 'New component added — I’ll run its first check shortly.' };
    }
    const show = next ? setTimeout(() => setEvent(next), 0) : 0;
    return () => {
      off = true;
      clearTimeout(show);
    };
  }, [current, projectId, setEvent]);

  const health = current?.health;
  const candidates = [];
  const f = fatalTip(fatal);
  if (f) candidates.push(f);
  if (event) candidates.push(event);
  if (current && !fatal) {
    if (!current.components) candidates.push({ id: `empty-${current.id}`, text: 'Nothing is monitored here yet — add a component below. Website uptime is a good start.' });
    else if (!current.active) candidates.push({ id: `paused-${current.id}`, text: 'Monitoring is paused for this project — switch it on in the Projects panel.' });
    else if (current.critical) candidates.push({ id: `crit-${current.id}-${current.critical}`, text: `${plural(current.critical, 'critical incident')} open — the diagnosis and fixes are in Incidents.` });
    else if (current.approvals_pending) candidates.push({ id: `appr-${current.id}-${current.approvals_pending}`, text: `${plural(current.approvals_pending, 'repair is', 'repairs are')} waiting for an admin’s approval in the Fix Center.` });
    else if (current.open_incidents) candidates.push({ id: `open-${current.id}-${current.open_incidents}`, text: `${plural(current.open_incidents, 'warning')} open — nothing’s down, but worth a look.` });
    else if (health === 'not_connected') candidates.push({ id: `wait-${current.id}`, text: 'Waiting for the first check results — give me a minute.' });
    else if (health === 'healthy') candidates.push({ id: `ok-${current.id}`, text: `All quiet — ${plural(current.components, 'component')} watching. I’ll tell you if anything changes.` });
  }
  if (!candidates.length) candidates.push({ id: 'hello', text: 'Hi, I’m Remy! I watch this project and tell you when something needs you.' });
  const mood = fatal || health === 'critical' ? 'error' : current?.components && health === 'not_connected' ? 'thinking' : 'idle';

  return (
    <PanelMascot stageRef={stageRef} speaker="miso" peerDir={-1} explainOn={explainOn} banter={MISO_BANTER} species="cat" name="Remy" role="your maintenance guide" tips={MISO_TIPS} routine={MISO_ROUTINE} width={300} walkRoom={150}
      candidates={candidates} mood={mood} hidden={hidden} routineOn={routineOn} calm={calm} />
  );
}

// ── Bolt: every project (Projects panel) ────────────────────────────────────
const BOLT_ROUTINE = ['rest', 'laptop', 'stroll', 'rest', 'skate', 'music', 'rest', 'jacks', 'rest'];

export function BoltWatch(props) {
  const settings = useUserSettings();
  if (!settings.boltMaint) return null;
  return <BoltOnProjects {...props} routineOn={settings.boltMaintRoutine} explainOn={settings.boltMaintExplain} calm={settings.reduceMotion} />;
}

function BoltOnProjects({ projects, selected, fatal, hidden, latest, routineOn, explainOn, calm }) {
  const stageRef = useRef(null);
  const [event, setEvent] = useAnnouncement();
  useTaskVoice(latest, stageRef, setEvent);
  const list = projects || [];

  // A project going critical (or recovering) since the last look.
  const prev = useRef(null);
  useEffect(() => {
    if (!projects) return undefined;
    const before = prev.current;
    prev.current = Object.fromEntries(projects.map((p) => [p.id, p.health]));
    if (!before) return undefined;
    const worse = projects.find((p) => p.health === 'critical' && before[p.id] && before[p.id] !== 'critical');
    const better = projects.find((p) => before[p.id] === 'critical' && p.health === 'healthy');
    let next = null;
    if (worse) {
      stageRef.current?.react('surprised');
      next = { id: `event-crit-${worse.id}-${Date.now()}`, text: `Heads up! ${worse.name} just went critical — select it to see what’s wrong.` };
    } else if (better) {
      stageRef.current?.react('cheer');
      next = { id: `event-ok-${better.id}-${Date.now()}`, text: `${better.name} is healthy again. Nice work! ⚡` };
    }
    const t = next ? setTimeout(() => setEvent(next), 0) : 0;
    return () => clearTimeout(t);
  }, [projects, setEvent]);

  // A small nod when you switch projects.
  const prevSel = useRef(selected);
  useEffect(() => {
    if (prevSel.current && selected && prevSel.current !== selected) stageRef.current?.react('nod');
    prevSel.current = selected;
  }, [selected]);

  const critical = list.filter((p) => p.health === 'critical');
  const warning = list.filter((p) => p.health === 'warning');
  const approvals = list.reduce((n, p) => n + (p.approvals_pending || 0), 0);
  const paused = list.filter((p) => p.components && !p.active);
  const empty = list.filter((p) => !p.components);
  const names = (ps) => ps.slice(0, 2).map((p) => p.name).join(', ') + (ps.length > 2 ? ` and ${ps.length - 2} more` : '');

  const candidates = [];
  const f = fatalTip(fatal);
  if (f) candidates.push(f);
  if (event) candidates.push(event);
  if (projects && !fatal) {
    if (!list.length) candidates.push({ id: 'none', text: 'No projects yet — add a website, or deploy one with Deployer.io and it shows up here.' });
    else if (critical.length) candidates.push({ id: `crit-${critical.map((p) => p.id).join()}`, text: `${critical.length === 1 ? `${critical[0].name} is` : `${critical.length} projects are`} critical: ${names(critical)}. I’d look there first.` });
    else if (approvals) candidates.push({ id: `appr-${approvals}`, text: `${plural(approvals, 'repair')} across your projects ${approvals === 1 ? 'is' : 'are'} waiting for approval.` });
    else if (warning.length) candidates.push({ id: `warn-${warning.map((p) => p.id).join()}`, text: `${plural(warning.length, 'project')} with warnings: ${names(warning)}. Nothing’s down.` });
    else if (empty.length) candidates.push({ id: `empty-${empty.length}`, text: `${plural(empty.length, 'project has', 'projects have')} no monitoring yet: ${names(empty)}. Add a component to start.` });
    else if (paused.length) candidates.push({ id: `paused-${paused.length}`, text: `Monitoring is paused for ${names(paused)} — switch it back on when you’re ready.` });
    else candidates.push({ id: `ok-${list.length}`, text: `All ${plural(list.length, 'project')} healthy. I’m on watch. ⚡` });
  }
  if (!candidates.length) candidates.push({ id: 'hello', text: 'Hi, I’m Bolt! I keep watch over all your projects.' });
  const mood = fatal || critical.length ? 'error' : 'idle';

  return (
    <PanelMascot stageRef={stageRef} speaker="bolt" peerDir={1} explainOn={explainOn} banter={BOLT_BANTER} species="robot" name="Bolt" role="watching all your projects" tips={BOLT_TIPS} routine={BOLT_ROUTINE} width={262} walkRoom={120} bubble="right"
      candidates={candidates} mood={mood} hidden={hidden} routineOn={routineOn} calm={calm} />
  );
}

// ── how they talk to each other ─────────────────────────────────────────────
// Replies to each other's task updates, and — when the page is quiet — an
// exchange about the real state of the selected project. Nothing invented:
// every line is derived from the task record or the portfolio row.
export function useCrewTalk({ latestBolt, latestMiso, current }) {
  const seen = useRef({ bolt: undefined, miso: undefined });
  const latest = useRef({ bolt: latestBolt, miso: latestMiso });
  useEffect(() => {
    latest.current = { bolt: latestBolt, miso: latestMiso };
  });
  const boltKey = latestBolt?.key || null;
  const misoKey = latestMiso?.key || null;
  useEffect(() => {
    const latestBolt = latest.current.bolt;
    const key = boltKey;
    if (seen.current.bolt === undefined || !key || key === seen.current.bolt) {
      seen.current.bolt = key;
      return undefined;
    }
    seen.current.bolt = key;
    const reply = {
      APPROACH_PROPOSED: { from: 'miso', to: 'user', text: 'Bolt’s plan is ready. If it looks right, approve it in Bolt & Remy — he builds it on a preview first, so nothing public changes.' },
      AWAITING_APPROVAL: { from: 'miso', to: 'user', text: 'Bolt’s fix passed his quality gate. An admin can publish it now — afterwards I’ll check the live site really recovered.' },
      COMPLETE: { from: 'miso', to: 'bolt', text: 'Nice work, Bolt. I’m re-running the checks on the live site to confirm it recovered.' },
      BLOCKED: { from: 'miso', to: 'user', text: 'Bolt had to stop — his reasons are in the task. I’ll keep monitoring the incident in the meantime.' },
      RETRYING: { from: 'miso', to: 'bolt', text: 'Take your time, Bolt — I’ll keep watching the live site while you revise it.' },
    }[latestBolt.status];
    return reply ? crewDialog([{ ...reply, delay: 5500 }]) : undefined;
  }, [boltKey]);
  useEffect(() => {
    const latestMiso = latest.current.miso;
    const key = misoKey;
    if (seen.current.miso === undefined || !key || key === seen.current.miso) {
      seen.current.miso = key;
      return undefined;
    }
    seen.current.miso = key;
    let reply = null;
    if (latestMiso.kind === 'finding') reply = { from: 'bolt', to: 'miso', text: 'Got it, Remy. I’ll verify your evidence myself before I propose anything.' };
    else if (latestMiso.kind === 'health' && /no longer|good news/i.test(latestMiso.text)) reply = { from: 'bolt', to: 'miso', text: 'Great — that’s the confirmation I wanted. Closing it out.' };
    else if (latestMiso.kind === 'health' && /still/i.test(latestMiso.text)) reply = { from: 'bolt', to: 'miso', text: 'Understood. I’ll look at the new evidence and try a different approach.' };
    return reply ? crewDialog([{ ...reply, delay: 5500 }]) : undefined;
  }, [misoKey]);

  const state = useRef(current);
  useEffect(() => {
    state.current = current;
  });

  // when the page opens: they spot each other and say hi
  useEffect(() => {
    const t = setTimeout(() => {
      const p = state.current;
      if (!p || document.hidden || crewBusy()) return;
      crewDialog([
        { from: 'miso', to: 'bolt', text: 'Hey Bolt! 👋', wave: true },
        { from: 'bolt', to: 'miso', text: 'Hey Remy! 👋 Ready for another shift?', wave: true },
        { from: 'miso', to: 'bolt', text: p.critical ? `Ready — but ${p.name} needs us right now.` : `Always. Let’s keep ${p.name} purring.` },
        { from: 'bolt', to: 'user', text: 'Hi! 👋 We’re watching your apps — hover anything and we’ll explain it.', wave: true },
      ]);
    }, 9000);
    return () => clearTimeout(t);
  }, []);

  // quiet-time exchange about the selected project, every few minutes
  useEffect(() => {
    let turn = 0;
    const iv = setInterval(() => {
      const p = state.current;
      if (!p || document.hidden || crewBusy()) return;
      turn += 1;
      if (p.critical) {
        crewDialog([
          { from: 'miso', to: 'user', text: `${p.name} still has ${p.critical === 1 ? 'a critical incident' : `${p.critical} critical incidents`}. The evidence and my diagnosis are in Incidents.` },
          { from: 'bolt', to: 'user', text: 'If it needs a change to the site, press “Send to Bolt” on the incident — I’ll propose a fix before touching anything.' },
        ]);
      } else if (p.approvals_pending) {
        crewDialog([{ from: 'bolt', to: 'user', text: `${p.approvals_pending === 1 ? 'A repair is' : `${p.approvals_pending} repairs are`} waiting for an admin’s approval. I won’t run ${p.approvals_pending === 1 ? 'it' : 'them'} until then.` }]);
      } else if (p.health === 'healthy' && p.components) {
        const chats = [
          [{ from: 'miso', to: 'bolt', text: `Yo Bolt, all ${p.components} checks on ${p.name} are green.` }, { from: 'bolt', to: 'miso', text: 'Nice! Quiet days are the best days.' }, { from: 'miso', to: 'bolt', text: 'Don’t jinx it, bro 😹' }],
          [{ from: 'bolt', to: 'miso', text: `How’s ${p.name} doing, Remy?` }, { from: 'miso', to: 'bolt', text: `Purring. ${plural(p.components, 'component')} watching, nothing to report.` }, { from: 'bolt', to: 'miso', text: 'Perfect. Wake me if that changes.' }],
          [{ from: 'miso', to: 'bolt', text: 'Bolt, ever think about what we’d do if nothing ever broke?' }, { from: 'bolt', to: 'miso', text: 'Skate. All day. 🛹' }, { from: 'miso', to: 'bolt', text: `Ha. ${p.name} looks healthy, so… go for it.` }],
          [{ from: 'bolt', to: 'miso', text: 'Remy, you’re doing great work on the monitoring.' }, { from: 'miso', to: 'bolt', text: 'Aw. And you haven’t had to fix anything today — that’s teamwork.' }],
        ];
        const opener = turn % 2
          ? [{ from: 'miso', to: 'bolt', text: pick(['Hey Bolt! 👋', 'Psst… Bolt! 👋', 'Bolt! Over here 👋']), wave: true }, { from: 'bolt', to: 'miso', text: pick(['Hey Remy! 👋 What’s up?', 'Yo Remy 👋', 'Hey hey! 👋']), wave: true }]
          : [{ from: 'bolt', to: 'miso', text: pick(['Hey Remy! 👋', 'Remy! 👋 Got a sec?', 'Yo Remy! 👋']), wave: true }, { from: 'miso', to: 'bolt', text: pick(['Hey Bolt! 👋', 'Sup, Bolt 👋', 'Always, bro 👋']), wave: true }];
        crewDialog([...opener, ...chats[turn % chats.length]]);
      } else if (p.health === 'warning') {
        crewDialog([
          { from: 'miso', to: 'bolt', text: `Bolt, ${p.name} has ${p.open_incidents === 1 ? 'a warning' : `${p.open_incidents} warnings`} open. Nothing’s down.` },
          { from: 'bolt', to: 'miso', text: 'Cool, keep an eye on it. If it needs code, send it my way.' },
        ]);
      }
    }, 35000);
    return () => clearInterval(iv);
  }, []);
}
