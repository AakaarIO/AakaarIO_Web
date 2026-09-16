'use client';

import React from 'react';
import { STATS } from '@/lib/data';
import AICanvasSimulator from '../simulators/AICanvasSimulator';
import { SpotlightCard } from '../ui/Button';
import { Reveal, SplitReveal } from '../ui/Reveal';
import { Counter, AnimatedBars, AnimatedCircle } from '../ui/DataViz';
import GenerationWorkflow from '../sections/WorkFlow.js';

const Stats = ({ isMobile, setModalOpen }) => {
  const statCols = isMobile ? '1fr 1fr' : 'repeat(4,1fr)';
  const scaleCols = isMobile ? '1fr' : '1fr 1fr';
  const cardBackground = 'rgba(255,255,255,0.05)';
  const cardBorder = '0.5px solid rgba(123,123,123,0.7)';

  return (
    <section style={{ background: '#09090b', padding: isMobile ? '200px 16px 0' : '300px 20px 0', position: 'relative', overflow: 'hidden' }}>
      <div style={{ position: 'absolute', left: 0, right: 0, top: -2, pointerEvents: 'none' }}>
        <svg viewBox="0 0 1200 300" preserveAspectRatio="none" style={{ display: 'block', width: '100%', height: isMobile ? 150 : 200 }}>
          <defs>
            <linearGradient id="statsTopGradient" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="var(--c-main)" stopOpacity="0.65" />
              <stop offset="50%" stopColor="var(--c-main)" stopOpacity="1" />
              <stop offset="100%" stopColor="var(--c-main)" stopOpacity="0.65" />
            </linearGradient>
          </defs>
          <path d="M0,300 Q600,40 1200,300 L1200,0 L0,0 Z" fill="#f7f3f1" />
          <path d="M0,300 Q600,40 1200,300" stroke="url(#statsTopGradient)" strokeWidth={isMobile ? 10 : 14} fill="none" strokeLinecap="round" />
        </svg>
      </div>
      <div style={{ maxWidth: 1060, margin: '0 auto', paddingTop: isMobile ? 28 : 44 }}>
        <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', marginBottom: isMobile ? 40 : 56, flexWrap: 'wrap', gap: 24, textAlign: 'center' }}>
          <Reveal from="left" style={{ width: '100%' }}>
            <p style={{ color: 'var(--c-main)', fontSize: 16, fontWeight: 400, letterSpacing: '0em', textTransform: 'uppercase', marginBottom: 20, textAlign: 'center' }}>AI Code & UI Generation</p>
            <SplitReveal text="Grow without limits" style={{ fontSize: isMobile ? 'clamp(28px,6vw,42px)' : 'clamp(36px,4.5vw,60px)', fontWeight: 400, color: '#fff', justifyContent: 'center' }} delay={0.09} />
          </Reveal>
        </div>
        <Reveal delay={0.1} style={{ display: 'grid', gridTemplateColumns: statCols, gap: 36, marginBottom: 64 }}>
          {STATS.map((s, i) => (
            <SpotlightCard key={i} theme="dark" style={{ textAlign: 'center', padding: isMobile ? '20px 12px' : '30px 16px', background: cardBackground, border: cardBorder }}>
              <div style={{ fontSize: isMobile ? 42 : 64, fontWeight: 400, marginBottom: 10, color: 'var(--c-main)' }}>
                <Counter target={s.value} suffix={s.suffix} format={s.value > 100} />
              </div>
              <div style={{ color: 'rgba(255,255,255,0.7)', fontSize: 16, fontWeight: 400, textTransform: 'uppercase' }}>{s.label}</div>
            </SpotlightCard>
          ))}
        </Reveal>
        <div style={{ display: 'grid', gridTemplateColumns: scaleCols, gap: 28 }}>
          <Reveal delay={0.12}>
            <SpotlightCard theme="dark" style={{ padding: isMobile ? 20 : 32, background: cardBackground, border: cardBorder }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: isMobile ? 12 : 18, marginBottom: 28 }}>
                {[{ label: 'Visitors', target: 85458, align: 'left' }, { label: 'Page Views', target: 581256, align: 'center' }, { label: 'Bounce', target: 26, suffix: '%', align: 'right' }].map((stat) => (
                  <div key={stat.label} style={{ textAlign: stat.align }}>
                    <div style={{ fontSize: 16, color: 'rgba(255,255,255,0.7)', marginBottom: 8, textTransform: 'uppercase', fontWeight: 400 }}>{stat.label}</div>
                    <div style={{ fontSize: isMobile ? 24 : 32, fontWeight: 400, color: '#fff' }}><Counter target={stat.target} suffix={stat.suffix || ''} format={stat.target > 100} /></div>
                  </div>
                ))}
              </div>
              <AnimatedBars />
            </SpotlightCard>
          </Reveal>
          <Reveal delay={0.26}>
            <div style={{ padding: isMobile ? 20 : 32, textAlign: 'left' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 28 }}>
                <div style={{ width: 34, height: 32, background: 'var(--c-main)', borderRadius: 8, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'white' }}>G</div>
                <span style={{ color: '#fff', fontSize: 16, fontWeight: 400 }}>Google Lighthouse</span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: isMobile ? 12 : 22 }}>
                <AnimatedCircle score={99} label="SEO" color="var(--c-main)" delay={0.2} valueSize={14} labelSize={11} />
                <AnimatedCircle score={100} label="Performance" color="var(--c-dark)" delay={0.4} valueSize={14} labelSize={11} />
                <AnimatedCircle score={99} label="Accessibility" color="var(--c-light)" delay={0.6} valueSize={14} labelSize={11} />
              </div>
              <p style={{ marginTop: 18, color: 'rgba(125,123,123,0.7)', fontSize: 16, lineHeight: 1.7, textAlign: 'left', maxWidth: 420, marginLeft: 0, marginRight: 'auto' }}>
                SEO optimization that boosts your site's traffic and reach.
              </p>
            </div>
          </Reveal>
        </div>
        <Reveal delay={0.1}>
          <div style={{ textAlign: 'center', marginTop: isMobile ? 56 : 84 }}>
            <p style={{ color: 'var(--c-main)', fontSize: 16, fontWeight: 400, letterSpacing: '0em', textTransform: 'uppercase', marginBottom: 20 }}>AI Code & UI Generation</p>
            <SplitReveal text="Prompt it. See it built." highlight={['built']} style={{ fontSize: isMobile ? 'clamp(28px,6vw,42px)' : 'clamp(36px,4.5vw,60px)', fontWeight: 400, color: '#fff', justifyContent: 'center' }} delay={0.05} />
          </div>
          <AICanvasSimulator onOpenModal={() => setModalOpen(true)} />
        </Reveal>
      </div>
    </section>
  );
};

export default Stats;