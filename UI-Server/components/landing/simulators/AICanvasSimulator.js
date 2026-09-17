import React, { useState, useEffect, useRef } from 'react';
import { useViewport } from '@/hooks/useViewport';
import { SpotlightCard } from '../ui/Button.js';

const FONT = "'Syne', sans-serif";

const FILE_TREE = [
  { name: 'Aakario', level: 0, expanded: true, isFolder: true },
  { name: 'app', level: 1, isFolder: true, expanded: true },
  { name: 'page.tsx', level: 2 },
  { name: 'layout.tsx', level: 2 },
  { name: 'components', level: 1, isFolder: true, expanded: true },
  { name: 'Hero.tsx', level: 2 },
  { name: 'Pricing.tsx', level: 2 },
  { name: 'SignupForm.tsx', level: 2 },
];

const CODE_SETS = [
  {
    file: 'CRMPipeline.tsx',
    lines: [
      [{ t: '"use client"', c: '#4ec9b0' }, { t: ';', c: '#d4d4d4' }],
      null,
      [{ t: 'import', c: '#c586c0' }, { t: ' { useState } from ', c: '#d4d4d4' }, { t: '"react"', c: '#ce9178' }, { t: ';', c: '#d4d4d4' }],
      null,
      [{ t: 'type', c: '#c586c0' }, { t: ' Lead = {', c: '#d4d4d4' }],
      [{ t: '  id:', c: '#9cdcfe' }, { t: ' string;  name:', c: '#9cdcfe' }, { t: ' string;', c: '#d4d4d4' }],
      [{ t: '  stage:', c: '#9cdcfe' }, { t: ' ', c: '#d4d4d4' }, { t: '"new"', c: '#ce9178' }, { t: ' | ', c: '#d4d4d4' }, { t: '"qualified"', c: '#ce9178' }, { t: ' | ', c: '#d4d4d4' }, { t: '"won"', c: '#ce9178' }, { t: ';', c: '#d4d4d4' }],
      [{ t: '};', c: '#d4d4d4' }],
      null,
      [{ t: 'export default function', c: '#c586c0' }, { t: ' CRMPipeline', c: '#dcdcaa' }, { t: '() {', c: '#d4d4d4' }],
      [{ t: '  const', c: '#c586c0' }, { t: ' [leads] = ', c: '#d4d4d4' }, { t: 'useState', c: '#dcdcaa' }, { t: '<Lead[]>(', c: '#d4d4d4' }, { t: '[]', c: '#569cd6' }, { t: ');', c: '#d4d4d4' }],
      null,
      [{ t: '  const', c: '#c586c0' }, { t: ' pipeline = leads.', c: '#d4d4d4' }, { t: 'filter', c: '#dcdcaa' }, { t: '(', c: '#d4d4d4' }, { t: 'l', c: '#9cdcfe' }, { t: ' => l.stage !== ', c: '#d4d4d4' }, { t: '"new"', c: '#ce9178' }, { t: ');', c: '#d4d4d4' }],
      null,
      [{ t: '  return', c: '#c586c0' }, { t: ' <Pipeline data={pipeline} />;', c: '#d4d4d4' }],
      [{ t: '}', c: '#d4d4d4' }],
    ],
  },
  {
    file: 'Inventory.tsx',
    lines: [
      [{ t: '"use client"', c: '#4ec9b0' }, { t: ';', c: '#d4d4d4' }],
      null,
      [{ t: 'import', c: '#c586c0' }, { t: ' { useState, useEffect } from ', c: '#d4d4d4' }, { t: '"react"', c: '#ce9178' }, { t: ';', c: '#d4d4d4' }],
      null,
      [{ t: 'interface', c: '#c586c0' }, { t: ' Product {', c: '#d4d4d4' }],
      [{ t: '  sku:', c: '#9cdcfe' }, { t: ' string;', c: '#d4d4d4' }, { t: '  name:', c: '#9cdcfe' }, { t: ' string;', c: '#d4d4d4' }],
      [{ t: '  qty:', c: '#9cdcfe' }, { t: ' number;', c: '#d4d4d4' }, { t: '  price:', c: '#9cdcfe' }, { t: ' number;', c: '#d4d4d4' }],
      [{ t: '}', c: '#d4d4d4' }],
      null,
      [{ t: 'export default function', c: '#c586c0' }, { t: ' Inventory', c: '#dcdcaa' }, { t: '() {', c: '#d4d4d4' }],
      [{ t: '  const', c: '#c586c0' }, { t: ' [items] = ', c: '#d4d4d4' }, { t: 'useState', c: '#dcdcaa' }, { t: '<Product[]>(', c: '#d4d4d4' }, { t: '[]', c: '#569cd6' }, { t: ');', c: '#d4d4d4' }],
      null,
      [{ t: '  const', c: '#c586c0' }, { t: ' lowStock = items.', c: '#d4d4d4' }, { t: 'filter', c: '#dcdcaa' }, { t: '(', c: '#d4d4d4' }, { t: 'i', c: '#9cdcfe' }, { t: ' => i.qty < ', c: '#d4d4d4' }, { t: '10', c: '#b5cea8' }, { t: ');', c: '#d4d4d4' }],
      null,
      [{ t: '  return', c: '#c586c0' }, { t: ' <StockTable rows={lowStock} />;', c: '#d4d4d4' }],
      [{ t: '}', c: '#d4d4d4' }],
    ],
  },
  {
    file: 'BookingPortal.tsx',
    lines: [
      [{ t: '"use client"', c: '#4ec9b0' }, { t: ';', c: '#d4d4d4' }],
      null,
      [{ t: 'import', c: '#c586c0' }, { t: ' { useState } from ', c: '#d4d4d4' }, { t: '"react"', c: '#ce9178' }, { t: ';', c: '#d4d4d4' }],
      null,
      [{ t: 'interface', c: '#c586c0' }, { t: ' Slot {', c: '#d4d4d4' }],
      [{ t: '  time:', c: '#9cdcfe' }, { t: ' string;', c: '#d4d4d4' }, { t: '  booked:', c: '#9cdcfe' }, { t: ' boolean;', c: '#d4d4d4' }],
      [{ t: '}', c: '#d4d4d4' }],
      null,
      [{ t: 'export default function', c: '#c586c0' }, { t: ' BookingPortal', c: '#dcdcaa' }, { t: '() {', c: '#d4d4d4' }],
      [{ t: '  const', c: '#c586c0' }, { t: ' [slots] = ', c: '#d4d4d4' }, { t: 'useState', c: '#dcdcaa' }, { t: '<Slot[]>(', c: '#d4d4d4' }, { t: '[]', c: '#569cd6' }, { t: ');', c: '#d4d4d4' }],
      [{ t: '  const', c: '#c586c0' }, { t: ' [pick, setPick] = ', c: '#d4d4d4' }, { t: 'useState', c: '#dcdcaa' }, { t: '<Slot | null>(', c: '#d4d4d4' }, { t: 'null', c: '#569cd6' }, { t: ');', c: '#d4d4d4' }],
      null,
      [{ t: '  const', c: '#c586c0' }, { t: ' confirm = ', c: '#d4d4d4' }, { t: 'async', c: '#c586c0' }, { t: ' () => {', c: '#d4d4d4' }],
      [{ t: '    await', c: '#c586c0' }, { t: ' book({ slot: pick });', c: '#d4d4d4' }],
      [{ t: '  };', c: '#d4d4d4' }],
      null,
      [{ t: '  return', c: '#c586c0' }, { t: ' <Calendar slots={slots} onPick={setPick} />;', c: '#d4d4d4' }],
      [{ t: '}', c: '#d4d4d4' }],
    ],
  },
];

