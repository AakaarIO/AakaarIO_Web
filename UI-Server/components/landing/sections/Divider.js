import { useState, useEffect } from "react";
import { hexToRgb } from "@/lib/utils.js";
import { Reveal, SplitReveal } from '../ui/Reveal.js';
import { Icons, IconDiscord, IconLinkedIn, IconX, IconInstagram } from '../ui/Icons.js'
import { SpotlightCard, RippleBtn, RandomAnimatedButton } from '../ui/Button.js';
import { Counter, AnimatedBars, AnimatedCircle } from "../ui/DataViz.js";
import AICanvasSimulator from '../simulators/AICanvasSimulator';
import { BRAND_THEMES } from "@/lib/constants.js";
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



    const [brandIdx, setBrandIdx] = useState(0);

    const [isGeneratingBrand, setIsGeneratingBrand] = useState(false);

    const currentBrand = BRAND_THEMES[brandIdx];
    useEffect(() => {
        const brand = BRAND_THEMES[brandIdx];

        const rootStyle = document.documentElement.style;
        rootStyle.setProperty('--c-dark', brand.colors[3]);
        rootStyle.setProperty('--c-main', brand.colors[4]);
        rootStyle.setProperty('--c-light', brand.colors[5]);
        rootStyle.setProperty('--c-dark-rgb', hexToRgb(brand.colors[3]));
        rootStyle.setProperty('--c-main-rgb', hexToRgb(brand.colors[4]));
        rootStyle.setProperty('--c-light-rgb', hexToRgb(brand.colors[5]));
    }, [brandIdx]);

    const handleGenerateBrand = () => {
        if (isGeneratingBrand) return;
        setIsGeneratingBrand(true);
        let count = 0;
        const interval = setInterval(() => {
            setBrandIdx(Math.floor(Math.random() * BRAND_THEMES.length));
            count++;
            if (count > 6) {
                clearInterval(interval);
                setBrandIdx((prev) => (prev + 1) % BRAND_THEMES.length);
                setIsGeneratingBrand(false);
            }
        }, 150);
    };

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
                brandIdx={brandIdx}
                setBrandIdx={setBrandIdx}
                isGeneratingBrand={isGeneratingBrand}
                handleGenerateBrand={handleGenerateBrand}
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
                minHeight: '100vh'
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