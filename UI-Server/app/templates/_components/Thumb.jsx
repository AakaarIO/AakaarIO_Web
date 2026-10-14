'use client';

// Thumb — an illustrative mini UI for each template, drawn with CSS (no
// images to load). Light or dark per template, like the real app would be.

import t from '../templates.module.css';

const L = ({ w = 60, h = 6, c }) => <i className={t.ln} style={{ width: `${w}%`, height: h, ...(c ? { background: c } : {}) }} />;
const Box = ({ className = '', style, children }) => <div className={`${t.bx} ${className}`} style={style}>{children}</div>;

function Bars({ n = 7 }) {
  return <div className={t.bars}>{Array.from({ length: n }, (_, i) => <i key={i} style={{ height: `${30 + ((i * 37) % 60)}%` }} />)}</div>;
}
function Line() {
  return (
    <svg className={t.spark} viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 24 L12 20 L24 22 L36 14 L48 16 L60 9 L72 12 L84 5 L100 8" fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
function Side() {
  return <div className={t.tSide}><b /><L w={70} /><L w={55} /><L w={65} /><L w={50} /></div>;
}

const VIEWS = {
  dashboard: () => (
    <div className={t.row}>
      <Side />
      <div className={t.col}>
        <div className={t.row}>{['₹', '$', '%'].map((k) => <Box key={k} className={t.tStat}><L w={45} h={4} /><b>{k === '₹' ? '₹12,45,000' : k === '$' ? '3,560' : '18.6%'}</b></Box>)}</div>
        <Box className={t.grow}><Line /></Box>
      </div>
    </div>
  ),
  admin: () => (
    <div className={t.row}>
      <Side />
      <div className={t.col}>
        <div className={t.row}><L w={30} h={7} /><span className={t.pill} /></div>
        <Box className={t.grow}>{Array.from({ length: 5 }, (_, i) => <div key={i} className={t.tr}><L w={20} /><L w={30} /><L w={15} /></div>)}</Box>
      </div>
    </div>
  ),
  crm: () => (
    <div className={t.col}>
      <div className={t.row}><L w={25} h={7} /><span className={t.pill} /></div>
      <div className={t.kanban}>{[3, 2, 3, 1].map((n, c) => <div key={c}><L w={60} h={4} />{Array.from({ length: n }, (_, i) => <Box key={i} className={t.tCard}><L w={70} h={4} /><L w={40} h={4} /></Box>)}</div>)}</div>
    </div>
  ),
  store: () => (
    <div className={t.col}>
      <div className={t.nav}><b /><L w={30} h={4} /></div>
      <div className={t.row}>
        <div className={t.col}><L w={80} h={9} /><L w={60} h={9} /><span className={t.cta} /></div>
        <div className={t.phone} />
      </div>
    </div>
  ),
  chat: () => (
    <div className={t.row}>
      <Side />
      <div className={t.col}>
        <div className={t.bubble} data-me="true"><L w={80} h={4} /></div>
        <div className={t.bubble}><L w={90} h={4} /><L w={70} h={4} /><L w={50} h={4} /></div>
        <div className={t.bubble} data-me="true"><L w={60} h={4} /></div>
        <div className={t.prompt}><L w={50} h={4} /><span /></div>
      </div>
    </div>
  ),
  portfolio: () => (
    <div className={t.col}>
      <div className={t.nav}><b /><span className={t.cta} style={{ width: 22 }} /></div>
      <div className={t.row}>
        <div className={t.col}><L w={50} h={4} /><L w={90} h={10} /><L w={80} h={10} /><span className={t.cta} /></div>
        <div className={t.avatar} />
      </div>
    </div>
  ),
  lms: () => (
    <div className={t.col}>
      <div className={t.tHero} data-accent="lilac"><div className={t.col}><L w={70} h={8} /><L w={50} h={8} /><span className={t.cta} /></div></div>
      <div className={t.row}>{[0, 1, 2].map((i) => <Box key={i} className={t.course}><i /><L w={70} h={4} /></Box>)}</div>
    </div>
  ),
  realestate: () => (
    <div className={t.photo} data-scene="home">
      <div className={t.nav}><b /><L w={30} h={4} c="rgba(255,255,255,.6)" /></div>
      <div className={t.col} style={{ padding: '6% 8%' }}><L w={45} h={10} c="#fff" /><L w={35} h={10} c="#fff" /><div className={t.tSearch}><L w={50} h={4} /><span /></div></div>
    </div>
  ),
  health: () => (
    <div className={t.col}>
      <div className={t.nav}><b /><span className={t.cta} style={{ width: 22 }} /></div>
      <div className={t.row}>
        <div className={t.col}><L w={80} h={9} /><L w={60} h={9} /><span className={t.cta} data-accent="green" /></div>
        <Box className={t.grow}><L w={50} h={4} />{[0, 1, 2].map((i) => <div key={i} className={t.tr}><span className={t.dot} /><L w={60} h={4} /></div>)}</Box>
      </div>
    </div>
  ),
  marketplace: () => (
    <div className={t.col}>
      <div className={t.nav}><b /><div className={t.tSearch} style={{ width: '45%' }}><L w={60} h={4} /><span /></div></div>
      <div className={t.grid3}>{Array.from({ length: 6 }, (_, i) => <Box key={i} className={t.course}><i data-shade={i % 3} /><L w={60} h={4} /></Box>)}</div>
    </div>
  ),
  finance: () => (
    <div className={t.col}>
      <div className={t.row}>{['Budget', 'Saved'].map((k) => <Box key={k} className={t.tStat}><L w={40} h={4} /><b>{k === 'Budget' ? '₹48,200' : '62%'}</b></Box>)}<Box className={t.tStat}><div className={t.ring} /></Box></div>
      <Box className={t.grow}><Bars n={9} /></Box>
    </div>
  ),
  community: () => (
    <div className={t.row}>
      <div className={t.col}>{[0, 1, 2].map((i) => <Box key={i} className={t.post}><span className={t.dot} /><div className={t.col}><L w={70} h={5} /><L w={90} h={4} /></div><b className={t.votes}>{[42, 17, 9][i]}</b></Box>)}</div>
      <Side />
    </div>
  ),
  ai: () => (
    <div className={t.col}>
      <div className={t.row}><L w={25} h={7} /><span className={t.pill} /></div>
      <Box className={t.grow}><L w={90} h={4} /><L w={95} h={4} /><L w={80} h={4} /><L w={60} h={4} /><span className={t.sparkle}>✦ Rewrite</span></Box>
    </div>
  ),
  boilerplate: () => (
    <div className={t.code}>
      {['import { auth } from "@/lib/auth";', 'export default async function App() {', '  const user = await auth();', '  return <Billing team={user.team} />;', '}'].map((x, i) => <code key={i}>{x}</code>)}
    </div>
  ),
  booking: () => (
    <div className={t.row}>
      <div className={t.cal}>{Array.from({ length: 28 }, (_, i) => <i key={i} data-on={[3, 9, 10, 16, 22].includes(i) ? 'true' : undefined} />)}</div>
      <div className={t.col}>{['09:00', '09:30', '10:30', '11:00'].map((x, i) => <span key={x} className={t.slot} data-on={i === 1 ? 'true' : undefined}>{x}</span>)}</div>
    </div>
  ),
  mobile: () => (
    <div className={t.phoneWrap}>
      <div className={t.phoneBody}>
        <i className={t.phoneNotch} />
        <L w={55} h={9} />
        <div className={t.ringRow}><span className={t.mRing} /><span className={t.mRing} data-c="b" /><span className={t.mRing} data-c="c" /></div>
        {[0, 1, 2].map((i) => <div key={i} className={t.listRow}><span className={t.dot} /><L w={60} h={4} /></div>)}
        <div className={t.tabbar}>{[0, 1, 2, 3].map((i) => <i key={i} data-on={i === 0 ? 'true' : undefined} />)}</div>
      </div>
    </div>
  ),
  landing: () => (
    <div className={t.col}>
      <div className={t.nav}><b /><L w={30} h={4} /></div>
      <div className={t.col} style={{ alignItems: 'center', padding: '4% 0' }}><L w={70} h={10} /><L w={50} h={10} /><L w={40} h={4} /><span className={t.cta} style={{ width: '24%' }} /></div>
      <div className={t.grid3}>{[0, 1, 2].map((i) => <Box key={i}><span className={t.dot} /><L w={70} h={4} /><L w={50} h={4} /></Box>)}</div>
    </div>
  ),
  blog: () => (
    <div className={t.col}>
      <div className={t.nav}><b /><L w={25} h={4} /></div>
      <div className={t.row}><div className={t.feature} /><div className={t.col}><L w={40} h={4} /><L w={90} h={8} /><L w={80} h={8} /><L w={60} h={4} /></div></div>
      <div className={t.grid3}>{[0, 1, 2].map((i) => <Box key={i}><i className={t.feature} style={{ height: 18 }} /><L w={80} h={4} /></Box>)}</div>
    </div>
  ),
  devtools: () => (
    <div className={t.row}>
      <Side />
      <div className={t.col}>
        <div className={t.row}><L w={30} h={7} /><span className={t.pill} /></div>
        <div className={t.code}>
          {['GET /v1/orders 200 41ms', 'POST /v1/keys 201 88ms', 'GET /v1/usage 200 12ms', 'POST /v1/hooks 500 902ms'].map((x, i) => <code key={x} data-bad={i === 3 ? 'true' : undefined}>{x}</code>)}
        </div>
      </div>
    </div>
  ),
  game: () => (
    <div className={t.game}>
      <div className={t.nav}><b /><L w={30} h={4} c="rgba(255,255,255,.5)" /></div>
      <div className={t.col}>
        {['#1  NovaFox   9,820', '#2  Glitch    9,410', '#3  Kairo     8,995'].map((x, i) => <div key={x} className={t.gameRow} data-top={i === 0 ? 'true' : undefined}>{x}</div>)}
      </div>
    </div>
  ),
  three: () => (
    <div className={t.three}>
      <div className={t.threeStack}>{[0, 1, 2].map((i) => <i key={i} data-l={i} />)}</div>
      <div className={t.col} style={{ maxWidth: '45%' }}><L w={90} h={9} c="#fff" /><L w={70} h={9} c="#fff" /><span className={t.cta} data-accent="warm" /></div>
    </div>
  ),
  funky: () => (
    <div className={t.funky}>
      <b>BUILD<br /><em>LOUD.</em></b>
      <div className={t.row}>{['#fde047', '#f9a8d4', '#86efac'].map((c) => <span key={c} className={t.sticker} style={{ background: c }} />)}</div>
    </div>
  ),
  restaurant: () => (
    <div className={t.photo} data-scene="food">
      <div className={t.nav}><b /><L w={30} h={4} c="rgba(255,255,255,.6)" /></div>
      <div className={t.col} style={{ padding: '6% 8%' }}><L w={40} h={10} c="#fff" /><L w={28} h={10} c="#fff" /><span className={t.cta} data-accent="warm" /></div>
    </div>
  ),
};

export default function Thumb({ template, large = false }) {
  const View = VIEWS[template.preview] || VIEWS.dashboard;
  return (
    <div className={t.thumb} data-tone={template.tone} data-large={large ? 'true' : undefined} aria-hidden="true">
      <div className={t.chrome}><i /><i /><i /></div>
      <div className={t.screen}><View /></div>
    </div>
  );
}