const PROMPTS = [
  { label: 'Build a CRM for my 20-person sales team...', idx: 0 },
  { label: 'Create an inventory system with Razorpay payments...', idx: 1 },
  { label: 'Build a booking portal for my clinic...', idx: 2 },
];

const AICanvasSimulator = ({ onOpenModal }) => {
  const { w } = useViewport();
  const isMobileCanvas = w < 640;

  const [prompt, setPrompt] = useState('');
  const [placeholderIdx, setPlaceholderIdx] = useState(0);
  const [codeSetIdx, setCodeSetIdx] = useState(0);
  const [animKey, setAnimKey] = useState(0);

  const [visibleFiles, setVisibleFiles] = useState(0);
  const [codeLine, setCodeLine] = useState(-1);
  const [codeChar, setCodeChar] = useState(0);
  const [cursorOn, setCursorOn] = useState(true);

  const timersRef = useRef([]);
  const codeSetIdxRef = useRef(0);

  const clearTimers = () => { timersRef.current.forEach(clearTimeout); timersRef.current = []; };
  const addTimer = (fn, ms) => { const id = setTimeout(fn, ms); timersRef.current.push(id); return id; };

  // Keep ref in sync
  useEffect(() => { codeSetIdxRef.current = codeSetIdx; }, [codeSetIdx]);

  // Cursor blink
  useEffect(() => {
    const id = setInterval(() => setCursorOn(v => !v), 530);
    return () => clearInterval(id);
  }, []);

  // Placeholder rotation
  useEffect(() => {
    const id = setInterval(() => setPlaceholderIdx(p => (p + 1) % PROMPTS.length), 3000);
    return () => clearInterval(id);
  }, []);

  // Main animation — re-runs on mount and on every animKey bump
  useEffect(() => {
    const isFirstLoad = animKey === 0;
    const lines = CODE_SETS[codeSetIdxRef.current].lines;

    clearTimers();
    setCodeLine(-1);
    setCodeChar(0);

    if (isFirstLoad) {
      setVisibleFiles(0);
      FILE_TREE.forEach((_, i) => addTimer(() => setVisibleFiles(i + 1), 400 + i * 160));
    }

    const codeDelay = isFirstLoad ? 400 + FILE_TREE.length * 160 + 500 : 100;

    const typeLines = (li, t) => {
      if (li >= lines.length) return;
      const line = lines[li];
      addTimer(() => { setCodeLine(li); setCodeChar(0); }, t);
      if (line === null) { typeLines(li + 1, t + 50); return; }
      const text = line.map(s => s.t).join('');
      let cur = t;
      for (let c = 1; c <= text.length; c++) {
        const cc = c; cur += 13;
        addTimer(() => setCodeChar(cc), cur);
      }
      typeLines(li + 1, cur + 55);
    };

    typeLines(0, codeDelay);
    return clearTimers;
  }, [animKey]);

  const handlePrompt = (label, idx) => {
    setPrompt(label);
    setCodeSetIdx(idx);
    setCodeLine(-1);
    setCodeChar(0);
    codeSetIdxRef.current = idx;
    setAnimKey(k => k + 1);
  };

  const renderCodeLine = (line, i) => {
    if (i > codeLine) return null;
    if (line === null) return <div key={i} style={{ height: '1.6em' }} />;
    const isActive = i === codeLine;
    const text = line.map(s => s.t).join('');
    const vis = isActive ? codeChar : text.length;
    let rem = vis;
    const segs = [];
    for (let j = 0; j < line.length; j++) {
      if (rem <= 0) break;
      const take = Math.min(rem, line[j].t.length);
      segs.push(<span key={j} style={{ color: line[j].c }}>{line[j].t.slice(0, take)}</span>);
      rem -= take;
    }
    return (
      <div key={i} style={{ fontFamily: FONT, fontSize: 12, fontWeight: 400, lineHeight: 1.6, whiteSpace: 'pre' }}>
        {segs}
        {isActive && <span style={{ display: 'inline-block', width: 1.5, height: '0.85em', background: cursorOn ? 'var(--c-main)' : 'transparent', verticalAlign: 'middle', marginLeft: 1 }} />}
      </div>
    );
  };

  const activeSet = CODE_SETS[codeSetIdx];

  // Folder/file chevron icon
  const ChevronRight = () => (
    <svg width="8" height="8" viewBox="0 0 8 8" fill="none" style={{ flexShrink: 0 }}>
      <path d="M2.5 1.5L5.5 4L2.5 6.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
  const ChevronDown = () => (
    <svg width="8" height="8" viewBox="0 0 8 8" fill="none" style={{ flexShrink: 0 }}>
      <path d="M1.5 2.5L4 5.5L6.5 2.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
  const FolderIcon = () => (
    <svg width="13" height="12" viewBox="0 0 13 12" fill="none" style={{ flexShrink: 0 }}>
      <path d="M1 3.5C1 2.67 1.67 2 2.5 2H5L6.5 3.5H10.5C11.33 3.5 12 4.17 12 5V9C12 9.83 11.33 10.5 10.5 10.5H2.5C1.67 10.5 1 9.83 1 9V3.5Z" fill="rgba(var(--c-main-rgb),0.7)" />
    </svg>
  );
  const FileIcon = ({ active }) => (
    <svg width="11" height="13" viewBox="0 0 11 13" fill="none" style={{ flexShrink: 0 }}>
      <path d="M1 1.5C1 1.22 1.22 1 1.5 1H6.5L10 4.5V11.5C10 11.78 9.78 12 9.5 12H1.5C1.22 12 1 11.78 1 11.5V1.5Z" fill={active ? 'rgba(var(--c-main-rgb),0.9)' : 'rgba(255,255,255,0.25)'} />
      <path d="M6.5 1V4.5H10" stroke={active ? 'var(--c-main)' : 'rgba(255,255,255,0.15)'} strokeWidth="0.8" fill="none" />
    </svg>
  );

  return (
    <div style={{ position: 'relative', width: '100%', marginTop: 16, marginBottom: 0 }}>
      <div style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%,-50%)', width: '80%', height: '80%', background: 'radial-gradient(circle, rgba(var(--c-main-rgb),0.12) 0%, transparent 70%)', filter: 'blur(60px)', zIndex: 0, pointerEvents: 'none' }} />
      <SpotlightCard theme="dark" style={{ padding: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column', height: 530, zIndex: 1, position: 'relative', border: '0.5px solid rgba(var(--c-main-rgb),0.4)', background: '#0c0c0e', boxShadow: '0 24px 64px rgba(0,0,0,0.5)' }}>
        <div style={{ display: 'flex', flexDirection: 'column', height: '100%', width: '100%', minHeight: 0 }}>

          {/* Title bar */}
          <div style={{ padding: '10px 16px', background: '#161618', borderBottom: '1px solid rgba(255,255,255,0.06)', display: 'flex', gap: 8, alignItems: 'center', flexShrink: 0 }}>
            <div style={{ width: 10, height: 10, borderRadius: '50%', background: '#ff5f57' }} />
            <div style={{ width: 10, height: 10, borderRadius: '50%', background: '#febc2e' }} />
            <div style={{ width: 10, height: 10, borderRadius: '50%', background: '#28c840' }} />
            <div style={{ marginLeft: 'auto', fontSize: 11, color: 'rgba(255,255,255,0.3)', fontFamily: FONT, fontWeight: 400 }}>aakaar — {activeSet.file}</div>
          </div>

          {/* Editor area */}
          <div style={{ flex: 1, display: 'flex', overflow: 'hidden', minHeight: 0 }}>

            {/* File tree */}
            {!isMobileCanvas && (
              <div style={{ width: 190, background: '#111113', borderRight: '1px solid rgba(255,255,255,0.05)', flexShrink: 0, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
                <div style={{ padding: '10px 10px 8px', flexShrink: 0 }}>
                  <div style={{ padding: '6px 10px', background: 'rgba(var(--c-main-rgb),0.08)', border: '0.5px solid rgba(var(--c-main-rgb),0.3)', borderRadius: 12, display: 'flex', gap: 6, alignItems: 'center' }}>
                    <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                      <circle cx="5" cy="5" r="3.5" stroke="var(--c-main)" strokeWidth="1.2" />
                      <path d="M8 8L10.5 10.5" stroke="var(--c-main)" strokeWidth="1.2" strokeLinecap="round" />
                    </svg>
                    <span style={{ color: 'rgba(255,255,255,0.35)', fontSize: 11, fontFamily: FONT, fontWeight: 400 }}>Search</span>
                  </div>
                </div>
                <div style={{ flex: 1, overflowY: 'auto', padding: '2px 6px 8px' }}>
                  {FILE_TREE.slice(0, visibleFiles).map((item, i) => {
                    const isActive = !item.isFolder && item.name === activeSet.file;
                    return (
                      <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '3px 4px', paddingLeft: 4 + item.level * 14, borderRadius: 4, background: isActive ? 'rgba(var(--c-main-rgb),0.1)' : 'transparent', animation: 'fadeIn 0.2s ease-out' }}>
                        {item.isFolder
                          ? <><span style={{ color: 'rgba(255,255,255,0.3)', display: 'flex' }}>{item.expanded ? <ChevronDown /> : <ChevronRight />}</span><FolderIcon /></>
                          : <><span style={{ display: 'inline-block', width: 13 }} /><FileIcon active={isActive} /></>
                        }
                        <span style={{ fontSize: 12, fontFamily: FONT, fontWeight: 400, color: isActive ? 'var(--c-main)' : item.level === 0 ? '#e0e0e0' : 'rgba(255,255,255,0.55)', marginLeft: 1 }}>{item.name}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Code editor */}
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', background: '#0d0d0f', minWidth: 0, minHeight: 0 }}>
              {/* Tab bar */}
              <div style={{ padding: '0 12px', borderBottom: '1px solid rgba(255,255,255,0.05)', background: '#111113', display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0, height: 34 }}>
                <div style={{ padding: '0 12px', height: '100%', display: 'flex', alignItems: 'center', gap: 6, background: '#0d0d0f', borderRight: '1px solid rgba(255,255,255,0.05)', borderTop: '1px solid var(--c-main)' }}>
                  <FileIcon active={true} />
                  <span style={{ fontSize: 12, fontFamily: FONT, fontWeight: 400, color: 'rgba(255,255,255,0.8)' }}>{activeSet.file}</span>
                </div>
              </div>

              {/* Scrollable code content */}
              <div style={{ flex: 1, overflowY: 'auto', overflowX: 'auto', display: 'flex', minHeight: 0 }}>
                {/* Line numbers */}
                <div style={{ padding: '14px 10px', color: 'rgba(255,255,255,0.18)', textAlign: 'right', userSelect: 'none', minWidth: 36, flexShrink: 0, fontFamily: FONT, fontSize: 11, fontWeight: 400, lineHeight: 1.6, borderRight: '1px solid rgba(255,255,255,0.04)' }}>
                  {activeSet.lines.slice(0, Math.max(0, codeLine + 1)).map((_, i) => (
                    <div key={i} style={{ height: '1.6em' }}>{i + 1}</div>
                  ))}
                </div>
                {/* Code lines */}
                <div style={{ flex: 1, padding: '14px 16px', minWidth: 0 }}>
                  {activeSet.lines.map((line, i) => renderCodeLine(line, i))}
                </div>
              </div>

              {/* Status bar */}
              <div style={{ padding: '4px 14px', background: 'rgba(var(--c-main-rgb),0.06)', borderTop: '1px solid rgba(var(--c-main-rgb),0.12)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0 }}>
                <span style={{ fontSize: 10, fontFamily: FONT, fontWeight: 400, color: 'rgba(var(--c-main-rgb),0.7)' }}>TypeScript JSX</span>
                <span style={{ fontSize: 10, fontFamily: FONT, fontWeight: 400, color: 'rgba(255,255,255,0.2)' }}>Powered by Claude Opus 4.6</span>
              </div>
            </div>
          </div>

          {/* Bottom bar */}
          <div style={{ padding: '4px 10px 6px', background: '#0e0e10', borderTop: '0.5px solid rgba(var(--c-main-rgb),0.15)', display: 'flex', flexDirection: 'column', gap: 4, flexShrink: 0 }}>
              <div style={{ display: 'flex', gap: 6, overflowX: 'auto' }}>
              {PROMPTS.map((p) => (
                <button key={p.idx} onClick={() => handlePrompt(p.label, p.idx)} style={{ padding: '2px 8px', background: p.idx === codeSetIdx ? 'rgba(var(--c-main-rgb),0.1)' : 'rgba(255,255,255,0.04)', border: `0.5px solid ${p.idx === codeSetIdx ? 'rgba(var(--c-main-rgb),0.5)' : 'rgba(255,255,255,0.12)'}`, borderRadius: 12, color: p.idx === codeSetIdx ? 'var(--c-main)' : 'rgba(255,255,255,0.4)', fontSize: 12, whiteSpace: 'nowrap', cursor: 'pointer', fontFamily: FONT, fontWeight: 400, transition: 'all 0.2s' }}>{p.label}</button>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <div style={{ flex: 1, position: 'relative', cursor: 'pointer' }} onClick={onOpenModal}>
                <span style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', fontSize: 13, color: 'var(--c-main)' }}>✦</span>
                <div style={{ width: '100%', background: 'rgba(var(--c-main-rgb),0.05)', border: '0.5px solid rgba(var(--c-main-rgb),0.35)', borderRadius: 8, padding: '5px 12px 5px 30px', color: 'rgba(var(--c-main-rgb),0.65)', fontSize: 12, fontFamily: FONT, fontWeight: 400 }}>
                  {prompt || PROMPTS[placeholderIdx].label}
                </div>
              </div>
              <button onClick={onOpenModal} style={{ padding: '5px 14px', height: 32, background: 'linear-gradient(108deg, var(--c-main) 35%, #ffc105 103%)', border: 'none', borderRadius: 8, color: '#fff', fontWeight: 400, whiteSpace: 'nowrap', cursor: 'pointer', fontFamily: FONT, fontSize: 12 }}>Build</button>
            </div>
          </div>

        </div>
      </SpotlightCard>
    </div>
  );
};

export default AICanvasSimulator;
