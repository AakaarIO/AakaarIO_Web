'use client';

// One motion layer for the landing page, mounted once (SectionDivider).
// ScrollTrigger is not used on purpose: the page scrolls with a transform
// (hooks/useSmoothScroll), so native scroll never moves and ScrollTrigger
// never fires. IntersectionObserver + layout reads in rAF work with it.
//
// Opt in with data attributes:
//   data-split            heading: characters rise in, staggered (hand-made SplitText)
//   data-magnetic         button: leans toward the pointer, springs back
//   data-draw             SVG path: strokes itself in as it scrolls through view
//   data-parallax="0.15"  element drifts at a fraction of scroll speed
// Everything is skipped under prefers-reduced-motion, and work only happens
// for elements on screen.

import { useEffect } from 'react';
import gsap from 'gsap';

function splitChars(el) {
  if (el.dataset.splitDone) return [];
  el.dataset.splitDone = '1';
  el.setAttribute('aria-label', el.textContent.replace(/\s+/g, ' ').trim());
  const chars = [];
  const walk = (node) => {
    [...node.childNodes].forEach((n) => {
      if (n.nodeType === 3) {
        const frag = document.createDocumentFragment();
        n.textContent.split(/(\s+)/).forEach((word) => {
          if (!word) return;
          if (/^\s+$/.test(word)) { frag.appendChild(document.createTextNode(word)); return; }
          const w = document.createElement('span');
          w.style.display = 'inline-block';
          w.style.whiteSpace = 'nowrap';
          w.setAttribute('aria-hidden', 'true');
          [...word].forEach((ch) => {
            const c = document.createElement('span');
            c.textContent = ch;
            c.style.display = 'inline-block';
            c.style.willChange = 'transform, opacity';
            w.appendChild(c); chars.push(c);
          });
          frag.appendChild(w);
        });
        n.replaceWith(frag);
      } else if (n.nodeType === 1 && n.tagName !== 'BR') walk(n);
    });
  };
  walk(el);
  return chars;
}

export default function LandingMotion() {
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    const cleanups = [];
    const fine = window.matchMedia('(pointer: fine)').matches;

    // ── Character reveals ─────────────────────────────────────────────
    const splitIO = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (!e.isIntersecting) return;
        splitIO.unobserve(e.target);
        const chars = splitChars(e.target);
        gsap.fromTo(chars,
          { yPercent: 60, opacity: 0, rotateX: -40 },
          { yPercent: 0, opacity: 1, rotateX: 0, duration: 0.9, ease: 'expo.out', stagger: { each: 0.018 }, clearProps: 'willChange' });
      });
    }, { threshold: 0.3 });
    document.querySelectorAll('[data-split]').forEach((el) => splitIO.observe(el));
    cleanups.push(() => splitIO.disconnect());

    // ── Magnetic buttons ──────────────────────────────────────────────
    if (fine) {
      document.querySelectorAll('[data-magnetic]').forEach((el) => {
        const xTo = gsap.quickTo(el, 'x', { duration: 0.5, ease: 'power3.out' });
        const yTo = gsap.quickTo(el, 'y', { duration: 0.5, ease: 'power3.out' });
        const move = (ev) => {
          const r = el.getBoundingClientRect();
          xTo((ev.clientX - (r.left + r.width / 2)) * 0.25);
          yTo((ev.clientY - (r.top + r.height / 2)) * 0.35);
        };
        const leave = () => { gsap.to(el, { x: 0, y: 0, duration: 0.7, ease: 'elastic.out(1, 0.45)' }); };
        el.addEventListener('pointermove', move);
        el.addEventListener('pointerleave', leave);
        cleanups.push(() => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerleave', leave); });
      });
    }

    // ── Scroll-linked: line drawing + parallax ───────────────────────
    const live = new Set();
    const draws = [...document.querySelectorAll('[data-draw]')];
    draws.forEach((p) => {
      // pathLength=1 keeps the dash maths right under non-scaling strokes
      p.setAttribute('pathLength', '1');
      const len = 1;
      p.style.strokeDasharray = `${len}`;
      p.style.strokeDashoffset = `${len}`;
      p.dataset.len = len;
    });
    const items = [...draws, ...document.querySelectorAll('[data-parallax]')];
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => (e.isIntersecting ? live.add(e.target) : live.delete(e.target)));
      if (live.size && !raf) raf = requestAnimationFrame(tick);
    }, { rootMargin: '120px' });
    items.forEach((el) => io.observe(el));
    let raf = 0;
    const tick = () => {
      raf = 0;
      if (!live.size) return;
      const vh = window.innerHeight;
      live.forEach((el) => {
        const r = el.getBoundingClientRect();
        const p = Math.min(1, Math.max(0, (vh - r.top) / (vh + r.height))); // 0 entering → 1 leaving
        if (el.dataset.draw !== undefined) {
          const t = Math.min(1, p * 1.8);
          el.style.strokeDashoffset = String(+el.dataset.len * (1 - t));
        } else {
          const k = parseFloat(el.dataset.parallax) || 0.15;
          el.style.translate = `0 ${((0.5 - p) * vh * k).toFixed(1)}px`;
        }
      });
      raf = requestAnimationFrame(tick);
    };
    cleanups.push(() => { io.disconnect(); cancelAnimationFrame(raf); });

    return () => cleanups.forEach((f) => f());
  }, []);
  return null;
}
