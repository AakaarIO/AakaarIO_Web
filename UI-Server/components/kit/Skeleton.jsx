import s from './kit.module.css';

/** A pulsing placeholder block. Size it with style or className. */
export function Skeleton({ className = '', style, ...rest }) {
  return <span aria-hidden="true" className={`${s.skeleton} ${className}`} style={style} {...rest} />;
}

/** A few lines of text; the last one is shorter. */
export function SkeletonText({ lines = 3, style }) {
  return (
    <div className={s.skelStack} style={style} aria-hidden="true">
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} style={{ height: 12, width: i === lines - 1 && lines > 1 ? '60%' : '100%' }} />
      ))}
    </div>
  );
}

/** List rows: an avatar-sized block and two lines each. */
export function SkeletonList({ rows = 5, label = 'Loading' }) {
  return (
    <div role="status" aria-label={label}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className={s.skelRow}>
          <Skeleton style={{ width: 32, height: 32, borderRadius: 8, flexShrink: 0 }} />
          <div style={{ flex: 1, display: 'grid', gap: 6 }}>
            <Skeleton style={{ height: 12, width: '40%' }} />
            <Skeleton style={{ height: 10, width: '70%' }} />
          </div>
        </div>
      ))}
    </div>
  );
}

/** A panel: title line plus body text. */
export function SkeletonCard({ lines = 3, style }) {
  return (
    <div role="status" aria-label="Loading" className={s.skelCard} style={style}>
      <Skeleton style={{ height: 14, width: '35%', marginBottom: 14 }} />
      <SkeletonText lines={lines} />
    </div>
  );
}

/** A grid of cards, for project and template lists. */
export function SkeletonGrid({ count = 6, min = 240 }) {
  return (
    <div role="status" aria-label="Loading" style={{ display: 'grid', gap: 12, gridTemplateColumns: `repeat(auto-fill, minmax(${min}px, 1fr))` }}>
      {Array.from({ length: count }, (_, i) => (
        <SkeletonCard key={i} lines={2} />
      ))}
    </div>
  );
}
