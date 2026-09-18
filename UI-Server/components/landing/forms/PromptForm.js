'use client';

import React, { useState, useEffect } from 'react';

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

function PromptForm() {
  const [text, setText] = useState('');
  const fullText = '"I need a website for my coffee shop..."';
  const [step, setStep] = useState(0);
  const [isHovered, setIsHovered] = useState(false);
  const [userPrompt, setUserPrompt] = useState('');
  const [hoveredItem, setHoveredItem] = useState(null);
  const [manualDone, setManualDone] = useState([false, false, false, false]);
  const [elapsedTime, setElapsedTime] = useState(0);

  useEffect(() => {
    if (isHovered) return;
    let isMounted = true;
    const runAnimation = async () => {
      while (isMounted) {
        setStep(0);
        setText('');
        setElapsedTime(0);
        setManualDone([false, false, false, false]);
        await sleep(600);
        for (let i = 0; i <= fullText.length; i++) {
          if (!isMounted) return;
          setText(fullText.slice(0, i));
          await sleep(35);
        }
        await sleep(400);
        if (!isMounted) return; setStep(1); setElapsedTime(2); await sleep(400);
        if (!isMounted) return; setStep(2); setElapsedTime(4); await sleep(400);
        if (!isMounted) return; setStep(3); setElapsedTime(6); await sleep(400);
        if (!isMounted) return; setStep(4); setElapsedTime(8); await sleep(600);
        if (!isMounted) return; setStep(5); setElapsedTime(9);
        await sleep(3500);
      }
    };
    runAnimation();
    return () => { isMounted = false; };
  }, [isHovered]);

  const items = [
    { label: 'Building Your Pages', icon: '📄', time: '~2s' },
    { label: 'Writing The Text', icon: '✍️', time: '~2s' },
    { label: 'Adding Contact Forms', icon: '📬', time: '~2s' },
    { label: 'Setting Up Database', icon: '🗄️', time: '~2s' }
  ];

  const toggleItem = (idx) => {
    if (!isHovered) return;
    setManualDone(prev => {
      const next = [...prev];
      next[idx] = !next[idx];
      return next;
    });
  };

  const allDone = isHovered ? manualDone.every(Boolean) : step === 5;
  const completedCount = isHovered ? manualDone.filter(Boolean).length : Math.min(step, 4);
  const displayPrompt = isHovered && userPrompt ? userPrompt : text;

  return (
    <div
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => { setIsHovered(false); setHoveredItem(null); }}
      style={{ borderRadius: 15, overflow: 'hidden', border: `1px solid ${isHovered ? 'rgba(var(--c-main-rgb),0.4)' : 'rgba(255,255,255,0.4)'}`, boxShadow: isHovered ? '0 30px 60px rgba(0,0,0,0.5), inset 0 1px 0 rgba(255,255,255,0.05), 0 0 40px rgba(var(--c-main-rgb),0.05)' : '0 30px 60px rgba(0,0,0,0.5), inset 0 1px 0 rgba(255,255,255,0.05)', transition: 'all 0.4s ease', position: 'relative' }}>

      {/* Browser title bar */}
      <div style={{ background: '#1E1E1E', display: 'flex', alignItems: 'stretch', minHeight: 38, borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '0 14px', flexShrink: 0 }}>
          <div style={{ width: 10, height: 10, borderRadius: '50%', background: '#FF5F56', transition: 'transform 0.2s' }} onMouseEnter={e => e.currentTarget.style.transform = 'scale(1.3)'} onMouseLeave={e => e.currentTarget.style.transform = 'scale(1)'} />
          <div style={{ width: 10, height: 10, borderRadius: '50%', background: '#FFBD2E', transition: 'transform 0.2s' }} onMouseEnter={e => e.currentTarget.style.transform = 'scale(1.3)'} onMouseLeave={e => e.currentTarget.style.transform = 'scale(1)'} />
          <div style={{ width: 10, height: 10, borderRadius: '50%', background: '#27C93F', transition: 'transform 0.2s' }} onMouseEnter={e => e.currentTarget.style.transform = 'scale(1.3)'} onMouseLeave={e => e.currentTarget.style.transform = 'scale(1)'} />
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, background: '#252525', borderRadius: '9px 9px 0 0', padding: '0 18px', fontSize: 11.5, color: 'rgba(255,255,255,0.55)', fontWeight: 500, letterSpacing: '0.01em', minWidth: 150, alignSelf: 'stretch' }}>
          <span style={{ width: 9, height: 9, borderRadius: '50%', background: '#FFBD2E', flexShrink: 0 }} />
          Aakaar studio
        </div>
        <div style={{ flex: 1 }} />
        <div style={{ display: 'flex', alignItems: 'center', paddingRight: 12 }}>
          <div style={{ background: isHovered ? 'var(--c-main)' : 'rgba(255,255,255,0.06)', color: isHovered ? '#000' : 'rgba(255,255,255,0.4)', padding: '4px 10px', borderRadius: 50, fontSize: 9, fontWeight: 400, transition: 'all 0.3s ease', letterSpacing: '0.05em', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
            <span style={{ width: 5, height: 5, borderRadius: '50%', background: isHovered ? '#000' : 'rgba(255,255,255,0.25)', display: 'inline-block', animation: isHovered ? 'none' : 'pulseGlow 2s ease infinite' }} />
            {isHovered ? 'Interactive Mode' : 'Auto Playing'}
          </div>
        </div>
      </div>

      {/* Address bar */}
      <div style={{ background: '#252525', padding: '7px 14px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12, borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
        <div style={{ width: 'clamp(360px, 75%, 500px)', background: '#1E1E1E', border: '1px solid rgba(255,255,255,0.07)', borderRadius: 12, padding: '5px 12px', fontSize: 12, color: 'rgba(255,255,255,0.4)', letterSpacing: '0.01em', textAlign: 'left' }}>
          aakaar.studio
        </div>
      </div>

      {/* Form content */}
      <div style={{ background: '#0a0a0c', padding: '24px 32px', position: 'relative' }}>
      <div style={{ border: `1px solid rgba(var(--c-main-rgb),${isHovered ? '0.5' : '0.3'})`, borderRadius: 10, padding: '16px 20px', marginBottom: 28, background: `rgba(255, 107, 0, 0.06)`, display: 'flex', alignItems: 'center', transition: 'all 0.3s', boxShadow: isHovered ? '0 0 20px rgba(var(--c-main-rgb),0.06)' : 'none' }}>
        {isHovered ? (
          <input type="text" value={userPrompt} onChange={e => setUserPrompt(e.target.value)} placeholder="Type your prompt here..." style={{ flex: 1, background: 'transparent', border: 'none', outline: 'none', color: '#FF9A3C', fontSize: 14, fontWeight: 500, width: '100%' }} />
        ) : (
          <span style={{ color: '#FF9A3C', fontSize: 14, fontWeight: 500 }}>
            {text}<span style={{ display: 'inline-block', width: 2, height: 16, background: 'var(--c-main)', marginLeft: 4, verticalAlign: 'middle', animation: 'blink 1s step-end infinite' }} />
          </span>
        )}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20 }}>
        <div style={{ flex: 1, height: 3, background: 'rgba(255,255,255,0.04)', borderRadius: 4, overflow: 'hidden' }}>
          <div style={{ height: '100%', background: allDone ? '#4ADE80' : 'var(--c-main)', width: `${(completedCount / 4) * 100}%`, borderRadius: 4, transition: 'all 0.5s cubic-bezier(0.22, 1, 0.36, 1)' }} />
        </div>
        <span style={{ fontSize: 10, color: allDone ? '#4ADE80' : 'rgba(255,255,255,0.35)', fontWeight: 600, letterSpacing: '0.04em', minWidth: 32, textAlign: 'right' }}>{completedCount}/4</span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginBottom: 28 }}>
        {items.map((item, i) => {
          const isActive = isHovered ? manualDone[i] : step > i;
          const isCurrent = !isHovered && step === i + 1;
          return (
            <div key={item.label} onClick={() => toggleItem(i)} onMouseEnter={() => setHoveredItem(i)} onMouseLeave={() => setHoveredItem(null)}
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', borderRadius: 10, background: hoveredItem === i ? 'rgba(var(--c-main-rgb),0.04)' : 'transparent', border: `1px solid ${isCurrent ? 'rgba(var(--c-main-rgb),0.15)' : hoveredItem === i ? 'rgba(255,255,255,0.06)' : 'transparent'}`, opacity: isActive || isCurrent ? 1 : 0.35, cursor: isHovered ? 'pointer' : 'default', transition: 'all 0.4s ease', transform: hoveredItem === i ? 'translateX(4px)' : 'translateX(0)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <div style={{ width: 22, height: 22, borderRadius: 6, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, flexShrink: 0, background: isActive ? 'rgba(74,222,128,0.12)' : isCurrent ? 'rgba(var(--c-main-rgb),0.1)' : 'rgba(255,255,255,0.03)', border: `1px solid ${isActive ? 'rgba(74,222,128,0.3)' : isCurrent ? 'rgba(var(--c-main-rgb),0.2)' : 'rgba(255,255,255,0.06)'}`, color: isActive ? '#4ADE80' : isCurrent ? 'var(--c-main)' : 'rgba(255,255,255,0.3)', transition: 'all 0.3s' }}>
                  {isActive ? '✓' : isCurrent ? <div style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--c-main)', animation: 'pulseGlow 1.5s ease infinite' }} /> : ''}
                </div>
                <div>
                  <span style={{ fontSize: 13, color: isActive ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.7)', fontWeight: 400, transition: 'all 0.3s' }}>{item.label}</span>
                  {(isCurrent || hoveredItem === i) && (
                    <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.25)', marginTop: 2, animation: 'fadeSlide 0.3s forwards' }}>{item.time} estimated</div>
                  )}
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {isCurrent && (
                  <div style={{ width: 14, height: 14, borderRadius: '50%', border: '2px solid rgba(var(--c-main-rgb),0.25)', borderTopColor: 'var(--c-main)', animation: 'rotate360 1s linear infinite' }} />
                )}
                <div style={{ width: 48, height: 3, background: 'rgba(var(--c-main-rgb),0.12)', borderRadius: 2, overflow: 'hidden' }}>
                  <div style={{ width: isActive ? '100%' : isCurrent ? '50%' : '0%', height: '100%', background: isActive ? '#4ADE80' : 'var(--c-main)', transition: 'width 0.5s cubic-bezier(0.22, 1, 0.36, 1)' }} />
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <div style={{ border: `1px solid ${allDone ? 'rgba(74,222,128,0.4)' : 'rgba(var(--c-main-rgb),0.4)'}`, borderRadius: 12, padding: '16px 20px', textAlign: 'center', background: allDone ? 'rgba(74,222,128,0.04)' : 'rgba(var(--c-main-rgb),0.03)', opacity: allDone ? 1 : 0, transform: allDone ? 'translateY(0)' : 'translateY(10px)', transition: 'all 0.5s cubic-bezier(0.22, 1, 0.36, 1)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 16 }}>
          <span style={{ color: allDone ? '#4ADE80' : 'var(--c-main)', fontSize: 13, fontWeight: 600 }}>✓ Ready in under 10 seconds</span>
          {allDone && (
            <div style={{ display: 'flex', gap: 16, animation: 'fadeSlide 0.4s forwards' }}>
              <span style={{ fontSize: 10, color: 'rgba(255,255,255,0.3)', fontWeight: 500 }}>4 pages</span>
              <span style={{ fontSize: 10, color: 'rgba(255,255,255,0.3)', fontWeight: 500 }}>{isHovered ? '⚡ Manual' : `${elapsedTime}s`}</span>
            </div>
          )}
        </div>
      </div>
      {isHovered && !allDone && (
        <div style={{ textAlign: 'center', marginTop: 12, fontSize: 10, color: 'rgba(var(--c-main-rgb))', fontWeight: 500, animation: 'fadeSlide 0.4s forwards' }}>
          Click each task to mark as done
        </div>
      )}
      </div>
    </div>
  );
}

export default PromptForm;