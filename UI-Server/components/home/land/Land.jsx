'use client';

// The footer's landscape: the name sinking behind two hills, with a small
// village on them. It is a toy: the letters give way to the pointer, a cloud
// that is pressed rains, the hills grow something where they are pressed, the
// dot can be thrown, the sun can be sent down, and Bolt and Kit watch it all.
//
// The page is drawn without any of that (no scripts, reduced motion). What
// moves by itself is CSS (home.module.css); what answers the pointer is
// motion.js; Bolt and Kit are a picture until friends.js has them in 3D.

import { useEffect, useRef, useState } from 'react';
import { useUserSettings } from '@/lib/userSettings';
import { startLand } from './motion';
import { dotLine, heightAt, hill, LINE_FRONT } from './terrain';
import { Balloon, Bird, Blades, Cloud, Stars, Thing } from './things';
import s from '../home.module.css';

const LETTERS = [...'AakaarIO'];

// Two in five sway by themselves; that is enough to look alive, and every
// animation costs a little of every frame.
const isCalm = (i) => i % 5 > 1;

// What stands where: [kind, tint, across, down from the hill's edge, size, wide,
// low]. down is in words; low goes further down, as a share of --base. wide: left
// out on phones, where there is no room for it.
const stand = (hillName, rows) =>
  rows.map(([kind, tint, at, down = 0, size = 1, wide = false, low = 0], i) => ({
    kind, tint, at, size, wide, low,
    up: heightAt(hillName, at) - down,
    order: i,
    calm: isCalm(i),
    front: Math.round((down + low / 2) * 100),
  }));

const MOUNTAINS = [
  ['mountain', 'white', 0.005, 0.12, 0.92],
  ['mountain', 'white', 0.135, 0.16, 0.7],
  ['mountain', 'white', 0.925, 0.14, 0.78, true],
  ['mountain', 'white', 1.0, 0.12, 0.96],
].map(([kind, tint, at, down, size, wide]) => ({ kind, tint, at, size, wide, up: heightAt('far', at) - down, order: 0 }));

const FAR = stand('far', [
  ['cone', 'green', 0.022, 0.01, 0.8],
  ['cone', 'pink', 0.044, 0.02, 0.6, true],
  ['mill', 'pink', 0.086, 0.02, 0.84],
  ['bush', 'green', 0.118, 0.02, 0.6, true],
  ['cottage', 'pink', 0.147, 0.02, 0.66, true],
  ['cone', 'green', 0.178, 0.02, 0.5, true],
  ['cone', 'green', 0.312, 0.02, 0.42, true],
  ['cone', 'butter', 0.326, 0.03, 0.32, true],
  ['bush', 'green', 0.455, 0.02, 0.44, true],
  ['cone', 'green', 0.643, 0.03, 0.46],
  ['bush', 'pink', 0.7, 0.02, 0.4, true],
  ['tower', 'butter', 0.972, 0.02, 0.66],
  ['cone', 'green', 0.945, 0.02, 0.62, true],
  ['cone', 'green', 0.995, 0.03, 0.8],
]);

const NEAR = stand('near', [
  ['road', 'white', 0.4, 0.004, 0.9],
  ['tiers', 'green', 0.03, 0.02, 1],
  ['capsule', 'butter', 0.072, 0.05, 0.84, true],
  ['fence', 'white', 0.128, 0.04, 0.8, true],
  ['bush', 'pink', 0.19, 0.03, 0.8],
  ['cone', 'green', 0.236, 0.02, 0.86, true],
  ['cone', 'pink', 0.26, 0.05, 0.68],
  ['house', 'mint', 0.335, 0.03, 0.92],
  ['peg', 'sky', 0.372, 0.07, 0.6],
  ['arch', 'pink', 0.458, 0.03, 0.66, true],
  ['tiers', 'green', 0.505, 0.03, 0.74],
  ['cottage', 'butter', 0.557, 0.03, 0.84, true],
  ['flag', 'pink', 0.612, 0.04, 0.6, true],
  ['steps', 'sky', 0.654, 0.04, 0.62, true],
  ['bush', 'green', 0.728, 0.03, 0.66],
  ['tiers', 'green', 0.975, 0.02, 1.04],
  // lower down, nearer to us
  ['peg', 'pink', 0.482, 0.12, 0.7],
  ['peg', 'butter', 0.498, 0.15, 0.74, true],
  ['grass', 'white', 0.105, 0.04, 0.9, false, 0.3],
  ['daisy', 'white', 0.055, 0.04, 0.95, false, 0.5],
  ['tulip', 'pink', 0.158, 0.04, 0.9, false, 0.4],
  ['tulip', 'butter', 0.174, 0.05, 0.8, true, 0.48],
  ['grass', 'white', 0.225, 0.04, 0.8, true, 0.36],
  ['daisy', 'pink', 0.275, 0.04, 0.84, false, 0.56],
  ['grass', 'white', 0.322, 0.04, 0.9, false, 0.72],
  ['bush', 'mint', 0.01, 0.04, 1, true, 0.8],
  ['grass', 'white', 0.2, 0.04, 1.05, true, 0.84],
  ['grass', 'white', 0.555, 0.06, 0.9, true, 0.4],
  ['tulip', 'white', 0.592, 0.06, 0.9, false, 0.46],
  ['tulip', 'pink', 0.612, 0.06, 1, true, 0.62],
  ['daisy', 'butter', 0.53, 0.06, 0.95, false, 0.92],
  ['bush', 'mint', 0.67, 0.1, 0.8, true, 0.45],
  ['grass', 'white', 0.655, 0.1, 1.05, false, 0.95],
  ['daisy', 'white', 0.705, 0.12, 1.1, true, 0.78],
  ['tulip', 'butter', 0.745, 0.12, 1, true, 0.98],
  ['grass', 'white', 0.955, 0.1, 0.9, true, 0.5],
  ['daisy', 'pink', 0.974, 0.12, 1, true, 0.66],
  ['tulip', 'pink', 0.93, 0.12, 0.95, false, 1.12],
  ['grass', 'white', 0.84, 0.12, 1, true, 1.2],
]);

