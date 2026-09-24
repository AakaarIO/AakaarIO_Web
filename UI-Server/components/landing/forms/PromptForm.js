'use client';

import React, { useState, useEffect } from 'react';

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const SIDEBAR_ITEMS = [
  { label: 'Generate', icon: '⚡', active: true },
  { label: 'Customize', icon: '✎' },
  { label: 'Backend', icon: '⌘' },
  { label: 'Database', icon: '☰' },
  { label: 'Deploy', icon: '↗' },
];

function PromptForm() {
  const fullPrompt = 'I need a website for my coffee shop...';
  const [step, setStep] = useState(0);
  const [isHovered, setIsHovered] = useState(false);
  const [userPrompt, setUserPrompt] = useState('');
  const [hoveredItem, setHoveredItem] = useState(null);
  const [manualDone, setManualDone] = useState([false, false, false, false]);

  useEffect(() => {
    if (isHovered) return;
    let isMounted = true;
    const runAnimation = async () => {
      while (isMounted) {
        setStep(0);
        await sleep(900);
        if (!isMounted) return; setStep(1); await sleep(1100);
        if (!isMounted) return; setStep(2); await sleep(1100);
        if (!isMounted) return; setStep(3); await sleep(1100);
        if (!isMounted) return; setStep(4); await sleep(1100);
        if (!isMounted) return; setStep(5);
        await sleep(3200);
      }
    };
    runAnimation();
    return () => { isMounted = false; };
  }, [isHovered]);

  const items = [
    { label: 'Building Your Pages' },
    { label: 'Writing The Text' },
    { label: 'Adding Contact Forms' },
    { label: 'Setting Up Database' },
  ];

  const toggleItem = (idx) => {
    if (!isHovered) return;
    setManualDone(prev => {
      const next = [...prev];
      next[idx] = !next[idx];
      return next;
    });
  };

  const doneCount = isHovered ? manualDone.filter(Boolean).length : Math.min(step, 4);
  const isGenerating = doneCount > 0;

  return (
    <div
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => { setIsHovered(false); setHoveredItem(null); }}
      style={{ borderRadius: 15, overflow: 'hidden', border: `1px solid ${isHovered ? 'rgba(var(--c-main-rgb),0.4)' : 'rgba(255,255,255,0.1)'}`, boxShadow: '0 30px 60px rgba(0,0,0,0.5), inset 0 1px 0 rgba(255,255,255,0.05)', transition: 'all 0.4s ease', display: 'flex', flexDirection: 'column', background: '#101014' }}
    >
      {/* Title bar */}
      <div style={{ background: '#16161a', display: 'flex', alignItems: 'center', padding: '10px 16px', borderBottom: '1px solid rgba(255,255,255,0.06)', gap: 14 }}>
        <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
          <div style={{ width: 10, height: 10, borderRadius: '50%', background: '#FF5F56' }} />
          <div style={{ width: 10, height: 10, borderRadius: '50%', background: '#FFBD2E' }} />
          <div style={{ width: 10, height: 10, borderRadius: '50%', background: '#27C93F' }} />
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1 }}>
          <span style={{ color: 'var(--c-main)', fontWeight: 800, fontSize: 15 }}>A</span>
          <span style={{ fontSize: 13, fontWeight: 600, color: '#fff' }}>Aakaar Studio</span>
        </div>
        <div style={{ width: 26, height: 26, borderRadius: '50%', background: 'rgba(147,120,255,0.25)', border: '1px solid rgba(147,120,255,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 700, color: '#c9b8ff', flexShrink: 0 }}>P</div>
      </div>

      <div style={{ display: 'flex', minHeight: 0 }}>
        {/* Sidebar — decorative, matches the app's own nav; not interactive here */}
        <div style={{ width: 116, flexShrink: 0, borderRight: '1px solid rgba(255,255,255,0.06)', padding: '14px 10px', display: 'flex', flexDirection: 'column', gap: 3, background: '#0d0d10' }}>
          {SIDEBAR_ITEMS.map((item) => (
            <div
              key={item.label}
              style={{
                display: 'flex', alignItems: 'center', gap: 8, padding: '7px 9px', borderRadius: 8,
                fontSize: 11.5, fontWeight: 500,
                color: item.active ? '#fff' : 'rgba(255,255,255,0.45)',
                background: item.active ? 'rgba(var(--c-main-rgb),0.85)' : 'transparent',
              }}
            >
              <span style={{ fontSize: 11, opacity: item.active ? 1 : 0.7 }}>{item.icon}</span>
              {item.label}
            </div>
          ))}
        </div>

        {/* Main panel */}
        <div style={{ flex: 1, minWidth: 0, background: '#0a0a0c', padding: '20px 22px' }}>
          {/* Prompt input row */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 22 }}>
            {isHovered ? (
              <input
                type="text"
                value={userPrompt}
                onChange={e => setUserPrompt(e.target.value)}
                placeholder={fullPrompt}
                style={{ flex: 1, background: 'rgba(255,255,255,0.94)', border: 'none', outline: 'none', color: '#1a1a1a', fontSize: 13, fontWeight: 500, padding: '10px 14px', borderRadius: 9 }}
              />
            ) : (
              <div style={{ flex: 1, background: 'rgba(255,255,255,0.94)', borderRadius: 9, padding: '10px 14px', fontSize: 13, fontWeight: 500, color: '#8a8a8a' }}>
                {fullPrompt}
              </div>
            )}
            <button
              type="button"
              style={{ width: 32, height: 32, borderRadius: '50%', background: 'var(--c-main)', border: 'none', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'default' }}
              aria-hidden="true"
              tabIndex={-1}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
            </button>
          </div>

          {/* Checklist */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 18 }}>
            {items.map((item, i) => {
              const isActive = isHovered ? manualDone[i] : step > i;
              return (
                <div
                  key={item.label}
                  onClick={() => toggleItem(i)}
                  onMouseEnter={() => setHoveredItem(i)}
                  onMouseLeave={() => setHoveredItem(null)}
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '2px 0', cursor: isHovered ? 'pointer' : 'default', opacity: hoveredItem === i && isHovered ? 0.85 : 1, transition: 'opacity 0.2s' }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <div style={{
                      width: 16, height: 16, borderRadius: 4, flexShrink: 0,
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      background: isActive ? '#22c55e' : 'transparent',
                      border: `1.5px solid ${isActive ? '#22c55e' : 'rgba(255,255,255,0.22)'}`,
                      transition: 'all 0.3s',
                    }}>
                      {isActive && <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#0a0a0c" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6L9 17l-5-5" /></svg>}
                    </div>
                    <span style={{ fontSize: 12.5, color: isActive ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.45)', fontWeight: 400, transition: 'color 0.3s' }}>{item.label}</span>
                  </div>
                  <div style={{ width: 42, height: 3, background: 'rgba(255,255,255,0.08)', borderRadius: 2, overflow: 'hidden' }}>
                    <div style={{ width: isActive ? '100%' : '0%', height: '100%', background: '#22c55e', transition: 'width 0.5s cubic-bezier(0.22,1,0.36,1)' }} />
                  </div>
                </div>
              );
            })}
          </div>

          {/* Generating status footer */}
          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10,
            borderRadius: 10, padding: '11px 14px',
            background: 'rgba(var(--c-main-rgb),0.08)', border: '1px solid rgba(var(--c-main-rgb),0.22)',
            opacity: isGenerating ? 1 : 0.4, transition: 'opacity 0.4s ease',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
              <div style={{ width: 24, height: 24, borderRadius: 6, background: 'rgba(var(--c-main-rgb),0.18)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, color: 'var(--c-main)', fontSize: 12 }}>▤</div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 11.5, color: '#fff', fontWeight: 500, whiteSpace: 'nowrap' }}>{doneCount >= 4 ? 'App generated' : 'Generating your app...'}</div>
                <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.4)', whiteSpace: 'nowrap' }}>{doneCount >= 4 ? 'Ready to preview' : 'This may take a few seconds'}</div>
              </div>
            </div>
            <button style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 10.5, fontWeight: 500, color: 'rgba(255,255,255,0.75)', background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 8, padding: '6px 10px', whiteSpace: 'nowrap', flexShrink: 0 }}>
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z" /><circle cx="12" cy="12" r="3" /></svg>
              View Preview
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default PromptForm;
