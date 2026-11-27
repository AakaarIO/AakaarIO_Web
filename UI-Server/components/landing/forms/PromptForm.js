'use client';

import React, { useState, useEffect } from 'react';
import { EditorTitleBar, EditorSidebar, Panel, Field, MiniSelect, Toggle, CONTENT_HEIGHT, editorCardClass } from './EditorChrome';

// Same three-column shell as the Customize tab (EditorTitleBar +
// EditorSidebar + canvas + right Panel) — the tabs sit in the same slot in
// Features.js and swap on click, so they now share one structure instead of
// three different layouts.
const SIDEBAR_ITEMS = [
  { key: 'generate', label: 'Generate', icon: '⚡' },
  { key: 'customize', label: 'Customize', icon: '✎' },
  { key: 'backend', label: 'Backend', icon: '⌘' },
  { key: 'database', label: 'Database', icon: '☰' },
  { key: 'deploy', label: 'Deploy', icon: '↗' },
];

const FRAMEWORKS = ['Next.js', 'React', 'Vue'];
const STYLES = ['Minimal', 'Bold', 'Playful'];

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

function PromptForm() {
  const [activeTab, setActiveTab] = useState('generate');
  const fullPrompt = 'I need a website for my coffee shop...';
  const [prompt, setPrompt] = useState(fullPrompt);
  const [framework, setFramework] = useState('Next.js');
  const [style, setStyle] = useState('Minimal');
  const [step, setStep] = useState(0);
  const [isHovered, setIsHovered] = useState(false);
  const [manualDone, setManualDone] = useState([false, false, false, false]);

  useEffect(() => {
    if (isHovered) return;
    let isMounted = true;
    const run = async () => {
      while (isMounted) {
        setActiveTab('generate'); setStep(0);
        await sleep(900);
        if (!isMounted) return; setStep(1); await sleep(1100);
        if (!isMounted) return; setStep(2); await sleep(1100);
        if (!isMounted) return; setActiveTab('customize'); await sleep(700);
        if (!isMounted) return; setStep(3); setActiveTab('generate'); await sleep(1100);
        if (!isMounted) return; setStep(4); await sleep(1100);
        if (!isMounted) return; setStep(5);
        await sleep(2800);
      }
    };
    run();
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
    setManualDone((prev) => {
      const next = [...prev];
      next[idx] = !next[idx];
      return next;
    });
  };

  const doneCount = isHovered ? manualDone.filter(Boolean).length : Math.min(step, 4);
  const isGenerating = doneCount > 0;

  return (
    <div className={editorCardClass}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      style={{ width: '100%', maxWidth: '100%', boxSizing: 'border-box', borderRadius: 15, overflow: 'hidden', border: `1px solid ${isHovered ? 'rgba(var(--c-main-rgb),0.4)' : 'rgba(255,255,255,0.1)'}`, boxShadow: '0 30px 60px rgba(0,0,0,0.5), inset 0 1px 0 rgba(255,255,255,0.05)', transition: 'all 0.4s ease', display: 'flex', flexDirection: 'column', background: '#101014' }}
    >
      <EditorTitleBar />

      <div style={{ display: 'flex', height: CONTENT_HEIGHT, minWidth: 0 }}>
        <EditorSidebar items={SIDEBAR_ITEMS} active={activeTab} onSelect={setActiveTab} enabled={isHovered} />

        {/* Canvas */}
        <div style={{ flex: 1, minWidth: 0, background: '#0a0a0c', padding: '18px 20px', display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 18 }}>
            {isHovered ? (
              <input
                type="text" value={prompt} onChange={(e) => setPrompt(e.target.value)}
                style={{ flex: 1, background: 'rgba(255,255,255,0.94)', border: 'none', outline: 'none', color: '#1a1a1a', fontSize: "calc(0.78125rem / var(--landing-zoom, 1))", fontWeight: 500, padding: '9px 13px', borderRadius: 9 }}
              />
            ) : (
              <div style={{ flex: 1, background: 'rgba(255,255,255,0.94)', borderRadius: 9, padding: '9px 13px', fontSize: "calc(0.78125rem / var(--landing-zoom, 1))", fontWeight: 500, color: '#8a8a8a' }}>
                {prompt}
              </div>
            )}
            <button type="button" tabIndex={-1} style={{ width: 30, height: 30, borderRadius: '50%', background: 'var(--c-main)', border: 'none', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'default' }}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 9, marginBottom: 16, flex: 1 }}>
            {items.map((item, i) => {
              const isActive = isHovered ? manualDone[i] : step > i;
              return (
                <div
                  key={item.label} onClick={() => toggleItem(i)}
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '2px 0', cursor: isHovered ? 'pointer' : 'default' }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                    <div style={{
                      width: 15, height: 15, borderRadius: 4, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
                      background: isActive ? '#22c55e' : 'transparent', border: `1.5px solid ${isActive ? '#22c55e' : 'rgba(255,255,255,0.22)'}`, transition: 'all 0.3s',
                    }}>
                      {isActive && <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="#0a0a0c" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6L9 17l-5-5" /></svg>}
                    </div>
                    <span style={{ fontSize: "calc(0.75rem / var(--landing-zoom, 1))", color: isActive ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.45)', fontWeight: 400, transition: 'color 0.3s' }}>{item.label}</span>
                  </div>
                  <div style={{ width: 38, height: 3, background: 'rgba(255,255,255,0.08)', borderRadius: 2, overflow: 'hidden' }}>
                    <div style={{ width: isActive ? '100%' : '0%', height: '100%', background: '#22c55e', transition: 'width 0.5s cubic-bezier(0.22,1,0.36,1)' }} />
                  </div>
                </div>
              );
            })}
          </div>

          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, borderRadius: 10, padding: '10px 13px',
            background: 'rgba(var(--c-main-rgb),0.08)', border: '1px solid rgba(var(--c-main-rgb),0.22)',
            opacity: isGenerating ? 1 : 0.4, transition: 'opacity 0.4s ease',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0, flex: 1 }}>
              <div style={{ width: 22, height: 22, borderRadius: 6, background: 'rgba(var(--c-main-rgb),0.18)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, color: 'var(--c-main)', fontSize: "calc(0.75rem / var(--landing-zoom, 1))" }}>▤</div>
              <div style={{ fontSize: "calc(0.75rem / var(--landing-zoom, 1))", color: '#fff', fontWeight: 500, lineHeight: 1.3, minWidth: 0 }}>{doneCount >= 4 ? 'App generated' : 'Generating your app…'}</div>
            </div>
            <button type="button" tabIndex={-1} style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: "calc(0.75rem / var(--landing-zoom, 1))", fontWeight: 500, color: 'rgba(255,255,255,0.75)', background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 8, padding: '5px 9px', whiteSpace: 'nowrap', flexShrink: 0, cursor: 'default' }}>
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z" /><circle cx="12" cy="12" r="3" /></svg>
              View
            </button>
          </div>
        </div>

        <Panel title={SIDEBAR_ITEMS.find((s) => s.key === activeTab)?.label}>
          {activeTab === 'generate' && (
            <>
              <Field label="Prompt">
                <textarea
                  rows={3} value={prompt} disabled={!isHovered} onChange={(e) => setPrompt(e.target.value)}
                  style={{ width: '100%', resize: 'none', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(var(--c-main-rgb),0.25)', borderRadius: 6, color: '#fff', padding: '5px 7px', fontSize: "calc(0.75rem / var(--landing-zoom, 1))", outline: 'none', fontFamily: 'inherit', boxSizing: 'border-box' }}
                />
              </Field>
              <Field label="Framework">
                <MiniSelect value={framework} disabled={!isHovered} onChange={setFramework} options={FRAMEWORKS.map((f) => ({ value: f, label: f }))} />
              </Field>
              <Field label="Style">
                <MiniSelect value={style} disabled={!isHovered} onChange={setStyle} options={STYLES.map((s) => ({ value: s, label: s }))} />
              </Field>
              <Field label="Progress">
                <div style={{ fontSize: "calc(0.75rem / var(--landing-zoom, 1))", color: 'rgba(255,255,255,0.6)' }}>{doneCount}/4 tasks</div>
              </Field>
            </>
          )}
          {activeTab === 'customize' && (
            <Field label="Live preview">
              <div style={{ fontSize: "calc(0.75rem / var(--landing-zoom, 1))", color: 'rgba(255,255,255,0.5)', lineHeight: 1.4 }}>Switch to the Customize tab to edit text, colors and layout.</div>
            </Field>
          )}
          {(activeTab === 'backend' || activeTab === 'database' || activeTab === 'deploy') && (
            <Field label="Status">
              <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                <Toggle on={doneCount >= 4} disabled />
                <span style={{ fontSize: "calc(0.75rem / var(--landing-zoom, 1))", color: 'rgba(255,255,255,0.5)' }}>{doneCount >= 4 ? 'Ready' : 'Pending'}</span>
              </div>
            </Field>
          )}
        </Panel>
      </div>
    </div>
  );
}

export default PromptForm;
