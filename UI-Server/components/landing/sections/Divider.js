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

export function SectionDivider({
    type = "valley",
    glow = false,
    isMobile,
    isTablet,
    activeWaitlistCount,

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
                <defs>
                    <linearGradient id="curveGradient" x1="0%" y1="0%" x2="100%" y2="0%">
                        <stop offset="0%" stopColor="var(--c-main)" stopOpacity="0.6" />
                        <stop offset="50%" stopColor="var(--c-main)" stopOpacity="1" />
                        <stop offset="100%" stopColor="var(--c-main)" stopOpacity="0.6" />
                    </linearGradient>
                </defs>
                <path d="M0,0 Q600,260 1200,0 L1200,300 L0,300 Z" fill="#f7f3f1" />
                <path d="M0,0 Q600,260 1200,0" stroke="url(#curveGradient)" strokeWidth="14" fill="none" strokeLinecap="round" />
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

            <section id="faqs" style={{
                position: 'relative',
                backgroundImage: `url(/assets/bottom-bg.png)`,
                backgroundPosition: 'center top',
                backgroundRepeat: 'no-repeat',
                backgroundAttachment: 'scroll',
                padding: 0,
                overflow: 'hidden',
                width: '100%',
                minHeight: '100vh'
            }}>
                <div style={{
                    position: 'absolute',
                    inset: 0
                }} />
                <div style={{ position: 'relative', zIndex: 1 }}>
                    <div style={{
                        padding: isMobile ? '80px 16px 100px' : '140px 20px 0px',
                        marginBottom: 0,
                        background: 'transparent'
                    }}>
                        <div style={{ maxWidth: 760, margin: '0 auto' }}>
                            <Reveal style={{ textAlign: 'center', marginBottom: isMobile ? 40 : 64 }}>
                                <p style={{ fontSize: 12, fontWeight: 400, letterSpacing: '0.2em', textTransform: 'uppercase', marginBottom: 20 }}>Got Questions?</p>
                                <SplitReveal text="Frequently Asked Questions" highlight={['Questions']} style={{ fontSize: isMobile ? 'clamp(34px,9vw,54px)' : 'clamp(44px,5.5vw,76px)', fontWeight: 400, color: '#fff', justifyContent: 'center', background: 'transparent' }} delay={0.06} />
                            </Reveal>
                            {[
                                { q: 'What exactly is Aakaar?', a: 'Aakaario is an all-in-one platform for small businesses and founders. We help you build your website, collect customer info, and host your business online without needing to hire a developer.' },
                                { q: 'Do I need to know how to code?', a: 'Not at all. If you can type a sentence describing your business, you can use our platform. We handle all the technical setup for you.' },
                                { q: 'How is this different from other website builders?', a: 'Other builders only give you a front page. If you want forms, databases, or analytics, you have to pay extra. Aakaario gives you everything in one simple package.' },
                                { q: 'Can I use my own domain name?', a: 'Yes! You can easily connect your own custom domain, and we will automatically secure it for you.' },
                                { q: 'What if I decide to leave the platform?', a: 'We never hold your business hostage. You can export your entire website and all your customer data at any time.' },
                            ].map((item, i) => (
                                <FAQItem key={i} q={item.q} a={item.a} index={i} isOpen={openFaqIndex === i} onToggle={() => setOpenFaqIndex(openFaqIndex === i ? null : i)} />
                            ))}
                        </div>
                    </div>
                    <div style={{ position: 'relative', minHeight: '86vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', padding: isMobile ? '80px 16px' : '100px 20px', marginTop: '0px' }}>
                        <div style={{
                            position: 'absolute', inset: 0,
                        }} />
                        <div style={{
                            position: 'absolute', inset: 0,

                        }} />
                        <div style={{
                            position: 'absolute', inset: 0,

                        }} />
                        <NoiseOverlay opacity={0.016} />
                        <div style={{ position: 'relative', zIndex: 10, maxWidth: 640, margin: '0 auto', textAlign: 'center' }}>
                            <p style={{ marginBottom: 40, margintop: 0 }}> Still not answered? We read every email.</p>
                            <Reveal>
                                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10, padding: '8px 24px', fontSize: 11, color: 'var(--c-main)', marginBottom: 40, fontWeight: 400 }}>
                                    <button
                                        style={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',

                                            gap: isMobile ? '8px' : '12px',

                                            width: isMobile ? '220px' : '320px',
                                            height: isMobile ? '64px' : '95px',

                                            border: '1.5px solid var(--c-main)',

                                            borderRadius: isMobile ? '14px' : '18px',

                                            background: 'rgba(var(--c-main-rgb),0.12)',

                                            color: 'var(--c-main)',

                                            fontWeight: 500,

                                            fontSize: isMobile ? '14px' : '18px',

                                            cursor: 'pointer',

                                            outline: 'none',

                                            boxShadow: 'none',

                                            padding: isMobile ? '0 18px' : '0 28px',
                                        }}
                                    >
                                        <svg
                                            xmlns="http://www.w3.org/2000/svg"
                                            width="26"
                                            height="26"
                                            fill="none"
                                            viewBox="0 0 24 24"
                                            stroke="currentColor"
                                            strokeWidth="2"
                                        >
                                            <path
                                                strokeLinecap="round"
                                                strokeLinejoin="round"
                                                d="M4 6h16v12H4z"
                                            />
                                            <path
                                                strokeLinecap="round"
                                                strokeLinejoin="round"
                                                d="M4 7l8 6 8-6"
                                            />
                                        </svg>

                                        Contact us
                                    </button>
                                </div>
                            </Reveal>
                            <Reveal delay={0.14}>
                                <h2 style={{ fontSize: isMobile ? 'clamp(46px,11vw,72px)' : 'clamp(54px,8.5vw,104px)', fontWeight: 400, marginBottom: 28, color: 'white', letterSpacing: '-0.04em', fontFamily: 'syne' }}>
                                    <span className="orange-text" style={{ fontWeight: 500 }}>Start building</span><br />for free today
                                </h2>
                            </Reveal>
                            <Reveal delay={0.28}>
                                <p style={{ color: 'rgba(255,255,255,0.5)', fontSize: isMobile ? 14 : 16, marginBottom: 56, maxWidth: 440, margin: '0 auto 56px' }}>
                                    Your next software product starts with one sentence. Aakaario handles the backend, the database, the deployment, and the security while you focus on what only you can build
                                </p>
                            </Reveal>
                            <Reveal delay={0.4}>
                                <div style={{ display: 'flex', justifyContent: 'center', gap: 16, flexWrap: 'wrap' }}>
                                    <RippleBtn className="cta-btn" style={{
                                        padding: isMobile ? '16px 32px' : '18px 44px', borderRadius: 50, fontSize: 13,
                                        background: 'linear-gradient(96.22deg, var(--c-main), var(--c-light))'

                                    }} onClick={() => setModalOpen(true)}>Get Early Access →</RippleBtn>
                                    <button className="outline-btn"
                                        style={{
                                            padding: isMobile ? '16px 32px' : '18px 44px',
                                            borderRadius: 50,
                                            border: '1px solid var(--c-main)',
                                            fontSize: 13,
                                            color: 'var(--c-main)'
                                        }} onClick={() => setModalOpen(true)}>See What It Builds</button>
                                </div>
                            </Reveal>
                        </div>
                    </div>

                    {/* The Future Section */}
                    <div style={{
                        padding: isMobile ? '80px 16px' : '20px',
                        background: `linear-gradient(181.21deg, rgba(0,0,0,0) 66%, var(--c-main) 25.24%, rgba(0,0,0,0) 65%, rgba(var(--c-main-rgb),0.5) 100%)`
                    }}>
                        <div style={{ maxWidth: 1200, margin: '0 auto' }}>
                            <Reveal style={{ marginBottom: isMobile ? 60 : 80 }}>
                                <h2 style={{ fontSize: isMobile ? 'clamp(32px,8vw,56px)' : 'clamp(48px,6vw,72px)', fontWeight: 400, color: 'white', marginBottom: 16, letterSpacing: '-0.02em' }}>
                                    Let's build the <span style={{ color: currentBrand.primary, fontWeight: 700 }}>future</span>.<br />Join us now !
                                </h2>
                            </Reveal>

                            <div style={{
                                display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: isMobile ? 32 : 48
                            }}>
                                {/* Left Column - Links */}
                                <Reveal delay={0.1}>
                                    <div style={{ background: '#000', borderRadius: 24, padding: isMobile ? 32 : 40, border: '1px solid rgba(255,255,255,0.1)' }}>
                                        <h3 style={{ fontSize: 18, fontWeight: 600, color: 'white', marginBottom: 32 }}>
                                            Before you go please checkout these links
                                        </h3>
                                        <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(3, 1fr)', gap: isMobile ? 20 : 32 }}>
                                            {/* Company */}
                                            <div>
                                                <p style={{ fontSize: 13, fontWeight: 600, color: 'white', marginBottom: 16, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Company</p>
                                                <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
                                                    {['Our story', 'Media', 'Support', 'Events', 'Projects'].map((link) => (
                                                        <li key={link} style={{ marginBottom: 12 }}>
                                                            <a href="#" style={{ color: 'rgba(255,255,255,0.6)', fontSize: 14, textDecoration: 'none', transition: 'color 0.3s' }} onMouseEnter={(e) => e.target.style.color = currentBrand.primary} onMouseLeave={(e) => e.target.style.color = 'rgba(255,255,255,0.6)'}>{link}</a>
                                                        </li>
                                                    ))}
                                                </ul>
                                            </div>
                                            {/* Legal */}
                                            <div>
                                                <p style={{ fontSize: 13, fontWeight: 600, color: 'white', marginBottom: 16, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Legal</p>
                                                <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
                                                    {['Privacy Policy', 'Community Guidelines', 'Terms'].map((link) => (
                                                        <li key={link} style={{ marginBottom: 12 }}>
                                                            <a href="#" style={{ color: 'rgba(255,255,255,0.6)', fontSize: 14, textDecoration: 'none', transition: 'color 0.3s' }} onMouseEnter={(e) => e.target.style.color = currentBrand.primary} onMouseLeave={(e) => e.target.style.color = 'rgba(255,255,255,0.6)'}>{link}</a>
                                                        </li>
                                                    ))}
                                                </ul>
                                            </div>
                                            {/* Members */}
                                            <div>
                                                <p style={{ fontSize: 13, fontWeight: 600, color: 'white', marginBottom: 16, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Members</p>
                                                <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
                                                    {['Co-ordinators', 'Team Leads'].map((link) => (
                                                        <li key={link} style={{ marginBottom: 12 }}>
                                                            <a href="#" style={{ color: 'rgba(255,255,255,0.6)', fontSize: 14, textDecoration: 'none', transition: 'color 0.3s' }} onMouseEnter={(e) => e.target.style.color = currentBrand.primary} onMouseLeave={(e) => e.target.style.color = 'rgba(255,255,255,0.6)'}>{link}</a>
                                                        </li>
                                                    ))}
                                                </ul>
                                            </div>
                                        </div>
                                    </div>
                                </Reveal>

                                {/* Right Column - Call to Action */}
                                <Reveal delay={0.15}>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: 24, width: '100%' }}>
                                        <div style={{ background: '#000', borderRadius: 24, padding: isMobile ? 32 : 40, border: '1px solid rgba(255,255,255,0.1)' }}>
                                            <h3 style={{ fontSize: 18, fontWeight: 600, color: 'white', marginBottom: 24 }}>
                                                Let's work together
                                            </h3>
                                            <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
                                                {['Sponsor a member deal', 'Apply as a member', 'Host a workshop', 'Join the team'].map((item) => (
                                                    <li key={item} style={{ marginBottom: 16, color: 'rgba(255,255,255,0.7)', fontSize: 14 }}>
                                                        • {item}
                                                    </li>
                                                ))}
                                            </ul>
                                        </div>

                                        {/* Social Icons */}
                                        <div style={{ display: 'grid', gridTemplateColumns: isMobile ? 'repeat(2, 1fr)' : 'repeat(4, 1fr)', gap: isMobile ? 12 : 16 }}>
                                            {[
                                                { name: 'Discord', href: '', icon: <IconDiscord /> },
                                                { name: 'LinkedIn', href: 'https://www.linkedin.com/company/aakaario', icon: <IconLinkedIn /> },
                                                { name: 'X', href: 'https://x.com/aakaario', icon: <IconX /> },
                                                { name: 'Instagram', href: 'https://www.instagram.com/aakaar.io/', icon: <IconInstagram /> }
                                            ].map((social) => (
                                                <a key={social.name} href={social.href} target="_blank" rel="noreferrer" style={{
                                                    background: '#000',
                                                    border: '1px solid rgba(255,255,255,0.1)',
                                                    borderRadius: 16,
                                                    padding: isMobile ? '16px' : '24px',
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    justifyContent: 'center',
                                                    color: '#fff',
                                                    textDecoration: 'none',
                                                    transition: 'all 0.3s',
                                                    cursor: 'pointer'
                                                }}
                                                    onMouseEnter={(e) => {
                                                        e.currentTarget.style.background = currentBrand.primary;
                                                        e.currentTarget.style.borderColor = currentBrand.primary;
                                                        e.currentTarget.style.transform = 'translateY(-4px)';
                                                    }}
                                                    onMouseLeave={(e) => {
                                                        e.currentTarget.style.background = '#000';
                                                        e.currentTarget.style.borderColor = 'rgba(255,255,255,0.1)';
                                                        e.currentTarget.style.transform = 'translateY(0)';
                                                    }}>
                                                    <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', transform: 'scale(1.35)' }}>
                                                        {social.icon}
                                                    </span>
                                                </a>
                                            ))}
                                        </div>
                                    </div>
                                </Reveal>
                            </div>
                        </div>
                    </div>
                </div>
            </section>

            <div id="about">
                <Footer />
            </div>
        </>
    );
}