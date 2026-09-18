import { useState, useEffect } from 'react';

const useScrollProgress = (currentY) => {
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    let raf;
    const update = () => {
      const max = document.body.scrollHeight - window.innerHeight;
      setProgress(max > 0 ? (currentY.current / max) * 100 : 0);
      raf = requestAnimationFrame(update);
    };
    raf = requestAnimationFrame(update);
    return () => cancelAnimationFrame(raf);
  }, [currentY]);
  return progress;
};

export { useScrollProgress };