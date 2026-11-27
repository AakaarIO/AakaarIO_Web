import React, { useEffect, useRef, useState } from 'react';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { Reveal } from '../ui/Reveal';

const SIDEBAR_MAIN = [
  { label: 'Home', active: true, icon: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M3 11l9-8 9 8" /><path d="M5 10v10h14V10" /></svg>
  ) },
  { label: 'Projects', icon: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 9h18" /></svg>
  ) },
  { label: 'Templates', icon: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></svg>
  ) },
  { label: 'Deployments', icon: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2l9 5v10l-9 5-9-5V7l9-5z" /><path d="M12 12v10M3 7l9 5 9-5" /></svg>
  ) },
  { label: 'Integrations', icon: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><circle cx="6" cy="12" r="3" /><circle cx="18" cy="6" r="3" /><circle cx="18" cy="18" r="3" /><path d="M8.6 10.6L15.4 7M8.6 13.4l6.8 3.6" /></svg>
  ) },
];

const SIDEBAR_WORKSPACE = [
  { label: 'Settings', icon: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09a1.65 1.65 0 00-1.08-1.51 1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 11-2.83-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9.6a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 112.83-2.83l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 112.83 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z" /></svg>
  ) },
  { label: 'Help & Support', icon: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="M9.5 9a2.5 2.5 0 015 .3c0 1.7-2.5 1.9-2.5 3.7" /><path d="M12 17h.01" /></svg>
  ) },
];

const STEPS = [
  { title: 'Describe', desc: 'Tell us what you want to build' },
  { title: 'AI designs & builds', desc: 'We create your full-stack application' },
  { title: 'Review & customize', desc: 'Iterate with AI in real time' },
  { title: 'Deploy', desc: 'Launch to the world in one click' },
];
const REQUEST = 'A booking site for my bakery: menu page, online orders and pickup slots.';
const CHIPS = [['Menu page', 1], ['Online orders', 1], ['Pickup slots', 1], ['Warmer buttons', 3]];
const LOG = [
  ['Reading request: 3 pages, orders, pickup', 1],
  ['Built /menu · /order · /pickup', 2],
  ['Connected Razorpay checkout', 2],
  ['Applied your edit: warmer buttons', 3],
  ['Deployed to crumb.aakaar.app', 4],
];
const PRODUCTS = [
  ['Sourdough loaf', '₹320', 'linear-gradient(135deg, #c98a4b, #9a5a2a)'],
  ['Butter croissant', '₹160', 'linear-gradient(135deg, #e7b56a, #c98a3c)'],
  ['Cinnamon roll', '₹180', 'linear-gradient(135deg, #c98d78, #9c5f4c)'],
];
// Phases: 0 typing, 1 building, 2 built, 3 edit, 4 live (the resting state).
const PHASE_MS = [0, 1800, 1800, 1800, 6000];

function useInView(ref) {
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return undefined;
    const io = new IntersectionObserver(([e]) => setInView(e.isIntersecting), { threshold: 0.1 });
    io.observe(el);
    return () => io.disconnect();
  }, [ref]);
  return inView;
}

