// Section divider component with valley/mountain shapes
// This file will contain:
// - SectionDivider: Component that renders SVG-based section dividers with optional glow effects

import React from 'react';

export function SectionDivider({ type = 'valley', glow = false }) {
    const isValley = type === 'valley';

    return (
        <div style={{ width: '100%', height: 'clamp(80px, calc(12 * var(--zvw)), 180px)', position: 'relative', marginTop: '-1px', marginBottom: '-1px', zIndex: 10, overflow: 'hidden' }}>
            {glow && (
                <div style={{
                    position: 'absolute',
                    inset: 0,
                    background: isValley
                        ? 'transparent'
                        : 'transparent',
                    pointerEvents: 'none',
                    zIndex: 1
                }} />
            )}
            <svg viewBox="0 0 1440 100" preserveAspectRatio="none" style={{ width: '100%', height: '100%', display: 'block', position: 'relative', zIndex: 2 }}>
                <defs>
                    <linearGradient id="glowBase" x1="0%" y1="0%" x2="100%" y2="0%">
                        <stop offset="0%" stopColor="#FF3300" stopOpacity="0" />
                        <stop offset="25%" stopColor="var(--c-dark)" stopOpacity="1" />
                        <stop offset="50%" stopColor="var(--c-light)" stopOpacity="1" />
                        <stop offset="75%" stopColor="var(--c-dark)" stopOpacity="1" />
                        <stop offset="100%" stopColor="#FF3300" stopOpacity="0" />
                    </linearGradient>
                </defs>
                {isValley ? (
                    <>
                        <rect width="1440" height="100" fill="#fafafa" />
                        {glow && (
                            <path
                                d="M0,0 Q720,100 1440,0"
                                fill="none"
                                stroke="url(#glowBase)"
                                strokeWidth="6"
                                style={{ filter: "none" }}
                            />
                        )}
                        <path d="M0,0 Q720,100 1440,0 Z" fill="#09090b" />
                        {glow && <path d="M0,0 Q720,100 1440,0" fill="none" stroke="url(#glowBase)" strokeWidth="2" opacity="0.8" />}
                    </>
                ) : (
                    <>
                        <rect width="1440" height="100" fill="#fafafa" />
                        {glow && (
                            <path
                                d="M0,100 Q720,0 1440,100"
                                fill="none"
                                stroke="url(#glowBase)"
                                strokeWidth="6"
                                style={{ filter: "none" }}
                            />
                        )}
                        <path d="M0,100 Q720,0 1440,100 Z" fill="#09090b" />
                        {glow && <path d="M0,100 Q720,0 1440,100" fill="none" stroke="url(#glowBase)" strokeWidth="2" opacity="0.8" />}
                    </>
                )}
            </svg>
        </div>
    );
}