// What a press on the hills makes, in turn. The far hill gets the small ones.
const GROW = [
  ['tulip', 'pink'], ['capsule', 'green'], ['daisy', 'white'], ['house', 'sky'], ['cone', 'butter'], ['peg', 'pink'],
  ['tiers', 'green'], ['tulip', 'butter'], ['arch', 'pink'], ['cone', 'green'], ['cottage', 'mint'], ['peg', 'sky'],
  ['daisy', 'pink'], ['tower', 'butter'], ['bush', 'green'], ['flag', 'sky'],
];
const RAINED = [['tulip', 'pink'], ['daisy', 'white'], ['tulip', 'butter'], ['daisy', 'pink'], ['tulip', 'white']];
const KEEP = 30; // things grown by hand; after that the oldest makes room
const DROPS = Array.from({ length: 18 }, (_, i) => ({ '--at': `${8 + ((i * 37) % 84)}%`, '--i': (i * 5) % 18 }));

// Kit and Bolt, and the dot next to them: closer in on phones.
const onLine = (wide, phone) => ({
  '--front': LINE_FRONT,
  '--at': `${wide * 100}%`,
  '--up': dotLine(wide).toFixed(3),
  '--at-phone': `${phone * 100}%`,
  '--up-phone': dotLine(phone).toFixed(3),
});
const FRIENDS_AT = onLine(0.885, 0.805);
const DOT_AT = onLine(0.79, 0.62);

const CLOUDS = [0, 1, 2, 0, 1];
const BIRDS = [0, 1, 2];

