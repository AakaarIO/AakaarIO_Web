import { useRef, useEffect } from 'react';

const useSmoothScroll = (factor) => {
  const lerpFactor = factor || 0.068;
  const currentY = useRef(0);
  const targetY = useRef(0);
  const rafId = useRef(null);
  const wrapRef = useRef(null);

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const setHeight = () => { document.body.style.height = wrap.scrollHeight + 'px'; };
    setHeight();
    const ro = new ResizeObserver(setHeight);
    ro.observe(wrap);

    const onWheel = (e) => {
      if (Math.abs(e.deltaY) < 0.5) return;
      e.preventDefault();
      targetY.current += e.deltaY * 0.85;
      targetY.current = Math.max(0, Math.min(targetY.current, document.body.scrollHeight - window.innerHeight));
    };
    window.addEventListener('wheel', onWheel, { passive: false });

    const tick = () => {
      currentY.current += (targetY.current - currentY.current) * lerpFactor;
      if (Math.abs(targetY.current - currentY.current) < 0.5) {
        currentY.current = targetY.current;
      }
      wrap.style.transform = `translateY(${-currentY.current}px)`;
      window._smoothY = currentY.current;
      rafId.current = requestAnimationFrame(tick);
    };
    rafId.current = requestAnimationFrame(tick);

    const onKeyDown = (e) => {
      const d = { ArrowDown: 110, ArrowUp: -110, PageDown: window.innerHeight * 0.82, PageUp: -window.innerHeight * 0.82, End: 999999, Home: -999999 };
      if (d[e.key]) {
        e.preventDefault();
        targetY.current = Math.max(0, Math.min(targetY.current + d[e.key], document.body.scrollHeight - window.innerHeight));
      }
    };
    window.addEventListener('keydown', onKeyDown);

    let touchLastY = 0;
    let touchLastTime = 0;
    let touchVelocity = 0;

    const onTouchStart = (e) => {
      touchLastY = e.touches[0].clientY;
      touchLastTime = performance.now();
      touchVelocity = 0;
    };

    const onTouchMove = (e) => {
      const currentY = e.touches[0].clientY;
      const currentTime = performance.now();
      const dy = touchLastY - currentY;
      const dt = currentTime - touchLastTime;

      if (dt > 0) touchVelocity = dy / dt;

      touchLastY = currentY;
      touchLastTime = currentTime;
      targetY.current = Math.max(0, Math.min(targetY.current + dy * 2.2, document.body.scrollHeight - window.innerHeight));
    };

    const onTouchEnd = () => {
      if (Math.abs(touchVelocity) > 0.3) {
        const momentum = touchVelocity * 400;
        targetY.current = Math.max(0, Math.min(targetY.current + momentum, document.body.scrollHeight - window.innerHeight));
      }
    };

    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });

    return () => {
      ro.disconnect();
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      cancelAnimationFrame(rafId.current);
      document.body.style.height = '';
    };
  }, [lerpFactor]);
  return { wrapRef, currentY, targetY };
};

export { useSmoothScroll };