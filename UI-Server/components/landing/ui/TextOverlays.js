// Text and overlay components
// This file will contain:
// - GlitchText: Text with glitch effect
// - NoiseOverlay: SVG noise background overlay
// - Marquee: Scrolling text marquee

import React from 'react';

export function GlitchText({ text, style }) {
    return <span className="glitch-text" data-text={text} style={style || {}}>{text}</span>;
}

export function NoiseOverlay({ opacity }) {
    return (
        <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 1, opacity: opacity || 0.025, backgroundImage: 'url("data:image/svg+xml,%3Csvg viewBox=\'0 0 200 200\' xmlns=\'http://www.w3.org/2000/svg\'%3E%3Cfilter id=\'n\'%3E%3CfeTurbulence type=\'fractalNoise\' baseFrequency=\'0.9\' numOctaves=\'4\' stitchTiles=\'stitch\'/%3E%3C/filter%3E%3Crect width=\'100%25\' height=\'100%25\' filter=\'url(%23n)\'/%3E%3C/svg%3E")', backgroundRepeat: 'repeat', backgroundSize: '180px 180px' }} />
    );
}

export function Marquee({ items, reverse }) {
    return (
        <div style={{ overflow: 'hidden', whiteSpace: 'nowrap', padding: '16px 0', borderTop: '1px solid rgba(var(--c-main-rgb),0.08)', borderBottom: '1px solid rgba(var(--c-main-rgb),0.08)', background: 'rgba(var(--c-main-rgb),0.015)' }}>
            <div style={{ display: 'inline-flex', animation: (reverse ? 'marqueeScrollR' : 'marqueeScroll') + ' 28s linear infinite' }}>
                {items.concat(items).map((item, i) => (
                    <span key={i} style={{ fontSize: "0.75rem", fontFamily: "'Plus Jakarta Sans', sans-serif", color: 'rgba(var(--c-main-rgb),0.45)', letterSpacing: '0.15em', textTransform: 'uppercase', padding: '0 48px', fontWeight: 600 }}>
                        {item} <span style={{ color: 'rgba(var(--c-main-rgb),0.2)' }}>◆</span>
                    </span>
                ))}
            </div>
        </div>
    );
}