/**
 * DotGridSkeleton — the loading state, drawn in the shape of the page that's
 * loading: Build has its three columns and composer, Templates its sidebar,
 * hero and card grid, the editor its light canvas with rail and toolbar…
 * (layouts per route: skeletonLayouts.js).
 *
 * A dot grid like the console backdrop; a band of light sweeps across it and
 * lights the dots up as it passes. No JavaScript, so it paints at once — even
 * before the page's own code has arrived. Motion stops for reduced motion.
 *
 *   <DotGridSkeleton layout="build" />   one page's skeleton (NavSkeleton)
 *   <AllDotGridLayouts />                every layout; CSS shows one (BootSkeleton)
 *   <DotGridCards count={6} />           just a grid of cards, inside a page
 *   <DotGridLines lines={4} />           rows of text loading inside a panel
 */

import { LAYOUT_NAMES, toneFor } from './skeletonLayouts';
import s from './DotGridSkeleton.module.css';

// one placeholder shape
const B = ({ w, h, r, className = '', style }) => (
  <span className={`${s.bone} ${className}`} style={{ width: w, height: h, borderRadius: r, ...style }} />
);
const rows = (n, render) => Array.from({ length: n }, (_, i) => render(i));

export function DotGridCards({ count = 6, inline = true, className = '' }) {
  return (
    <div className={`${s.cards} ${inline ? s.inline : ''} ${className}`} aria-hidden="true">
      {rows(count, (i) => (
        <div key={i} className={s.card} style={{ animationDelay: `${(i % 4) * 0.12}s` }}>
          <div className={s.cardShot} />
          <div className={s.line} style={{ width: '62%' }} />
          <div className={s.line} style={{ width: '88%', opacity: 0.6 }} />
          <div className={s.cardFoot}>
            <span className={s.chip} />
            <span className={s.chip} />
            <span className={s.btn} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function DotGridLines({ lines = 3, tone = 'dark', label = 'Loading…' }) {
  return (
    <div className={s.lines} data-tone={tone} role="status" aria-busy="true">
      <span className={s.srOnly}>{label}</span>
      {rows(lines, (i) => (
        <span key={i} className={s.row} style={{ width: `${Math.max(34, 92 - i * 13)}%`, animationDelay: `${i * 0.1}s` }} aria-hidden="true" />
      ))}
    </div>
  );
}

// ── shared pieces ───────────────────────────────────────────────────────────
// The console header: logo capsule · page pill + Orion orb · account.
const ConsoleHead = () => (
  <div className={s.head}>
    <B w={96} h={34} r={999} />
    <div className={s.headMid}>
      <B w={478} h={38} r={999} className={s.navPill} />
      <B w={38} h={38} r={999} className={s.hideSm} />
    </div>
    <B w={80} h={32} r={999} />
  </div>
);
// Page title block: eyebrow · big "Name.io" · lede.
const Title = ({ w = 340, lede = 2 }) => (
  <div className={s.titleBlock}>
    <B w={78} h={9} r={4} />
    <B w={w} h={64} r={14} className={s.bigTitle} />
    {rows(lede, (i) => <B key={i} w={i ? '62%' : '82%'} h={11} r={5} />)}
  </div>
);
// A glass side panel with a heading and a few rows.
const Panel = ({ side, items = 6, head = true, children, className = '' }) => (
  <aside className={`${s.panel} ${className}`} data-side={side}>
    {head && <B w={90} h={9} r={4} />}
    {children || rows(items, (i) => (
      <div key={i} className={s.panelItem}>
        <B w={`${70 - (i % 3) * 12}%`} h={11} r={5} />
        <B w={`${52 - (i % 2) * 10}%`} h={8} r={4} style={{ opacity: 0.6 }} />
      </div>
    ))}
  </aside>
);

// ── one layout per page family ──────────────────────────────────────────────
const LAYOUTS = {
  build: () => (
    <>
      <ConsoleHead />
      <div className={s.cols3}>
        <Panel side="left" head={false}>
          <div className={s.tabs2}><B w="48%" h={26} r={8} /><B w="40%" h={26} r={8} style={{ opacity: 0.5 }} /></div>
          <B w="80%" h={8} r={4} style={{ opacity: 0.6 }} />
          <B w="100%" h={42} r={10} className={s.selected} />
          {rows(8, (i) => (
            <div key={i} className={s.panelItem}><B w={`${46 + (i % 3) * 8}%`} h={11} r={5} /><B w={`${60 - (i % 2) * 12}%`} h={8} r={4} style={{ opacity: 0.6 }} /></div>
          ))}
        </Panel>
        <main className={s.center} data-width="build">
          <Title w={340} />
          <div className={s.rowGap}><B w={92} h={32} r={9} /><B w={118} h={32} r={9} /><B w={116} h={32} r={9} /></div>
          <B w="100%" h={172} r={14} className={s.composer} />
          <div className={s.rowGap} data-wrap="true">{[170, 142, 136, 90].map((w, i) => <B key={i} w={w} h={26} r={8} />)}</div>
        </main>
        <Panel side="right" items={3} />
      </div>
    </>
  ),
  deployer: () => (
    <>
      <ConsoleHead />
      <div className={s.cols3}>
        <Panel side="left" items={3} />
        <main className={s.center} data-width="wide">
          <Title w={420} />
          <B w="100%" h={106} r={14} />
          <B w="100%" h={180} r={14} style={{ opacity: 0.6 }} />
        </main>
        <Panel side="right" items={4} />
      </div>
    </>
  ),
  settings: () => (
    <>
      <ConsoleHead />
      <div className={s.cols3}>
        <Panel side="left" head={false}>
          <B w={104} h={28} r={999} />
          <B w={60} h={8} r={4} style={{ opacity: 0.6 }} />
          {rows(5, (i) => <B key={i} w="100%" h={30} r={8} className={i ? '' : s.selected} />)}
        </Panel>
        <main className={s.center} data-width="wide">
          <Title w={390} />
          <div className={s.listCard}>
            <B w={110} h={9} r={4} /><B w={150} h={14} r={6} /><B w={240} h={9} r={4} style={{ opacity: 0.6 }} />
            {rows(6, (i) => (
              <div key={i} className={s.listRow}><B w={26} h={26} r={8} /><div className={s.grow}><B w={`${38 + (i % 3) * 8}%`} h={11} r={5} /><B w={`${70 - (i % 2) * 14}%`} h={8} r={4} style={{ opacity: 0.6 }} /></div><B w={30} h={18} r={999} /></div>
            ))}
          </div>
        </main>
        <Panel side="right" head={false}>
          <B w={80} h={9} r={4} />
          {rows(7, (i) => <div key={i} className={s.spread}><B w={`${40 + (i % 3) * 10}%`} h={10} r={5} /><B w={22} h={10} r={5} /></div>)}
          <B w="100%" h={56} r={12} />
          <B w="100%" h={30} r={8} /><B w="100%" h={30} r={8} />
        </Panel>
      </div>
    </>
  ),
  maintenance: () => (
    <>
      <ConsoleHead />
      <div className={s.cols2} data-variant="maint">
        <Panel side="left" items={4} className={s.lowPanel} />
        <main className={s.center} data-width="maint">
          <Title w={460} lede={0} />
          <B w="100%" h={106} r={14} />
          <div className={s.statRow}>{rows(4, (i) => <B key={i} w="100%" h={84} r={12} />)}</div>
          <B w="100%" h={220} r={14} style={{ opacity: 0.6 }} />
        </main>
      </div>
    </>
  ),
  templates: () => (
    <>
      <ConsoleHead />
      <div className={s.cols2} data-variant="templates">
        <Panel side="left" head={false} className={s.shortPanel}>
          <B w={70} h={9} r={4} />
          {rows(7, (i) => <B key={i} w="100%" h={30} r={9} className={i ? '' : s.selected} />)}
          <B w="100%" h={1} r={0} style={{ opacity: 0.4 }} />
          <B w="100%" h={30} r={9} />
        </Panel>
        <main className={s.center} data-width="full">
          <div className={s.spread}><B w={420} h={30} r={9} className={s.shrink} /><B w={66} h={30} r={9} /></div>
          <div className={s.heroBox}>
            <div className={s.heroText}><B w={82} h={18} r={999} /><B w="88%" h={34} r={10} /><B w="60%" h={34} r={10} /><B w="80%" h={10} r={5} /><B w="66%" h={10} r={5} /><div className={s.rowGap}><B w={130} h={34} r={9} /><B w={104} h={34} r={9} /></div></div>
            <div className={s.heroArt}><B w="100%" h="100%" r={12} /></div>
          </div>
          <div className={s.rowGap} data-nowrap="true">{[40, 120, 112, 118, 108, 120, 118, 104, 98, 92].map((w, i) => <B key={i} w={w} h={26} r={999} />)}</div>
          <div className={s.spread}><B w={130} h={30} r={9} /><div className={s.rowGap}><B w={56} h={26} r={8} /><B w={66} h={28} r={9} /></div></div>
          <DotGridCards count={10} inline={false} className={s.cards5} />
        </main>
      </div>
    </>
  ),
  gallery: () => (
    <>
      <ConsoleHead />
      <main className={s.gallery}>
        <B w={62} h={18} r={999} />
        <B w="min(800px, 92%)" h={48} r={12} />
        <B w="min(460px, 80%)" h={10} r={5} /><B w="min(420px, 72%)" h={10} r={5} />
        <B w="min(480px, 92%)" h={40} r={12} />
        <B w="min(520px, 96%)" h={36} r={999} style={{ marginTop: 14 }} />
        <div className={s.galleryBody}>
          <div className={s.rowGap} data-wrap="true">{[40, 66, 96, 82, 92, 50, 52, 96, 88, 40, 56, 86, 50, 108, 104, 98].map((w, i) => <B key={i} w={w} h={26} r={999} />)}</div>
          <div className={s.rowGap} data-wrap="true">{[76, 92, 76, 92, 98, 64, 26].map((w, i) => <B key={i} w={w} h={26} r={8} />)}</div>
          <B w={120} h={18} r={6} />
          <DotGridCards count={8} inline={false} />
        </div>
      </main>
    </>
  ),
  ide: () => (
    <>
      <div className={s.head}>
        <B w={96} h={30} r={999} />
        <B w={350} h={34} r={999} className={s.navPill} />
        <div className={s.rowGap}><B w={58} h={26} r={999} /><B w={48} h={22} r={999} className={s.hideSm} /><B w={54} h={26} r={999} /><B w={70} h={26} r={999} /></div>
      </div>
      <div className={s.ide}>
        <Panel side="left" head={false}>
          <B w={110} h={14} r={6} /><B w={130} h={8} r={4} style={{ opacity: 0.6 }} />
          {rows(9, (i) => <div key={i} className={s.listRow}><B w={16} h={16} r={999} /><div className={s.grow}><B w={`${54 + (i % 3) * 10}%`} h={10} r={5} /><B w={`${44 + (i % 2) * 14}%`} h={7} r={4} style={{ opacity: 0.6 }} /></div></div>)}
        </Panel>
        <section className={s.ideMain}>
          <div className={s.spread}><B w={150} h={10} r={5} /><B w={110} h={20} r={999} /></div>
          <div className={s.ideCanvas}>
            <B w={210} h={62} r={10} />
            <div className={s.statRow}>{rows(4, (i) => <B key={i} w="100%" h={138} r={10} />)}</div>
          </div>
          <div className={s.ideTerm}><div className={s.spread}><B w={200} h={14} r={5} /><B w="min(440px, 46%)" h={20} r={999} /></div><B w="46%" h={10} r={5} /></div>
        </section>
        <Panel side="right" head={false} className={s.ideChat}>
          <B w="100%" h={26} r={9} />
          <B w="86%" h={86} r={10} style={{ alignSelf: 'flex-end' }} />
          <div className={s.grow} />
          <div className={s.rowGap}><B w={86} h={22} r={8} /><B w={70} h={22} r={8} /></div>
          <B w="100%" h={44} r={12} />
        </Panel>
      </div>
    </>
  ),
  editor: () => (
    <div className={s.editor}>
      <div className={s.editorBar}><div className={s.rowGap}><B w={24} h={24} r={6} /><B w={38} h={12} r={5} /><B w={50} h={12} r={5} /><B w={70} h={14} r={5} /><B w={120} h={12} r={5} className={s.hideSm} /></div><div className={s.rowGap}><B w={88} h={34} r={999} className={s.hideSm} /><B w={128} h={34} r={999} className={s.hideSm} /><B w={84} h={34} r={999} /></div></div>
      <div className={s.editorRail}>{rows(8, (i) => <div key={i} className={s.railItem}><B w={20} h={20} r={6} /><B w={38} h={7} r={4} style={{ opacity: 0.6 }} /></div>)}</div>
      <B w="min(500px, 80%)" h={42} r={999} className={s.editorHint} />
      <div className={s.editorTools}><B w="min(850px, 92vw)" h={44} r={999} /></div>
    </div>
  ),
  auth: () => (
    <div className={s.auth}>
      <B w={156} h={30} r={8} />
      <div className={s.authCard}>
        <B w={154} h={22} r={7} style={{ alignSelf: 'center' }} />
        <B w={232} h={10} r={5} style={{ alignSelf: 'center', opacity: 0.6 }} />
        <div className={s.two}><B w="100%" h={38} r={10} /><B w="100%" h={38} r={10} /></div>
        <B w="100%" h={1} r={0} style={{ opacity: 0.5 }} />
        {rows(2, (i) => <div key={i} className={s.field}><B w={64} h={10} r={5} /><B w="100%" h={38} r={10} /></div>)}
        <B w={92} h={9} r={4} style={{ alignSelf: 'flex-end', opacity: 0.6 }} />
        <B w="100%" h={40} r={10} className={s.selected} />
        <B w={176} h={10} r={5} style={{ alignSelf: 'center', opacity: 0.6 }} />
      </div>
    </div>
  ),
  split: () => (
    <div className={s.split}>
      <div className={s.splitTop}><B w={20} h={20} r={6} /><div className={s.stack}><B w={204} h={18} r={6} /><B w={300} h={9} r={4} style={{ opacity: 0.6 }} /></div></div>
      <aside className={s.splitSide}>
        <div className={s.spread}><B w={196} h={11} r={5} /><B w={36} h={10} r={5} /></div>
        <B w="100%" h={126} r={12} />
        <B w={112} h={11} r={5} style={{ marginTop: 18 }} />
        {rows(5, (i) => <B key={i} w="100%" h={62} r={12} className={i ? '' : s.selected} />)}
        <B w="100%" h={46} r={12} style={{ marginTop: 10 }} />
      </aside>
      <section className={s.splitMain}><B w={64} h={64} r={16} /><B w={190} h={22} r={7} /><B w={380} h={10} r={5} className={s.shrink} /><B w={340} h={10} r={5} className={s.shrink} /></section>
    </div>
  ),
  admin: () => (
    <div className={s.admin}>
      <aside className={s.adminSide}>
        <B w={140} h={30} r={8} />
        <B w={80} h={8} r={4} style={{ marginTop: 26, opacity: 0.6 }} />
        {rows(4, (i) => <B key={i} w="100%" h={34} r={9} className={i ? '' : s.selected} />)}
        <B w={60} h={8} r={4} style={{ marginTop: 14, opacity: 0.6 }} />
        {rows(2, (i) => <B key={i} w="100%" h={34} r={9} />)}
        <div className={s.grow} />
        <B w="100%" h={150} r={14} />
      </aside>
      <section className={s.adminMain}>
        <div className={s.spread}><B w={256} h={30} r={8} className={s.shrink} /><B w={80} h={30} r={8} /></div>
        <div className={s.spread} style={{ marginTop: 26 }}><div className={s.stack}><B w={224} h={26} r={8} /><B w={190} h={9} r={4} style={{ opacity: 0.6 }} /></div><div className={s.rowGap}><B w={120} h={32} r={9} className={s.hideSm} /><B w={104} h={32} r={9} /></div></div>
        <div className={s.statRow}>{rows(4, (i) => <B key={i} w="100%" h={148} r={14} />)}</div>
        <div className={s.adminCharts}><B w="100%" h={356} r={14} /><B w="100%" h={356} r={14} className={s.hideSm} /></div>
      </section>
    </div>
  ),
  landing: () => (
    <div className={s.landing}>
      <B w="min(720px, 94vw)" h={44} r={999} />
      <B w="min(490px, 86vw)" h={52} r={12} style={{ marginTop: 40 }} />
      <B w="min(250px, 60vw)" h={52} r={12} />
      <B w="min(660px, 92vw)" h={110} r={16} style={{ marginTop: 26 }} />
      <B w={170} h={8} r={4} style={{ marginTop: 24, opacity: 0.6 }} />
      <div className={s.rowGap} data-wrap="true" style={{ justifyContent: 'center' }}>{rows(6, (i) => <B key={i} w={76} h={16} r={6} />)}</div>
      <B w="min(1265px, 94vw)" h={420} r={30} className={s.landingFrame} />
    </div>
  ),
  generic: () => (
    <>
      <ConsoleHead />
      <div className={s.body}>
        <div className={s.hero}><B w={90} h={22} r={999} /><B w="min(640px, 80%)" h={44} r={12} /><B w="46%" h={44} r={12} /><B w="min(520px, 70%)" h={16} r={8} /></div>
        <DotGridCards count={8} inline={false} />
      </div>
    </>
  ),
};

function Layout({ name }) {
  const Draw = LAYOUTS[name] || LAYOUTS.generic;
  return (
    <div className={s.layout} data-layout={name} aria-hidden="true">
      <Draw />
    </div>
  );
}

/** One page's skeleton. */
export default function DotGridSkeleton({ layout = 'generic', tone, label = 'Loading…' }) {
  return (
    <div className={s.page} data-tone={tone || toneFor(layout)} data-show={layout} role="status" aria-live="polite" aria-busy="true">
      <span className={s.srOnly}>{label}</span>
      <div className={s.sweep} aria-hidden="true" />
      <Layout name={layout} />
    </div>
  );
}

/** Every layout at once; BootSkeleton's script sets data-show to pick one. */
export function AllDotGridLayouts({ label = 'Loading…' }) {
  return (
    <div className={s.page} data-tone="dark" data-show="generic" role="status" aria-live="polite" aria-busy="true" suppressHydrationWarning>
      <span className={s.srOnly}>{label}</span>
      <div className={s.sweep} aria-hidden="true" />
      {LAYOUT_NAMES.map((n) => <Layout key={n} name={n} />)}
    </div>
  );
}
