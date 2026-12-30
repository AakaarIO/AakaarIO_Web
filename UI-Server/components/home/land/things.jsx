// Everything that stands, floats or grows in the footer's landscape, drawn flat
// from the story's solids: half-discs, arches, cones, steps. A drawing stands
// with its foot in the middle of its bottom edge. --tint is its one free
// colour; the others follow day and night by themselves (home.module.css).

import s from '../home.module.css';

const FLOWER = [0, 60, 120, 180, 240, 300];

const THINGS = {
  cone: {
    size: [28, 48],
    sway: true,
    art: (
      <>
        <rect className={s.ink} x="12" y="38" width="4" height="10" />
        <path className={s.tint} d="M14 0q2.4 0 3.2 2.6L27.6 36q1.6 5-13.6 5T.4 36L10.8 2.6Q11.6 0 14 0Z" />
        <path className={s.shade} d="M14 0q2.4 0 3.2 2.6L27.6 36q1.6 5-13.6 5 6-10 0-41Z" />
      </>
    ),
  },
  tiers: {
    size: [40, 54],
    sway: true,
    art: (
      <>
        <rect className={s.ink} x="18" y="42" width="4" height="12" />
        <path className={s.tint} d="M0 44a20 20 0 0 1 40 0Z" />
        <path className={s.shade} d="M20 24a20 20 0 0 1 20 20H26q2-12-6-20Z" />
        <path className={s.tint} d="M5 28a15 15 0 0 1 30 0Z" />
        <path className={s.shine} d="M5 28a15 15 0 0 1 30 0Z" />
        <path className={s.tint} d="M10 14a10 10 0 0 1 20 0Z" />
      </>
    ),
  },
  capsule: {
    size: [26, 56],
    sway: true,
    art: (
      <>
        <rect className={s.ink} x="11" y="40" width="4" height="16" />
        <rect className={s.tint} width="26" height="46" rx="13" />
        <path className={s.shade} d="M13 0a13 13 0 0 1 13 13v20a13 13 0 0 1-13 13q8-22 0-46Z" />
        <path className={s.line} d="M13 46V26m0 8 5-5m-5 11-5-5" />
      </>
    ),
  },
  bush: {
    size: [48, 20],
    sway: true,
    art: (
      <>
        <path className={s.tint} d="M0 20a12 12 0 0 1 14-11.8A16 16 0 0 1 42 13a10 10 0 0 1 6 7Z" />
        <path className={s.shade} d="M28 4a16 16 0 0 1 14 9 10 10 0 0 1 6 7H34q2-9-6-16Z" />
        <g className={s.white}>
          <circle cx="13" cy="14" r="1.6" />
          <circle cx="23" cy="9" r="1.6" />
          <circle cx="30" cy="15" r="1.6" />
        </g>
      </>
    ),
  },
  // the front door Rex and Mochi put together in the story
  house: {
    size: [46, 56],
    art: (
      <>
        <path className={s.tint} d="M0 24a23 23 0 0 1 46 0Z" />
        <path className={s.shade} d="M23 1a23 23 0 0 1 23 23H34Q34 10 23 1Z" />
        <rect className={s.white} x="3" y="24" width="40" height="32" />
        <rect className={s.shade} x="33" y="24" width="10" height="32" />
        <path className={s.ink} d="M9 56V44a6.5 6.5 0 0 1 13 0v12Z" />
        <path className={s.glass} d="M27 47v-9a4.5 4.5 0 0 1 9 0v9Z" />
        <circle className={s.glass} cx="23" cy="13" r="4.5" />
      </>
    ),
  },
  cottage: {
    size: [54, 46],
    art: (
      <>
        <rect className={s.white} x="38" y="4" width="6" height="14" />
        <rect className={s.white} x="5" y="20" width="44" height="26" />
        <rect className={s.shade} x="39" y="20" width="10" height="26" />
        <path className={s.tint} d="M12 6h30q2 0 3 2l8.5 12q1 2-1.5 2H2q-2.5 0-1.5-2L9 8q1-2 3-2Z" />
        <path className={s.shade} d="M30 6h12q2 0 3 2l8.5 12q1 2-1.5 2H38Q38 12 30 6Z" />
        <path className={s.ink} d="M23 46V35a5 5 0 0 1 10 0v11Z" />
        <rect className={s.glass} x="10" y="28" width="8" height="8" rx="1" />
        <rect className={s.glass} x="38" y="28" width="7" height="8" rx="1" />
      </>
    ),
  },
  tower: {
    size: [30, 78],
    art: (
      <>
        <path className={s.white} d="M4 26h22v52H4Z" />
        <path className={s.shade} d="M19 26h7v52h-7Z" />
        <path className={s.tint} d="M15 0q1.5 0 2.2 1.8L29.5 25q.8 3-2 3h-25q-2.8 0-2-3L12.8 1.8Q13.5 0 15 0Z" />
        <path className={s.shade} d="M15 0q1.5 0 2.2 1.8L29.5 25q.8 3-2 3H20q0-16-5-28Z" />
        <path className={s.glass} d="M11 46v-6a4 4 0 0 1 8 0v6Z" />
        <path className={s.glass} d="M11 61v-6a4 4 0 0 1 8 0v6Z" />
      </>
    ),
  },
  arch: {
    size: [46, 46],
    art: (
      <>
        <path className={s.tint} d="M0 46V23a23 23 0 0 1 46 0v23H33V23a10 10 0 0 0-20 0v23Z" />
        <path className={s.shade} d="M23 0a23 23 0 0 1 23 23v23H33V23a10 10 0 0 0-10-10Z" />
      </>
    ),
  },
  steps: {
    size: [44, 30],
    art: (
      <>
        <path className={s.tint} d="M0 30v-8h11v-7h11V7h11V0h11v30Z" />
        <path className={s.shine} d="M0 22h11v3H0Zm11-7h11v3H11Zm11-8h11v3H22ZM33 0h11v3H33Z" />
      </>
    ),
  },
  flag: {
    size: [40, 74],
    art: (
      <>
        <path className={s.white} d="M0 74a8 5 0 0 1 16 0Z" />
        <rect className={s.ink} x="6.5" y="2" width="3" height="69" />
        <path className={`${s.tint} ${s.cloth}`} d="M9.5 5c10-5 18 5 30 0v19c-12 5-20-5-30 0Z" />
      </>
    ),
  },
  mill: {
    size: [40, 88],
    art: (
      <>
        <path className={s.white} d="M10 16h20l8 72H2Z" />
        <path className={s.shade} d="M24 16h6l8 72H27Z" />
        <path className={s.tint} d="M8 18a12 14 0 0 1 24 0Z" />
        <path className={s.ink} d="M14 88V76a6 6 0 0 1 12 0v12Z" />
        <path className={s.glass} d="M16.5 56v-6a3.5 3.5 0 0 1 7 0v6Z" />
        <path className={s.glass} d="M17.5 36v-4a2.5 2.5 0 0 1 5 0v4Z" />
      </>
    ),
  },
  tulip: {
    size: [18, 34],
    sway: true,
    art: (
      <>
        <path className={s.stem} d="M9 34V12M9 32Q2 30 1.5 20M9 32q7-2 7.5-10" />
        <path className={s.tint} d="M1.5 0Q4 4 5.2 4T9 0q2.6 4 3.8 4t3.7-4v7a7.5 7.5 0 0 1-15 0Z" />
        <path className={s.shade} d="M9 0q2.6 4 3.8 4t3.7-4v7A7.5 7.5 0 0 1 9 14.5q3-6 0-14.5Z" />
      </>
    ),
  },
  daisy: {
    size: [22, 36],
    sway: true,
    art: (
      <>
        <path className={s.stem} d="M11 36V12M11 34q-7-1-8-9" />
        <g className={s.tint}>
          {FLOWER.map((turn) => (
            <ellipse key={turn} cx="11" cy="5" rx="3.6" ry="5" transform={`rotate(${turn} 11 11)`} />
          ))}
        </g>
        <circle className={s.heart} cx="11" cy="11" r="3.4" />
      </>
    ),
  },
  grass: {
    size: [24, 16],
    sway: true,
    art: <path className={s.leaf} d="M2 16Q1 8 0 6q6 3 6 10Zm6 0q0-10 3-16 4 7 2 16Zm8 0q1-9 8-11-4 5-4 11Z" />,
  },
  fence: {
    size: [60, 18],
    art: (
      <>
        <path className={s.white} d="M0 6h60v3H0Zm0 6h60v3H0Z" />
        {[4, 18, 32, 46].map((x) => (
          <path key={x} className={s.white} d={`M${x} 18V4l4-4 4 4v14Z`} />
        ))}
        <path className={s.shade} d="M0 9h60v1H0Zm0 6h60v1H0Z" />
      </>
    ),
  },
  // the little people of the last island
  peg: {
    size: [18, 32],
    art: (
      <>
        <path className={s.tint} d="M1 30V11a8 8 0 0 1 16 0v19q-8 4-16 0Z" />
        <path className={s.shade} d="M9 3a8 8 0 0 1 8 8v19q-4 2-7 2 4-14-1-29Z" />
        <g className={s.ink}>
          <circle cx="6.2" cy="12.5" r="1.3" />
          <circle cx="11.8" cy="12.5" r="1.3" />
        </g>
      </>
    ),
  },
  mountain: {
    size: [120, 78],
    art: (
      <>
        <path className={s.rock} d="M0 78 52 6q8-10 16 0l52 72Z" />
        <path className={s.shade} d="M60 1q4 0 8 5l52 72H70q14-34-10-77Z" />
        <path className={s.snow} d="M38 25.5 52 6q8-10 16 0l14 19.5-9 6-7-5-8 8-9-8-6 4Z" />
      </>
    ),
  },
  // a road coming down from the village, wider as it gets nearer
  road: {
    size: [190, 120],
    hangs: true,
    art: <path className={s.road} d="M99 0c26 14 34 20 4 34S28 54 30 76s52 24 60 48h84c-8-34-66-34-72-52s52-18 50-38S118 4 106 0Z" />,
  },
};

