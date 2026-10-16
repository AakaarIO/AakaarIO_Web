import { useState } from "react";
import { Reveal, SplitReveal } from '../ui/Reveal.js';
import { Icons, IconDiscord, IconLinkedIn, IconX, IconInstagram } from '../ui/Icons.js'
import { SpotlightCard, RippleBtn, RandomAnimatedButton } from '../ui/Button.js';
import { Counter, AnimatedBars, AnimatedCircle } from "../ui/DataViz.js";
import AICanvasSimulator from '../simulators/AICanvasSimulator';
import LogoSimulator from "../simulators/LogoSimulator.js";
import { FAQItem } from '../modals/Modals.js';
import { NoiseOverlay } from "../ui/TextOverlays.js";
import Footer from '../sections/Footer.js';
import GenerationWorkflow from '../sections/WorkFlow.js';
import BrandGenerator from '../sections/BrandGenerator.js';
import FAQ from '../sections/FAQ.js';
import JoinUs from '../sections/JoinUs.js';
import StartBuilding from '../sections/StartBuilding.js';

export function SectionDivider({
    type = "valley",
    glow = false,
    isMobile,
    isTablet,
    activeWaitlistCount,
    setModalOpen,

}) {


    const capCols = isMobile ? '1fr' : isTablet ? '1fr 1fr' : 'repeat(3,1fr)';
    const statCols = isMobile ? '1fr 1fr' : 'repeat(4,1fr)';
    const scaleCols = isMobile ? '1fr' : '1fr 1fr';
    const brandCols = isMobile ? '1fr' : '1fr 1.2fr';
    const [openFaqIndex, setOpenFaqIndex] = useState(null);

    // Note: the live --c-main/--c-dark/--c-light brand colour is owned
    // entirely by <BrandGenerator> below, which only re-applies the theme
    // when the visitor actually picks a new one (see its own mount guard).
    // This component used to keep a second, unpersisted brandIdx + an
    // unconditional useEffect that reset those same CSS variables to theme
    // 0 (default orange) on every mount — including every time you
    // navigated back to "/" from elsewhere in the app, which is what made
    // the colour "snap back" after visiting Build.io. Don't re-add a
    // second writer here; BrandGenerator is the single source of truth.

    const stats = [
        { value: '10', suffix: '+', label: 'Tools Replaced' },
        { value: '0', suffix: '', label: 'Setup Required' },
        { value: '100', suffix: '%', label: 'Mobile Optimized' },
        { value: '24', suffix: '/7', label: 'Secure Hosting' },
    ];


    const capabilities = [
        { icon: <Icons.Lightning />, title: 'All-In-One Platform', desc: 'You don\'t need a separate website builder, form tool, and database. Aakaario combines them all to save you money.' },
        { icon: <Icons.Database />, title: 'Ready-To-Use Database', desc: 'Easily collect emails, save customer requests, or track inventory. A secure database is automatically created for your business.' },
        { icon: <Icons.Palette />, title: 'Custom Branding', desc: 'Tell us the look you want. Our system automatically picks the perfect fonts, colors, and layout for your brand.' },
        { icon: <Icons.Chart />, title: 'Free Analytics', desc: 'See exactly how many people are visiting your website without paying for confusing third-party tracking tools.' },
        { icon: <Icons.Search />, title: 'Fast & SEO Friendly', desc: 'Your website is built to load instantly on phones and computers, helping you rank higher on Google search results.' },
        { icon: <Icons.Rocket />, title: 'You Own Your Data', desc: 'Unlike other platforms, you can export your entire website and customer data at any time. You are never locked in.' },
    ];

    return (
        <>
            <GenerationWorkflow
                isMobile={isMobile}
                isTablet={isTablet}
            />
            <svg viewBox="0 0 1200 300" preserveAspectRatio="none" style={{ display: 'block', width: '100%', height: 200 }}>
                <path d="M0,0 Q600,260 1200,0 L1200,300 L0,300 Z" fill="#f7f3f1" />
            </svg>

            <BrandGenerator
                isMobile={isMobile}
                isTablet={isTablet}
            />
            <svg viewBox="0 0 1200 300" preserveAspectRatio="none" style={{ display: 'block', width: '100%', height: isMobile ? 150 : 200 }}>
                <path d="M0,300 Q600,40 1200,300 L1200,0 L0,0 Z" fill="#f7f3f1" />
            </svg>

            <section id="faqs" style={{
                position: 'relative',
                // Same near-black as the other dark sections, with a soft glow
                // in the live brand colour instead of the old photo backdrop.
                backgroundColor: '#0B0C0E',
                backgroundImage: 'radial-gradient(60% 40% at 25% 38%, rgba(var(--c-main-rgb), 0.10), transparent 70%), radial-gradient(45% 25% at 82% 62%, rgba(var(--c-main-rgb), 0.06), transparent 70%)',
                backgroundRepeat: 'no-repeat',
                padding: 0,
                overflow: 'hidden',
                width: '100%',
                minHeight: 'calc(100 * var(--zvh))'
            }}>
                <div style={{
                    position: 'absolute',
                    inset: 0,
                    pointerEvents: 'none',
                }} />
                <div style={{ position: 'relative', zIndex: 1 }}>
                    <FAQ isMobile={isMobile} />
                    {/* Closing CTA over the planet horizon */}
                    <StartBuilding isMobile={isMobile} onEarlyAccess={() => setModalOpen?.(true)} />

                    {/* Closing sitemap: headline, links, newsletter, legal bar */}
                    <JoinUs isMobile={isMobile} />
                </div>
            </section>

            <div id="about">
                <Footer />
            </div>
        </>
    );
}