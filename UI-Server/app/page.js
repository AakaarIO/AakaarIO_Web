'use client';

import { useRouter } from 'next/navigation';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { PROMPTS, BOTTOM_IMG, HERO_IMG, THEME_SETS, hexToRgb, BRAND_THEMES } from "@/lib/data.js";
import PromptForm from '@/components/landing/forms/PromptForm';
import ThemeForm from '@/components/landing/forms/ThemeForm';
import { SpotlightCard, RippleBtn, RandomAnimatedButton, GlitchText } from '@/components/landing/ui/Button.js';
import { NoiseOverlay, Marquee } from '@/components/landing/ui/TextOverlays.js';
import LaunchSimulator from '@/components/landing/simulators/LaunchSimulator';
import LogoSimulator from '@/components/landing/simulators/LogoSimulator';
import Hero from '@/components/landing/sections/Hero';
import Features from '@/components/landing/sections/Features';
import Capabilities from '@/components/landing/sections/Capabilities';
import Stats from '@/components/landing/sections/Stats';
import { useWaitlistCounter } from '@/hooks/useWaitlistCounter';
import { useSmoothScroll } from '@/hooks/useSmoothScroll';
import { useScrollProgress } from '@/hooks/useScrollProgress';
import { useInView } from '@/hooks/useInView';
import { useParallax } from '@/hooks/useParallax';
import { useViewport } from '@/hooks/useViewport';
import { Reveal, SplitReveal } from '@/components/landing/ui/Reveal';
import { Counter, AnimatedBars, AnimatedCircle } from '@/components/landing/ui/DataViz';
import { SectionDivider } from '@/components/landing/sections/Divider.js';


const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// Using shared Reveal/SplitReveal from components/ui/Reveal

