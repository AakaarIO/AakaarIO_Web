// The small flat shapes that mark a section: the scene's solids, drawn in 2D.
// Colour comes from the page's pastels.

import s from './home.module.css';

const SHAPES = {
  halfDisc: { height: 24, path: <path d="M0 24a24 24 0 0 1 48 0Z" /> },
  arch: { height: 40, path: <path d="M0 40V24a24 24 0 0 1 48 0v16H34V24a10 10 0 0 0-20 0v16Z" /> },
  squiggle: {
    height: 24,
    path: (
      <path
        d="M4 12c4-11 9-11 13.3 0s9 11 13.3 0 9-11 13.3 0"
        fill="none"
        stroke="currentColor"
        strokeWidth="7"
        strokeLinecap="round"
      />
    ),
  },
};

export default function Mark({ shape, color }) {
  const { height, path } = SHAPES[shape];
  return (
    <svg className={s.mark} data-color={color} viewBox={`0 0 48 ${height}`} width={48} height={height} fill="currentColor" aria-hidden="true">
      {path}
    </svg>
  );
}
