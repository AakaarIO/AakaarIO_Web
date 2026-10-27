// UI cards and buttons
// This file will contain:
// - SpotlightCard: Card with spotlight hover effect
// - RippleBtn: Button with ripple click effect
// - RandomAnimatedButton: Button with random loading animation

'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import BrandGenerator from '../sections/BrandGenerator.js';
import { zoomOf } from './zoom';


export function SpotlightCard({ children, style, className, theme = 'dark' }) {
    const cardRef = useRef(null);
    const [mousePos, setMousePos] = useState({ x: -1000, y: -1000 });
    const [isHovered, setIsHovered] = useState(false);
    const isLight = theme === 'light';

    const handleMouseMove = useCallback((e) => {
        if (!cardRef.current) return;
        const rect = cardRef.current.getBoundingClientRect();
        const z = zoomOf(cardRef.current);
        setMousePos({ x: (e.clientX - rect.left) / z, y: (e.clientY - rect.top) / z });
    }, []);

    return (
        <div ref={cardRef} className={`cap-card ${className || ''}`} onMouseMove={handleMouseMove} onMouseEnter={() => setIsHovered(true)} onMouseLeave={() => setIsHovered(false)}
            style={{
                position: 'relative', overflow: 'hidden',
                background: isLight ? '#ffffff' : '#0e0e0e',
                border: isLight ? '1px solid rgba(0,0,0,0.06)' : '1px solid rgba(255,255,255,0.06)',
                borderRadius: '24px', transition: 'transform 0.5s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.5s',
                boxShadow: isHovered ? (isLight ? '0 24px 48px rgba(0,0,0,0.08)' : '0 24px 48px rgba(0,0,0,0.6)') : (isLight ? '0 4px 20px rgba(0,0,0,0.03)' : '0 4px 20px rgba(0,0,0,0.3)'),
                transform: isHovered ? 'translateY(-6px)' : 'translateY(0)', ...style
            }}>
            <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', background: `radial-gradient(circle 350px at ${mousePos.x}px ${mousePos.y}px, ${isLight ? 'rgba(var(--c-main-rgb),0.05)' : 'rgba(var(--c-main-rgb),0.06)'}, transparent 60%)`, opacity: isHovered ? 1 : 0, transition: 'opacity 0.4s ease' }} />
            <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', padding: '1px', borderRadius: '24px', background: `radial-gradient(circle 250px at ${mousePos.x}px ${mousePos.y}px, ${isLight ? 'rgba(var(--c-main-rgb),0.3)' : 'rgba(var(--c-main-rgb),0.5)'}, transparent 50%)`, WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)', WebkitMaskComposite: 'xor', maskComposite: 'exclude', opacity: isHovered ? 1 : 0, transition: 'opacity 0.4s ease' }} />
            <div style={{ position: 'relative', zIndex: 2, height: '100%', color: isLight ? '#000' : '#fff' }}>{children}</div>
        </div>
    );
}

export function RippleBtn({ children, className, style, onClick }) {
    const [ripples, setRipples] = useState([]);
    const handleClick = (e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        const z = zoomOf(e.currentTarget);
        const id = Date.now();
        setRipples((r) => r.concat([{ id, x: (e.clientX - rect.left) / z, y: (e.clientY - rect.top) / z }]));
        setTimeout(() => setRipples((r) => r.filter((rp) => rp.id !== id)), 800);
        if (onClick) onClick(e);
    };
    return (
        <button className={className} style={{ ...style, position: 'relative', overflow: 'hidden' }} onClick={handleClick}>
            {children}
            {ripples.map((rp) => (
                <span key={rp.id} style={{ position: 'absolute', left: rp.x, top: rp.y, width: 0, height: 0, borderRadius: '50%', background: 'rgba(255,255,255,0.22)', transform: 'translate(-50%,-50%)', animation: 'rippleAnim 0.8s ease-out forwards', pointerEvents: 'none' }} />
            ))}
        </button>
    );
}

export function RandomAnimatedButton({ onClick }) {
    const [isLoading, setIsLoading] = useState(false);
    useEffect(() => {
        let isMounted = true;
        const triggerLoop = () => {
            if (!isMounted) return;
            const idleTime = Math.random() * 2500 + 2000;
            setTimeout(() => {
                if (!isMounted) return;
                setIsLoading(true);
                setTimeout(() => {
                    if (!isMounted) return;
                    setIsLoading(false);
                    triggerLoop();
                }, Math.random() * 1500 + 1500);
            }, idleTime);
        };
        triggerLoop();
        return () => { isMounted = false; };
    }, []);

    return (
        <RippleBtn className="cta-btn" style={{
            width: 28,
            height: 28,
            borderRadius: 50,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 14,
            position: 'relative',
            background: 'var(--c-main)',
            color: '#fff'
        }} onClick={onClick}>
            <span style={{ position: 'absolute', transition: 'all 0.4s cubic-bezier(0.22, 1, 0.36, 1)', opacity: isLoading ? 0 : 1, transform: isLoading ? 'scale(0.3) translateX(15px)' : 'scale(1) translateX(0)' }}>→</span>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" style={{ position: 'absolute', transition: 'all 0.4s cubic-bezier(0.22, 1, 0.36, 1)', opacity: isLoading ? 1 : 0, transform: isLoading ? 'scale(1) rotate(0deg)' : 'scale(0.3) rotate(-90deg)', animation: isLoading ? 'rotate360 1s linear infinite' : 'none' }}>
                <path d="M21 12a9 9 0 1 1-6.219-8.56" />
            </svg>
        </RippleBtn>
    );
}



