import { useRef, useEffect } from 'react';

const useParallax = (speed, currentY) => {
  const ref = useRef(null);
  const offset = useRef(0);
  useEffect(() => {
    let raf;
    const tick = () => {
      const y = currentY ? currentY.current : (window._smoothY || 0);
      const el = ref.current;
      if (el) {
        offset.current += (y * speed - offset.current) * 0.07;
        el.style.transform = `translateY(${offset.current}px)`;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [speed, currentY]);
  return ref;
};

export { useParallax };