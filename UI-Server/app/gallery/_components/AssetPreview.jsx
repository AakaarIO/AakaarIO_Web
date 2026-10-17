'use client';

/**
 * Live previews for Gallery assets.
 *
 *   code (JSX)   rendered in a sandboxed iframe (lib/sandbox.js: scripts run
 *                in an opaque origin — no access to the app, its storage or
 *                tokens). Mounted only when the card scrolls into view, and a
 *                few at a time, so a page of cards doesn't compile at once.
 *   SVG          shown through <img> (scripts never run there)
 *   canvas       the editor's own section template, drawn from its elements
 *
 * Each preview renders at a real viewport width and is scaled to fit.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { SANDBOX, sandboxDoc } from '@/lib/sandbox';
import g from '../gallery.module.css';

// The editor's section templates load only when a canvas section is shown,
// so the Gallery's first load doesn't carry them.
let sectionsPromise = null;
const loadSections = () => {
  sectionsPromise ||= import('../../editor/_lib/templates').then(({ TEMPLATE_CATEGORIES }) => new Map(TEMPLATE_CATEGORIES.flatMap((c) => c.items.map((t) => [t.key, t]))));
  return sectionsPromise;
};
export const VIEWPORT = { desktop: 1280, tablet: 820, mobile: 390 };

// ── a tiny mount queue: at most 3 frames compiling at once ──
const MAX_BUSY = 3;
let busy = 0;
const waiting = [];
function acquire(start) {
  if (busy < MAX_BUSY) {
    busy += 1;
    start();
  } else waiting.push(start);
}
function release() {
  busy = Math.max(0, busy - 1);
  const next = waiting.shift();
  if (next) {
    busy += 1;
    next();
  }
}

/** Fit a fixed-width viewport into whatever box it sits in. */
function useFit(width) {
  const ref = useRef(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(([e]) => setBox({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const scale = box.w ? Math.min(1, box.w / width) : 0;
  return { ref, scale, box };
}

function useInView(ref, eager) {
  const [seen, setSeen] = useState(eager);
  useEffect(() => {
    if (seen || !ref.current) return undefined;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setSeen(true), { rootMargin: '200px' });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [seen, ref]);
  return seen;
}

function CodeFrame({ source, device, eager, title }) {
  const width = VIEWPORT[device] || VIEWPORT.desktop;
  const { ref, scale, box } = useFit(width);
  const inView = useInView(ref, eager);
  const [mounted, setMounted] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const held = useRef(false);
  const doc = useMemo(() => sandboxDoc(source, 'jsx'), [source]);
  // free this frame's compile slot once — on load, or after a few seconds at worst
  const free = () => {
    if (held.current) {
      held.current = false;
      release();
    }
  };
  useEffect(() => {
    if (!inView) return undefined;
    if (eager) {
      // the open detail view never waits behind the cards
      const t = setTimeout(() => setMounted(true), 0);
      return () => clearTimeout(t);
    }
    let live = true;
    let guard;
    acquire(() => {
      if (!live) return release();
      held.current = true;
      setMounted(true);
      guard = setTimeout(free, 6000);
      return undefined;
    });
    return () => {
      live = false;
      clearTimeout(guard);
      free();
    };
  }, [inView, eager]);
  const onLoad = () => {
    setLoaded(true);
    setTimeout(free, 150);
  };
  const height = scale ? box.h / scale : 0;
  return (
    <div ref={ref} className={g.assetLive} data-loaded={loaded}>
      {!loaded && <div className={g.liveSkeleton} aria-hidden="true" />}
      {mounted && scale > 0 && (
        <iframe
          title={title}
          sandbox={SANDBOX}
          srcDoc={doc}
          onLoad={onLoad}
          tabIndex={eager ? 0 : -1}
          style={{ width, height, transform: `scale(${scale})`, left: Math.max(0, (box.w - width * scale) / 2) }}
        />
      )}
    </div>
  );
}

function SvgView({ source, title }) {
  const src = useMemo(() => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(source)}`, [source]);
  return (
    <div className={g.assetLive} data-loaded="true">
      <img className={g.liveImg} src={src} alt={title} />
    </div>
  );
}

const px = (v) => (typeof v === 'number' ? `${v}px` : v);
function cssToStyle(css = {}) {
  const out = {};
  for (const [k, v] of Object.entries(css)) {
    if (v === undefined || v === null || v === '') continue;
    out[k] = ['lineHeight', 'fontWeight', 'opacity', 'zIndex', 'flex'].includes(k) ? v : px(v);
  }
  return out;
}

function SectionView({ canvasKey, title }) {
  const [sections, setSections] = useState(null);
  useEffect(() => {
    let live = true;
    loadSections().then((m) => live && setSections(m));
    return () => {
      live = false;
    };
  }, []);
  const tpl = sections?.get(canvasKey);
  const width = tpl?.width || 1200;
  const { ref, scale, box } = useFit(width);
  if (!sections) return <div ref={ref} className={g.assetLive}><div className={g.liveSkeleton} aria-hidden="true" /></div>;
  if (!tpl) return <div className={g.assetLive}><p className={g.liveMissing}>This section isn’t in this version of the canvas.</p></div>;
  const h = tpl.height || 400;
  const s = scale ? Math.min(scale, box.h / h || scale) : 0;
  return (
    <div ref={ref} className={g.assetLive} data-loaded="true" role="img" aria-label={`${title} — canvas section preview`}>
      {s > 0 && (
        <div className={g.section0} style={{ width, height: h, transform: `scale(${s})`, left: Math.max(0, (box.w - width * s) / 2), top: Math.max(0, (box.h - h * s) / 2), ...cssToStyle(tpl.css) }}>
          {(tpl.elements || []).map((e, i) => (
            <div key={i} className={g.sectionEl} data-type={e.type} style={{ left: e.x, top: e.y, width: e.width, height: e.height, ...cssToStyle(e.css) }}>
              {e.type === 'container' ? null : e.content}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** The preview for any asset — `item` needs source (code / SVG) or canvas_key. */
export default function AssetPreview({ item, device, eager = false }) {
  const dev = device || (item.devices?.length === 1 ? item.devices[0] : item.devices?.includes('desktop') ? 'desktop' : 'mobile');
  if (item.asset_kind === 'section') return <SectionView canvasKey={item.canvas_key} title={item.name} />;
  if (!item.source) return <div className={g.assetLive}><div className={g.liveSkeleton} aria-hidden="true" /></div>;
  if (item.source_lang === 'svg') return <SvgView source={item.source} title={item.name} />;
  return <CodeFrame key={`${item.id}:${dev}`} source={item.source} device={dev} eager={eager} title={`${item.name} — live preview`} />;
}