// at: how far across its layer (0 to 1); up: where its foot is, in words above
// the base, and low: how much of the base below that; size: its width's share of --u, in hundredths per drawing unit;
// calm: it only moves when something passes.
export function Thing({ kind, tint = 'white', at, up, size = 1, low, order = 0, front, wide, calm, children }) {
  const { size: [w, h], sway, hangs, art } = THINGS[kind];
  return (
    <span
      className={s.thing}
      data-plant={sway || undefined}
      data-sway={(sway && !calm) || undefined}
      data-peg={kind === 'peg' || undefined}
      data-wide={wide || undefined}
      data-hangs={hangs || undefined}
      style={{
        '--at': `${(at * 100).toFixed(2)}%`,
        '--up': up.toFixed(3),
        '--w': ((w * size) / 100).toFixed(3),
        '--low': low || undefined,
        '--i': order,
        '--front': front,
        '--tint': `var(--l-${tint})`,
      }}
    >
      <svg viewBox={`0 0 ${w} ${h}`} data-kind={kind} aria-hidden="true">
        {art}
      </svg>
      {children}
    </span>
  );
}

export const Blades = () => (
  <svg className={s.blades} viewBox="-50 -50 100 100" data-mill aria-hidden="true">
    {[0, 90, 180, 270].map((turn) => (
      <g key={turn} transform={`rotate(${turn})`}>
        <path className={s.ink} d="M-1.2 0h2.4v-46h-2.4Z" />
        <path className={s.tint} d="M1.2-46h11v32h-11Z" />
        <path className={s.shade} d="M1.2-36h11v2h-11Zm0 10h11v2h-11Z" />
      </g>
    ))}
    <circle className={s.ink} r="4" />
  </svg>
);

