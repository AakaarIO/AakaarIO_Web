'use client';

import React, { useState, useEffect, useRef } from 'react';
import { EditorTitleBar, EditorSidebar, Panel, Field, MiniSelect, Toggle, CONTENT_HEIGHT, editorCardClass } from '../forms/EditorChrome';

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const SIDEBAR_ITEMS = [
  { key: 'domain', label: 'Domain', icon: '⌘' },
  { key: 'ssl', label: 'SSL', icon: '⌗' },
  { key: 'edge', label: 'Edge Network', icon: '⊞' },
  { key: 'env', label: 'Environment', icon: '⚙' },
  { key: 'logs', label: 'Logs', icon: '☰' },
];

const ENVIRONMENTS = ['Production', 'Staging'];
const REGIONS = ['Global', 'US East', 'EU West'];
const CACHE_TTLS = ['1 hour', '24 hours', '7 days'];
const NODE_ENVS = ['production', 'development'];

// Line-icon set — plain currentColor strokes, matching the icon language
// used everywhere else on this page rather than emoji.
const STEP_ICONS = {
  zap: <path d="M13 3L5 13h5l-1 8 8-10h-5l1-8z" strokeLinejoin="round" />,
  link: <path d="M9 15l6-6M8 12l-2.5 2.5a3 3 0 004.2 4.2L12 16M16 12l2.5-2.5a3 3 0 00-4.2-4.2L12 8" strokeLinecap="round" strokeLinejoin="round" />,
  lock: (
    <>
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 018 0v3" strokeLinecap="round" />
    </>
  ),
};

function StepIcon({ id, size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      {STEP_ICONS[id]}
    </svg>
  );
}

const SparkleIcon = ({ size = 13 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
    <path d="M12 3l1.8 5.4L19 10l-5.2 1.6L12 17l-1.8-5.4L5 10l5.2-1.6L12 3z" />
  </svg>
);

const LOG_STEPS = [
  'Initializing deployment pipeline...',
  'Provisioning global edge server...',
  'Connecting custom domain...',
  'Generating SSL certificate...',
  'Website is live.',
];

const clock = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
};

