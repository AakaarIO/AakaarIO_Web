import React from 'react';
import { FAQ_DATA } from '@/lib/data';
import { Reveal, SplitReveal } from '../ui/Reveal';
import FAQItem from '../modals/Modals';

const FAQ = ({ isMobile, openFaqIndex, setOpenFaqIndex }) => {
  return (
    <section style={{ background: '#09090b', padding: isMobile ? '80px 16px 100px' : '140px 20px 160px' }}>
      <div style={{ maxWidth: 760, margin: '0 auto' }}>
        <Reveal style={{ textAlign: 'center', marginBottom: isMobile ? 40 : 64 }}>
          <p style={{ color: 'var(--c-main)', fontSize: 12, fontWeight: 400, letterSpacing: '0.2em', textTransform: 'uppercase', marginBottom: 20 }}>Got Questions?</p>
          <SplitReveal text="Frequently Asked Questions" highlight={['Questions']} style={{ fontSize: isMobile ? 'clamp(34px,9vw,54px)' : 'clamp(44px,5.5vw,76px)', fontWeight: 400, color: '#fff', justifyContent: 'center' }} delay={0.06} />
        </Reveal>
        {FAQ_DATA.map((item, i) => (
          <FAQItem key={i} q={item.q} a={item.a} index={i} isOpen={openFaqIndex === i} onToggle={() => setOpenFaqIndex(openFaqIndex === i ? null : i)} />
        ))}
      </div>
    </section>
  );
};

export default FAQ;