// Starts in the finished state, then loops a build while on screen.
function useDemo(active) {
  const [phase, setPhase] = useState(4);
  const [typed, setTyped] = useState(REQUEST.length);
  const [still, setStill] = useState(false);
  useEffect(() => {
    setStill(window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }, []);
  useEffect(() => {
    if (!active || still) return undefined;
    if (phase === 0) {
      if (typed < REQUEST.length) {
        const id = setTimeout(() => setTyped((n) => n + 1), 28);
        return () => clearTimeout(id);
      }
      const id = setTimeout(() => setPhase(1), 500);
      return () => clearTimeout(id);
    }
    const id = setTimeout(() => {
      if (phase === 4) {
        setTyped(0);
        setPhase(0);
      } else setPhase((n) => n + 1);
    }, PHASE_MS[phase]);
    return () => clearTimeout(id);
  }, [active, still, phase, typed]);
  return { phase, typed };
}

function MiniSite({ phase }) {
  const built = phase >= 2;
  const warm = phase >= 3;
  return (
    <div className="pp-site">
      <div className="pp-skel" data-hide={built ? 'true' : undefined} aria-hidden="true">
        <i style={{ width: '30%' }} />
        <span className="pp-skel-row"><span><i style={{ width: '80%', height: 14 }} /><i style={{ width: '65%', height: 14 }} /><i style={{ width: '90%' }} /><i style={{ width: '40%', height: 22, borderRadius: 999 }} /></span><i className="pp-skel-img" /></span>
        <span className="pp-skel-cards"><i /><i /><i /></span>
      </div>
      <div className="pp-site-real" data-show={built ? 'true' : undefined}>
        <div className="pp-site-nav">
          <span className="pp-site-logo">Crumb &amp; Co.</span>
          <span className="pp-site-links"><span>Menu</span><span>Order</span><span>Pickup</span><span>Contact</span></span>
        </div>
        <div className="pp-site-hero">
          <div>
            <div className="pp-site-h">Fresh bread,<br />ready when you are.</div>
            <div className="pp-site-sub">Order online and pick it up warm from our oven. Slots open every morning from 7am.</div>
            <span className="pp-site-btn" data-warm={warm ? 'true' : undefined}>Order for pickup</span>
          </div>
          <div className="pp-site-photo" />
        </div>
        <div className="pp-site-cards">
          {PRODUCTS.map(([n, price, bg]) => (
            <div key={n} className="pp-site-card">
              <span className="pp-site-img" style={{ background: bg }} />
              <span className="pp-site-name">{n}</span>
              <span className="pp-site-val">{price}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function ProductPreview({ isMobile, isTablet }) {
  const rootRef = useRef(null);
  const cardRef = useRef(null);
  const inView = useInView(rootRef);
  const { phase, typed } = useDemo(inView);
  const z = (px) => (isMobile ? `${px / 16}rem` : `calc(${px}px / var(--landing-zoom, 1))`);
  const stepState = (i) => (phase > i ? 'done' : phase === i ? 'active' : 'todo');

  // The window rises over the earth as the visitor scrolls.
  useEffect(() => {
    if (!cardRef.current || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    gsap.registerPlugin(ScrollTrigger);
    const t = gsap.fromTo(
      cardRef.current,
      { y: isMobile ? 16 : 40 },
      { y: isMobile ? 0 : -60, ease: 'none', scrollTrigger: { trigger: rootRef.current, start: 'top bottom', end: 'top 10%', scrub: 1 } }
    );
    return () => {
      t.scrollTrigger && t.scrollTrigger.kill();
      t.kill();
    };
  }, [isMobile]);

  return (
    <section
      ref={rootRef}
      style={{ position: 'relative', zIndex: 5, width: '100%', padding: isMobile ? '0 16px 40px' : `0 32px ${z(70)}`, marginTop: isMobile ? 36 : z(64), boxSizing: 'border-box' }}
    >
      <Reveal delay={0.2} style={{ maxWidth: isMobile ? '100%' : z(1110), margin: '0 auto', position: 'relative' }}>
        <div ref={cardRef} className="product-preview-card" style={{ borderRadius: isMobile ? 14 : z(16), overflow: 'hidden', position: 'relative', willChange: 'transform' }}>
          <div className="pp-titlebar">
            <span className="pp-dots" aria-hidden="true"><i /><i /><i /></span>
            <span className="pp-address" style={{ fontSize: z(12) }}>
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 018 0v3" /></svg>
              app.aakaar.io/projects/crumb
            </span>
            <span className="pp-dots pp-dots--ghost" aria-hidden="true"><i /><i /><i /></span>
          </div>

          <div style={{ display: 'flex', flexDirection: isMobile ? 'column' : 'row' }}>
            {!isMobile && (
              <div className="pp-sidebar" style={{ width: z(196), display: isTablet ? 'none' : 'flex' }}>
                <div style={{ display: 'flex', alignItems: 'center', padding: '0 8px', fontSize: z(15), fontWeight: 700, color: 'var(--hero-text)' }}>
                  aakaar<span style={{ color: 'var(--hero-orange)' }}>IO</span>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  {SIDEBAR_MAIN.map((item) => (
                    <div key={item.label} className={`pp-sidebar-item${item.active ? ' active' : ''}`} style={{ fontSize: z(14) }}>
                      {item.icon}
                      {item.label}
                    </div>
                  ))}
                </div>
                <div>
                  <div style={{ fontSize: z(12), color: 'var(--hero-text-muted)', padding: '0 10px', marginBottom: 6 }}>Workspace</div>
                  {SIDEBAR_WORKSPACE.map((item) => (
                    <div key={item.label} className="pp-sidebar-item" style={{ fontSize: z(14) }}>
                      {item.icon}
                      {item.label}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div style={{ flex: 1, minWidth: 0, padding: isMobile ? '16px 14px' : `${z(20)} ${z(22)}` }}>
              <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, marginBottom: isMobile ? 14 : z(18) }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: z(13), color: 'var(--hero-text-muted)', marginBottom: 2 }}>New project</div>
                  <div style={{ fontSize: z(isMobile ? 18 : 22), fontWeight: 600, color: 'var(--hero-text)' }}>Crumb &amp; Co. bakery</div>
                </div>
                <span className="pp-live-pill" data-state={phase === 4 ? 'live' : 'building'} style={{ fontSize: z(13) }} aria-live="polite">
                  <span className="pp-live-dot" />
                  {phase === 4 ? 'Live' : 'Building'}
                </span>
              </div>

              <ol className="pp-steps" style={{ gridTemplateColumns: isMobile ? '1fr 1fr' : 'repeat(4, minmax(0, 1fr))', marginBottom: isMobile ? 14 : z(16) }}>
                {STEPS.map((s, i) => {
                  const st = stepState(i);
                  return (
                    <li key={s.title} className="pp-step" data-state={st} style={{ padding: isMobile ? '12px 12px 14px' : `${z(12)} ${z(14)} ${z(16)}` }}>
                      <span className="pp-step-num" style={{ fontSize: z(12) }}>{i + 1}</span>
                      <div style={{ fontSize: z(isMobile ? 14 : 15), fontWeight: 600, color: 'var(--hero-text)', margin: '8px 0 3px' }}>{s.title}</div>
                      {!isMobile && <div style={{ fontSize: z(13), lineHeight: 1.35, color: 'var(--hero-text-secondary)' }}>{s.desc}</div>}
                      <span className="pp-step-track"><span className="pp-step-fill" style={{ animationDuration: `${PHASE_MS[i + 1] || 1800}ms` }} /></span>
                    </li>
                  );
                })}
              </ol>

              <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'minmax(0, 0.82fr) minmax(0, 1.18fr)', gap: isMobile ? 12 : z(14), alignItems: 'stretch' }}>
                <div className="pp-pane">
                  <div style={{ fontSize: z(12), color: 'var(--hero-text-muted)', marginBottom: 8 }}>Your request</div>
                  <p className="pp-prompt" style={{ fontSize: z(15) }}>
                    {REQUEST.slice(0, typed)}
                    {phase === 0 && <span className="pp-caret" aria-hidden="true" />}
                  </p>
                  <div className="pp-req-chips">
                    {CHIPS.map(([c, at]) => (
                      <span key={c} className="pp-req-chip" data-on={phase >= at ? 'true' : undefined} style={{ fontSize: z(12) }}>
                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
                        {c}
                      </span>
                    ))}
                  </div>
                  <div className="pp-log" style={{ fontSize: z(12.5) }} aria-label="Build log">
                    {LOG.filter(([, at]) => phase >= at).map(([l, at]) => (
                      <div key={l} className={at === 4 ? 'ok' : undefined}>{at === 4 ? '✓ ' : '› '}{l}</div>
                    ))}
                  </div>
                </div>
                <div className="pp-pane pp-pane--preview">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10, gap: 8 }}>
                    <div style={{ display: 'flex', gap: 16 }}>
                      <span className="pp-tab active" style={{ fontSize: z(13) }}>Preview</span>
                      <span className="pp-tab" style={{ fontSize: z(13) }}>Code</span>
                    </div>
                    <span style={{ fontSize: z(12), color: 'var(--hero-text-muted)' }}>crumb.aakaar.app</span>
                  </div>
                  <MiniSite phase={phase} />
                </div>
              </div>
            </div>
          </div>
        </div>
      </Reveal>
    </section>
  );
}
