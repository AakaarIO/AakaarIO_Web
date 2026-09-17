'use client';

import React, { useState, useEffect } from 'react';

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

function ThemeForm() {
  const [activeTab, setActiveTab] = useState(0);
  const [text, setText] = useState('Make It Yours');
  const [theme, setTheme] = useState('#333333');
  const [layout, setLayout] = useState('center');
  const [isHovered, setIsHovered] = useState(false);
  const [fontSize, setFontSize] = useState(22);
  const [iconRadius, setIconRadius] = useState(10);
  const [showCta, setShowCta] = useState(true);
  const [ctaText, setCtaText] = useState('Get Started');
  const [bgStyle, setBgStyle] = useState('solid');
  const [hoveredEl, setHoveredEl] = useState(null);

  useEffect(() => {
    if (isHovered) return;
    let tick = 0;
    const interval = setInterval(() => {
      tick = (tick + 1) % 12;
      if (tick === 0) { setActiveTab(0); setText('Make It Yours'); setTheme('#333333'); setLayout('center'); setFontSize(22); setIconRadius(10); setBgStyle('solid'); }
      else if (tick === 1) { setText('Aakaar Studio'); }
      else if (tick === 2) { setText('Aakaar Studio ✦'); setFontSize(26); }
      else if (tick === 3) { setActiveTab(1); }
      else if (tick === 4) { setTheme('var(--c-main)'); setBgStyle('gradient'); }
      else if (tick === 5) { setTheme('#3B82F6'); }
      else if (tick === 6) { setActiveTab(2); }
      else if (tick === 7) { setLayout('left'); }
      else if (tick === 8) { setLayout('right'); }
      else if (tick === 9) { setActiveTab(0); setFontSize(18); }
      else if (tick === 10) { setIconRadius(50); }
      else if (tick === 11) { setLayout('center'); setFontSize(22); setIconRadius(10); }
    }, 1400);
    return () => clearInterval(interval);
  }, [isHovered]);

  const themeResolved = theme.startsWith('var(') ? (theme === 'var(--c-main)' ? '#FF8C00' : '#FF5500') : theme;
  const previewBg = bgStyle === 'gradient' ? `linear-gradient(135deg, ${themeResolved}18, #0a0a0c 60%, ${themeResolved}08)` : bgStyle === 'dots' ? '#0a0a0c' : '#0a0a0c';

  const tabs = [
    { label: 'Edit Text', icon: '✎' },
    { label: 'Colors', icon: '◉' },
    { label: 'Layout', icon: '⊞' }
  ];

  return (
    <div onMouseEnter={() => setIsHovered(true)} onMouseLeave={() => { setIsHovered(false); setHoveredEl(null); }}
      style={{ background: '#161616', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 24, padding: '28px', position: 'relative', boxShadow: isHovered ? '0 32px 80px rgba(var(--c-main-rgb),0.12)' : '0 24px 60px rgba(0,0,0,0.4)', transition: 'box-shadow 0.4s ease' }}>
      <div style={{ position: 'absolute', top: 16, right: 16, background: isHovered ? 'var(--c-main)' : 'rgba(255,255,255,0.08)', color: isHovered ? '#000' : 'rgba(255,255,255,0.5)', padding: '4px 10px', borderRadius: 50, fontSize: 10, fontWeight: 400, transition: 'all 0.3s ease', letterSpacing: '0.05em', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: 5 }}>
        <span style={{ width: 6, height: 6, borderRadius: '50%', background: isHovered ? '#000' : 'rgba(255,255,255,0.3)', display: 'inline-block', animation: isHovered ? 'none' : 'pulseGlow 2s ease infinite' }} />
        {isHovered ? 'Interactive Mode' : 'Auto-Playing'}
      </div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
        {tabs.map((t, i) => (
          <button key={t.label} onClick={() => setActiveTab(i)} style={{ padding: '8px 16px', borderRadius: 50, fontSize: 12, fontWeight: 400, border: 'none', background: activeTab === i ? 'rgba(var(--c-main-rgb),0.15)' : 'rgba(255,255,255,0.05)', color: activeTab === i ? 'var(--c-main)' : 'rgba(255,255,255,0.6)', boxShadow: activeTab === i ? 'inset 0 0 0 1px rgba(var(--c-main-rgb),0.4)' : 'inset 0 0 0 1px transparent', cursor: 'pointer', transition: 'all 0.3s cubic-bezier(0.22, 1, 0.36, 1)', display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ fontSize: 14, opacity: activeTab === i ? 1 : 0.5, transition: 'opacity 0.3s' }}>{t.icon}</span>
            {t.label}
          </button>
        ))}
      </div>
      <div style={{ background: previewBg, border: `2px dashed ${themeResolved}66`, borderRadius: 16, padding: '24px 20px', position: 'relative', overflow: 'hidden', transition: 'all 0.6s cubic-bezier(0.22, 1, 0.36, 1)', minHeight: 220 }}>
        {bgStyle === 'dots' && (
          <div style={{ position: 'absolute', inset: 0, backgroundImage: `radial-gradient(circle, ${themeResolved}22 1px, transparent 1px)`, backgroundSize: '20px 20px', opacity: 0.6, pointerEvents: 'none', transition: 'opacity 0.4s' }} />
        )}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20, padding: '8px 12px', background: 'rgba(255,255,255,0.02)', borderRadius: 10, border: '1px solid rgba(255,255,255,0.3)', transition: 'all 0.3s' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{ width: 22, height: 22, borderRadius: Math.min(iconRadius, 11), borderColor: theme, background: theme, transition: 'all 0.5s ease', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontSize: 9, fontWeight: 300 }}>✦</div>
            <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.5)', fontWeight: 400, letterSpacing: '-0.02em' }}>{text.slice(0, 20)}</span>
          </div>
          <div style={{ display: 'flex', gap: 12, fontSize: 12, color: 'rgba(255,255,255,0.25)' }}>
            <span>Home</span><span>About</span><span>Contact</span>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 20, flexDirection: layout === 'center' ? 'column' : layout === 'right' ? 'row-reverse' : 'row', alignItems: 'center', justifyContent: layout === 'center' ? 'center' : 'space-between', textAlign: layout === 'center' ? 'center' : layout === 'right' ? 'right' : 'left', transition: 'all 0.6s cubic-bezier(0.22, 1, 0.36, 1)' }}>
          <div style={{ flex: 1 }} onMouseEnter={() => isHovered && setHoveredEl('content')} onMouseLeave={() => setHoveredEl(null)}>
            <div style={{ width: 40, height: 40, borderRadius: iconRadius, background: theme, transition: 'all 0.5s ease', margin: layout === 'center' ? '0 auto 16px' : layout === 'right' ? '0 0 16px auto' : '0 0 16px 0', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontWeight: 300, boxShadow: hoveredEl === 'content' ? `0 0 20px ${themeResolved}44` : 'none', transform: hoveredEl === 'content' ? 'scale(1.1) rotate(5deg)' : 'scale(1) rotate(0deg)' }}>✦</div>
            <h4 style={{ color: '#fff', fontSize: fontSize, fontWeight: 400, margin: 0, transition: 'all 0.3s ease', whiteSpace: 'nowrap', textShadow: hoveredEl === 'content' ? `0 0 20px ${themeResolved}33` : 'none' }}>{text}</h4>
            <div style={{ width: layout === 'center' ? 140 : 180, height: 6, background: 'rgba(255,255,255,0.08)', borderRadius: 4, margin: layout === 'center' ? '12px auto 0' : layout === 'right' ? '12px 0 0 auto' : '12px 0 0', transition: 'all 0.6s cubic-bezier(0.22, 1, 0.36, 1)' }} />
            <div style={{ width: layout === 'center' ? 100 : 140, height: 6, background: 'rgba(255,255,255,0.08)', borderRadius: 4, margin: layout === 'center' ? '8px auto 0' : layout === 'right' ? '8px 0 0 auto' : '8px 0 0', transition: 'all 0.6s cubic-bezier(0.22, 1, 0.36, 1)' }} />
            {showCta && (
              <button onMouseEnter={() => isHovered && setHoveredEl('cta')} onMouseLeave={() => setHoveredEl(null)} style={{ marginTop: 16, padding: '8px 20px', background: theme, border: 'none', borderRadius: 8, color: '#fff', fontSize: 11, fontWeight: 400, cursor: 'pointer', transition: 'all 0.3s ease', display: 'block', marginLeft: layout === 'right' ? 'auto' : layout === 'center' ? 'auto' : '0', marginRight: layout === 'center' ? 'auto' : '0', transform: hoveredEl === 'cta' ? 'translateY(-2px) scale(1.05)' : 'translateY(0) scale(1)', boxShadow: hoveredEl === 'cta' ? `0 8px 24px ${themeResolved}44` : 'none', letterSpacing: '0.02em', width: 'fit-content' }}>{ctaText}</button>
            )}
          </div>
          <div onMouseEnter={() => isHovered && setHoveredEl('image')} onMouseLeave={() => setHoveredEl(null)} style={{ width: layout === 'center' ? '100%' : 140, height: layout === 'center' ? 80 : 140, borderRadius: 12, background: `linear-gradient(135deg, ${theme}44, ${theme}11)`, border: `1px solid ${hoveredEl === 'image' ? themeResolved : theme}66`, transition: 'all 0.6s cubic-bezier(0.22, 1, 0.36, 1)', transform: hoveredEl === 'image' ? 'scale(1.03)' : 'scale(1)', boxShadow: hoveredEl === 'image' ? `0 12px 32px ${themeResolved}22` : 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <div style={{ width: 32, height: 32, borderRadius: '50%', background: `${theme}33`, border: `1px solid ${theme}55`, transition: 'all 0.4s', transform: hoveredEl === 'image' ? 'scale(1.2)' : 'scale(1)' }} />
          </div>
        </div>
      </div>
      <div style={{ marginTop: 16, background: 'rgba(0,0,0,0.3)', borderRadius: 12, border: '1px solid rgba(255,255,255,0.04)', overflow: 'hidden' }}>
        {activeTab === 0 && (
          <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 14, animation: 'fadeSlide 0.4s forwards' }}>
            {isHovered ? (
              <>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <label style={{ fontSize: 10, color: 'rgba(255,255,255,0.4)', fontWeight: 400, letterSpacing: '0.06em', textTransform: 'uppercase', whiteSpace: 'nowrap', width: 60 }}>Title</label>
                  <input type="text" value={text} onChange={e => setText(e.target.value)} style={{ flex: 1, background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(var(--c-main-rgb),0.2)', borderRadius: 8, color: '#fff', padding: '8px 12px', fontSize: 12, outline: 'none', fontFamily: 'inherit', boxSizing: 'border-box', transition: 'border-color 0.3s' }} onFocus={e => e.target.style.borderColor = 'rgba(var(--c-main-rgb),0.5)'} onBlur={e => e.target.style.borderColor = 'rgba(var(--c-main-rgb),0.2)'} />
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <label style={{ fontSize: 10, color: 'rgba(255,255,255,0.4)', fontWeight: 400, letterSpacing: '0.06em', textTransform: 'uppercase', whiteSpace: 'nowrap', width: 60 }}>Button</label>
                  <input type="text" value={ctaText} onChange={e => setCtaText(e.target.value)} style={{ flex: 1, background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(var(--c-main-rgb),0.2)', borderRadius: 8, color: '#fff', padding: '8px 12px', fontSize: 12, outline: 'none', fontFamily: 'inherit', boxSizing: 'border-box', transition: 'border-color 0.3s' }} onFocus={e => e.target.style.borderColor = 'rgba(var(--c-main-rgb),0.5)'} onBlur={e => e.target.style.borderColor = 'rgba(var(--c-main-rgb),0.2)'} />
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <label style={{ fontSize: 10, color: 'rgba(255,255,255,0.4)', fontWeight: 400, letterSpacing: '0.06em', textTransform: 'uppercase', whiteSpace: 'nowrap', width: 60 }}>Size {fontSize}px</label>
                  <input type="range" min="14" max="36" value={fontSize} onChange={e => setFontSize(Number(e.target.value))} style={{ flex: 1, accentColor: 'var(--c-main)', height: 4, cursor: 'pointer' }} />
                </div>
              </>
            ) : (
              <div style={{ color: 'var(--c-main)', fontSize: 13, fontWeight: 400, textAlign: 'center', padding: '4px 0' }}>
                Typing new website copy...
              </div>
            )}
          </div>
        )}
        {activeTab === 1 && (
          <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 14, animation: 'fadeSlide 0.4s forwards' }}>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
              {['#333333', 'var(--c-dark)', 'var(--c-main)', '#4ADE80', '#3B82F6', '#A855F7', '#F43F5E', '#F59E0B'].map(c => (
                <button key={c} onClick={() => setTheme(c)} style={{ width: 28, height: 28, borderRadius: '50%', background: c, border: theme === c ? '2px solid #fff' : '2px solid transparent', transform: theme === c ? 'scale(1.25)' : 'scale(1)', transition: 'all 0.3s cubic-bezier(0.22, 1, 0.36, 1)', cursor: 'pointer', padding: 0, boxShadow: theme === c ? `0 4px 12px ${c === theme ? themeResolved : c}44` : 'none' }} onMouseEnter={e => { if (theme !== c) e.currentTarget.style.transform = 'scale(1.15)'; }} onMouseLeave={e => { if (theme !== c) e.currentTarget.style.transform = 'scale(1)'; }} />
              ))}
            </div>
            {isHovered && (
              <>
                <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
                  {['solid', 'gradient', 'dots'].map(s => (
                    <button key={s} onClick={() => setBgStyle(s)} style={{ padding: '5px 14px', borderRadius: 8, fontSize: 11, fontWeight: 400, border: 'none', background: bgStyle === s ? 'rgba(var(--c-main-rgb),0.15)' : 'rgba(255,255,255,0.04)', color: bgStyle === s ? 'var(--c-main)' : 'rgba(255,255,255,0.4)', cursor: 'pointer', transition: 'all 0.3s', textTransform: 'capitalize' }}>{s}</button>
                  ))}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <label style={{ fontSize: 10, color: 'rgba(255,255,255,0.4)', fontWeight: 400, letterSpacing: '0.06em', textTransform: 'uppercase', whiteSpace: 'nowrap' }}>Icon radius</label>
                  <input type="range" min="0" max="50" value={iconRadius} onChange={e => setIconRadius(Number(e.target.value))} style={{ flex: 1, accentColor: 'var(--c-main)', height: 4, cursor: 'pointer' }} />
                  <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.3)', minWidth: 24, textAlign: 'right' }}>{iconRadius}%</span>
                </div>
              </>
            )}
          </div>
        )}
        {activeTab === 2 && (
          <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 12, animation: 'fadeSlide 0.4s forwards' }}>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
              {[{ val: 'left', label: '◧ Left' }, { val: 'center', label: '◫ Center' }, { val: 'right', label: '◨ Right' }].map(l => (
                <button key={l.val} onClick={() => setLayout(l.val)} style={{ padding: '6px 16px', background: layout === l.val ? 'var(--c-main)' : 'rgba(255,255,255,0.05)', color: layout === l.val ? '#fff' : 'rgba(255,255,255,0.6)', border: 'none', borderRadius: 8, fontSize: 12, fontWeight: 400, cursor: 'pointer', transition: 'all 0.3s ease', transform: layout === l.val ? 'scale(1.05)' : 'scale(1)' }}>{l.label}</button>
              ))}
            </div>
            {isHovered && (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12, marginTop: 4 }}>
                <label style={{ fontSize: 10, color: 'rgba(255,255,255,0.4)', fontWeight: 400, letterSpacing: '0.06em', textTransform: 'uppercase' }}>CTA Button</label>
                <button onClick={() => setShowCta(v => !v)} style={{ padding: '4px 14px', borderRadius: 50, fontSize: 11, fontWeight: 400, border: 'none', background: showCta ? 'rgba(74,222,128,0.15)' : 'rgba(255,95,86,0.15)', color: showCta ? '#4ADE80' : '#FF5F56', cursor: 'pointer', transition: 'all 0.3s' }}>{showCta ? '✓ Visible' : '✕ Hidden'}</button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default ThemeForm;