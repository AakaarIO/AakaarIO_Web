'use client';

// What you will be using: the parts of the product as numbered panels, one open
// at a time, and under them a row of smaller facts. Each panel's picture is a
// small drawing of what that part does, on a grainy mesh (public/home/mesh, one
// finished picture each, so sliding a panel costs next to nothing); they are drawings,
// not screenshots, and say nothing the product does not do (docs/brain/
// features.md, API-Server/app/billing/pricebook.py). Check again when those
// change.
//
// Side by side, a panel opens when the mouse rests on it. A press opens it too:
// that is how it works by touch, from the keyboard, and where the panels are
// stacked (there, opening one moves the others out from under the pointer).
//
// To use a real screenshot in a panel, give its part a `shot` and it takes the
// drawing's place:
//   shot: { src: '/home/shots/editor.webp', width: 1600, height: 1000, alt: '…' }

import { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowUp, ArrowUpRight, Check, Folder, Globe, Images, LayoutTemplate, Search, Wrench } from 'lucide-react';
import Mark from './Mark';
import s from './home.module.css';

// One piece of a drawing; --i staggers its way in when the panel opens.
const piece = (i) => ({ className: s.demoPiece, style: { '--i': i } });

function BlueprintDemo() {
  const notes = [
    ['Features', ['Bookings', 'Reminders', 'Payments']],
    ['Users', ['Owner', 'Customer']],
    ['Data', ['Appointments', 'Services']],
  ];
  return (
    <div className={s.demoBoard}>
      {notes.map(([title, items], i) => (
        <div key={title} {...piece(i)}>
          <div className={s.demoCard}>
            <b>{title}</b>
            {items.map((item) => (
              <span key={item} className={s.demoChip}>{item}</span>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function EditorDemo() {
  return (
    <div className={s.demoStack}>
      <div {...piece(0)}>
        <div className={`${s.demoCard} ${s.demoPage}`}>
          <b className={s.demoPicked}>Glow Salon</b>
          <i className={s.demoLine} />
          <i className={s.demoLine} data-short="" />
          <span className={s.demoButton}>Book now</span>
        </div>
      </div>
      <div {...piece(1)}>
        <div className={`${s.demoCard} ${s.demoAsk}`}>
          Make the heading warmer
          <span className={s.demoSend}><ArrowUp size={14} /></span>
        </div>
      </div>
    </div>
  );
}

function CodeDemo() {
  return (
    <div className={s.demoStack}>
      <div {...piece(0)}>
        <div className={`${s.demoCard} ${s.demoRows}`}>
          {['frontend', 'backend', 'database'].map((name) => (
            <span key={name} className={s.demoRow}>
              <Folder size={16} />
              {name}
            </span>
          ))}
        </div>
      </div>
      <div {...piece(1)}>
        <span className={s.demoButton}>Download</span>
      </div>
    </div>
  );
}

function DeployerDemo() {
  return (
    <div className={s.demoStack}>
      <div {...piece(0)}>
        <div className={`${s.demoCard} ${s.demoRows}`}>
          {['Build', 'Deploy', 'Live'].map((step) => (
            <span key={step} className={s.demoRow}>
              <span className={s.demoTick}><Check size={12} strokeWidth={3} /></span>
              {step}
            </span>
          ))}
        </div>
      </div>
      <div {...piece(1)}>
        <div className={`${s.demoCard} ${s.demoAsk}`}>
          <i className={s.demoLive} />
          glow-salon.aakaario.app
        </div>
      </div>
    </div>
  );
}

function MaintenanceDemo() {
  const rows = [
    ['Website', 'Up'],
    ['Sign-in', 'Up'],
    ['Checkout', 'Slow'],
  ];
  return (
    <div className={s.demoStack}>
      <div {...piece(0)}>
        <div className={`${s.demoCard} ${s.demoRows}`}>
          {rows.map(([part, state]) => (
            <span key={part} className={s.demoRow}>
              <i className={s.demoLive} data-state={state === 'Up' ? undefined : 'slow'} />
              {part}
              <span className={s.demoChip}>{state}</span>
            </span>
          ))}
        </div>
      </div>
      <div {...piece(1)}>
        <div className={`${s.demoCard} ${s.demoAsk}`}>
          <span className={s.demoTick}><Wrench size={12} strokeWidth={2.5} /></span>
          Fix ready for you to approve
        </div>
      </div>
    </div>
  );
}

const PARTS = [
  {
    id: 'blueprint',
    title: 'Blueprint',
    text: 'Your idea becomes a plan first: features, users and data, laid out before anything is built.',
    mesh: 'sky',
    Demo: BlueprintDemo,
  },
  {
    id: 'editor',
    title: 'Editor',
    text: 'Click any part of a page and change it, or say what you want changed.',
    mesh: 'pink',
    Demo: EditorDemo,
  },
  {
    id: 'code',
    title: 'Code',
    text: 'Real code that is yours. Open the files, edit them, or download them.',
    mesh: 'butter',
    Demo: CodeDemo,
  },
  {
    id: 'deployer',
    title: 'Deployer',
    text: 'Put a project online, watch each step, and go back to an earlier version if you need to.',
    mesh: 'mint',
    Demo: DeployerDemo,
  },
  {
    id: 'maintenance',
    title: 'Maintenance',
    text: 'Once your app is live, it is watched for problems. You hear about it when something breaks, with a fix for you to approve.',
    mesh: 'lilac',
    Demo: MaintenanceDemo,
  },
];

const FACTS = [
  { Icon: LayoutTemplate, title: 'Templates', text: 'Start from one of 50 templates instead of an empty page.', href: '/templates' },
  { Icon: Images, title: 'Gallery', text: 'Hand-picked examples of what AakaarIO builds.', href: '/gallery' },
  { Icon: Search, title: 'Search', text: 'Checks that help people find your live site, from the Pro plan up.' },
  { Icon: Globe, title: 'Your domain', text: 'Use your own domain on the Pro plan. HTTPS is set up for you.' },
];

const SIDE_BY_SIDE = '(min-width: 64em)'; // as in home.module.css
const REST = 70; // ms the mouse stays before a panel opens, so crossing the row doesn't open them all

export default function Products() {
  const [open, setOpen] = useState(0);
  const resting = useRef(0);
  const base = useId();

  useEffect(() => () => clearTimeout(resting.current), []);

  const onEnter = (e, i) => {
    clearTimeout(resting.current);
    if (e.pointerType !== 'mouse' || !window.matchMedia(SIDE_BY_SIDE).matches) return;
    resting.current = setTimeout(() => setOpen(i), REST);
  };

  return (
    <section className={s.section} aria-labelledby="product-title">
      <div className={`${s.container} ${s.stack}`}>
        <Mark shape="arch" color="sky" />
        <h2 id="product-title" className={s.h2}>What you will be using</h2>

        <ul className={s.products} style={{ '--parts': PARTS.length }}>
          {PARTS.map(({ id, title, text, mesh, shot, Demo }, i) => (
            <li
              key={id}
              className={s.product}
              data-open={i === open || undefined}
              data-after={i > open || undefined}
              style={{ '--n': i }}
              onPointerEnter={(e) => onEnter(e, i)}
              onPointerLeave={() => clearTimeout(resting.current)}
            >
              <h3 className={s.productHead}>
                <button
                  type="button"
                  className={s.productTab}
                  aria-expanded={i === open}
                  aria-controls={`${base}-${id}`}
                  onClick={() => setOpen(i)}
                >
                  <span className={s.productNum}>0{i + 1}</span>
                  <span className={s.productName}>{title}</span>
                  <span className={s.productSpine} aria-hidden="true">{title}</span>
                  <span className={s.productPlus}><span className={s.plus} aria-hidden="true" /></span>
                </button>
              </h3>
              <div id={`${base}-${id}`} className={s.productBody} role="region" aria-label={title}>
                <div className={s.productInner}>
                  <p className={s.body}>{text}</p>
                  <div className={s.productVisual} aria-hidden={shot ? undefined : 'true'}>
                    <img className={s.productMesh} src={`/home/mesh/${mesh}.webp`} alt="" loading="lazy" decoding="async" />
                    {shot ? (
                      <img className={s.shot} src={shot.src} width={shot.width} height={shot.height} alt={shot.alt} loading="lazy" decoding="async" />
                    ) : (
                      <Demo />
                    )}
                  </div>
                </div>
              </div>
            </li>
          ))}
        </ul>

        <ul className={s.facts}>
          {FACTS.map(({ Icon, title, text, href }) => {
            const inside = (
              <>
                <span className={s.factIcon}><Icon size={20} aria-hidden="true" /></span>
                {href && <ArrowUpRight className={s.factArrow} size={18} aria-hidden="true" />}
                <span className={s.factText}>
                  <span className={s.factTitle}>{title}</span>
                  <span className={s.body}>{text}</span>
                </span>
              </>
            );
            return (
              <li key={title}>
                {href ? <Link href={href} className={s.fact}>{inside}</Link> : <div className={s.fact}>{inside}</div>}
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
