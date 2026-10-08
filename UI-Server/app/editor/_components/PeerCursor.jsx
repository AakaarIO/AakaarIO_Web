'use client';

import React from 'react';

// A collaborator's cursor, rendered in canvas world space (a child of the
// same pan/zoom-transformed container the elements live in) so it lands in
// the right spot for every viewer regardless of their own pan/zoom, and is
// counter-scaled so the glyph itself stays a constant screen size.
export function PeerCursor({ peer, zoom }) {
  if (!peer.cursor) return null;
  return (
    <div
      className="absolute z-[2500] pointer-events-none"
      style={{ left: peer.cursor.x, top: peer.cursor.y, transform: `scale(${1 / zoom})`, transformOrigin: 'top left', transition: 'left 60ms linear, top 60ms linear' }}
    >
      <svg width="18" height="18" viewBox="0 0 24 24" style={{ filter: 'drop-shadow(0 1px 3px rgba(0,0,0,0.5))' }}>
        <path d="M4 2L4 18L8.5 14.5L11 21L13.5 20L11 13.5L17 13.5Z" fill={peer.color} stroke="white" strokeWidth="1.2" />
      </svg>
      <span
        className="inline-block px-2 py-0.5 -mt-1 ml-3 text-[10px] font-semibold text-white rounded-full shadow whitespace-nowrap"
        style={{ background: peer.color }}
      >
        {peer.name}
      </span>
    </div>
  );
}