const PUFFS = [
  { size: [150, 56], d: 'M0 56a30 30 0 0 1 43-27A34 34 0 0 1 107 31a26 26 0 0 1 43 25Z', low: 'M34 56a20 20 0 0 1 40-4 16 16 0 0 1 28 4Z' },
  { size: [120, 40], d: 'M0 40a22 22 0 0 1 32-19.5A28 28 0 0 1 85 23a20 20 0 0 1 35 17Z', low: 'M40 40a16 16 0 0 1 31-3 12 12 0 0 1 20 3Z' },
  { size: [176, 62], d: 'M0 62a24 24 0 0 1 36-20.8A40 40 0 0 1 113 32a30 30 0 0 1 41 17 18 18 0 0 1 22 13Z', low: 'M50 62a24 24 0 0 1 47-5 18 18 0 0 1 32 5Z' },
];

export function Cloud({ shape }) {
  const { size: [w, h], d, low } = PUFFS[shape];
  return (
    <svg viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      <path className={s.puff} d={d} />
      <path className={s.puffLow} d={low} />
    </svg>
  );
}

export const Balloon = () => (
  <svg viewBox="0 0 64 98" aria-hidden="true">
    <path className={s.rope} d="M21 62l5 18m17-18-5 18" />
    <path className={s.l_white} d="M32 0a32 32 0 0 1 32 32c0 16-13 24-20 34H20C13 56 0 48 0 32A32 32 0 0 1 32 0Z" />
    <path className={s.l_pink} d="M32 0C12 6 10 48 22 66h-2C13 56 0 48 0 32A32 32 0 0 1 32 0Zm0 0c20 6 22 48 10 66h2c7-10 20-18 20-34A32 32 0 0 0 32 0Z" />
    <path className={s.l_butter} d="M32 0c-9 8-10 48-4 66h8c6-18 5-58-4-66Z" />
    <path className={s.shade} d="M32 0a32 32 0 0 1 32 32c0 16-13 24-20 34h-9q26-32-3-66Z" />
    <path className={s.ink} d="M20 65h24v3H20Z" />
    <path className={s.l_butter} d="M24 80h16v13a5 5 0 0 1-5 5h-6a5 5 0 0 1-5-5Z" />
    <path className={s.shade} d="M24 80h16v4H24Zm10 4h6v9a5 5 0 0 1-5 5h-1Z" />
  </svg>
);

export const Bird = () => (
  <svg viewBox="0 0 28 12" aria-hidden="true">
    <path className={s.wing} d="M1 3q8-4 13 6 5-10 13-6" />
  </svg>
);

// Fixed places, so the page is the same from the server and in the browser.
const STARS = Array.from({ length: 64 }, (_, i) => [(i * 61.8 + (i % 5) * 7) % 100, (i * 37.7 + (i % 3) * 11) % 100, 0.8 + (i % 4) * 0.35]);
export const Stars = ({ part }) => (
  <span className={s.stars} data-part={part} aria-hidden="true">
    {STARS.filter((_, i) => i % 2 === part).map(([x, y, r]) => (
      <i key={x} style={{ '--at': `${x.toFixed(1)}%`, '--down': `${y.toFixed(1)}%`, '--r': `${(r * 2).toFixed(1)}px` }} />
    ))}
  </span>
);
