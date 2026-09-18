// Premium cursor component
// This file will contain:
// - PremiumCursor: Animated cursor with outer and inner circles that follow mouse movement

import React, { useState, useEffect, useRef } from 'react';


export function PremiumCursor() {
    const outerRef = useRef(null);
    const innerRef = useRef(null);
    const pos = useRef({ x: -100, y: -100 });
    const target = useRef({ x: -100, y: -100 });
    const scale = useRef(1);
    const scaleT = useRef(1);
    const opacity = useRef(0);
    const [isMobile, setIsMobile] = useState(false);

    useEffect(() => { setIsMobile(window.innerWidth < 768 || 'ontouchstart' in window); }, []);

    useEffect(() => {
        if (isMobile) return;
        const move = (e) => { target.current = { x: e.clientX, y: e.clientY }; opacity.current = 1; };
        const over = (e) => { if (e.target.closest('button, a, [data-magnetic]')) scaleT.current = 1.8; };
        const out = () => { scaleT.current = 1; };

        window.addEventListener('mousemove', move);
        window.addEventListener('mouseover', over);
        window.addEventListener('mouseout', out);

        let raf;
        const tick = () => {
            pos.current.x += (target.current.x - pos.current.x) * 0.11;
            pos.current.y += (target.current.y - pos.current.y) * 0.11;
            scale.current += (scaleT.current - scale.current) * 0.12;

            if (outerRef.current) {
                outerRef.current.style.transform = `translate(${pos.current.x - 20}px, ${pos.current.y - 20}px) scale(${scale.current})`;
                outerRef.current.style.opacity = String(opacity.current);
            }
            if (innerRef.current) {
                innerRef.current.style.transform = `translate(${target.current.x - 3}px, ${target.current.y - 3}px)`;
            }
            raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        return () => {
            window.removeEventListener('mousemove', move);
            window.removeEventListener('mouseover', over);
            window.removeEventListener('mouseout', out);
            cancelAnimationFrame(raf);
        };
    }, [isMobile]);

    if (isMobile) return null;
    return (
        <>
            <div ref={outerRef} style={{ position: 'fixed', width: 40, height: 40, borderRadius: '50%', border: '1px solid rgba(var(--c-main-rgb),0.6)', pointerEvents: 'none', zIndex: 99999999, willChange: 'transform', top: 0, left: 0 }} />
            <div ref={innerRef} style={{ position: 'fixed', width: 5, height: 5, borderRadius: '50%', background: 'var(--c-main)', pointerEvents: 'none', zIndex: 99999999, willChange: 'transform', top: 0, left: 0 }} />
        </>
    );
}