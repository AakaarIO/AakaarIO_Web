// A still of the scene for one chapter (0 is the hero), made by capture.js. It
// is BLEED times as large as what the camera fits into the scene's frame, so
// .poster in home.module.css can lay it exactly where the scene will be.

import s from '../home.module.css';
import sizes from './posters.json';

export default function Poster({ chapter, className = '' }) {
  const [width, height] = sizes[chapter];
  return (
    <img
      className={`${s.poster} ${className}`}
      src={`/home/chapter-${chapter}.webp`}
      width={width}
      height={height}
      alt=""
      loading="lazy"
      decoding="async"
    />
  );
}
