import React, { useState, useEffect } from 'react';

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const LogoSimulator = ({ activeColor }) => {
  const [step, setStep] = useState(0);
  const [promptText, setPromptText] = useState('');
  const fullPrompt = 'Design a modern geometric logo for a digital agency...';
  const logs = [
    '[200 OK] Fetching semantic vectors...',
    '[Analyzing] brand_archetype: \'innovative\'',
    '[Drafting] Plotting coordinate paths...',
    '[Render] Applying brand colors...'
  ];

  useEffect(() => {
    let isMounted = true;
    const runSequence = async () => {
      while (isMounted) {
        setStep(0);
        setPromptText('');
        await sleep(800);
        for (let i = 0; i <= fullPrompt.length; i++) {
          if (!isMounted) return;
          setPromptText(fullPrompt.slice(0, i));
          await sleep(35);
        }
        await sleep(600);
        if (!isMounted) return; setStep(1);
        await sleep(1500);
        if (!isMounted) return; setStep(2);
        await sleep(1200);
        if (!isMounted) return; setStep(3);
        await sleep(3500);
      }
    };
    runSequence();
    return () => { isMounted = false; };
  }, []);

  return (
    <div style={{ background: '#0a0a0c', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 20, padding: 16, boxShadow: '0 10px 30px rgba(0,0,0,0.08), inset 0 1px 0 rgba(255,255,255,0.05)', height: 340, display: 'flex', flexDirection: 'column', maxWidth: '100%' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, background: 'rgba(255,255,255,0.03)', padding: '10px 14px', borderRadius: 10, border: '1px solid rgba(255,255,255,0.05)', marginBottom: 16, minHeight: 44 }}>
        <div style={{ color: activeColor, fontSize: 16, filter: `drop-shadow(0 0 6px ${activeColor}66)`, flexShrink: 0 }}>✦</div>
        <div style={{ color: 'rgba(255,255,255,0.8)', fontSize: 13, fontFamily: 'monospace', flex: 1, wordBreak: 'break-word', lineHeight: 1.4 }}>
          {promptText}
          <span style={{ display: 'inline-block', width: 6, height: 14, background: activeColor, marginLeft: 4, verticalAlign: 'middle', animation: 'blink 1s step-end infinite' }} />
        </div>
      </div>
      <div style={{ flex: 1, background: '#000', borderRadius: 12, border: '1px solid rgba(255,255,255,0.04)', position: 'relative', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ position: 'absolute', inset: 0, backgroundImage: 'radial-gradient(circle, rgba(255,255,255,0.15) 1px, transparent 1px)', backgroundSize: '20px 20px', opacity: step >= 1 && step < 3 ? 1 : 0, transition: 'opacity 0.5s ease' }} />
        <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 2, background: activeColor, filter: `drop-shadow(0 4px 8px ${activeColor})`, opacity: step >= 1 && step < 3 ? 0.8 : 0, transform: step >= 1 ? 'translateY(200px)' : 'translateY(-20px)', transition: 'transform 1.5s linear, opacity 0.3s' }} />
        <div style={{ position: 'relative', zIndex: 2, transform: step === 3 ? 'scale(1.15)' : 'scale(1)', transition: 'transform 0.8s cubic-bezier(0.34, 1.56, 0.64, 1)' }}>
          <svg width="100" height="100" viewBox="0 0 100 100" fill="none">
            <path d="M 50 15 L 85 35 L 50 55 L 15 35 Z" stroke={step >= 1 ? activeColor : 'transparent'} strokeWidth="2" strokeDasharray="200" strokeDashoffset={step >= 1 ? 0 : 200} fill={step >= 2 ? activeColor : 'transparent'} fillOpacity={step >= 2 ? 0.9 : 0} style={{ transition: 'stroke-dashoffset 1s ease-in-out, fill-opacity 0.6s ease' }} />
            <path d="M 15 35 L 50 55 L 50 90 L 15 70 Z" stroke={step >= 1 ? activeColor : 'transparent'} strokeWidth="2" strokeDasharray="200" strokeDashoffset={step >= 1 ? 0 : 200} fill={step >= 2 ? activeColor : 'transparent'} fillOpacity={step >= 2 ? 0.6 : 0} style={{ transition: 'stroke-dashoffset 1s ease-in-out 0.2s, fill-opacity 0.6s ease 0.2s' }} />
            <path d="M 85 35 L 85 70 L 50 90 L 50 55 Z" stroke={step >= 1 ? activeColor : 'transparent'} strokeWidth="2" strokeDasharray="200" strokeDashoffset={step >= 1 ? 0 : 200} fill={step >= 2 ? activeColor : 'transparent'} fillOpacity={step >= 2 ? 0.3 : 0} style={{ transition: 'stroke-dashoffset 1s ease-in-out 0.4s, fill-opacity 0.6s ease 0.4s' }} />
            <path d="M 50 35 L 54 46 L 65 46 L 56 53 L 59 64 L 50 58 L 41 64 L 44 53 L 35 46 L 46 46 Z" fill={step >= 3 ? '#fff' : 'transparent'} style={{ transformOrigin: '50% 50%', transform: step >= 3 ? 'scale(1) rotate(360deg)' : 'scale(0) rotate(0deg)', transition: 'all 0.8s cubic-bezier(0.34, 1.56, 0.64, 1) 0.3s' }} />
          </svg>
          <div style={{ position: 'absolute', top: '110%', left: '50%', transform: 'translateX(-50%)', color: '#fff', fontSize: 16, fontWeight: 400, opacity: step === 3 ? 1 : 0, transition: 'opacity 0.6s ease 0.5s', whiteSpace: 'nowrap', letterSpacing: '0.02em' }}>Aakaar Studio</div>
        </div>
      </div>
      <div style={{ height: 40, marginTop: 12, display: 'flex', flexDirection: 'column', justifyContent: 'center', overflow: 'hidden' }}>
        <div style={{ fontSize: 11, color: activeColor, fontFamily: 'monospace', opacity: 0.8, transition: 'color 0.4s' }}>
          {step === 0 && '> Waiting for input...'}
          {step === 1 && `> ${logs[1]}`}
          {step === 2 && `> ${logs[3]}`}
          {step === 3 && '> [✓] Brand Assets Generated Successfully.'}
        </div>
      </div>
    </div>
  );
};

export default LogoSimulator;