import React, { useState, useEffect } from 'react';

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const LaunchSimulator = () => {
  const [step, setStep] = useState(0);

  useEffect(() => {
    let isMounted = true;
    const runSequence = async () => {
      while (isMounted) {
        setStep(0);
        await sleep(800);
        if (!isMounted) return; setStep(1); await sleep(800);
        if (!isMounted) return; setStep(2); await sleep(800);
        if (!isMounted) return; setStep(3); await sleep(800);
        if (!isMounted) return; setStep(4);
        await sleep(3500);
      }
    };
    runSequence();
    return () => { isMounted = false; };
  }, []);

  const items = [
    { label: 'Provisioning Global Edge Server', doneText: 'Active', icon: '⚡' },
    { label: 'Connecting Custom Domain', doneText: 'Linked', icon: '🔗' },
    { label: 'Generating SSL Certificate', doneText: 'Secured', icon: '🔒' },
  ];

  return (
    <div style={{ background: '#161616', border: '0.1px solid #fff', borderRadius: 12, padding: '28px', position: 'relative', overflow: 'hidden', boxShadow: '0 24px 60px rgba(0,0,0,0.6)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, background: '#1E1E1E', padding: '10px 16px', borderRadius: 8, marginBottom: 24, border: '1px solid rgba(255,255,255,0.1)' }}>
        <div style={{ display: 'flex', gap: 6 }}>
          <div style={{ width: 10, height: 10, borderRadius: '50%', background: '#FF5F56' }} />
          <div style={{ width: 10, height: 10, borderRadius: '50%', background: '#FFBD2E' }} />
          <div style={{ width: 10, height: 10, borderRadius: '50%', background: '#27C93F' }} />
        </div>
        <div style={{ flex: 1, textAlign: 'center', fontSize: 12, color: step === 4 ? '#4ADE80' : 'rgba(255,255,255,0.4)', fontWeight: 400, transition: 'color 0.4s', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 6 }}>
          {step === 4 && <span style={{ animation: 'scaleIn 0.3s forwards' }}>🔒</span>}
          {step === 4 ? 'https://yourbusiness.com' : 'Deploying...'}
        </div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16, marginBottom: 28 }}>
        {items.map((t, i) => {
          const isActive = step === i + 1;
          const isDone = step > i + 1;
          return (
            <div key={t.label} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: 16, borderBottom: i === items.length - 1 ? 'none' : '1px solid rgba(255,255,255,0.05)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <div style={{ width: 32, height: 32, borderRadius: 10, background: isDone ? 'rgba(74, 222, 128, 0.1)' : isActive ? 'rgba(var(--c-main-rgb),0.1)' : 'rgba(255,255,255,0.03)', color: isDone ? '#4ADE80' : isActive ? 'var(--c-main)' : 'rgba(255,255,255,0.3)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, transition: 'all 0.3s' }}>{t.icon}</div>
                <span style={{ fontSize: 14, color: isDone || isActive ? '#fff' : 'rgba(255,255,255,0.4)', fontWeight: 400, transition: 'all 0.3s' }}>{t.label}</span>
              </div>
              {isDone ? (
                <span style={{ fontSize: 13, color: '#4ADE80', fontWeight: 600, animation: 'scaleIn 0.3s cubic-bezier(0.34,1.56,0.64,1)' }}>✓ {t.doneText}</span>
              ) : isActive ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 12, color: 'var(--c-main)', fontWeight: 600, animation: 'pulseGlow 2s infinite' }}>In Progress</span>
                  <div style={{ width: 14, height: 14, borderRadius: '50%', border: '2px solid rgba(var(--c-main-rgb),0.3)', borderTopColor: 'var(--c-main)', animation: 'rotate360 1s linear infinite' }} />
                </div>
              ) : (
                <span style={{ fontSize: 13, color: 'rgba(255,255,255,0.2)' }}>Waiting</span>
              )}
            </div>
          );
        })}
      </div>
      <div style={{ position: 'relative' }}>
        <div style={{ position: 'absolute', inset: -20, background: 'radial-gradient(circle, rgba(74,222,128,0.3) 0%, transparent 70%)', opacity: step === 4 ? 1 : 0, transition: 'opacity 0.8s ease', pointerEvents: 'none' }} />
        <button style={{ width: '100%', padding: '16px 0', background: step === 4 ? '#4ADE80' : 'rgba(var(--c-main-rgb),0.1)', color: step === 4 ? '#000' : '#FF9A3C', border: step === 4 ? 'none' : '1px solid rgba(var(--c-main-rgb),0.3)', borderRadius: 8, fontSize: 14, fontWeight: 400, letterSpacing: '0.02em', cursor: 'pointer', transition: 'all 0.4s ease', boxShadow: step === 4 ? '0 12px 30px rgba(74,222,128,0.4)' : 'none' }}>
          {step === 4 ? '✦ Website is Live!' : 'Initializing Deployment...'}
        </button>
      </div>
    </div>
  );
};

export default LaunchSimulator;