// PREMIUM CURSOR
function PremiumCursor() {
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

// Using shared Counter/AnimatedBars/AnimatedCircle from components/ui/DataViz

// ICONS
const Icons = {
  Lightning: () => <svg width="26" height="26" viewBox="0 0 24 24" fill="none"><path d="M13 3L4 14H12L11 21L20 10H12L13 3Z" stroke="var(--c-main)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="rgba(var(--c-main-rgb),0.15)" /></svg>,
  Database: () => <svg width="26" height="26" viewBox="0 0 24 24" fill="none"><rect x="4" y="4" width="16" height="6" rx="2" stroke="currentColor" strokeOpacity="0.5" strokeWidth="1.5" strokeLinecap="round" /><rect x="4" y="14" width="16" height="6" rx="2" stroke="currentColor" strokeOpacity="0.5" strokeWidth="1.5" strokeLinecap="round" /><path d="M8 7H12" stroke="var(--c-main)" strokeWidth="2" strokeLinecap="round" /><path d="M8 17H10" stroke="var(--c-main)" strokeWidth="2" strokeLinecap="round" /></svg>,
  Palette: () => <svg width="26" height="26" viewBox="0 0 24 24" fill="none"><path d="M12 22C17.5228 22 22 17.5228 22 12C22 6.47715 17.5228 2 12 2C6.47715 2 2 6.47715 2 12C2 13.8242 2.50153 15.5262 3.36647 16.966C3.90487 17.8621 4.25624 18.9164 4.14811 20.0076L4.01633 21.3364C3.96349 21.8692 4.41703 22.3023 4.9515 22.2222L6.15579 22.0415C7.26978 21.8744 8.4116 22.1264 9.38072 22.7161L9.61081 22.8561C10.3541 23.3085 11.1648 23.6335 12 23.8055V22Z" stroke="currentColor" strokeOpacity="0.5" strokeWidth="1.5" /><circle cx="8" cy="10" r="1.5" fill="var(--c-main)" /><circle cx="12" cy="7" r="1.5" fill="var(--c-dark)" /><circle cx="16" cy="11" r="1.5" fill="var(--c-light)" /></svg>,
  Chart: () => <svg width="26" height="26" viewBox="0 0 24 24" fill="none"><path d="M3 20H21" stroke="currentColor" strokeOpacity="0.5" strokeWidth="1.5" strokeLinecap="round" /><rect x="5" y="12" width="4" height="8" rx="1" fill="var(--c-light)" /><rect x="11" y="6" width="4" height="14" rx="1" fill="var(--c-main)" /><rect x="17" y="10" width="4" height="10" rx="1" fill="var(--c-dark)" /></svg>,
  Search: () => <svg width="26" height="26" viewBox="0 0 24 24" fill="none"><circle cx="11" cy="11" r="7" stroke="currentColor" strokeOpacity="0.5" strokeWidth="1.5" /><path d="M20 20L16 16" stroke="currentColor" strokeOpacity="0.5" strokeWidth="1.5" strokeLinecap="round" /><path d="M10 8L12 10L14 8" stroke="var(--c-main)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>,
  Rocket: () => <svg width="26" height="26" viewBox="0 0 24 24" fill="none"><path d="M4 14C4 14 5.5 14.5 6 15.5C6.5 16.5 6.5 19 6.5 19C6.5 19 8.5 18 9.5 17.5C10.5 17 11.5 17 11.5 17" stroke="currentColor" strokeOpacity="0.5" strokeWidth="1.5" strokeLinecap="round" /><path d="M13.5 4.5L19.5 10.5M10 14L14 10" stroke="currentColor" strokeOpacity="0.5" strokeWidth="1.5" strokeLinecap="round" /><path d="M21 3C21 3 19 3 15 5C11 7 8 10 8 10C8 10 6 11 4.5 11.5C3 12 3 13 3 13C3 13 5.5 14 7 15.5C8.5 17 10 19 10 19C10 19 11 19 11.5 17.5C12 16 13 14 13 14C13 14 16 11 18 7C20 3 21 3 21 3Z" stroke="var(--c-main)" strokeWidth="1.5" fill="rgba(var(--c-main-rgb),0.1)" strokeLinecap="round" strokeLinejoin="round" /></svg>
};

function IconDiscord() { return <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M20.317 4.37a19.791 19.791 0 00-4.885-1.515.074.074 0 00-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 00-5.487 0 12.64 12.64 0 00-.617-1.25.077.077 0 00-.079-.037A19.736 19.736 0 003.677 4.37a.07.07 0 00-.032.027C.533 9.046-.32 13.58.099 18.057c.001.025.015.048.035.063a19.9 19.9 0 005.993 3.03.078.078 0 00.084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 00-.041-.106 13.107 13.107 0 01-1.872-.892.077.077 0 01-.008-.128 10.2 10.2 0 00.372-.292.074.074 0 01.077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 01.078.01c.12.098.246.198.373.292a.077.077 0 01-.006.127 12.299 12.299 0 01-1.873.892.077.077 0 00-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 00.084.028 19.839 19.839 0 006.002-3.03.077.077 0 00.032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 00-.031-.03z" /></svg>; }

function IconLinkedIn() { return <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 01-2.063-2.065 2.064 2.064 0 112.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.454C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.225 0z" /></svg>; }

function IconX() { return <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-4.714-6.231-5.401 6.231H2.744l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" /></svg>; }

function IconInstagram() { return <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838a6.162 6.162 0 100 12.324 6.162 6.162 0 000-12.324zM12 16a4 4 0 110-8 4 4 0 010 8zm6.406-11.845a1.44 1.44 0 100 2.881 1.44 1.44 0 000-2.881z" /></svg>; }

// MODALS & FAQ
function EarlyAccessModal({ isOpen, onClose }) {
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
          setStatus({ type: 'error', message: 'Waitlist signup is not configured yet.' });
          setIsSubmitting(false);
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
      style={{ position: 'fixed', inset: 0, zIndex: 999999, background: 'rgba(0,0,0,0.82)', backdropFilter: 'blur(18px)', WebkitBackdropFilter: 'blur(18px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px', animation: 'modalOverlayIn 0.35s cubic-bezier(0.16,1,0.3,1)' }}>
      <div style={{ position: 'relative', width: '100%', maxWidth: 460, background: 'linear-gradient(150deg,#121212 0%,#0c0c0c 100%)', border: '1px solid rgba(var(--c-main-rgb),0.2)', borderRadius: 28, padding: '44px 40px', boxShadow: '0 50px 140px rgba(0,0,0,0.9),inset 0 1px 0 rgba(255,255,255,0.06)', animation: 'modalBoxIn 0.5s cubic-bezier(0.16,1,0.3,1)', fontFamily: "'Syne', sans-serif" }}>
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
                <input type="email" placeholder="your@email.com" value={emailValue} onChange={(e) => { setEmailValue(e.target.value); if (status.type === 'error') setStatus({ type: null, message: '' }); }} style={{ width: '100%', padding: '14px 18px', background: 'rgba(255,255,255,0.04)', border: `1px solid ${status.type === 'error' ? 'rgba(255,95,86,0.5)' : 'rgba(var(--c-main-rgb),0.18)'}`, borderRadius: 12, fontSize: 14, color: '#fff', outline: 'none', fontFamily: "'Syne', sans-serif", boxSizing: 'border-box', transition: 'border-color 0.3s,box-shadow 0.3s' }} onFocus={(e) => { e.target.style.borderColor = status.type === 'error' ? 'rgba(255,95,86,0.8)' : 'rgba(var(--c-main-rgb),0.5)'; e.target.style.boxShadow = `0 0 0 3px ${status.type === 'error' ? 'rgba(255,95,86,0.1)' : 'rgba(var(--c-main-rgb),0.08)'}`; }} onBlur={(e) => { e.target.style.borderColor = status.type === 'error' ? 'rgba(255,95,86,0.5)' : 'rgba(var(--c-main-rgb),0.18)'; e.target.style.boxShadow = 'none'; }} />
                {status.type === 'error' && (
                  <div style={{ color: '#FF5F56', fontSize: 13, textAlign: 'center', background: 'rgba(255,95,86,0.05)', padding: '10px', borderRadius: 8, border: '1px solid rgba(255,95,86,0.2)' }}>{status.message}</div>
                )}
                <button onClick={handleSaveEmail} disabled={isSubmitting} style={{ width: '100%', padding: '14px', background: 'linear-gradient(90deg,var(--c-main),var(--c-dark))', border: 'none', borderRadius: 12, color: '#fff', fontSize: 14, fontWeight: 600, letterSpacing: '0.02em', fontFamily: "'Syne', sans-serif", cursor: isSubmitting ? 'not-allowed' : 'pointer', transition: 'transform 0.3s,box-shadow 0.3s', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, opacity: isSubmitting ? 0.7 : 1 }} onMouseEnter={(e) => { if (!isSubmitting) { e.currentTarget.style.transform = 'translateY(-2px)'; e.currentTarget.style.boxShadow = '0 14px 40px rgba(var(--c-main-rgb),0.38)'; } }} onMouseLeave={(e) => { e.currentTarget.style.transform = ''; e.currentTarget.style.boxShadow = ''; }}>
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

function FAQItem({ q, a, index, isOpen, onToggle }) {
  return (
    <Reveal delay={0.06 * index}>
      <div onClick={onToggle} style={{ borderRadius: 20, border: '1px solid ' + (isOpen ? 'rgba(var(--c-main-rgb),0.4)' : 'rgba(255,255,255,0.05)'), background: isOpen ? 'rgba(var(--c-main-rgb),0.05)' : '#0e0e0e', padding: '24px 28px', cursor: 'pointer', transition: 'all 0.45s cubic-bezier(.22,1,.36,1)', marginBottom: 12, boxShadow: isOpen ? '0 12px 48px rgba(var(--c-main-rgb),0.12)' : '0 2px 16px rgba(0,0,0,0.4)' }} onMouseEnter={(e) => { if (!isOpen) e.currentTarget.style.borderColor = 'rgba(255,255,255,0.15)'; }} onMouseLeave={(e) => { if (!isOpen) e.currentTarget.style.borderColor = 'rgba(255,255,255,0.05)'; }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}>
          <span style={{ fontWeight: 600, color: '#fff', letterSpacing: '-0.01em', lineHeight: 1.4, fontSize: 18 }}>{q}</span>
          <div style={{ width: 36, height: 36, borderRadius: 10, background: isOpen ? 'linear-gradient(135deg,var(--c-main),var(--c-dark))' : 'rgba(var(--c-main-rgb),0.08)', border: '1px solid ' + (isOpen ? 'transparent' : 'rgba(var(--c-main-rgb),0.2)'), display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, transition: 'all 0.4s cubic-bezier(.22,1,.36,1)', transform: isOpen ? 'rotate(45deg)' : 'rotate(0deg)' }}>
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

export default function HomePage() {

  // The landing page locks the viewport. Scoped to this route so the editor
  // and dashboard keep their normal scrolling.
  useEffect(() => {
    document.documentElement.classList.add('landing-locked');
    document.body.classList.add('landing-locked', 'landing-root');
    return () => {
      document.documentElement.classList.remove('landing-locked');
      document.body.classList.remove('landing-locked', 'landing-root');
    };
  }, []);
  const [typed, setTyped] = useState('');
  const [promptIdx, setPromptIdx] = useState(0);
  const [activeFeature, setActiveFeature] = useState(0);
  const [activeThemeIdx, setActiveThemeIdx] = useState(0);
  const [showTop, setShowTop] = useState(false);
  const [navScrolled, setNavScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const router = useRouter();
  const [modalOpen, setModalOpen] = useState(false);
  const [openFaqIndex, setOpenFaqIndex] = useState(null);
  const [brandIdx, setBrandIdx] = useState(0);
  const [isGeneratingBrand, setIsGeneratingBrand] = useState(false);

  useEffect(() => {
    const brand = BRAND_THEMES[brandIdx];
    const rootStyle = document.documentElement.style;
    rootStyle.setProperty('--c-dark', brand.colors[3]);
    rootStyle.setProperty('--c-main', brand.colors[4]);
    rootStyle.setProperty('--c-light', brand.colors[5]);
    rootStyle.setProperty('--c-dark-rgb', hexToRgb(brand.colors[3]));
    rootStyle.setProperty('--c-main-rgb', hexToRgb(brand.colors[4]));
    rootStyle.setProperty('--c-light-rgb', hexToRgb(brand.colors[5]));
  }, [brandIdx]);

  const activeWaitlistCount = useWaitlistCounter();
  const { wrapRef, currentY, targetY } = useSmoothScroll(0.068);
  const scrollProgress = useScrollProgress(currentY);
  const { w } = useViewport();
  const isMobile = w < 640;
  const isTablet = w < 1024;

  const heroImgRef = useParallax(0.16, currentY);
  const orb1Ref = useParallax(0.07, currentY);
  const orb2Ref = useParallax(-0.05, currentY);

  const heroRef = useRef(null);
  const xrayGridRef = useRef(null);   // hero x-ray grid overlay (Hero.js)

  useEffect(() => {
    const interval = setInterval(() => { setActiveThemeIdx((prev) => (prev + 1) % THEME_SETS.length); }, 4500);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    let raf;
    const tick = () => {
      const y = currentY.current;
      setShowTop(y > 500);
      setNavScrolled(y > 60);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [currentY]);

  useEffect(() => {
    let i = 0;
    setTyped('');
    const full = PROMPTS[promptIdx];
    const iv = setInterval(() => {
      if (i <= full.length) { setTyped(full.slice(0, i)); i++; }
      else { clearInterval(iv); setTimeout(() => setPromptIdx((p) => (p + 1) % PROMPTS.length), 2600); }
    }, 48);
    return () => clearInterval(iv);
  }, [promptIdx]);

  useEffect(() => {
    if (menuOpen) document.body.style.overflow = 'hidden';
    else document.body.style.overflow = 'auto';
    return () => { document.body.style.overflow = 'auto'; };
  }, [menuOpen]);

  const handleGenerateBrand = () => {
    if (isGeneratingBrand) return;
    setIsGeneratingBrand(true);
    let count = 0;
    const interval = setInterval(() => {
      setBrandIdx(Math.floor(Math.random() * BRAND_THEMES.length));
      count++;
      if (count > 6) {
        clearInterval(interval);
        setBrandIdx((prev) => (prev + 1) % BRAND_THEMES.length);
        setIsGeneratingBrand(false);
      }
    }, 150);
  };

  const features = [
    { tabLabel: 'Generate', tag: 'USER-FRIENDLY EDITING', title: 'Generate', desc: 'Tell us what you do in a single sentence. Aakaario handles the restâ€”creating your website layout, writing the text, and even setting up your customer database.', preview: <PromptForm /> },
    { tabLabel: 'Customize', tag: 'EASY TO EDIT', title: 'Customize', desc: 'No coding needed. Just click on anything you want to change. Easily swap images, edit text, or add new sections to match your exact brand.', preview: <ThemeForm /> },
    { tabLabel: 'Launch', tag: 'GO LIVE INSTANTLY', title: 'Launch', desc: 'Stop worrying about hosting servers or buying complicated domains. Click one button, and your website is live and secure for the world to see.', preview: <LaunchSimulator /> },
  ];

  const marqueeItems = ['Save Time', 'Stop Overpaying', 'Everything In One Place', 'No Coding Needed', 'Grow Your Business', 'Fast Hosting Included', 'Simple Setup'];
  const marqueeItems2 = ['Websites', 'Online Stores', 'Portfolios', 'Landing Pages', 'Customer Forms', 'Analytics', 'Custom Domains', 'SEO Ready'];

  const brandCols = isMobile ? '1fr' : '1fr 1.2fr';
  const currentBrand = BRAND_THEMES[brandIdx];

  const socialBtnStyle = { width: 36, height: 36, borderRadius: 50, background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(255,255,255,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'rgba(255,255,255,0.65)', transition: 'all 0.3s cubic-bezier(.22,1,.36,1)', cursor: 'pointer' };
  const socialHoverOn = (e) => { e.currentTarget.style.background = 'rgba(var(--c-main-rgb),0.15)'; e.currentTarget.style.borderColor = 'rgba(var(--c-main-rgb),0.4)'; e.currentTarget.style.color = 'var(--c-main)'; e.currentTarget.style.transform = 'translateY(-2px)'; };
  const socialHoverOff = (e) => { e.currentTarget.style.background = 'rgba(255,255,255,0.07)'; e.currentTarget.style.borderColor = 'rgba(255,255,255,0.1)'; e.currentTarget.style.color = 'rgba(255,255,255,0.65)'; e.currentTarget.style.transform = ''; };

  // Nav links: the page uses a transform-driven smooth scroll, so anchor
  // navigation has to move targetY instead of calling scrollIntoView.
  const NAV_LINKS = [
    { label: 'Templates', id: 'templates' },
    { label: 'FAQs', id: 'faqs' },
    { label: 'Features', id: 'features' },
    { label: 'About us', id: 'about' },
  ];
  const targetYRef = targetY;
  const scrollToId = (id) => {
    const el = typeof document !== 'undefined' ? document.getElementById(id) : null;
    if (!el) return;
    const top = el.getBoundingClientRect().top + currentY.current - 110;
    const max = Math.max(0, document.body.scrollHeight - window.innerHeight);
    targetYRef.current = Math.max(0, Math.min(top, max));
    setMenuOpen(false);
  };
  const navLinkStyle = { fontSize: 13.5, color: 'rgba(255,255,255,0.72)', background: 'transparent', border: 'none', padding: '6px 4px', cursor: 'pointer', fontFamily: 'inherit', letterSpacing: '0.01em', whiteSpace: 'nowrap', transition: 'color 0.25s' };
  const navLinkOn = (e) => { e.currentTarget.style.color = '#fff'; };
  const navLinkOff = (e) => { e.currentTarget.style.color = 'rgba(255,255,255,0.72)'; };

  return (
    <div style={{ fontFamily: "'Syne', sans-serif", background: '#09090b' }}>
      <PremiumCursor />
      <EarlyAccessModal isOpen={modalOpen} onClose={() => setModalOpen(false)} />
      <div style={{ position: 'fixed', top: 0, left: 0, right: 0, height: 3, zIndex: 9999, background: 'rgba(var(--c-main-rgb),0.08)' }}>
        <div style={{ height: '100%', width: scrollProgress + '%', background: 'linear-gradient(90deg,var(--c-dark),var(--c-main),var(--c-light))', backgroundSize: '200% 100%', animation: 'progressBar 2s linear infinite', transition: 'width 0.12s linear', boxShadow: '0 0 12px rgba(var(--c-main-rgb),0.7)' }} />
      </div>
      <div style={{ position: 'fixed', top: 16, left: 0, right: 0, zIndex: 10000, display: 'flex', justifyContent: 'center', padding: '0 20px', animation: 'navSlideDown 0.8s cubic-bezier(0.16,1,0.3,1) 0.2s both' }}>
        {/* Same glass + gloss recipe as the hero prompt box */}
        <nav style={{ position: 'relative', overflow: 'hidden', borderRadius: 999, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: isMobile ? '10px 10px 10px 18px' : '8px 8px 8px 22px', width: '100%', maxWidth: 900, background: navScrolled ? 'linear-gradient(155deg, rgba(255,255,255,0.10) 0%, rgba(255,255,255,0.035) 30%, rgba(24,15,10,0.60) 62%, rgba(12,9,9,0.68) 100%)' : 'linear-gradient(155deg, rgba(255,255,255,0.11) 0%, rgba(255,255,255,0.04) 30%, rgba(30,18,12,0.30) 62%, rgba(14,10,10,0.38) 100%)', backdropFilter: 'blur(26px) saturate(175%)', WebkitBackdropFilter: 'blur(26px) saturate(175%)', border: '1.5px solid rgba(255,150,60,0.55)', boxShadow: navScrolled ? '0 24px 60px rgba(0,0,0,0.5), 0 0 50px rgba(var(--c-main-rgb),0.14), inset 0 1px 0 rgba(255,255,255,0.30), inset 0 -14px 40px rgba(var(--c-main-rgb),0.06)' : '0 14px 44px rgba(0,0,0,0.35), 0 0 50px rgba(var(--c-main-rgb),0.12), inset 0 1px 0 rgba(255,255,255,0.30), inset 0 -14px 40px rgba(var(--c-main-rgb),0.06)', transition: 'background 0.5s cubic-bezier(.22,1,.36,1), box-shadow 0.5s cubic-bezier(.22,1,.36,1)' }}>
          {/* Gloss 1 — top sheen */}
          <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: '52%', background: 'linear-gradient(180deg, rgba(255,255,255,0.13) 0%, rgba(255,255,255,0.045) 45%, transparent 100%)', pointerEvents: 'none', zIndex: 0 }} />
          {/* Gloss 2 — hairline specular edge */}
          <div style={{ position: 'absolute', top: 0, left: '8%', right: '8%', height: 1, background: 'linear-gradient(90deg, transparent, rgba(255,255,255,0.55), transparent)', pointerEvents: 'none', zIndex: 1 }} />
          {/* Gloss 3 — diagonal reflection streak */}
          <div style={{ position: 'absolute', top: '-60%', left: '-12%', width: '30%', height: '220%', transform: 'rotate(18deg)', background: 'linear-gradient(90deg, transparent, rgba(255,255,255,0.07), transparent)', filter: 'blur(12px)', pointerEvents: 'none', zIndex: 0 }} />
          {/* Gloss 4 — warm glow from the lower edge */}
          <div style={{ position: 'absolute', inset: 0, background: 'radial-gradient(ellipse 95% 85% at 72% 135%, rgba(var(--c-main-rgb),0.20) 0%, rgba(204,86,0,0.09) 42%, transparent 85%)', pointerEvents: 'none', zIndex: 0 }} />

          {/* Logo */}
          <a href="#" style={{ position: 'relative', zIndex: 2, display: 'flex', alignItems: 'center', textDecoration: 'none', flexShrink: 0 }}>
            <img src="/assets/logo.svg" alt="Aakaar.io" style={{ display: 'block', width: isMobile ? 126 : 134, height: 'auto' }} />
          </a>
          {!isMobile ? (
            <>
              {/* Section links â€” centered */}
              <div style={{ position: 'relative', zIndex: 2, display: 'flex', alignItems: 'center', gap: 30 }}>
                {NAV_LINKS.map((link) => (
                  <button key={link.id} style={navLinkStyle} onMouseEnter={navLinkOn} onMouseLeave={navLinkOff} onClick={() => scrollToId(link.id)}>{link.label}</button>
                ))}
              </div>
              {/* Log in â€” right */}
              <div style={{ position: 'relative', zIndex: 2, display: 'flex', alignItems: 'center', gap: 12 }}>
                <RippleBtn className="cta-btn" style={{ fontSize: 13.5, padding: '10px 26px', borderRadius: 999, fontWeight: 500 }} onClick={() => router.push('/login')}>Log in</RippleBtn>
              </div>
            </>
          ) : (
            <button onClick={() => setMenuOpen((o) => !o)} style={{ position: 'relative', zIndex: 2, padding: 8, background: 'rgba(255,255,255,0.05)', border: 'none', borderRadius: 999 }}>
              {menuOpen ? <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.9)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg> : <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.9)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="3" y1="6" x2="21" y2="6" /><line x1="3" y1="12" x2="21" y2="12" /><line x1="3" y1="18" x2="21" y2="18" /></svg>}
            </button>
          )}
        </nav>
        {isMobile && menuOpen && (
          <div style={{ position: 'absolute', top: 'calc(100% + 12px)', left: 16, right: 16, background: 'rgba(17,24,39,0.97)', backdropFilter: 'blur(24px)', borderRadius: 24, border: '1px solid rgba(107,114,128,0.3)', padding: '10px', boxShadow: '0 24px 70px rgba(0,0,0,0.7)', animation: 'mobileMenuIn 0.35s cubic-bezier(0.34,1.56,0.64,1) both' }}>
            <div style={{ padding: '4px 10px 6px' }}>
              {NAV_LINKS.map((link) => (
                <button key={link.id} onClick={() => scrollToId(link.id)} style={{ display: 'block', width: '100%', textAlign: 'left', padding: '14px 6px', background: 'transparent', border: 'none', borderBottom: '1px solid rgba(255,255,255,0.07)', color: 'rgba(255,255,255,0.85)', fontSize: 15, fontFamily: 'inherit', cursor: 'pointer' }}>{link.label}</button>
              ))}
              <RippleBtn className="cta-btn" style={{ width: '100%', fontSize: 15, padding: '16px 0', borderRadius: 999, fontWeight: 500, marginTop: 14 }} onClick={() => router.push('/login')}>Log in</RippleBtn>
            </div>
          </div>
        )}
      </div>
      <div ref={wrapRef} style={{ position: 'fixed', top: 0, left: 0, right: 0, willChange: 'transform', width: '100%' }}>
        <div style={{ minHeight: '100vh', overflowX: 'hidden', background: '#09090b', color: '#fff', width: '100%' }}>
          {/* The full hero lives in components/landing/sections/Hero.js —
              headline, waitlist counter, prompt box and the rotating
              showcase cards. page.js previously inlined a shorter variant. */}
          <Hero
            isMobile={isMobile}
            activeWaitlistCount={activeWaitlistCount}
            typed={typed}
            activeThemeIdx={activeThemeIdx}
            setModalOpen={setModalOpen}
            heroRef={heroRef}
            heroImgRef={heroImgRef}
            xrayGridRef={xrayGridRef}
            orb1Ref={orb1Ref}
            orb2Ref={orb2Ref}
          />
          <div id="features">
            <Features isMobile={isMobile} isTablet={isTablet} activeFeature={activeFeature} setActiveFeature={setActiveFeature} setModalOpen={setModalOpen} />
          </div>
          <Capabilities isMobile={isMobile} />
          <Stats isMobile={isMobile} setModalOpen={setModalOpen} />
          <SectionDivider type="valley" glow={false} height={60} />

        </div>
      </div>
    </div>
  );
}
