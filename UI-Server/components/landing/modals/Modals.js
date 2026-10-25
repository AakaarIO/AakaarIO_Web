// Modal components
// This file will contain:
// - EarlyAccessModal: Modal for early access signup with email collection
// - FAQItem: Expandable FAQ item component

import React, { useState, useEffect, useRef } from 'react';
import { Reveal, SplitReveal } from '../ui/Reveal.js'
import { NoiseOverlay } from '../ui/TextOverlays.js'


export function EarlyAccessModal({ isOpen, onClose }) {
    const overlayRef = useRef(null);
    const [emailValue, setEmailValue] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [status, setStatus] = useState({ type: null, message: '' });

    useEffect(() => {
        const handleKey = (e) => { if (e.key === 'Escape') onClose(); };
        if (isOpen) window.addEventListener('keydown', handleKey);
        return () => window.removeEventListener('keydown', handleKey);
    }, [isOpen, onClose]);

    useEffect(() => {
        if (!isOpen) {
            setEmailValue('');
            setStatus({ type: null, message: '' });
        }
    }, [isOpen]);

    const handleSaveEmail = async () => {
        if (!emailValue) return;
        const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
        if (!emailRegex.test(emailValue)) {
            setStatus({ type: 'error', message: 'Please enter a valid email address' });
            return;
        }
        setIsSubmitting(true);
        setStatus({ type: null, message: '' });
        try {
            const signupUrl = process.env.NEXT_PUBLIC_WAITLIST_SIGNUP_URL;
            if (!signupUrl) {
                // Waitlist backend not configured — tell the user plainly
                // instead of firing a fetch at an empty URL.
                setStatus({ type: 'error', message: 'Waitlist signup is not configured yet.' });
                setIsSubmitting?.(false);
                return;
            }
            const response = await fetch(signupUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email: emailValue }),
            });
            const data = await response.json();
            if (response.ok) {
                setStatus({ type: 'success', message: data.message || 'You have been added to the waitlist.' });
                setTimeout(() => { onClose(); }, 3500);
            } else {
                setStatus({ type: 'error', message: data.error || 'Failed to register.' });
            }
        } catch (error) {
            console.error('Failed to connect to the server:', error);
            setStatus({ type: 'error', message: 'Failed to connect to the server.' });
        } finally {
            setIsSubmitting(false);
        }
    };

    if (!isOpen) return null;

    return (
        <div ref={overlayRef} onClick={(e) => { if (e.target === overlayRef.current) onClose(); }}
            style={{
                position: 'fixed', inset: 0, zIndex: 999999,
                background: 'rgba(0,0,0,0.82)',
                backdropFilter: 'blur(18px)', WebkitBackdropFilter: 'blur(18px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px', animation: 'modalOverlayIn 0.35s cubic-bezier(0.16,1,0.3,1)'
            }}>
            <div style={{ position: 'relative', width: '100%', maxWidth: 460, background: 'linear-gradient(150deg,#121212 0%,#0c0c0c 100%)', border: '1px solid rgba(var(--c-main-rgb),0.2)', borderRadius: 28, padding: '44px 40px', boxShadow: '0 50px 140px rgba(0,0,0,0.9),inset 0 1px 0 rgba(255,255,255,0.06)', animation: 'modalBoxIn 0.5s cubic-bezier(0.16,1,0.3,1)', fontFamily: "'Plus Jakarta Sans', sans-serif" }}>
                <NoiseOverlay opacity={0.03} />
                <div style={{ position: 'absolute', top: -80, right: -60, width: 260, height: 260, borderRadius: '50%', background: 'radial-gradient(circle,rgba(var(--c-main-rgb),0.1) 0%,transparent 70%)', pointerEvents: 'none', zIndex: 0 }} />
                <button onClick={onClose} style={{ position: 'absolute', top: 18, right: 18, width: 32, height: 32, borderRadius: '50%', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.08)', color: 'rgba(255,255,255,0.4)', fontSize: 14, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', transition: 'all 0.3s', zIndex: 2 }} onMouseEnter={(e) => { e.currentTarget.style.background = 'rgba(var(--c-main-rgb),0.12)'; e.currentTarget.style.color = 'var(--c-main)'; }} onMouseLeave={(e) => { e.currentTarget.style.background = 'rgba(255,255,255,0.05)'; e.currentTarget.style.color = 'rgba(255,255,255,0.4)'; }}>✕</button>
                <div style={{ position: 'relative', zIndex: 2 }}>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, background: 'rgba(var(--c-main-rgb),0.08)', border: '1px solid rgba(var(--c-main-rgb),0.2)', borderRadius: 999, padding: '5px 14px', fontSize: 11, color: 'var(--c-main)', marginBottom: 28, letterSpacing: '0.1em', textTransform: 'uppercase', fontWeight: 600 }}>
                        <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--c-main)', display: 'inline-block', animation: 'pulseGlow 2s ease infinite' }} />
                        Early Access
                    </div>
                    <h2 style={{ fontSize: 32, fontWeight: 400, color: '#fff', marginBottom: 12, letterSpacing: '-1px', lineHeight: 1.1 }}>
                        Join the <span style={{ background: 'linear-gradient(130deg,var(--c-main),var(--c-dark))', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', backgroundClip: 'text' }}>revolution</span>
                    </h2>
                    <p style={{ color: 'rgba(255,255,255,0.5)', fontSize: 14, marginBottom: 32, lineHeight: 1.6, fontWeight: 400 }}>
                        Stop stitching together hosting, databases, and frameworks. Vibe code your entire startup with Aakaar.
                    </p>
                    {status.type === 'success' ? (
                        <div style={{ textAlign: 'center', padding: '20px 0', animation: 'scaleIn 0.5s cubic-bezier(0.16,1,0.3,1) both' }}>
                            <div style={{ width: 64, height: 64, borderRadius: '50%', background: 'rgba(74,222,128,0.1)', color: '#4ADE80', fontSize: 28, display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px', border: '2px solid rgba(74,222,128,0.4)', animation: 'pulseGlow 2s infinite' }}>✓</div>
                            <h3 style={{ color: '#fff', fontSize: 24, fontWeight: 400, margin: '0 0 8px 0' }}>You're in!</h3>
                            <p style={{ color: 'rgba(255,255,255,0.6)', fontSize: 14, margin: 0 }}>{status.message}</p>
                        </div>
                    ) : (
                        <>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                                <input type="email" placeholder="your@email.com" value={emailValue} onChange={(e) => { setEmailValue(e.target.value); if (status.type === 'error') setStatus({ type: null, message: '' }); }} style={{ width: '100%', padding: '14px 18px', background: 'rgba(255,255,255,0.04)', border: `1px solid ${status.type === 'error' ? 'rgba(255,95,86,0.5)' : 'rgba(var(--c-main-rgb),0.18)'}`, borderRadius: 12, fontSize: 14, color: '#fff', outline: 'none', fontFamily: "'Plus Jakarta Sans', sans-serif", boxSizing: 'border-box', transition: 'border-color 0.3s,box-shadow 0.3s' }} onFocus={(e) => { e.target.style.borderColor = status.type === 'error' ? 'rgba(255,95,86,0.8)' : 'rgba(var(--c-main-rgb),0.5)'; e.target.style.boxShadow = `0 0 0 3px ${status.type === 'error' ? 'rgba(255,95,86,0.1)' : 'rgba(var(--c-main-rgb),0.08)'}`; }} onBlur={(e) => { e.target.style.borderColor = status.type === 'error' ? 'rgba(255,95,86,0.5)' : 'rgba(var(--c-main-rgb),0.18)'; e.target.style.boxShadow = 'none'; }} />
                                {status.type === 'error' && (
                                    <div style={{ color: '#FF5F56', fontSize: 13, textAlign: 'center', background: 'rgba(255,95,86,0.05)', padding: '10px', borderRadius: 8, border: '1px solid rgba(255,95,86,0.2)' }}>{status.message}</div>
                                )}
                                <button onClick={handleSaveEmail} disabled={isSubmitting} style={{ width: '100%', padding: '14px', background: 'linear-gradient(90deg,var(--c-main),var(--c-dark))', border: 'none', borderRadius: 12, color: '#fff', fontSize: 14, fontWeight: 600, letterSpacing: '0.02em', fontFamily: "'Plus Jakarta Sans', sans-serif", cursor: isSubmitting ? 'not-allowed' : 'pointer', transition: 'transform 0.3s,box-shadow 0.3s', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, opacity: isSubmitting ? 0.7 : 1 }} onMouseEnter={(e) => { if (!isSubmitting) { e.currentTarget.style.transform = 'translateY(-2px)'; e.currentTarget.style.boxShadow = '0 14px 40px rgba(var(--c-main-rgb),0.38)'; } }} onMouseLeave={(e) => { e.currentTarget.style.transform = ''; e.currentTarget.style.boxShadow = ''; }}>
                                    {isSubmitting ? 'Saving...' : 'Request Early Access →'}
                                </button>
                            </div>
                            <p style={{ color: 'rgba(255,255,255,0.3)', fontSize: 12, textAlign: 'center', marginTop: 20, fontWeight: 500 }}>🔒 No spam. Unsubscribe anytime.</p>
                        </>
                    )}
                </div>
            </div>
        </div>
    );
}

export function FAQItem({ q, a, index, isOpen, onToggle }) {
    return (
        <Reveal delay={0.06 * index}>
            <div onClick={onToggle} style={{ background: 'transparent', padding: '24px 28px', cursor: 'pointer', transition: 'all 0.45s cubic-bezier(.22,1,.36,1)', marginBottom: 12, boxShadow: isOpen ? '0 12px 48px rgba(var(--c-main-rgb),0.08)' : '0 2px 12px rgba(0,0,0,0.12)' }} onMouseEnter={(e) => { if (!isOpen) e.currentTarget.style.borderColor = 'rgba(255,255,255,0.2)'; }} onMouseLeave={(e) => { if (!isOpen) e.currentTarget.style.borderColor = 'rgba(255,255,255,0.12)'; }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}>
                    <span style={{ fontWeight: 600, color: '#fff', letterSpacing: '-0.01em', lineHeight: 1.4, fontSize: 18 }}>{q}</span>
                    <div style={{
                        width: 36, height: 36, borderRadius: 10,
                        background: isOpen ? 'linear-gradient(135deg,var(--c-main),var(--c-dark))' : 'rgba(var(--c-main-rgb),0.08)',
                        border: '1px solid ' + (isOpen ? 'transparent' : 'rgba(var(--c-main-rgb),0.2)'), display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, transition: 'all 0.4s cubic-bezier(.22,1,.36,1)', transform: isOpen ? 'rotate(45deg)' : 'rotate(0deg)'
                    }}>
                        <span style={{ color: isOpen ? '#fff' : 'var(--c-main)', fontSize: 20, lineHeight: 1, display: 'block', marginTop: -2 }}>+</span>
                    </div>
                </div>
                <div style={{ overflow: 'hidden', maxHeight: isOpen ? '400px' : '0px', transition: 'max-height 0.5s cubic-bezier(.22,1,.36,1)', opacity: isOpen ? 1 : 0 }}>
                    <p style={{ color: 'rgba(255,255,255,0.5)', fontSize: 14, lineHeight: 1.8, fontWeight: 400, marginTop: 16, paddingRight: 52 }}>{a}</p>
                </div>
            </div>
        </Reveal>
    );
}

