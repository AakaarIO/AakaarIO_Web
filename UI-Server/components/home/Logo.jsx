// The AakaarIO logo with a dot that can jump: the picture of the logo without
// its dot, and the dot laid over it. At rest it is the logo as it was drawn. It
// hops once when the page has opened, and whenever the pointer comes to it.
//
// Its size is its height (font-size: 1em is as high as the picture).

import s from './logo.module.css';

export default function Logo({ alt = '', className = '', lazy = false }) {
  const loading = lazy ? 'lazy' : undefined;
  return (
    <span className={`${s.logo} ${className}`}>
      <img src="/home/brand/logo.webp" alt={alt} width={1188} height={276} loading={loading} />
      <img className={s.dot} src="/home/brand/logo-dot.webp" alt="" width={44} height={46} loading={loading} />
    </span>
  );
}