export default function Land() {
  const landRef = useRef(null);
  const friendsRef = useRef(null);
  const motionRef = useRef(null);
  const counts = useRef({ id: 0, grown: 0, rained: 0 });
  const [awake, setAwake] = useState(false); // it moves
  const [live, setLive] = useState(false); // Bolt and Kit are in 3D
  const [night, setNight] = useState(false);
  const [grown, setGrown] = useState([]);
  const [showers, setShowers] = useState([]);
  const { reduceMotion } = useUserSettings();

  const add = (thing) => {
    const id = (counts.current.id += 1);
    setGrown((all) => [...all, { ...thing, id }].slice(-KEEP));
  };

  useEffect(() => {
    if (reduceMotion || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    const land = landRef.current;
    let gone = false;
    let friends = null;
    let asked = false;

    const motion = startLand(land, {
      onGrow({ on, at, up, down, front }) {
        const [kind, tint] = GROW[counts.current.grown++ % GROW.length];
        // nearer is bigger
        const size = on === 'far' ? 0.5 : Math.min(1.15, 0.72 + down * 0.9);
        add({ on, kind, tint, at, up, size, front });
      },
      onRain({ at, down, wide, spots }) {
        const id = (counts.current.id += 1);
        setShowers((all) => [...all, { id, at, down, wide }]);
        setTimeout(() => {
          if (gone) return;
          setShowers((all) => all.filter((shower) => shower.id !== id));
          for (const { on, at: x, up, front } of spots) {
            const [kind, tint] = RAINED[counts.current.rained++ % RAINED.length];
            add({ on, kind, tint, at: x, up, size: on === 'far' ? 0.6 : 0.85, front });
          }
        }, 1500);
      },
    });
    motionRef.current = motion;
    setAwake(true);

    const load = async () => {
      if (asked) return;
      asked = true;
      try {
        const { createFriends } = await import('./friends');
        if (gone) return;
        const made = await createFriends(friendsRef.current, { onLost: () => setLive(false), onBack: () => setLive(true) });
        if (gone) {
          made.dispose();
          return;
        }
        friends = made;
        motion.setFriends(friends);
        setLive(true);
      } catch {
        // no WebGL: they stay a picture
      }
    };
    const near = new IntersectionObserver(([entry]) => entry.isIntersecting && load(), { rootMargin: '600px' });
    near.observe(land);
    return () => {
      gone = true;
      near.disconnect();
      motion.dispose();
      friends?.dispose();
      motionRef.current = null;
      setAwake(false);
      setLive(false);
      setShowers([]);
    };
  }, [reduceMotion]);

  useEffect(() => motionRef.current?.refresh(), [grown, awake]);
  useEffect(() => motionRef.current?.setNight(night), [night, live, awake]);

  const grownOn = (hillName) =>
    grown.filter(({ on }) => on === hillName).map(({ id, on, ...thing }) => <Thing key={id} {...thing} calm={isCalm(id)} />);

  return (
    <div ref={landRef} className={s.land} data-night={night || undefined}>
      <div className={s.night} aria-hidden="true">
        <Stars part={0} />
        <Stars part={1} />
      </div>

      <div className={s.layer} data-depth="5" data-rise="30">
        <button type="button" className={s.sun} aria-label={night ? 'Make it day' : 'Make it night'} onClick={() => setNight(!night)}>
          <i className={s.sunDisc} />
          <i className={s.moonDisc} />
        </button>
      </div>

      <div className={`${s.layer} ${s.air}`} data-depth="16" data-rise="-40" aria-hidden="true">
        <span className={s.flock}>
          {BIRDS.map((i) => (
            <i key={i} className={s.bird}><Bird /></i>
          ))}
        </span>
        {CLOUDS.map((shape, i) => (
          <span key={i} className={s.cloud} data-float data-cloud>
            <Cloud shape={shape} />
          </span>
        ))}
        <span className={s.balloon} data-float>
          <Balloon />
        </span>
        {showers.map(({ id, at, down, wide }) => (
          <span key={id} className={s.shower} style={{ '--at': `${at}px`, '--down': `${down}px`, '--wide': `${wide}px` }}>
            {DROPS.map((drop, i) => (
              <i key={i} style={drop} />
            ))}
          </span>
        ))}
      </div>

      <div className={s.layer} data-depth="7" data-rise="36" aria-hidden="true">
        {MOUNTAINS.map((thing, i) => <Thing key={i} {...thing} />)}
      </div>

      <div className={s.layer} data-depth="3" data-rise="0" aria-hidden="true">
        <p className={s.wordmark}>
          {LETTERS.map((letter, i) => (
            <span key={i} className={s.letter} data-letter data-io={i > 5 || undefined}>
              {i ? letter : (
                <span className={s.bigA}>
                  <img src="/home/brand/mark.webp" alt="" width={512} height={512} loading="lazy" decoding="async" />
                  <img className={s.bigDot} data-mark-dot src="/home/brand/mark-dot.webp" alt="" width={94} height={95} loading="lazy" decoding="async" />
                </span>
              )}
            </span>
          ))}
        </p>
      </div>

      <div className={s.layer} data-depth="10" data-rise="60" aria-hidden="true">
        {FAR.map(({ kind, ...thing }, i) => (
          <Thing key={i} kind={kind} {...thing}>{kind === 'mill' && <Blades />}</Thing>
        ))}
        <svg className={s.hillFar} data-hill="far" viewBox={hill('far').viewBox} preserveAspectRatio="none"><path d={hill('far').d} /></svg>
        {grownOn('far')}
      </div>

      <div className={s.layer} data-depth="18" data-rise="90">
        <svg className={s.hillNear} data-hill="near" viewBox={hill('near').viewBox} preserveAspectRatio="none" aria-hidden="true"><path d={hill('near').d} /></svg>
        <div aria-hidden="true">
          {NEAR.map((thing, i) => <Thing key={i} {...thing} />)}
          {grownOn('near')}
        </div>
        <div className={s.fireflies} aria-hidden="true">
          {DROPS.slice(0, 8).map((drop, i) => <i key={i} style={drop} />)}
        </div>
        <button
          ref={friendsRef}
          type="button"
          className={s.friends}
          style={FRIENDS_AT}
          aria-label="Say hi to Kit and Bolt"
          disabled={!live}
          data-live={live || undefined}
          data-friends
        >
          <img src="/home/footer.webp" alt="" width={640} height={480} loading="lazy" decoding="async" />
        </button>
        <span className={s.dotShadow} data-dot-shadow style={DOT_AT} aria-hidden="true" />
        <button
          type="button"
          className={s.dot}
          style={DOT_AT}
          aria-label="Kick the ball"
          disabled={!awake}
          data-dot
        >
          <img src="/home/dot.webp" alt="" width={96} height={96} loading="lazy" decoding="async" draggable={false} />
        </button>
      </div>
    </div>
  );
}