const LaunchSimulator = () => {
  const [activeTab, setActiveTab] = useState('domain');
  const [step, setStep] = useState(0);
  const [isHovered, setIsHovered] = useState(false);

  // Domain
  const [url, setUrl] = useState('yourbusiness.com');
  const [environment, setEnvironment] = useState('Production');
  const [region, setRegion] = useState('Global');

  // SSL
  const [forceHttps, setForceHttps] = useState(true);
  const [autoRenew, setAutoRenew] = useState(true);

  // Edge Network
  const [caching, setCaching] = useState(true);
  const [cacheTtl, setCacheTtl] = useState('24 hours');
  const [compression, setCompression] = useState(true);

  // Environment
  const [nodeEnv, setNodeEnv] = useState('production');
  const [debugMode, setDebugMode] = useState(false);

  // Logs — a real feed driven by deploy progress, not decorative text.
  const [logs, setLogs] = useState([]);
  const logRef = useRef(null);

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [logs]);

  useEffect(() => {
    if (isHovered) return;
    let isMounted = true;
    const pushLog = (text) => setLogs((prev) => [...prev.slice(-5), `[${clock()}] ${text}`]);

    const runSequence = async () => {
      while (isMounted) {
        setStep(0); setActiveTab('domain'); setLogs([]);
        pushLog(LOG_STEPS[0]);
        await sleep(900);
        if (!isMounted) return; setStep(1); pushLog(LOG_STEPS[1]); await sleep(900);
        if (!isMounted) return; setStep(2); setActiveTab('ssl'); pushLog(LOG_STEPS[2]); await sleep(900);
        if (!isMounted) return; setStep(3); setActiveTab('edge'); pushLog(LOG_STEPS[3]); await sleep(900);
        if (!isMounted) return; setStep(4); setActiveTab('logs'); pushLog(`✓ ${LOG_STEPS[4]} → https://${url}`);
        await sleep(3200);
        if (!isMounted) return; setActiveTab('domain'); await sleep(600);
      }
    };
    runSequence();
    return () => { isMounted = false; };
  }, [isHovered]);

  const items = [
    { label: 'Provisioning Global Edge Server', doneText: 'Active', icon: 'zap' },
    { label: 'Connecting Custom Domain', doneText: 'Linked', icon: 'link' },
    { label: 'Generating SSL Certificate', doneText: 'Secured', icon: 'lock' },
  ];

  const live = step === 4;

  return (
    <div className={editorCardClass}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      style={{
        width: '100%', maxWidth: '100%', boxSizing: 'border-box', background: '#101014',
        border: `1px solid ${isHovered ? 'rgba(var(--c-main-rgb),0.4)' : 'rgba(255,255,255,0.1)'}`,
        borderRadius: 15, overflow: 'hidden', display: 'flex', flexDirection: 'column',
        boxShadow: '0 30px 60px rgba(0,0,0,0.5), inset 0 1px 0 rgba(255,255,255,0.05)',
        transition: 'all 0.4s ease',
      }}
    >
      <EditorTitleBar publishLabel="Publish" />

      <div style={{ display: 'flex', height: CONTENT_HEIGHT, minWidth: 0 }}>
        <EditorSidebar items={SIDEBAR_ITEMS} active={activeTab} onSelect={setActiveTab} enabled={isHovered} />

        {/* Canvas */}
        <div style={{ flex: 1, minWidth: 0, background: '#0a0a0c', padding: '18px 20px', display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, background: '#1E1E1E', padding: '8px 14px', borderRadius: 8, marginBottom: 16, border: '1px solid rgba(255,255,255,0.1)' }}>
            <div style={{ flex: 1, textAlign: 'center', fontSize: "calc(0.75rem / var(--landing-zoom, 1))", color: live ? '#4ADE80' : 'rgba(255,255,255,0.4)', fontWeight: 400, transition: 'color 0.4s', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 6 }}>
              {live && <StepIcon id="lock" size={10} />}
              {live ? `https://${url}` : 'Deploying...'}
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginBottom: 18, flex: 1 }}>
            {items.map((t, i) => {
              const isActive = step === i + 1;
              const isDone = step > i + 1;
              return (
                <div key={t.label} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: 12, borderBottom: i === items.length - 1 ? 'none' : '1px solid rgba(255,255,255,0.05)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <div style={{ width: 26, height: 26, borderRadius: 8, background: isDone ? 'rgba(74,222,128,0.1)' : isActive ? 'rgba(var(--c-main-rgb),0.1)' : 'rgba(255,255,255,0.03)', color: isDone ? '#4ADE80' : isActive ? 'var(--c-main)' : 'rgba(255,255,255,0.3)', display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'all 0.3s' }}>
                      <StepIcon id={t.icon} size={12} />
                    </div>
                    <span style={{ fontSize: "calc(0.75rem / var(--landing-zoom, 1))", color: isDone || isActive ? '#fff' : 'rgba(255,255,255,0.4)', fontWeight: 400, transition: 'all 0.3s' }}>{t.label}</span>
                  </div>
                  {isDone ? (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: "calc(0.75rem / var(--landing-zoom, 1))", color: '#4ADE80', fontWeight: 500 }}>
                      <span style={{ width: 5, height: 5, borderRadius: '50%', background: '#4ADE80', flexShrink: 0 }} />
                      {t.doneText}
                    </span>
                  ) : isActive ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                      <span style={{ fontSize: "calc(0.75rem / var(--landing-zoom, 1))", color: 'var(--c-main)', fontWeight: 600 }}>In Progress</span>
                      <div style={{ width: 12, height: 12, borderRadius: '50%', border: '2px solid rgba(var(--c-main-rgb),0.3)', borderTopColor: 'var(--c-main)', animation: 'rotate360 1s linear infinite' }} />
                    </div>
                  ) : (
                    <span style={{ fontSize: "calc(0.75rem / var(--landing-zoom, 1))", color: 'rgba(255,255,255,0.2)' }}>Waiting</span>
                  )}
                </div>
              );
            })}
          </div>

          {/* "Website is Live!" — the SAME liquid-glass recipe as the hero
              prompt box and nav (.prompt-v2--lit in globals.css): a
              translucent fill, a masked gradient rim instead of a flat
              border, and only a small, restrained glow in the box-shadow —
              not a diffuse orange bloom bleeding around the whole card.
              That bloom (0 0 70px card-wide shadow + a separate blurred
              radial-gradient layer) is what got removed here; this is
              consistent with the muted, "boxShadow: 0 0 34px at 0.09
              opacity" amount used everywhere else on this page. */}
          <div
            style={{
              position: 'relative', width: '100%', padding: '11px 15px', borderRadius: 10, boxSizing: 'border-box',
              display: 'flex', alignItems: 'center', justifyContent: live ? 'space-between' : 'center',
              // Deploying: a solid orange gradient fill, matching the site's
              // own CTA buttons — this is a button announcing an in-progress
              // action, not a glass surface. Live: the translucent
              // liquid-glass look (blur + masked rim) established above.
              background: live ? 'rgba(18, 14, 8, 0.55)' : 'var(--c-main)',
              backdropFilter: 'none',
              WebkitBackdropFilter: 'none',
              border: '1px solid transparent',
              boxShadow: live
                ? '0 14px 30px rgba(0,0,0,0.4), 0 0 22px rgba(255,138,0,0.09), inset 0 1px 0 rgba(255,255,255,0.05)'
                : '0 10px 26px rgba(var(--c-main-rgb), 0.28)',
              transition: 'all 0.5s ease', overflow: 'hidden',
            }}
          >
            {live && (
              <div aria-hidden="true" style={{
                position: 'absolute', inset: -1, borderRadius: 'inherit', padding: 1,
                background: 'rgba(255,176,100,0.55)',
                WebkitMask: 'linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)',
                WebkitMaskComposite: 'xor', maskComposite: 'exclude', pointerEvents: 'none',
              }} />
            )}
            <span style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: "calc(0.78125rem / var(--landing-zoom, 1))", fontWeight: 600, letterSpacing: '0.02em', color: live ? 'var(--c-main)' : '#fff', transition: 'color 0.4s ease' }}>
              {live ? (<><SparkleIcon size={12} />Website is Live!</>) : 'Initializing Deployment...'}
            </span>
            {live && (
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--c-main)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ position: 'relative', flexShrink: 0 }}>
                <path d="M5 12h14M13 6l6 6-6 6" />
              </svg>
            )}
          </div>
        </div>

        <Panel title={SIDEBAR_ITEMS.find((s) => s.key === activeTab)?.label}>
          {activeTab === 'domain' && (
            <>
              <Field label="URL">
                <input
                  type="text" value={url} disabled={!isHovered} onChange={(e) => setUrl(e.target.value)}
                  style={{ width: '100%', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(var(--c-main-rgb),0.25)', borderRadius: 6, color: '#fff', padding: '5px 7px', fontSize: "calc(0.75rem / var(--landing-zoom, 1))", outline: 'none', boxSizing: 'border-box' }}
                />
              </Field>
              <Field label="Environment">
                <MiniSelect value={environment} disabled={!isHovered} onChange={setEnvironment} options={ENVIRONMENTS.map((e) => ({ value: e, label: e }))} />
              </Field>
              <Field label="Region">
                <MiniSelect value={region} disabled={!isHovered} onChange={setRegion} options={REGIONS.map((r) => ({ value: r, label: r }))} />
              </Field>
            </>
          )}

          {activeTab === 'ssl' && (
            <>
              <Field label="Certificate">
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: "calc(0.75rem / var(--landing-zoom, 1))", color: step >= 3 ? '#4ADE80' : 'rgba(255,255,255,0.45)' }}>
                  <span style={{ width: 5, height: 5, borderRadius: '50%', background: step >= 3 ? '#4ADE80' : 'rgba(255,255,255,0.3)', flexShrink: 0 }} />
                  {step >= 3 ? 'Secured (TLS 1.3)' : 'Generating...'}
                </div>
              </Field>
              <Field label="Force HTTPS">
                <Toggle on={forceHttps} disabled={!isHovered} onClick={() => isHovered && setForceHttps((v) => !v)} />
              </Field>
              <Field label="Auto-renew">
                <Toggle on={autoRenew} disabled={!isHovered} onClick={() => isHovered && setAutoRenew((v) => !v)} />
              </Field>
            </>
          )}

          {activeTab === 'edge' && (
            <>
              <Field label="Caching">
                <Toggle on={caching} disabled={!isHovered} onClick={() => isHovered && setCaching((v) => !v)} />
              </Field>
              <Field label="Cache TTL">
                <MiniSelect value={cacheTtl} disabled={!isHovered || !caching} onChange={setCacheTtl} options={CACHE_TTLS.map((t) => ({ value: t, label: t }))} />
              </Field>
              <Field label="Compression">
                <Toggle on={compression} disabled={!isHovered} onClick={() => isHovered && setCompression((v) => !v)} />
              </Field>
              <Field label="Edge nodes">
                <div style={{ fontSize: "calc(0.75rem / var(--landing-zoom, 1))", color: 'rgba(255,255,255,0.55)' }}>{region === 'Global' ? '38 active' : '6 active'}</div>
              </Field>
            </>
          )}

          {activeTab === 'env' && (
            <>
              <Field label="Node env">
                <MiniSelect value={nodeEnv} disabled={!isHovered} onChange={setNodeEnv} options={NODE_ENVS.map((n) => ({ value: n, label: n }))} />
              </Field>
              <Field label="Debug mode">
                <Toggle on={debugMode} disabled={!isHovered} onClick={() => isHovered && setDebugMode((v) => !v)} />
              </Field>
              <Field label="Variables">
                <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                  {['NODE_ENV', 'API_KEY', 'DATABASE_URL'].map((v) => (
                    <div key={v} style={{ fontSize: "calc(0.75rem / var(--landing-zoom, 1))", color: 'rgba(255,255,255,0.45)', fontFamily: 'monospace', display: 'flex', justifyContent: 'space-between' }}>
                      <span>{v}</span><span>••••</span>
                    </div>
                  ))}
                </div>
              </Field>
            </>
          )}

          {activeTab === 'logs' && (
            <Field label="Deploy log">
              <div ref={logRef} style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 210, overflowY: 'auto', fontFamily: 'monospace' }}>
                {logs.length === 0 && <div style={{ fontSize: "calc(0.75rem / var(--landing-zoom, 1))", color: 'rgba(255,255,255,0.3)' }}>Waiting for deploy...</div>}
                {logs.map((l, i) => (
                  <div key={i} style={{ fontSize: "calc(0.75rem / var(--landing-zoom, 1))", lineHeight: 1.5, color: l.includes('✓') ? '#4ADE80' : 'rgba(255,255,255,0.5)', wordBreak: 'break-word' }}>{l}</div>
                ))}
              </div>
            </Field>
          )}
        </Panel>
      </div>
    </div>
  );
};

export default LaunchSimulator;
