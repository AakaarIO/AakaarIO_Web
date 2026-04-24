 import React, { useState, useEffect, useRef, useCallback } from "react";

const HERO_IMG = "/bg2.jpg";
const BOTTOM_IMG = "/bg2.jpg";
const FONTS_URL = "https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap";

const PROMPTS = [
  "Build a website for my local bakery.",
  "Create a dashboard for my consulting agency.",
  "Launch an online store for my clothing brand.",
  "Generate a portfolio for my photography business.",
];

const THEME_SETS = [
  // 1. SaaS Dashboards & Analytics
  [
    { url: "https://images.unsplash.com/photo-1551288049-bebda4e38f71?auto=format&fit=crop&w=600&q=80", label: "Analytics" },
    { url: "https://images.unsplash.com/photo-1460925895917-afdab827c52f?auto=format&fit=crop&w=600&q=80", label: "Fintech UI" },
    { url: "https://images.unsplash.com/photo-1504868584819-f8e8b4b6d7e3?auto=format&fit=crop&w=600&q=80", label: "Data Viz" },
    { url: "https://images.unsplash.com/photo-1555066931-4365d14bab8c?auto=format&fit=crop&w=600&q=80", label: "Admin Panel" }
  ],
  // 2. SaaS & Web Portals
  [
    { url: "https://images.unsplash.com/photo-1507238691740-187a5b1d37b8?auto=format&fit=crop&w=600&q=80", label: "Dashboard" },
    { url: "https://images.unsplash.com/photo-1542831371-29b0f74f9713?auto=format&fit=crop&w=600&q=80", label: "Dev portal" },
    { url: "https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?auto=format&fit=crop&w=600&q=80", label: "Growth Web" },
    { url: "https://images.unsplash.com/photo-1551434678-e076c223a692?auto=format&fit=crop&w=600&q=80", label: "CRM Tool" }
  ],
  // 3. Creative & Agency
  [
    { url: "https://images.unsplash.com/photo-1498050108023-c5249f4df085?auto=format&fit=crop&w=600&q=80", label: "Studio UI" },
    { url: "https://images.unsplash.com/photo-1517694712202-14dd9538aa97?auto=format&fit=crop&w=600&q=80", label: "Agency Home" },
    { url: "https://images.unsplash.com/photo-1522542550221-31fd19575a2d?auto=format&fit=crop&w=600&q=80", label: "3D Art Form" },
    { url: "https://images.unsplash.com/photo-1611162617474-5b21e879e113?auto=format&fit=crop&w=600&q=80", label: "Dark Mode" }
  ],
  // 4. Products & Platforms
  [
    { url: "https://images.unsplash.com/photo-1616469829581-73993eb86b02?auto=format&fit=crop&w=600&q=80", label: "Social App" },
    { url: "https://images.unsplash.com/photo-1563986768494-4dee2763ff3f?auto=format&fit=crop&w=600&q=80", label: "Wireframes" },
    { url: "https://images.unsplash.com/photo-1554224155-6726b3ff858f?auto=format&fit=crop&w=600&q=80", label: "Cloud Tech" },
    { url: "https://images.unsplash.com/photo-1611974789855-9c2a0a7236a3?auto=format&fit=crop&w=600&q=80", label: "Trading SaaS" }
  ]
];

const hexToRgb = (hex) => {
  let result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  return result ? `${parseInt(result[1], 16)}, ${parseInt(result[2], 16)}, ${parseInt(result[3], 16)}` : "255, 140, 0";
};

// Interactive Brand Themes Data
const BRAND_THEMES = [
  {
    colors: ["#000000", "#111111", "#FF3300", "#FF5500", "#FF8C00", "#FFB347", "#FFD280", "#FFE8B5", "#ffffff"],
    primary: "#FF5500", bgLight: "#FFF5E0", text: "Sunset Orange"
  },
  {
    colors: ["#020617", "#0F172A", "#1E3A8A", "#2563EB", "#3B82F6", "#60A5FA", "#93C5FD", "#DBEAFE", "#ffffff"],
    primary: "#2563EB", bgLight: "#EFF6FF", text: "Ocean Blue"
  },
  {
    colors: ["#052E16", "#064E3B", "#065F46", "#059669", "#10B981", "#34D399", "#6EE7B7", "#D1FAE5", "#ffffff"],
    primary: "#059669", bgLight: "#ECFDF5", text: "Emerald Green"
  },
  {
    colors: ["#2E1065", "#4C1D95", "#5B21B6", "#6D28D9", "#8B5CF6", "#A78BFA", "#C4B5FD", "#EDE9FE", "#ffffff"],
    primary: "#8B5CF6", bgLight: "#F5F3FF", text: "Amethyst Purple"
  },
  {
    colors: ["#451A03", "#78350F", "#92400E", "#B45309", "#D97706", "#F59E0B", "#FBBF24", "#FDE68A", "#ffffff"],
    primary: "#D97706", bgLight: "#FFFBEB", text: "Amber Warmth"
  },
  {
    colors: ["#3F3F46", "#52525B", "#71717A", "#A1A1AA", "#D4D4D8", "#E4E4E7", "#F4F4F5", "#FAFAFA", "#ffffff"],
    primary: "#71717A", bgLight: "#F4F4F5", text: "Minimal Silver"
  },
  {
    colors: ["#4C0519", "#881337", "#BE123C", "#E11D48", "#F43F5E", "#FB7185", "#FDA4AF", "#FCE7F3", "#ffffff"],
    primary: "#E11D48", bgLight: "#FFF1F2", text: "Rose Crimson"
  }
];

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// ── 1. HOOKS ─────────────────────────────────────────────────────────────────
function useWaitlistCounter() {
  const [count, setCount] = useState(1284); // Static base count if API fails
  const [refreshTick, setRefreshTick] = useState(0);

  const refresh = useCallback(() => {
    setRefreshTick(t => t + 1);
  }, []);

  const incrementOptimistically = useCallback(() => {
    setCount(prev => prev + 1);
  }, []);

  useEffect(() => {
    let isMounted = true;

    const fetchCount = async () => {
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 8000);
        
        const response = await fetch('https://quiet-pup-summary.ngrok-free.app/api/emails', {
          headers: { 'ngrok-skip-browser-warning': 'true' },
          mode: 'cors',
          signal: controller.signal
        });
        
        clearTimeout(timeout);
        
        if (response.ok) {
          const data = await response.json().catch(() => null);
          if (isMounted && data && data.emails) {
            setCount(data.emails.length);
          }
        } else if (response.status === 404) {
          // Fallback if the user recently changed the backend endpoint
          const fallback = await fetch('https://quiet-pup-summary.ngrok-free.app/api/count', {
            headers: { 'ngrok-skip-browser-warning': 'true' }
          });
          if (fallback.ok) {
            const fbData = await fallback.json().catch(() => null);
            if (isMounted && fbData && (fbData.count !== undefined || fbData.emails)) {
              setCount(fbData.count || fbData.emails.length);
            }
          }
        }
      } catch (error) {
        // Silently log warning instead of error to avoid dev overlays
        console.warn('Waitlist counter fetch failed (ngrok might be down):', error.message);
      }
    };

    fetchCount();
    const interval = setInterval(fetchCount, 15000);

    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [refreshTick]);

  return { count, refresh, incrementOptimistically };
}

function useSmoothScroll(factor) {
  const lerpFactor = factor || 0.068;
  const currentY = useRef(0);
  const targetY = useRef(0);
  const rafId = useRef(null);
  const wrapRef = useRef(null);

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const setHeight = () => { document.body.style.height = wrap.scrollHeight + "px"; };
    setHeight();
    const ro = new ResizeObserver(setHeight);
    ro.observe(wrap);

    const onWheel = (e) => {
      if (Math.abs(e.deltaY) < 0.5) return;
      e.preventDefault();
      targetY.current += e.deltaY * 0.85;
      targetY.current = Math.max(0, Math.min(targetY.current, document.body.scrollHeight - window.innerHeight));
    };
    window.addEventListener("wheel", onWheel, { passive: false });

    const tick = () => {
      currentY.current += (targetY.current - currentY.current) * lerpFactor;
      if (Math.abs(targetY.current - currentY.current) < 0.5) {
        currentY.current = targetY.current;
      }
      wrap.style.transform = `translate3d(0, ${-currentY.current}px, 0)`;
      window._smoothY = currentY.current;
      rafId.current = requestAnimationFrame(tick);
    };
    rafId.current = requestAnimationFrame(tick);

    const onKeyDown = (e) => {
      const d = { ArrowDown: 110, ArrowUp: -110, PageDown: window.innerHeight * 0.82, PageUp: -window.innerHeight * 0.82, End: 999999, Home: -999999 };
      if (d[e.key]) {
        e.preventDefault();
        targetY.current = Math.max(0, Math.min(targetY.current + d[e.key], document.body.scrollHeight - window.innerHeight));
      }
    };
    window.addEventListener("keydown", onKeyDown);

    let touchLastY = 0;
    let touchLastTime = 0;
    let touchVelocity = 0;

    const onTouchStart = (e) => {
      touchLastY = e.touches[0].clientY;
      touchLastTime = performance.now();
      touchVelocity = 0;
    };

    const onTouchMove = (e) => {
      const currentY = e.touches[0].clientY;
      const currentTime = performance.now();
      const dy = touchLastY - currentY;
      const dt = currentTime - touchLastTime;

      if (dt > 0) touchVelocity = dy / dt;

      touchLastY = currentY;
      touchLastTime = currentTime;
      // Increase responsiveness on touch devices
      targetY.current = Math.max(0, Math.min(targetY.current + dy * 2.2, document.body.scrollHeight - window.innerHeight));
    };

    const onTouchEnd = () => {
      // Add momentum based on release velocity
      if (Math.abs(touchVelocity) > 0.3) {
        const momentum = touchVelocity * 400; // project forward
        targetY.current = Math.max(0, Math.min(targetY.current + momentum, document.body.scrollHeight - window.innerHeight));
      }
    };

    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: true });
    window.addEventListener("touchend", onTouchEnd, { passive: true });

    return () => {
      ro.disconnect();
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onTouchEnd);
      cancelAnimationFrame(rafId.current);
      document.body.style.height = "";
    };
  }, [lerpFactor]);
  return { wrapRef, currentY, targetY };
}

function useScrollProgress(currentY, scrollBarRef) {
  useEffect(() => {
    let raf;
    const update = () => {
      if (scrollBarRef.current) {
        const max = document.body.scrollHeight - window.innerHeight;
        const p = max > 0 ? (currentY.current / max) * 100 : 0;
        scrollBarRef.current.style.width = p + "%";
      }
      raf = requestAnimationFrame(update);
    };
    raf = requestAnimationFrame(update);
    return () => cancelAnimationFrame(raf);
  }, [currentY, scrollBarRef]);
}

function useViewport() {
  const [vp, setVp] = useState({ w: 1200, h: 800 });
  useEffect(() => {
    const update = () => setVp({ w: window.innerWidth, h: window.innerHeight });
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  return vp;
}

function useInView(threshold) {
  const t = threshold || 0.08;
  const ref = useRef(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const obs = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting) setInView(true);
    }, { threshold: t });
    if (ref.current) obs.observe(ref.current);
    return () => obs.disconnect();
  }, [t]);
  return [ref, inView];
}

function useParallax(speed, currentY) {
  const ref = useRef(null);
  const offset = useRef(0);
  useEffect(() => {
    let raf;
    const tick = () => {
      const y = currentY ? currentY.current : (window._smoothY || 0);
      const el = ref.current;
      if (el) {
        offset.current += (y * speed - offset.current) * 0.08;
        el.style.transform = `translate3d(0, ${offset.current}px, 0)`;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [speed, currentY]);
  return ref;
}

// ── 2. UTILITY COMPONENTS ────────────────────────────────────────────────────

function SectionDivider({ type = "valley", glow = false }) {
  const isValley = type === "valley";

  return (
    <div style={{ width: '100%', height: 'clamp(80px, 12vw, 180px)', position: 'relative', marginTop: '-1px', marginBottom: '-1px', zIndex: 10, overflow: 'hidden' }}>

      {/* 1. Soft Ambient Glow (HTML Base) */}
      {glow && (
        <div style={{
          position: 'absolute',
          inset: 0,
          background: isValley
            ? "radial-gradient(ellipse 60% 50% at 50% 0%, rgba(255, 100, 0, 0.2) 0%, rgba(255, 60, 0, 0.05) 40%, transparent 70%)"
            : "radial-gradient(ellipse 60% 50% at 50% 100%, rgba(255, 100, 0, 0.2) 0%, rgba(255, 60, 0, 0.05) 40%, transparent 70%)",
          pointerEvents: "none",
          zIndex: 1
        }} />
      )}

      {/* 2. The perfectly smooth SVG Curve using CSS Drop Shadow instead of overlapping strokes */}
      <svg viewBox="0 0 1440 100" preserveAspectRatio="none" style={{ width: '100%', height: '100%', display: 'block', position: 'relative', zIndex: 2 }}>
        <defs>
          <linearGradient id="glowBase" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#FF3300" stopOpacity="0" />
            <stop offset="25%" stopColor="var(--c-dark)" stopOpacity="1" />
            <stop offset="50%" stopColor="var(--c-light)" stopOpacity="1" />
            <stop offset="75%" stopColor="var(--c-dark)" stopOpacity="1" />
            <stop offset="100%" stopColor="#FF3300" stopOpacity="0" />
          </linearGradient>
        </defs>

        {isValley ? (
          <>
            {/* The white background below the curve */}
            <rect width="1440" height="100" fill="#fafafa" />

            {/* The Glow: Rendered underneath the black shape so it only bleeds into the white */}
            {glow && (
              <path
                d="M0,0 Q720,100 1440,0"
                fill="none"
                stroke="url(#glowBase)"
                strokeWidth="6"
                style={{ filter: "drop-shadow(0px 12px 24px rgba(255, 80, 0, 0.9)) drop-shadow(0px 24px 48px rgba(255, 120, 0, 0.6))" }}
              />
            )}

            {/* The solid black shape (occludes the top half of the glow) */}
            <path d="M0,0 Q720,100 1440,0 Z" fill="#09090b" />

            {/* The final crisp inner line */}
            {glow && <path d="M0,0 Q720,100 1440,0" fill="none" stroke="url(#glowBase)" strokeWidth="2" opacity="0.8" />}
          </>
        ) : (
          <>
            {/* The white background above the curve */}
            <rect width="1440" height="100" fill="#fafafa" />

            {/* The Glow: Rendered underneath the black shape so it only bleeds into the white */}
            {glow && (
              <path
                d="M0,100 Q720,0 1440,100"
                fill="none"
                stroke="url(#glowBase)"
                strokeWidth="6"
                style={{ filter: "drop-shadow(0px -12px 24px rgba(255, 80, 0, 0.9)) drop-shadow(0px -24px 48px rgba(255, 120, 0, 0.6))" }}
              />
            )}

            {/* The solid black shape (occludes the bottom half of the glow) */}
            <path d="M0,100 Q720,0 1440,100 Z" fill="#09090b" />

            {/* The final crisp inner line */}
            {glow && <path d="M0,100 Q720,0 1440,100" fill="none" stroke="url(#glowBase)" strokeWidth="2" opacity="0.8" />}
          </>
        )}
      </svg>
    </div>
  );
}


function PremiumCursor() {
  const outerRef = useRef(null);
  const innerRef = useRef(null);
  const pos = useRef({ x: -100, y: -100 });
  const target = useRef({ x: -100, y: -100 });
  const scale = useRef(1);
  const scaleT = useRef(1);
  const opacity = useRef(0);
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => { setIsMobile(window.innerWidth < 768 || "ontouchstart" in window); }, []);

  useEffect(() => {
    if (isMobile) return;
    const move = (e) => { target.current = { x: e.clientX, y: e.clientY }; opacity.current = 1; };
    const over = (e) => { if (e.target.closest("button, a, [data-magnetic]")) scaleT.current = 1.8; };
    const out = () => { scaleT.current = 1; };

    window.addEventListener("mousemove", move);
    window.addEventListener("mouseover", over);
    window.addEventListener("mouseout", out);

    let raf;
    const tick = () => {
      pos.current.x += (target.current.x - pos.current.x) * 0.11;
      pos.current.y += (target.current.y - pos.current.y) * 0.11;
      scale.current += (scaleT.current - scale.current) * 0.12;

      if (outerRef.current) {
        outerRef.current.style.transform = `translate(${pos.current.x - 20}px, ${pos.current.y - 20}px) scale(${scale.current})`;
        outerRef.current.style.opacity = String(opacity.current);
      }
      if (innerRef.current) {
        innerRef.current.style.transform = `translate(${target.current.x - 3}px, ${target.current.y - 3}px)`;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseover", over);
      window.removeEventListener("mouseout", out);
      cancelAnimationFrame(raf);
    };
  }, [isMobile]);

  if (isMobile) return null;
  return (
    <>
      <div ref={outerRef} style={{ position: "fixed", width: 40, height: 40, borderRadius: "50%", border: "1px solid rgba(var(--c-main-rgb),0.6)", pointerEvents: "none", zIndex: 99999999, willChange: "transform", top: 0, left: 0 }} />
      <div ref={innerRef} style={{ position: "fixed", width: 5, height: 5, borderRadius: "50%", background: "var(--c-main)", pointerEvents: "none", zIndex: 99999999, willChange: "transform", top: 0, left: 0 }} />
    </>
  );
}

function Reveal({ children, delay, from, style }) {
  const d = delay || 0;
  const f = from || "bottom";
  const s = style || {};
  const [ref, inView] = useInView(0.06);
  const tx = f === "left" ? `translateX(${inView ? 0 : -50}px)` : f === "right" ? `translateX(${inView ? 0 : 50}px)` : f === "scale" ? `scale(${inView ? 1 : 0.9})` : `translateY(${inView ? 0 : 50}px)`;
  return (
    <div ref={ref} style={{ ...s, opacity: inView ? 1 : 0, transform: tx, transition: `opacity 1.4s cubic-bezier(0.16,1,0.3,1) ${d}s, transform 1.4s cubic-bezier(0.16,1,0.3,1) ${d}s` }}>
      {children}
    </div>
  );
}

function SplitReveal({ text, className, style, delay, tag, highlight = [] }) {
  const s = style || {};
  const d = delay || 0;
  const Tag = tag || "h2";
  const [ref, inView] = useInView(0.1);
  const words = text.split(" ");
  return (
    <Tag ref={ref} style={{ ...s, overflow: "hidden", display: "flex", flexWrap: "wrap", gap: "0 0.26em" }}>
      {words.map((word, wi) => {
        const isHighlighted = highlight.includes(word) || highlight.includes(word.replace(/[^a-zA-Z0-9]/g, ""));
        return (
        <span key={wi} style={{ display: "inline-block", overflow: "hidden" }}>
          <span className={className} style={{ display: "inline-block", opacity: inView ? 1 : 0, transform: inView ? "translateY(0)" : "translateY(115%)", transition: `opacity 1.2s cubic-bezier(0.16,1,0.3,1) ${d + wi * 0.065}s, transform 1.2s cubic-bezier(0.16,1,0.3,1) ${d + wi * 0.065}s`, color: isHighlighted ? "var(--c-main)" : "inherit" }}>
            {word}
          </span>
        </span>
      )})}
    </Tag>
  );
}

// ── 3. DATA VISUALIZATION COMPONENTS ─────────────────────────────────────────
function Counter({ target, suffix = "", duration = 2400, format = false }) {
  const [val, setVal] = useState(0);
  const [ref, inView] = useInView(0.3);
  const started = useRef(false);

  useEffect(() => {
    if (!inView || started.current) return;
    started.current = true;
    const start = performance.now();
    const numTarget = parseFloat(target);

    const tick = (now) => {
      const p = Math.min((now - start) / duration, 1);
      const ease = 1 - Math.pow(1 - p, 4); // easeOutQuart
      const cur = numTarget * ease;
      setVal(cur);
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, [inView, target, duration]);

  let displayVal;
  if (format) {
    displayVal = Math.round(val).toLocaleString();
  } else {
    const isFloat = String(target).includes(".");
    displayVal = isFloat ? val.toFixed(1) : Math.round(val);
  }

  return <span ref={ref}>{displayVal}{suffix}</span>;
}

function AnimatedBars() {
  const [ref, inView] = useInView(0.2);
  const [hoverCount, setHoverCount] = useState(0);
  const [animated, setAnimated] = useState(false);

  useEffect(() => {
    if (hoverCount > 0) {
      setAnimated(false);
      const t = setTimeout(() => setAnimated(true), 50);
      return () => clearTimeout(t);
    } else {
      if (inView) setAnimated(true);
    }
  }, [hoverCount, inView]);

  const heights = [35, 55, 40, 70, 45, 85, 60, 90, 75, 95, 80, 100];

  return (
    <div
      ref={ref}
      style={{ height: 110, display: "flex", alignItems: "flex-end", gap: 6, cursor: "pointer" }}
      onMouseEnter={() => setHoverCount(c => c + 1)}
    >
      {heights.map((h, i) => (
        <div key={i}
          style={{
            flex: 1,
            borderRadius: "6px 6px 0 0",
            background: `linear-gradient(180deg, rgba(var(--c-main-rgb),${0.3 + (h / 100) * 0.7}) 0%, rgba(var(--c-main-rgb),0.05) 100%)`,
            height: `${h}%`,
            transformOrigin: "bottom",
            transform: animated ? "scaleY(1)" : "scaleY(0)",
            transition: animated ? `transform 0.8s cubic-bezier(0.34, 1.56, 0.64, 1) ${i * 0.05}s, filter 0.3s ease` : 'none',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.filter = "brightness(1.5) drop-shadow(0 0 16px rgba(var(--c-main-rgb),0.6))";
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.filter = "none";
          }}
        />
      ))}
    </div>
  );
}

function AnimatedCircle({ score, label, color, delay = 0 }) {
  const [ref, inView] = useInView(0.2);
  const [hoverCount, setHoverCount] = useState(0);
  const [animatedScore, setAnimatedScore] = useState(0);
  const [isHovered, setIsHovered] = useState(false);
  const circumference = 213.6; // 2 * pi * 34

  useEffect(() => {
    if (hoverCount > 0) {
      // Temporarily snap to 0 to trigger re-animation
      setAnimatedScore(0);
      const timer = setTimeout(() => setAnimatedScore(score), 50);
      return () => clearTimeout(timer);
    } else {
      if (inView) setAnimatedScore(score);
    }
  }, [hoverCount, score, inView]);

  return (
    <div ref={ref} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 14 }}>
      <div
        style={{ position: "relative", width: 84, height: 84, cursor: "pointer" }}
        onMouseEnter={() => {
          setIsHovered(true);
          setHoverCount(c => c + 1);
        }}
        onMouseLeave={() => setIsHovered(false)}
      >
        <svg style={{ width: 84, height: 84, transform: "rotate(-90deg)" }} viewBox="0 0 84 84">
          <circle cx="42" cy="42" r="34" fill="none" stroke="rgba(150,150,150,0.15)" strokeWidth="6" />
          <circle cx="42" cy="42" r="34" fill="none" stroke={color} strokeWidth="6" strokeLinecap="round"
            strokeDasharray={`${circumference} ${circumference}`}
            style={{
              strokeDashoffset: circumference - (animatedScore / 100) * circumference,
              transition: animatedScore === 0 ? 'none' : `stroke-dashoffset 1.5s cubic-bezier(0.22, 1, 0.36, 1)`,
              filter: `drop-shadow(0 0 ${isHovered ? '8px' : '4px'} ${color}66)`
            }}
          />
        </svg>
        <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 22, fontWeight: 700, color: "inherit", transition: "transform 0.4s cubic-bezier(0.22, 1, 0.36, 1)", transform: isHovered ? "scale(1.2)" : "scale(1)" }}>
          {animatedScore > 0 ? <Counter key={hoverCount} target={animatedScore} duration={1500} /> : "0"}
        </div>
      </div>
      <span style={{ fontSize: 12, fontWeight: 600, opacity: 0.6, color: "inherit" }}>{label}</span>
    </div>
  );
}

// ── 4. UI CARDS & BUTTONS ────────────────────────────────────────────────────
function SpotlightCard({ children, style, className, theme = "dark" }) {
  const cardRef = useRef(null);
  const [mousePos, setMousePos] = useState({ x: -1000, y: -1000 });
  const [isHovered, setIsHovered] = useState(false);
  const isLight = theme === "light";

  const handleMouseMove = useCallback((e) => {
    if (!cardRef.current) return;
    const rect = cardRef.current.getBoundingClientRect();
    setMousePos({ x: e.clientX - rect.left, y: e.clientY - rect.top });
  }, []);

  return (
    <div ref={cardRef} className={`cap-card ${className || ""}`} onMouseMove={handleMouseMove} onMouseEnter={() => setIsHovered(true)} onMouseLeave={() => setIsHovered(false)}
      style={{
        position: 'relative', overflow: 'hidden',
        background: isLight ? "#ffffff" : "#0e0e0e",
        border: isLight ? "1px solid rgba(0,0,0,0.06)" : "1px solid rgba(255,255,255,0.06)",
        borderRadius: '24px', transition: 'transform 0.5s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.5s',
        boxShadow: isHovered ? (isLight ? "0 24px 48px rgba(0,0,0,0.08)" : "0 24px 48px rgba(0,0,0,0.6)") : (isLight ? "0 4px 20px rgba(0,0,0,0.03)" : "0 4px 20px rgba(0,0,0,0.3)"),
        transform: isHovered ? 'translateY(-6px)' : 'translateY(0)', ...style
      }}>
      <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', background: `radial-gradient(circle 350px at ${mousePos.x}px ${mousePos.y}px, ${isLight ? "rgba(var(--c-main-rgb),0.05)" : "rgba(var(--c-main-rgb),0.06)"}, transparent 60%)`, opacity: isHovered ? 1 : 0, transition: 'opacity 0.4s ease' }} />
      <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', padding: '1px', borderRadius: '24px', background: `radial-gradient(circle 250px at ${mousePos.x}px ${mousePos.y}px, ${isLight ? "rgba(var(--c-main-rgb),0.3)" : "rgba(var(--c-main-rgb),0.5)"}, transparent 50%)`, WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)', WebkitMaskComposite: 'xor', maskComposite: 'exclude', opacity: isHovered ? 1 : 0, transition: 'opacity 0.4s ease' }} />
      <div style={{ position: 'relative', zIndex: 2, height: "100%", color: isLight ? "#000" : "#fff" }}>{children}</div>
    </div>
  );
}

function RippleBtn({ children, className, style, onClick }) {
  const [ripples, setRipples] = useState([]);
  const handleClick = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const id = Date.now();
    setRipples((r) => r.concat([{ id, x: e.clientX - rect.left, y: e.clientY - rect.top }]));
    setTimeout(() => setRipples((r) => r.filter((rp) => rp.id !== id)), 800);
    if (onClick) onClick(e);
  };
  return (
    <button className={className} style={{ ...style, position: "relative", overflow: "hidden" }} onClick={handleClick}>
      {children}
      {ripples.map((rp) => (
        <span key={rp.id} style={{ position: "absolute", left: rp.x, top: rp.y, width: 0, height: 0, borderRadius: "50%", background: "rgba(255,255,255,0.22)", transform: "translate(-50%,-50%)", animation: "rippleAnim 0.8s ease-out forwards", pointerEvents: "none" }} />
      ))}
    </button>
  );
}

function RandomAnimatedButton({ onClick }) {
  const [isLoading, setIsLoading] = useState(false);
  useEffect(() => {
    let isMounted = true;
    const triggerLoop = () => {
      if (!isMounted) return;
      const idleTime = Math.random() * 2500 + 2000;
      setTimeout(() => {
        if (!isMounted) return;
        setIsLoading(true);
        setTimeout(() => {
          if (!isMounted) return;
          setIsLoading(false);
          triggerLoop();
        }, Math.random() * 1500 + 1500);
      }, idleTime);
    };
    triggerLoop();
    return () => { isMounted = false; };
  
  }, []);

  return (
    <RippleBtn className="cta-btn" style={{ width: 32, height: 32, borderRadius: 50, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 14, position: "relative" }} onClick={onClick}>
      <span style={{ position: "absolute", transition: "all 0.4s cubic-bezier(0.22, 1, 0.36, 1)", opacity: isLoading ? 0 : 1, transform: isLoading ? "scale(0.3) translateX(15px)" : "scale(1) translateX(0)" }}>→</span>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" style={{ position: "absolute", transition: "all 0.4s cubic-bezier(0.22, 1, 0.36, 1)", opacity: isLoading ? 1 : 0, transform: isLoading ? "scale(1) rotate(0deg)" : "scale(0.3) rotate(-90deg)", animation: isLoading ? "rotate360 1s linear infinite" : "none" }}>
        <path d="M21 12a9 9 0 1 1-6.219-8.56" />
      </svg>
    </RippleBtn>
  );
}

function GlitchText({ text, style }) {
  return <span className="glitch-text" data-text={text} style={style || {}}>{text}</span>;
}

function NoiseOverlay({ opacity }) {
  return (
    <div style={{ position: "absolute", inset: 0, pointerEvents: "none", zIndex: 1, opacity: opacity || 0.025, backgroundImage: "url(\"data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")", backgroundRepeat: "repeat", backgroundSize: "180px 180px" }} />
  );
}

function Marquee({ items, reverse }) {
  return (
    <div style={{ overflow: "hidden", whiteSpace: "nowrap", padding: "16px 0", borderTop: "1px solid rgba(var(--c-main-rgb),0.08)", borderBottom: "1px solid rgba(var(--c-main-rgb),0.08)", background: "rgba(var(--c-main-rgb),0.015)" }}>
      <div style={{ display: "inline-flex", animation: (reverse ? "marqueeScrollR" : "marqueeScroll") + " 28s linear infinite" }}>
        {items.concat(items).map((item, i) => (
          <span key={i} style={{ fontSize: 11, fontFamily: "'Plus Jakarta Sans', sans-serif", color: "rgba(var(--c-main-rgb),0.45)", letterSpacing: "0.15em", textTransform: "uppercase", padding: "0 48px", fontWeight: 600 }}>
            {item} <span style={{ color: "rgba(var(--c-main-rgb),0.2)" }}>◆</span>
          </span>
        ))}
      </div>
    </div>
  );
}

// ── 5. ICONS ─────────────────────────────────────────────────────────────────
const Icons = {
  Lightning: () => <svg width="26" height="26" viewBox="0 0 24 24" fill="none"><path d="M13 3L4 14H12L11 21L20 10H12L13 3Z" stroke="var(--c-main)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="rgba(var(--c-main-rgb),0.15)" /></svg>,
  Database: () => <svg width="26" height="26" viewBox="0 0 24 24" fill="none"><rect x="4" y="4" width="16" height="6" rx="2" stroke="currentColor" strokeOpacity="0.5" strokeWidth="1.5" strokeLinecap="round" /><rect x="4" y="14" width="16" height="6" rx="2" stroke="currentColor" strokeOpacity="0.5" strokeWidth="1.5" strokeLinecap="round" /><path d="M8 7H12" stroke="var(--c-main)" strokeWidth="2" strokeLinecap="round" /><path d="M8 17H10" stroke="var(--c-main)" strokeWidth="2" strokeLinecap="round" /></svg>,
  Palette: () => <svg width="26" height="26" viewBox="0 0 24 24" fill="none"><path d="M12 22C17.5228 22 22 17.5228 22 12C22 6.47715 17.5228 2 12 2C6.47715 2 2 6.47715 2 12C2 13.8242 2.50153 15.5262 3.36647 16.966C3.90487 17.8621 4.25624 18.9164 4.14811 20.0076L4.01633 21.3364C3.96349 21.8692 4.41703 22.3023 4.9515 22.2222L6.15579 22.0415C7.26978 21.8744 8.4116 22.1264 9.38072 22.7161L9.61081 22.8561C10.3541 23.3085 11.1648 23.6335 12 23.8055V22Z" stroke="currentColor" strokeOpacity="0.5" strokeWidth="1.5" /><circle cx="8" cy="10" r="1.5" fill="var(--c-main)" /><circle cx="12" cy="7" r="1.5" fill="var(--c-dark)" /><circle cx="16" cy="11" r="1.5" fill="var(--c-light)" /></svg>,
  Chart: () => <svg width="26" height="26" viewBox="0 0 24 24" fill="none"><path d="M3 20H21" stroke="currentColor" strokeOpacity="0.5" strokeWidth="1.5" strokeLinecap="round" /><rect x="5" y="12" width="4" height="8" rx="1" fill="var(--c-light)" /><rect x="11" y="6" width="4" height="14" rx="1" fill="var(--c-main)" /><rect x="17" y="10" width="4" height="10" rx="1" fill="var(--c-dark)" /></svg>,
  Search: () => <svg width="26" height="26" viewBox="0 0 24 24" fill="none"><circle cx="11" cy="11" r="7" stroke="currentColor" strokeOpacity="0.5" strokeWidth="1.5" /><path d="M20 20L16 16" stroke="currentColor" strokeOpacity="0.5" strokeWidth="1.5" strokeLinecap="round" /><path d="M10 8L12 10L14 8" stroke="var(--c-main)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>,
  Rocket: () => <svg width="26" height="26" viewBox="0 0 24 24" fill="none"><path d="M4 14C4 14 5.5 14.5 6 15.5C6.5 16.5 6.5 19 6.5 19C6.5 19 8.5 18 9.5 17.5C10.5 17 11.5 17 11.5 17" stroke="currentColor" strokeOpacity="0.5" strokeWidth="1.5" strokeLinecap="round" /><path d="M13.5 4.5L19.5 10.5M10 14L14 10" stroke="currentColor" strokeOpacity="0.5" strokeWidth="1.5" strokeLinecap="round" /><path d="M21 3C21 3 19 3 15 5C11 7 8 10 8 10C8 10 6 11 4.5 11.5C3 12 3 13 3 13C3 13 5.5 14 7 15.5C8.5 17 10 19 10 19C10 19 11 19 11.5 17.5C12 16 13 14 13 14C13 14 16 11 18 7C20 3 21 3 21 3Z" stroke="var(--c-main)" strokeWidth="1.5" fill="rgba(var(--c-main-rgb),0.1)" strokeLinecap="round" strokeLinejoin="round" /></svg>
};
function IconDiscord() { return <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M20.317 4.37a19.791 19.791 0 00-4.885-1.515.074.074 0 00-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 00-5.487 0 12.64 12.64 0 00-.617-1.25.077.077 0 00-.079-.037A19.736 19.736 0 003.677 4.37a.07.07 0 00-.032.027C.533 9.046-.32 13.58.099 18.057c.001.025.015.048.035.063a19.9 19.9 0 005.993 3.03.078.078 0 00.084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 00-.041-.106 13.107 13.107 0 01-1.872-.892.077.077 0 01-.008-.128 10.2 10.2 0 00.372-.292.074.074 0 01.077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 01.078.01c.12.098.246.198.373.292a.077.077 0 01-.006.127 12.299 12.299 0 01-1.873.892.077.077 0 00-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 00.084.028 19.839 19.839 0 006.002-3.03.077.077 0 00.032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 00-.031-.03z" /></svg>; }
function IconLinkedIn() { return <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 01-2.063-2.065 2.064 2.064 0 112.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z" /></svg>; }
function IconX() { return <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-4.714-6.231-5.401 6.231H2.744l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" /></svg>; }
function IconInstagram() { return <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838a6.162 6.162 0 100 12.324 6.162 6.162 0 000-12.324zM12 16a4 4 0 110-8 4 4 0 010 8zm6.406-11.845a1.44 1.44 0 100 2.881 1.44 1.44 0 000-2.881z" /></svg>; }


// ── 6. ANIMATED SIMULATORS ───────────────────────────────────────────────────
function GenerateSimulator() {
  const [text, setText] = useState("");
  const fullText = '"I need a website for my coffee shop..."';
  const [step, setStep] = useState(0);
  const [isHovered, setIsHovered] = useState(false);
  const [userPrompt, setUserPrompt] = useState("");
  const [hoveredItem, setHoveredItem] = useState(null);
  const [manualDone, setManualDone] = useState([false, false, false, false]);
  const [elapsedTime, setElapsedTime] = useState(0);

  useEffect(() => {
    if (isHovered) return;
    let isMounted = true;
    const runAnimation = async () => {
      while (isMounted) {
        setStep(0);
        setText("");
        setElapsedTime(0);
        setManualDone([false, false, false, false]);
        await sleep(600);
        for (let i = 0; i <= fullText.length; i++) {
          if (!isMounted) return;
          setText(fullText.slice(0, i));
          await sleep(35);
        }
        await sleep(400);
        if (!isMounted) return; setStep(1); setElapsedTime(2); await sleep(400);
        if (!isMounted) return; setStep(2); setElapsedTime(4); await sleep(400);
        if (!isMounted) return; setStep(3); setElapsedTime(6); await sleep(400);
        if (!isMounted) return; setStep(4); setElapsedTime(8); await sleep(600);
        if (!isMounted) return; setStep(5); setElapsedTime(9);
        await sleep(3500);
      }
    };
    runAnimation();
    return () => { isMounted = false; };
  }, [isHovered]);

  const items = [
    { label: "Building Your Pages", icon: "📄", time: "~2s" },
    { label: "Writing The Text", icon: "✍️", time: "~2s" },
    { label: "Adding Contact Forms", icon: "📬", time: "~2s" },
    { label: "Setting Up Database", icon: "🗄️", time: "~2s" }
  ];

  const toggleItem = (idx) => {
    if (!isHovered) return;
    setManualDone(prev => {
      const next = [...prev];
      next[idx] = !next[idx];
      return next;
    });
  };

  const allDone = isHovered ? manualDone.every(Boolean) : step === 5;
  const completedCount = isHovered ? manualDone.filter(Boolean).length : Math.min(step, 4);
  const displayPrompt = isHovered && userPrompt ? userPrompt : text;

  return (
    <div
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => { setIsHovered(false); setHoveredItem(null); }}
      style={{ background: "#0a0a0c", border: `1px solid ${isHovered ? 'rgba(var(--c-main-rgb),0.2)' : 'rgba(255,255,255,0.06)'}`, borderRadius: 20, padding: "28px 32px", boxShadow: isHovered ? "0 30px 60px rgba(0,0,0,0.5), inset 0 1px 0 rgba(255,255,255,0.05), 0 0 40px rgba(var(--c-main-rgb),0.05)" : "0 30px 60px rgba(0,0,0,0.5), inset 0 1px 0 rgba(255,255,255,0.05)", transition: "all 0.4s ease", position: "relative" }}>

      {/* Status badge */}
      <div style={{ position: 'absolute', top: 16, right: 16, background: isHovered ? 'var(--c-main)' : 'rgba(255,255,255,0.06)', color: isHovered ? '#000' : 'rgba(255,255,255,0.4)', padding: '4px 10px', borderRadius: 50, fontSize: 9, fontWeight: 700, transition: 'all 0.3s ease', letterSpacing: '0.05em', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: 5 }}>
        <span style={{ width: 5, height: 5, borderRadius: '50%', background: isHovered ? '#000' : 'rgba(255,255,255,0.25)', display: 'inline-block', animation: isHovered ? 'none' : 'pulseGlow 2s ease infinite' }} />
        {isHovered ? "Try It" : "Auto"}
      </div>

      {/* Traffic lights */}
      <div style={{ display: "flex", gap: 8, marginBottom: 28 }}>
        <div style={{ width: 10, height: 10, borderRadius: "50%", background: "#FF5F56", cursor: 'pointer', transition: 'transform 0.2s' }}
          onMouseEnter={e => e.currentTarget.style.transform = 'scale(1.3)'}
          onMouseLeave={e => e.currentTarget.style.transform = 'scale(1)'} />
        <div style={{ width: 10, height: 10, borderRadius: "50%", background: "#FFBD2E", cursor: 'pointer', transition: 'transform 0.2s' }}
          onMouseEnter={e => e.currentTarget.style.transform = 'scale(1.3)'}
          onMouseLeave={e => e.currentTarget.style.transform = 'scale(1)'} />
        <div style={{ width: 10, height: 10, borderRadius: "50%", background: "#27C93F", cursor: 'pointer', transition: 'transform 0.2s' }}
          onMouseEnter={e => e.currentTarget.style.transform = 'scale(1.3)'}
          onMouseLeave={e => e.currentTarget.style.transform = 'scale(1)'} />
      </div>

      {/* Prompt input area */}
      <div style={{ border: `1px solid rgba(var(--c-main-rgb),${isHovered ? '0.5' : '0.3'})`, borderRadius: 10, padding: "16px 20px", marginBottom: 28, background: `rgba(var(--c-main-rgb),${isHovered ? '0.04' : '0.02'})`, display: "flex", alignItems: "center", transition: "all 0.3s", boxShadow: isHovered ? '0 0 20px rgba(var(--c-main-rgb),0.06)' : 'none' }}>
        {isHovered ? (
          <input
            type="text"
            value={userPrompt}
            onChange={e => setUserPrompt(e.target.value)}
            placeholder="Type your prompt here..."
            style={{ flex: 1, background: 'transparent', border: 'none', outline: 'none', color: 'var(--c-main)', fontSize: 14, fontWeight: 500, fontFamily: 'monospace', width: '100%' }}
          />
        ) : (
          <span style={{ color: "var(--c-main)", fontSize: 14, fontWeight: 500, fontFamily: "monospace" }}>
            {text}<span style={{ display: "inline-block", width: 2, height: 16, background: "var(--c-main)", marginLeft: 4, verticalAlign: "middle", animation: "blink 1s step-end infinite" }} />
          </span>
        )}
      </div>

      {/* Progress overview bar */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20 }}>
        <div style={{ flex: 1, height: 3, background: 'rgba(255,255,255,0.04)', borderRadius: 4, overflow: 'hidden' }}>
          <div style={{ height: '100%', background: allDone ? '#4ADE80' : 'var(--c-main)', width: `${(completedCount / 4) * 100}%`, borderRadius: 4, transition: 'all 0.5s cubic-bezier(0.22, 1, 0.36, 1)' }} />
        </div>
        <span style={{ fontSize: 10, color: allDone ? '#4ADE80' : 'rgba(255,255,255,0.35)', fontWeight: 600, letterSpacing: '0.04em', minWidth: 32, textAlign: 'right' }}>{completedCount}/4</span>
      </div>

      {/* Task items */}
      <div style={{ display: "flex", flexDirection: "column", gap: 12, marginBottom: 28 }}>
        {items.map((item, i) => {
          const isActive = isHovered ? manualDone[i] : step > i;
          const isCurrent = !isHovered && step === i + 1;
          return (
            <div key={item.label}
              onClick={() => toggleItem(i)}
              onMouseEnter={() => setHoveredItem(i)}
              onMouseLeave={() => setHoveredItem(null)}
              style={{
                display: "flex", alignItems: "center", justifyContent: "space-between",
                padding: '10px 14px', borderRadius: 10,
                background: hoveredItem === i ? 'rgba(var(--c-main-rgb),0.04)' : 'transparent',
                border: `1px solid ${isCurrent ? 'rgba(var(--c-main-rgb),0.15)' : hoveredItem === i ? 'rgba(255,255,255,0.06)' : 'transparent'}`,
                opacity: isActive || isCurrent ? 1 : 0.35,
                cursor: isHovered ? 'pointer' : 'default',
                transition: "all 0.4s ease",
                transform: hoveredItem === i ? 'translateX(4px)' : 'translateX(0)'
              }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                {/* Checkbox / status icon */}
                <div style={{
                  width: 22, height: 22, borderRadius: 6,
                  display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, flexShrink: 0,
                  background: isActive ? 'rgba(74,222,128,0.12)' : isCurrent ? 'rgba(var(--c-main-rgb),0.1)' : 'rgba(255,255,255,0.03)',
                  border: `1px solid ${isActive ? 'rgba(74,222,128,0.3)' : isCurrent ? 'rgba(var(--c-main-rgb),0.2)' : 'rgba(255,255,255,0.06)'}`,
                  color: isActive ? '#4ADE80' : isCurrent ? 'var(--c-main)' : 'rgba(255,255,255,0.3)',
                  transition: 'all 0.3s'
                }}>
                  {isActive ? '✓' : isCurrent ? <div style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--c-main)', animation: 'pulseGlow 1.5s ease infinite' }} /> : ''}
                </div>
                <div>
                  <span style={{ fontSize: 13, color: isActive ? "rgba(255,255,255,0.9)" : "rgba(255,255,255,0.7)", fontWeight: isActive || isCurrent ? 600 : 500, transition: 'all 0.3s', textDecoration: isActive ? 'none' : 'none' }}>{item.label}</span>
                  {(isCurrent || hoveredItem === i) && (
                    <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.25)', marginTop: 2, animation: 'fadeSlide 0.3s forwards' }}>{item.time} estimated</div>
                  )}
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {isCurrent && (
                  <div style={{ width: 14, height: 14, borderRadius: "50%", border: "2px solid rgba(var(--c-main-rgb),0.25)", borderTopColor: "var(--c-main)", animation: "rotate360 1s linear infinite" }} />
                )}
                <div style={{ width: 48, height: 3, background: "rgba(var(--c-main-rgb),0.12)", borderRadius: 2, overflow: "hidden" }}>
                  <div style={{ width: isActive ? "100%" : isCurrent ? "50%" : "0%", height: "100%", background: isActive ? "#4ADE80" : "var(--c-main)", transition: "width 0.5s cubic-bezier(0.22, 1, 0.36, 1)" }} />
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Completion card */}
      <div style={{
        border: `1px solid ${allDone ? 'rgba(74,222,128,0.4)' : 'rgba(var(--c-main-rgb),0.4)'}`,
        borderRadius: 12, padding: "16px 20px", textAlign: "center",
        background: allDone ? "rgba(74,222,128,0.04)" : "rgba(var(--c-main-rgb),0.03)",
        opacity: allDone ? 1 : 0, transform: allDone ? "translateY(0)" : "translateY(10px)",
        transition: "all 0.5s cubic-bezier(0.22, 1, 0.36, 1)"
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 16 }}>
          <span style={{ color: allDone ? "#4ADE80" : "var(--c-main)", fontSize: 13, fontWeight: 600 }}>✓ Ready in under 10 seconds</span>
          {allDone && (
            <div style={{ display: 'flex', gap: 16, animation: 'fadeSlide 0.4s forwards' }}>
              <span style={{ fontSize: 10, color: 'rgba(255,255,255,0.3)', fontWeight: 500 }}>4 pages</span>
              <span style={{ fontSize: 10, color: 'rgba(255,255,255,0.3)', fontWeight: 500 }}>{isHovered ? '⚡ Manual' : `${elapsedTime}s`}</span>
            </div>
          )}
        </div>
      </div>

      {/* Interactive hint */}
      {isHovered && !allDone && (
        <div style={{ textAlign: 'center', marginTop: 12, fontSize: 10, color: 'rgba(var(--c-main-rgb),0.4)', fontWeight: 500, animation: 'fadeSlide 0.4s forwards' }}>
          Click each task to mark as done
        </div>
      )}
    </div>
  );
}

function CustomizeSimulator() {
  const [activeTab, setActiveTab] = useState(0);
  const [text, setText] = useState("Make It Yours");
  const [theme, setTheme] = useState("#333333");
  const [layout, setLayout] = useState("center");
  const [isHovered, setIsHovered] = useState(false);
  const [fontSize, setFontSize] = useState(22);
  const [iconRadius, setIconRadius] = useState(10);
  const [showCta, setShowCta] = useState(true);
  const [ctaText, setCtaText] = useState("Get Started");
  const [bgStyle, setBgStyle] = useState("solid");
  const [hoveredEl, setHoveredEl] = useState(null);

  useEffect(() => {
    if (isHovered) return;
    let tick = 0;
    const interval = setInterval(() => {
      tick = (tick + 1) % 12;
      if (tick === 0) { setActiveTab(0); setText("Make It Yours"); setTheme("#333333"); setLayout("center"); setFontSize(22); setIconRadius(10); setBgStyle("solid"); }
      else if (tick === 1) { setText("Aakaar Studio"); }
      else if (tick === 2) { setText("Aakaar Studio ✦"); setFontSize(26); }
      else if (tick === 3) { setActiveTab(1); }
      else if (tick === 4) { setTheme("var(--c-main)"); setBgStyle("gradient"); }
      else if (tick === 5) { setTheme("#3B82F6"); }
      else if (tick === 6) { setActiveTab(2); }
      else if (tick === 7) { setLayout("left"); }
      else if (tick === 8) { setLayout("right"); }
      else if (tick === 9) { setActiveTab(0); setFontSize(18); }
      else if (tick === 10) { setIconRadius(50); }
      else if (tick === 11) { setLayout("center"); setFontSize(22); setIconRadius(10); }
    }, 1400);
    return () => clearInterval(interval);
  }, [isHovered]);

  const themeResolved = theme.startsWith("var(") ? (theme === "var(--c-main)" ? "#FF8C00" : "#FF5500") : theme;
  const previewBg = bgStyle === "gradient"
    ? `linear-gradient(135deg, ${themeResolved}18, #0a0a0c 60%, ${themeResolved}08)`
    : bgStyle === "dots"
    ? "#0a0a0c"
    : "#0a0a0c";

  const resetAll = () => {
    setText("Make It Yours"); setTheme("#333333"); setLayout("center");
    setFontSize(22); setIconRadius(10); setShowCta(true);
    setCtaText("Get Started"); setBgStyle("solid");
  };

  const tabs = [
    { label: 'Edit Text', icon: '✎' },
    { label: 'Colors', icon: '◉' },
    { label: 'Layout', icon: '⊞' }
  ];

  return (
    <div onMouseEnter={() => setIsHovered(true)} onMouseLeave={() => { setIsHovered(false); setHoveredEl(null); }}
      style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: 24, padding: "28px", position: "relative", boxShadow: isHovered ? "0 32px 80px rgba(var(--c-main-rgb),0.12)" : "0 24px 60px rgba(0,0,0,0.4)", transition: "box-shadow 0.4s ease" }}>

      {/* Status badge */}
      <div style={{ position: 'absolute', top: 16, right: 16, background: isHovered ? 'var(--c-main)' : 'rgba(255,255,255,0.08)', color: isHovered ? '#000' : 'rgba(255,255,255,0.5)', padding: '4px 10px', borderRadius: 50, fontSize: 10, fontWeight: 700, transition: 'all 0.3s ease', letterSpacing: '0.05em', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: 5 }}>
        <span style={{ width: 6, height: 6, borderRadius: '50%', background: isHovered ? '#000' : 'rgba(255,255,255,0.3)', display: 'inline-block', animation: isHovered ? 'none' : 'pulseGlow 2s ease infinite' }} />
        {isHovered ? "Interactive Mode" : "Auto-Playing"}
      </div>
      {/* Tab buttons */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
        {tabs.map((t, i) => (
          <button key={t.label} onClick={() => setActiveTab(i)} style={{ padding: '8px 16px', borderRadius: 50, fontSize: 12, fontWeight: 600, border: 'none', background: activeTab === i ? "rgba(var(--c-main-rgb),0.15)" : "rgba(255,255,255,0.05)", color: activeTab === i ? "var(--c-main)" : "rgba(255,255,255,0.6)", boxShadow: activeTab === i ? "inset 0 0 0 1px rgba(var(--c-main-rgb),0.4)" : "inset 0 0 0 1px transparent", cursor: 'pointer', transition: 'all 0.3s cubic-bezier(0.22, 1, 0.36, 1)', display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ fontSize: 14, opacity: activeTab === i ? 1 : 0.5, transition: 'opacity 0.3s' }}>{t.icon}</span>
            {t.label}
          </button>
        ))}
      </div>

      {/* Live preview canvas */}
      <div style={{ background: previewBg, border: `1px dashed ${isHovered ? 'rgba(var(--c-main-rgb),0.4)' : 'rgba(255,255,255,0.15)'}`, borderRadius: 16, padding: "24px 20px", position: "relative", overflow: "hidden", transition: "all 0.6s cubic-bezier(0.22, 1, 0.36, 1)", minHeight: 220 }}>
        {bgStyle === "dots" && (
          <div style={{ position: "absolute", inset: 0, backgroundImage: `radial-gradient(circle, ${themeResolved}22 1px, transparent 1px)`, backgroundSize: "20px 20px", opacity: 0.6, pointerEvents: "none", transition: "opacity 0.4s" }} />
        )}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 20, padding: "8px 12px", background: "rgba(255,255,255,0.02)", borderRadius: 10, border: "1px solid rgba(255,255,255,0.04)", transition: "all 0.3s" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <div style={{ width: 22, height: 22, borderRadius: Math.min(iconRadius, 11), background: theme, transition: "all 0.5s ease", display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", fontSize: 9, fontWeight: 800 }}>✦</div>
            <span style={{ fontSize: 11, color: "rgba(255,255,255,0.5)", fontWeight: 600, letterSpacing: "-0.02em" }}>{text.slice(0, 12)}</span>
          </div>
          <div style={{ display: "flex", gap: 12, fontSize: 9, color: "rgba(255,255,255,0.25)" }}>
            <span>Home</span><span>About</span><span>Contact</span>
          </div>
        </div>
        <div style={{ display: "flex", gap: 20, flexDirection: layout === "center" ? "column" : layout === "right" ? "row-reverse" : "row", alignItems: "center", justifyContent: layout === "center" ? "center" : "space-between", textAlign: layout === "center" ? "center" : layout === "right" ? "right" : "left", transition: "all 0.6s cubic-bezier(0.22, 1, 0.36, 1)" }}>
          <div style={{ flex: 1 }}
            onMouseEnter={() => isHovered && setHoveredEl('content')}
            onMouseLeave={() => setHoveredEl(null)}>
            <div style={{ width: 40, height: 40, borderRadius: iconRadius, background: theme, transition: "all 0.5s ease", margin: layout === 'center' ? '0 auto 16px' : layout === 'right' ? '0 0 16px auto' : '0 0 16px 0', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontWeight: 800, boxShadow: hoveredEl === 'content' ? `0 0 20px ${themeResolved}44` : 'none', transform: hoveredEl === 'content' ? 'scale(1.1) rotate(5deg)' : 'scale(1) rotate(0deg)' }}>✦</div>
            <h4 style={{ color: "#fff", fontSize: fontSize, fontWeight: 700, margin: 0, transition: "all 0.3s ease", whiteSpace: 'nowrap', textShadow: hoveredEl === 'content' ? `0 0 20px ${themeResolved}33` : 'none' }}>{text}</h4>
            <div style={{ width: layout === 'center' ? 140 : 180, height: 6, background: "rgba(255,255,255,0.08)", borderRadius: 4, margin: layout === 'center' ? '12px auto 0' : layout === 'right' ? '12px 0 0 auto' : '12px 0 0', transition: 'all 0.6s cubic-bezier(0.22, 1, 0.36, 1)' }} />
            <div style={{ width: layout === 'center' ? 100 : 140, height: 6, background: "rgba(255,255,255,0.08)", borderRadius: 4, margin: layout === 'center' ? '8px auto 0' : layout === 'right' ? '8px 0 0 auto' : '8px 0 0', transition: 'all 0.6s cubic-bezier(0.22, 1, 0.36, 1)' }} />
            {showCta && (
              <button onMouseEnter={() => isHovered && setHoveredEl('cta')} onMouseLeave={() => setHoveredEl(null)}
                style={{ marginTop: 16, padding: "8px 20px", background: theme, border: "none", borderRadius: 8, color: "#fff", fontSize: 11, fontWeight: 600, cursor: "pointer", transition: "all 0.3s ease", display: 'block', marginLeft: layout === 'right' ? 'auto' : layout === 'center' ? 'auto' : '0', marginRight: layout === 'center' ? 'auto' : '0', transform: hoveredEl === 'cta' ? 'translateY(-2px) scale(1.05)' : 'translateY(0) scale(1)', boxShadow: hoveredEl === 'cta' ? `0 8px 24px ${themeResolved}44` : 'none', letterSpacing: '0.02em', width: 'fit-content' }}>{ctaText}</button>
            )}
          </div>
          <div onMouseEnter={() => isHovered && setHoveredEl('image')} onMouseLeave={() => setHoveredEl(null)}
            style={{ width: layout === "center" ? "100%" : 140, height: layout === "center" ? 80 : 140, borderRadius: 12, background: `linear-gradient(135deg, ${theme}44, ${theme}11)`, border: `1px solid ${hoveredEl === 'image' ? themeResolved : theme}66`, transition: "all 0.6s cubic-bezier(0.22, 1, 0.36, 1)", transform: hoveredEl === 'image' ? 'scale(1.03)' : 'scale(1)', boxShadow: hoveredEl === 'image' ? `0 12px 32px ${themeResolved}22` : 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <div style={{ width: 32, height: 32, borderRadius: '50%', background: `${theme}33`, border: `1px solid ${theme}55`, transition: 'all 0.4s', transform: hoveredEl === 'image' ? 'scale(1.2)' : 'scale(1)' }} />
          </div>
        </div>
      </div>

      {/* Control panel */}
      <div style={{ marginTop: 16, background: 'rgba(0,0,0,0.3)', borderRadius: 12, border: '1px solid rgba(255,255,255,0.04)', overflow: 'hidden' }}>

        {activeTab === 0 && (
          <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 14, animation: 'fadeSlide 0.4s forwards' }}>
            {isHovered ? (
              <>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <label style={{ fontSize: 10, color: 'rgba(255,255,255,0.4)', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', whiteSpace: 'nowrap', width: 60 }}>Title</label>
                  <input type="text" value={text} onChange={e => setText(e.target.value)}
                    style={{ flex: 1, background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(var(--c-main-rgb),0.2)', borderRadius: 8, color: '#fff', padding: '8px 12px', fontSize: 12, outline: 'none', fontFamily: 'inherit', boxSizing: 'border-box', transition: 'border-color 0.3s' }}
                    onFocus={e => e.target.style.borderColor = 'rgba(var(--c-main-rgb),0.5)'}
                    onBlur={e => e.target.style.borderColor = 'rgba(var(--c-main-rgb),0.2)'} />
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <label style={{ fontSize: 10, color: 'rgba(255,255,255,0.4)', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', whiteSpace: 'nowrap', width: 60 }}>Button</label>
                  <input type="text" value={ctaText} onChange={e => setCtaText(e.target.value)}
                    style={{ flex: 1, background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(var(--c-main-rgb),0.2)', borderRadius: 8, color: '#fff', padding: '8px 12px', fontSize: 12, outline: 'none', fontFamily: 'inherit', boxSizing: 'border-box', transition: 'border-color 0.3s' }}
                    onFocus={e => e.target.style.borderColor = 'rgba(var(--c-main-rgb),0.5)'}
                    onBlur={e => e.target.style.borderColor = 'rgba(var(--c-main-rgb),0.2)'} />
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <label style={{ fontSize: 10, color: 'rgba(255,255,255,0.4)', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', whiteSpace: 'nowrap', width: 60 }}>Size {fontSize}px</label>
                  <input type="range" min="14" max="36" value={fontSize} onChange={e => setFontSize(Number(e.target.value))}
                    style={{ flex: 1, accentColor: 'var(--c-main)', height: 4, cursor: 'pointer' }} />
                </div>
              </>
            ) : (
              <div style={{ color: 'var(--c-main)', fontSize: 13, fontWeight: 600, textAlign: 'center', padding: '4px 0' }}>
                Typing new website copy...
              </div>
            )}
          </div>
        )}

        {activeTab === 1 && (
          <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 14, animation: 'fadeSlide 0.4s forwards' }}>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
              {['#333333', 'var(--c-dark)', 'var(--c-main)', '#4ADE80', '#3B82F6', '#A855F7', '#F43F5E', '#F59E0B'].map(c => (
                <button key={c} onClick={() => setTheme(c)} style={{ width: 28, height: 28, borderRadius: '50%', background: c, border: theme === c ? '2px solid #fff' : '2px solid transparent', transform: theme === c ? 'scale(1.25)' : 'scale(1)', transition: 'all 0.3s cubic-bezier(0.22, 1, 0.36, 1)', cursor: 'pointer', padding: 0, boxShadow: theme === c ? `0 4px 12px ${c === theme ? themeResolved : c}44` : 'none' }}
                  onMouseEnter={e => { if (theme !== c) e.currentTarget.style.transform = 'scale(1.15)'; }}
                  onMouseLeave={e => { if (theme !== c) e.currentTarget.style.transform = 'scale(1)'; }} />
              ))}
            </div>
            {isHovered && (
              <>
                <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
                  {['solid', 'gradient', 'dots'].map(s => (
                    <button key={s} onClick={() => setBgStyle(s)} style={{ padding: '5px 14px', borderRadius: 8, fontSize: 11, fontWeight: 600, border: 'none', background: bgStyle === s ? 'rgba(var(--c-main-rgb),0.15)' : 'rgba(255,255,255,0.04)', color: bgStyle === s ? 'var(--c-main)' : 'rgba(255,255,255,0.4)', cursor: 'pointer', transition: 'all 0.3s', textTransform: 'capitalize' }}>{s}</button>
                  ))}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <label style={{ fontSize: 10, color: 'rgba(255,255,255,0.4)', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', whiteSpace: 'nowrap' }}>Icon radius</label>
                  <input type="range" min="0" max="50" value={iconRadius} onChange={e => setIconRadius(Number(e.target.value))}
                    style={{ flex: 1, accentColor: 'var(--c-main)', height: 4, cursor: 'pointer' }} />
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
                <button key={l.val} onClick={() => setLayout(l.val)} style={{ padding: '6px 16px', background: layout === l.val ? 'var(--c-main)' : 'rgba(255,255,255,0.05)', color: layout === l.val ? '#fff' : 'rgba(255,255,255,0.6)', border: 'none', borderRadius: 8, fontSize: 12, fontWeight: 600, cursor: 'pointer', transition: 'all 0.3s ease', transform: layout === l.val ? 'scale(1.05)' : 'scale(1)' }}>{l.label}</button>
              ))}
            </div>
            {isHovered && (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12, marginTop: 4 }}>
                <label style={{ fontSize: 10, color: 'rgba(255,255,255,0.4)', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase' }}>CTA Button</label>
                <button onClick={() => setShowCta(v => !v)} style={{ padding: '4px 14px', borderRadius: 50, fontSize: 11, fontWeight: 600, border: 'none', background: showCta ? 'rgba(74,222,128,0.15)' : 'rgba(255,95,86,0.15)', color: showCta ? '#4ADE80' : '#FF5F56', cursor: 'pointer', transition: 'all 0.3s' }}>
                  {showCta ? '✓ Visible' : '✕ Hidden'}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function LaunchSimulator() {
  const [step, setStep] = useState(0);

  useEffect(() => {
    let isMounted = true;
    const runSequence = async () => {
      while (isMounted) {
        setStep(0);
        await sleep(800);
        if (!isMounted) return; setStep(1); await sleep(800);
        if (!isMounted) return; setStep(2); await sleep(800);
        if (!isMounted) return; setStep(3); await sleep(800);
        if (!isMounted) return; setStep(4);
        await sleep(3500);
      }
    };
    runSequence();
    return () => { isMounted = false; };
  }, []);

  const items = [
    { label: "Provisioning Global Edge Server", doneText: "Active", icon: "⚡" },
    { label: "Connecting Custom Domain", doneText: "Linked", icon: "🔗" },
    { label: "Generating SSL Certificate", doneText: "Secured", icon: "🔒" },
  ];

  return (
    <div style={{ background: "linear-gradient(150deg, #121212 0%, #0a0a0a 100%)", border: "1px solid rgba(var(--c-main-rgb),0.18)", borderRadius: 24, padding: "28px", position: "relative", overflow: "hidden", boxShadow: "0 24px 60px rgba(0,0,0,0.6)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, background: "rgba(255,255,255,0.03)", padding: "10px 16px", borderRadius: 12, marginBottom: 24, border: "1px solid rgba(255,255,255,0.05)" }}>
        <div style={{ display: "flex", gap: 6 }}>
          <div style={{ width: 10, height: 10, borderRadius: "50%", background: "#FF5F56" }} />
          <div style={{ width: 10, height: 10, borderRadius: "50%", background: "#FFBD2E" }} />
          <div style={{ width: 10, height: 10, borderRadius: "50%", background: "#27C93F" }} />
        </div>
        <div style={{ flex: 1, textAlign: "center", fontSize: 13, color: step === 4 ? "#4ADE80" : "rgba(255,255,255,0.4)", fontWeight: 600, transition: "color 0.4s", display: "flex", justifyContent: "center", alignItems: "center", gap: 6 }}>
          {step === 4 && <span style={{ animation: "scaleIn 0.3s forwards" }}>🔒</span>}
          {step === 4 ? "https://yourbusiness.com" : "deploying..."}
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 16, marginBottom: 28 }}>
        {items.map((t, i) => {
          const isActive = step === i + 1;
          const isDone = step > i + 1;
          return (
            <div key={t.label} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: 16, borderBottom: i === items.length - 1 ? "none" : '1px solid rgba(255,255,255,0.05)' }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <div style={{ width: 32, height: 32, borderRadius: 10, background: isDone ? "rgba(74, 222, 128, 0.1)" : isActive ? "rgba(var(--c-main-rgb),0.1)" : "rgba(255,255,255,0.03)", color: isDone ? "#4ADE80" : isActive ? "var(--c-main)" : "rgba(255,255,255,0.3)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 14, transition: "all 0.3s" }}>
                  {t.icon}
                </div>
                <span style={{ fontSize: 14, color: isDone || isActive ? "#fff" : "rgba(255,255,255,0.4)", fontWeight: isActive ? 600 : 500, transition: "all 0.3s" }}>{t.label}</span>
              </div>
              {isDone ? (
                <span style={{ fontSize: 13, color: "#4ADE80", fontWeight: 600, animation: "scaleIn 0.3s cubic-bezier(0.34,1.56,0.64,1)" }}>✓ {t.doneText}</span>
              ) : isActive ? (
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ fontSize: 12, color: "var(--c-main)", fontWeight: 600, animation: "pulseGlow 2s infinite" }}>In Progress</span>
                  <div style={{ width: 14, height: 14, borderRadius: "50%", border: "2px solid rgba(var(--c-main-rgb),0.3)", borderTopColor: "var(--c-main)", animation: "rotate360 1s linear infinite" }} />
                </div>
              ) : (
                <span style={{ fontSize: 13, color: "rgba(255,255,255,0.2)" }}>Waiting</span>
              )}
            </div>
          )
        })}
      </div>

      <div style={{ position: "relative" }}>
        <div style={{ position: "absolute", inset: -20, background: "radial-gradient(circle, rgba(74,222,128,0.3) 0%, transparent 70%)", opacity: step === 4 ? 1 : 0, transition: "opacity 0.8s ease", pointerEvents: "none" }} />
        <button style={{ width: "100%", padding: "16px 0", background: step === 4 ? "#4ADE80" : "rgba(var(--c-main-rgb),0.1)", color: step === 4 ? "#000" : "var(--c-main)", border: step === 4 ? "none" : "1px solid rgba(var(--c-main-rgb),0.3)", borderRadius: 12, fontSize: 14, fontWeight: 700, letterSpacing: "0.02em", cursor: "pointer", transition: "all 0.4s ease", boxShadow: step === 4 ? "0 12px 30px rgba(74,222,128,0.4)" : "none" }}>
          {step === 4 ? "✦ Website is Live!" : "Initializing Deployment..."}
        </button>
      </div>
    </div>
  );
}

// ── NEW LOGO SIMULATOR ────────────────────────────────────────────────────────
function LogoSimulator({ activeColor }) {
  const [step, setStep] = useState(0);
  const [promptText, setPromptText] = useState("");
  const fullPrompt = "Design a modern geometric logo for a digital agency...";
  const logs = [
    "[200 OK] Fetching semantic vectors...",
    "[Analyzing] brand_archetype: 'innovative'",
    "[Drafting] Plotting coordinate paths...",
    "[Render] Applying brand colors..."
  ];

  useEffect(() => {
    let isMounted = true;
    const runSequence = async () => {
      while (isMounted) {
        setStep(0);
        setPromptText("");
        await sleep(800);

        // Typing prompt
        for (let i = 0; i <= fullPrompt.length; i++) {
          if (!isMounted) return;
          setPromptText(fullPrompt.slice(0, i));
          await sleep(35);
        }
        await sleep(600);

        // Blueprint / Wireframe stage
        if (!isMounted) return; setStep(1);
        await sleep(1500);

        // Fill / Color stage
        if (!isMounted) return; setStep(2);
        await sleep(1200);

        // Final Polish
        if (!isMounted) return; setStep(3);
        await sleep(3500);
      }
    };
    runSequence();
    return () => { isMounted = false; };
  }, []);

  return (
    <div style={{ background: "#0a0a0c", border: "1px solid rgba(255,255,255,0.08)", borderRadius: 20, padding: 16, boxShadow: "0 10px 30px rgba(0,0,0,0.08), inset 0 1px 0 rgba(255,255,255,0.05)", height: 340, display: "flex", flexDirection: "column", maxWidth: "100%" }}>

      {/* Prompt Bar */}
      <div style={{ display: "flex", alignItems: "center", gap: 12, background: "rgba(255,255,255,0.03)", padding: "10px 14px", borderRadius: 10, border: "1px solid rgba(255,255,255,0.05)", marginBottom: 16, minHeight: 44 }}>
        <div style={{ color: activeColor, fontSize: 16, filter: `drop-shadow(0 0 6px ${activeColor}66)`, flexShrink: 0 }}>✦</div>
        <div style={{ color: "rgba(255,255,255,0.8)", fontSize: 13, fontFamily: "monospace", flex: 1, wordBreak: "break-word", lineHeight: 1.4 }}>
          {promptText}
          <span style={{ display: "inline-block", width: 6, height: 14, background: activeColor, marginLeft: 4, verticalAlign: "middle", animation: "blink 1s step-end infinite" }} />
        </div>
      </div>

      {/* Canvas Area */}
      <div style={{ flex: 1, background: "#000", borderRadius: 12, border: "1px solid rgba(255,255,255,0.04)", position: "relative", overflow: "hidden", display: "flex", alignItems: "center", justifyContent: "center" }}>
        {/* Animated Blueprint Grid */}
        <div style={{ position: "absolute", inset: 0, backgroundImage: "radial-gradient(circle, rgba(255,255,255,0.15) 1px, transparent 1px)", backgroundSize: "20px 20px", opacity: step >= 1 && step < 3 ? 1 : 0, transition: "opacity 0.5s ease" }} />

        {/* Scanner Line */}
        <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: 2, background: activeColor, filter: `drop-shadow(0 4px 8px ${activeColor})`, opacity: step >= 1 && step < 3 ? 0.8 : 0, transform: step >= 1 ? "translateY(200px)" : "translateY(-20px)", transition: "transform 1.5s linear, opacity 0.3s" }} />

        {/* The Animated SVG Logo */}
        <div style={{ position: "relative", zIndex: 2, transform: step === 3 ? "scale(1.15)" : "scale(1)", transition: "transform 0.8s cubic-bezier(0.34, 1.56, 0.64, 1)" }}>
          <svg width="100" height="100" viewBox="0 0 100 100" fill="none">
            {/* Top Polygon */}
            <path d="M 50 15 L 85 35 L 50 55 L 15 35 Z"
              stroke={step >= 1 ? activeColor : "transparent"} strokeWidth="2" strokeDasharray="200" strokeDashoffset={step >= 1 ? 0 : 200}
              fill={step >= 2 ? activeColor : "transparent"} fillOpacity={step >= 2 ? 0.9 : 0}
              style={{ transition: "stroke-dashoffset 1s ease-in-out, fill-opacity 0.6s ease" }}
            />
            {/* Left Polygon */}
            <path d="M 15 35 L 50 55 L 50 90 L 15 70 Z"
              stroke={step >= 1 ? activeColor : "transparent"} strokeWidth="2" strokeDasharray="200" strokeDashoffset={step >= 1 ? 0 : 200}
              fill={step >= 2 ? activeColor : "transparent"} fillOpacity={step >= 2 ? 0.6 : 0}
              style={{ transition: "stroke-dashoffset 1s ease-in-out 0.2s, fill-opacity 0.6s ease 0.2s" }}
            />
            {/* Right Polygon */}
            <path d="M 85 35 L 85 70 L 50 90 L 50 55 Z"
              stroke={step >= 1 ? activeColor : "transparent"} strokeWidth="2" strokeDasharray="200" strokeDashoffset={step >= 1 ? 0 : 200}
              fill={step >= 2 ? activeColor : "transparent"} fillOpacity={step >= 2 ? 0.3 : 0}
              style={{ transition: "stroke-dashoffset 1s ease-in-out 0.4s, fill-opacity 0.6s ease 0.4s" }}
            />
            {/* Center Star / Detail */}
            <path d="M 50 35 L 54 46 L 65 46 L 56 53 L 59 64 L 50 58 L 41 64 L 44 53 L 35 46 L 46 46 Z"
              fill={step >= 3 ? "#fff" : "transparent"}
              style={{ transformOrigin: "50% 50%", transform: step >= 3 ? "scale(1) rotate(360deg)" : "scale(0) rotate(0deg)", transition: "all 0.8s cubic-bezier(0.34, 1.56, 0.64, 1) 0.3s" }}
            />
          </svg>

          {/* Final Brand Name Reveal */}
          <div style={{ position: "absolute", top: "110%", left: "50%", transform: "translateX(-50%)", color: "#fff", fontSize: 16, fontWeight: 700, opacity: step === 3 ? 1 : 0, transition: "opacity 0.6s ease 0.5s", whiteSpace: "nowrap", letterSpacing: "0.02em" }}>
            Aakaar Studio
          </div>
        </div>
      </div>

      {/* Terminal Logs */}
      <div style={{ height: 40, marginTop: 12, display: "flex", flexDirection: "column", justifyContent: "center", overflow: "hidden" }}>
        <div style={{ fontSize: 11, color: activeColor, fontFamily: "monospace", opacity: 0.8, transition: "color 0.4s" }}>
          {step === 0 && "> Waiting for input..."}
          {step === 1 && `> ${logs[1]}`}
          {step === 2 && `> ${logs[3]}`}
          {step === 3 && "> [✓] Brand Assets Generated Successfully."}
        </div>
      </div>
    </div>
  );
}


// ── 7. MODALS & FAQ ──────────────────────────────────────────────────────────
function EarlyAccessModal({ isOpen, onClose, onSuccess }) {
  const overlayRef = useRef(null);
  // State for email and loading status
  const [emailValue, setEmailValue] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [status, setStatus] = useState({ type: null, message: "" });

  useEffect(() => {
    const handleKey = (e) => { if (e.key === "Escape") onClose(); };
    if (isOpen) window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) {
      setEmailValue("");
      setStatus({ type: null, message: "" });
    }
  }, [isOpen]);

  // Logic to handle the email collection
  const handleSaveEmail = async () => {
    if (!emailValue) return;

    // Client-side regex validation
    const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
    if (!emailRegex.test(emailValue)) {
      setStatus({ type: 'error', message: 'Please enter a valid email address' });
      return;
    }

    setIsSubmitting(true);
    setStatus({ type: null, message: "" });
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 10000); // 10s timeout

      const response = await fetch('https://quiet-pup-summary.ngrok-free.app/api/save-email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'ngrok-skip-browser-warning': 'true',
        },
        body: JSON.stringify({ email: emailValue }),
        signal: controller.signal
      });

      clearTimeout(timeoutId);

      const data = await response.json().catch(() => ({}));

      if (response.ok) {
        setStatus({ type: 'success', message: data.message || 'You have been added to the waitlist.' });
        onSuccess && onSuccess();
        setTimeout(() => {
          onClose();
        }, 3500);
      } else {
        setStatus({ type: 'error', message: data.error || 'Failed to register. The server returned an error.' });
      }
    } catch (error) {
      console.warn('Email registration fetch failed:', error.message);
      setStatus({ 
        type: 'error', 
        message: 'Failed to connect to the server. Please try again later.' 
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div ref={overlayRef} onClick={(e) => { if (e.target === overlayRef.current) onClose(); }}
      style={{ position: "fixed", inset: 0, zIndex: 999999, background: "rgba(0,0,0,0.85)", backdropFilter: "blur(12px)", WebkitBackdropFilter: "blur(12px)", display: "flex", alignItems: "center", justifyContent: "center", padding: "20px", animation: "modalOverlayIn 0.35s cubic-bezier(0.16,1,0.3,1)" }}>
      <div style={{ position: "relative", width: "100%", maxWidth: 460, background: "linear-gradient(150deg,#121212 0%,#0c0c0c 100%)", border: "1px solid rgba(var(--c-main-rgb),0.2)", borderRadius: 28, padding: "44px 40px", boxShadow: "0 50px 140px rgba(0,0,0,0.9),inset 0 1px 0 rgba(255,255,255,0.06)", animation: "modalBoxIn 0.5s cubic-bezier(0.16,1,0.3,1)", fontFamily: "'Plus Jakarta Sans', sans-serif" }}>
        <NoiseOverlay opacity={0.03} />
        <div style={{ position: "absolute", top: -80, right: -60, width: 260, height: 260, borderRadius: "50%", background: "radial-gradient(circle,rgba(var(--c-main-rgb),0.1) 0%,transparent 70%)", pointerEvents: "none", zIndex: 0 }} />
        <button onClick={onClose}
          style={{ position: "absolute", top: 18, right: 18, width: 32, height: 32, borderRadius: "50%", background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.08)", color: "rgba(255,255,255,0.4)", fontSize: 14, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", transition: "all 0.3s", zIndex: 2 }}
          onMouseEnter={(e) => { e.currentTarget.style.background = "rgba(var(--c-main-rgb),0.12)"; e.currentTarget.style.color = "var(--c-main)"; }}
          onMouseLeave={(e) => { e.currentTarget.style.background = "rgba(255,255,255,0.05)"; e.currentTarget.style.color = "rgba(255,255,255,0.4)"; }}>
          ✕
        </button>
        <div style={{ position: "relative", zIndex: 2 }}>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 8, background: "rgba(var(--c-main-rgb),0.08)", border: "1px solid rgba(var(--c-main-rgb),0.2)", borderRadius: 999, padding: "5px 14px", fontSize: 11, color: "var(--c-main)", marginBottom: 28, letterSpacing: "0.1em", textTransform: "uppercase", fontWeight: 600 }}>
            <span style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--c-main)", display: "inline-block", animation: "pulseGlow 2s ease infinite" }} />
            Early Access
          </div>
          <h2 style={{ fontSize: 32, fontWeight: 700, color: "#fff", marginBottom: 12, letterSpacing: "-1px", lineHeight: 1.1 }}>
            Join the <span style={{ background: "linear-gradient(130deg,var(--c-main),var(--c-dark))", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text" }}>revolution</span>
          </h2>
          <p style={{ color: "rgba(255,255,255,0.5)", fontSize: 14, marginBottom: 32, lineHeight: 1.6, fontWeight: 400 }}>
            Stop stitching together hosting, databases, and frameworks. Vibe code your entire startup with Aakaar.
          </p>

          {status.type === 'success' ? (
            <div style={{ textAlign: "center", padding: "20px 0", animation: "scaleIn 0.5s cubic-bezier(0.16,1,0.3,1) both" }}>
              <div style={{ width: 64, height: 64, borderRadius: "50%", background: "rgba(74,222,128,0.1)", color: "#4ADE80", fontSize: 28, display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 16px", border: "2px solid rgba(74,222,128,0.4)", animation: "pulseGlow 2s infinite" }}>
                ✓
              </div>
              <h3 style={{ color: "#fff", fontSize: 24, fontWeight: 700, margin: "0 0 8px 0" }}>You're in!</h3>
              <p style={{ color: "rgba(255,255,255,0.6)", fontSize: 14, margin: 0 }}>{status.message}</p>
            </div>
          ) : (
            <>
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <input
                  type="email"
                  placeholder="your@email.com"
                  value={emailValue}
                  onChange={(e) => { setEmailValue(e.target.value); if (status.type === 'error') setStatus({ type: null, message: "" }); }}
                  style={{ width: "100%", padding: "14px 18px", background: "rgba(255,255,255,0.04)", border: `1px solid ${status.type === 'error' ? 'rgba(255,95,86,0.5)' : 'rgba(var(--c-main-rgb),0.18)'}`, borderRadius: 12, fontSize: 14, color: "#fff", outline: "none", fontFamily: "'Plus Jakarta Sans', sans-serif", boxSizing: "border-box", transition: "border-color 0.3s,box-shadow 0.3s" }}
                  onFocus={(e) => { e.target.style.borderColor = status.type === 'error' ? "rgba(255,95,86,0.8)" : "rgba(var(--c-main-rgb),0.5)"; e.target.style.boxShadow = `0 0 0 3px ${status.type === 'error' ? 'rgba(255,95,86,0.1)' : 'rgba(var(--c-main-rgb),0.08)'}`; }}
                  onBlur={(e) => { e.target.style.borderColor = status.type === 'error' ? "rgba(255,95,86,0.5)" : "rgba(var(--c-main-rgb),0.18)"; e.target.style.boxShadow = "none"; }}
                />

                {status.type === 'error' && (
                  <div style={{ color: '#FF5F56', fontSize: 13, textAlign: 'center', background: 'rgba(255,95,86,0.05)', padding: '10px', borderRadius: 8, border: '1px solid rgba(255,95,86,0.2)' }}>
                    {status.message}
                  </div>
                )}

                <button
                  onClick={handleSaveEmail}
                  disabled={isSubmitting}
                  style={{
                    width: "100%", padding: "14px", background: "linear-gradient(90deg,var(--c-main),var(--c-dark))", border: "none", borderRadius: 12, color: "#fff", fontSize: 14, fontWeight: 600, letterSpacing: "0.02em", fontFamily: "'Plus Jakarta Sans', sans-serif", cursor: isSubmitting ? "not-allowed" : "pointer", transition: "transform 0.3s,box-shadow 0.3s", display: "flex", alignItems: "center", justifyContent: "center", gap: 8, opacity: isSubmitting ? 0.7 : 1
                  }}
                  onMouseEnter={(e) => { if (!isSubmitting) { e.currentTarget.style.transform = "translateY(-2px)"; e.currentTarget.style.boxShadow = "0 14px 40px rgba(var(--c-main-rgb),0.38)"; } }}
                  onMouseLeave={(e) => { e.currentTarget.style.transform = ""; e.currentTarget.style.boxShadow = ""; }}>
                  {isSubmitting ? "Saving..." : "Request Early Access →"}
                </button>
              </div>
              <p style={{ color: "rgba(255,255,255,0.3)", fontSize: 12, textAlign: "center", marginTop: 20, fontWeight: 500 }}>🔒 No spam. Unsubscribe anytime.</p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function AICanvasSimulator({ onOpenModal }) {
  const { w } = useViewport();
  const isMobileCanvas = w < 640;
  const [prompt, setPrompt] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [activeUi, setActiveUi] = useState(null);
  const [selectedEl, setSelectedEl] = useState(null);
  const [btnProps, setBtnProps] = useState({ text: "Get Started", color: "var(--c-main)", radius: 12, size: "medium" });
  const [heroText, setHeroText] = useState({
    badge: "Next-Gen Platform 2.0",
    heading1: "Scale your ",
    heading2: "workflow",
    subheading: "The fastest way to build, deploy, and scale modern applications without the operational overhead.",
    docBtn: "Documentation"
  });
  const [pricingText, setPricingText] = useState([
    { name: "Starter", price: "$0" },
    { name: "Pro", price: "$29" },
    { name: "Enterprise", price: "$99" }
  ]);
  const [formText, setFormText] = useState({
    title: "Join the waitlist",
    subtitle: "Be the first to know when we launch and get exclusive early access.",
    input1: "Full Name",
    input2: "Email Address",
    btn: "Subscribe Now"
  });
  const prompts = ["Create a Hero Section...", "Create a Pricing Table with 3 tiers...", "Build a Newsletter Signup Form..."];
  const [placeholderIdx, setPlaceholderIdx] = useState(0);

  useEffect(() => {
    const interval = setInterval(() => {
      setPlaceholderIdx(p => (p + 1) % prompts.length);
    }, 3000);
    return () => clearInterval(interval);
  }, []);

  const handleGenerate = (text) => {
    setPrompt(text);
    if (!text.trim() && !prompts.includes(text)) return;
    setIsGenerating(true);
    setActiveUi(null);
    setSelectedEl(null);
    setTimeout(() => {
      setIsGenerating(false);
      const lower = text.toLowerCase();
      if (lower.includes("price") || lower.includes("pricing") || lower.includes("tier")) setActiveUi("pricing");
      else if (lower.includes("form") || lower.includes("newsletter") || lower.includes("sign")) setActiveUi("form");
      else setActiveUi("hero"); // Default fallback to hero for "hero page", "design a modern...", etc.
    }, 2500);
  };

  return (
    <div style={{ position: "relative", width: "100%", marginTop: 60, marginBottom: 20 }}>
      {/* Glow behind the canvas */}
      <div style={{ position: "absolute", top: "50%", left: "50%", transform: "translate(-50%, -50%)", width: "80%", height: "80%", background: "radial-gradient(circle, rgba(var(--c-main-rgb), 0.15) 0%, transparent 70%)", filter: "blur(60px)", zIndex: 0, pointerEvents: "none" }} />

      <SpotlightCard theme="dark" style={{ padding: 0, overflow: "hidden", display: "flex", flexDirection: "column", height: 560, zIndex: 1, position: "relative", border: "1px solid rgba(var(--c-main-rgb), 0.2)", boxShadow: "0 24px 64px rgba(0,0,0,0.4), 0 0 0 1px rgba(255,255,255,0.05) inset" }}>
        <div style={{ display: "flex", flexDirection: "column", height: "100%", width: "100%" }}>
          {/* Editor Top Bar */}
          <div style={{ padding: "12px 16px", background: "rgba(0,0,0,0.4)", borderBottom: "1px solid rgba(255,255,255,0.05)", display: "flex", gap: 8, alignItems: "center" }}>
            <div style={{ width: 10, height: 10, borderRadius: "50%", background: "#ff5f56" }} />
            <div style={{ width: 10, height: 10, borderRadius: "50%", background: "#ffbd2e" }} />
            <div style={{ width: 10, height: 10, borderRadius: "50%", background: "#27c93f" }} />
            <div style={{ marginLeft: "auto", fontSize: 11, color: "rgba(255,255,255,0.4)", fontFamily: "'DM Mono', monospace" }}>ai-canvas-session.tsx</div>
          </div>

          {/* Canvas Area */}
          <div
            onClick={() => setSelectedEl(null)}
            style={{ flex: 1, position: "relative", display: "flex", alignItems: "center", justifyContent: "center", backgroundImage: "linear-gradient(rgba(255,255,255,0.02) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.02) 1px, transparent 1px)", backgroundSize: "30px 30px", backgroundPosition: "center center", overflow: "hidden" }}
          >

            {isGenerating && (
              <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: 2, background: "var(--c-main)", boxShadow: "0 0 20px 4px rgba(var(--c-main-rgb), 0.5)", animation: "scanLine 2.5s linear infinite", zIndex: 0 }} />
            )}

            {!isGenerating && !activeUi && (
              <div style={{ textAlign: "center", color: "rgba(255,255,255,0.3)", fontFamily: "'DM Mono', monospace", fontSize: 13, zIndex: 1 }}>
                <div style={{ fontSize: 28, marginBottom: 12, color: "var(--c-main)", opacity: 0.6 }}>✨</div>
                Prompt what you want to build.
              </div>
            )}

            {isGenerating && (
              <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", zIndex: 2 }}>
                <div style={{ width: 48, height: 48, marginBottom: 20, position: "relative" }}>
                  <svg viewBox="0 0 50 50" style={{ width: "100%", height: "100%", animation: "rotate360 2s linear infinite" }}>
                    <circle cx="25" cy="25" r="20" fill="none" stroke="rgba(var(--c-main-rgb), 0.15)" strokeWidth="4" />
                    <circle cx="25" cy="25" r="20" fill="none" stroke="var(--c-main)" strokeWidth="4" strokeDasharray="125.6" strokeDashoffset="90" strokeLinecap="round" />
                  </svg>
                </div>
                
                <div style={{ position: "relative", padding: "10px 24px", background: "rgba(var(--c-main-rgb), 0.03)", border: "1px solid rgba(var(--c-main-rgb), 0.15)", borderRadius: 4, display: "flex", alignItems: "center", gap: 10 }}>
                  <div style={{ color: "var(--c-main)", fontFamily: "'DM Mono', monospace", fontSize: 13, fontWeight: 500, letterSpacing: "0.15em", display: "flex", alignItems: "center", gap: 8 }}>
                    <span>CRAFTING UI</span>
                    <span style={{ display: "flex", gap: 2 }}>
                      <span style={{ animation: "blink 1.4s infinite", animationDelay: "0s" }}>.</span>
                      <span style={{ animation: "blink 1.4s infinite", animationDelay: "0.2s" }}>.</span>
                      <span style={{ animation: "blink 1.4s infinite", animationDelay: "0.4s" }}>.</span>
                    </span>
                  </div>
                </div>
              </div>
            )}

            {!isGenerating && activeUi && (
              <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", animation: "fadeIn 0.6s ease-out", zIndex: 1 }}>

                {activeUi === 'hero' && (
                  <div style={{ width: "100%", height: "100%", background: "linear-gradient(145deg, #111 0%, #080808 100%)", border: "1px solid rgba(255,255,255,0.1)", overflow: "hidden", display: "flex", flexDirection: "column", animation: "fadeIn 0.6s ease-out" }}>
                    <div style={{ padding: "12px 20px", display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "1px solid rgba(255,255,255,0.05)", background: "rgba(255,255,255,0.02)" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <div style={{ width: 20, height: 20, borderRadius: 6, background: "var(--c-main)", display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", fontWeight: 800, fontSize: 10 }}>✦</div>
                        <div style={{ fontSize: 14, fontWeight: 700, color: "#fff", letterSpacing: "-0.02em" }}>Nexus</div>
                      </div>
                      <div style={{ display: "flex", gap: 16, fontSize: 12, color: "rgba(255,255,255,0.5)", fontWeight: 500 }}>
                        <span>Products</span>
                        <span>Solutions</span>
                        <span>Pricing</span>
                      </div>
                      <button style={{ padding: "6px 12px", background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 6, color: "#fff", fontSize: 11, fontWeight: 600 }}>Log In</button>
                    </div>

                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "40px 32px", gap: 32, position: "relative" }}>
                      <div style={{ position: "absolute", top: -150, left: -150, width: 500, height: 500, background: "radial-gradient(circle, rgba(var(--c-main-rgb),0.1) 0%, transparent 60%)", pointerEvents: "none" }} />
                      
                      <div style={{ flex: 1, zIndex: 1, textAlign: "left" }}>
                        <div 
                           onClick={(e) => { e.stopPropagation(); setSelectedEl('heroBadge'); }}
                           onMouseEnter={e => selectedEl !== 'heroBadge' && (e.currentTarget.style.boxShadow = "0 0 0 2px rgba(255,255,255,0.2) inset")}
                           onMouseLeave={e => selectedEl !== 'heroBadge' && (e.currentTarget.style.boxShadow = "none")}
                           style={{ display: "inline-block", padding: "4px 12px", background: "rgba(var(--c-main-rgb), 0.1)", color: "var(--c-main)", borderRadius: 50, fontSize: 11, fontWeight: 600, border: selectedEl === 'heroBadge' ? "1px dashed #fff" : "1px solid rgba(var(--c-main-rgb), 0.2)", marginBottom: 16, cursor: "pointer", transition: "all 0.2s" }}
                        >
                          {heroText.badge}
                        </div>
                        <h1 
                          onClick={(e) => { e.stopPropagation(); setSelectedEl('heroHeading'); }}
                          onMouseEnter={e => selectedEl !== 'heroHeading' && (e.currentTarget.style.background = "rgba(255,255,255,0.05)")}
                          onMouseLeave={e => selectedEl !== 'heroHeading' && (e.currentTarget.style.background = "transparent")}
                          style={{ fontSize: "clamp(28px, 3.5vw, 42px)", fontWeight: 800, color: "#fff", lineHeight: 1.1, letterSpacing: "-0.02em", margin: "0 0 12px -8px", cursor: "pointer", border: selectedEl === 'heroHeading' ? "1px dashed #fff" : "1px solid transparent", borderRadius: 8, padding: 8, transition: "all 0.2s" }}
                        >
                          {heroText.heading1} <span style={{ color: "var(--c-main)", textShadow: "0 0 20px rgba(var(--c-main-rgb), 0.3)" }}>{heroText.heading2}</span>.
                        </h1>
                        <p 
                          onClick={(e) => { e.stopPropagation(); setSelectedEl('heroSubheading'); }}
                          onMouseEnter={e => selectedEl !== 'heroSubheading' && (e.currentTarget.style.background = "rgba(255,255,255,0.05)")}
                          onMouseLeave={e => selectedEl !== 'heroSubheading' && (e.currentTarget.style.background = "transparent")}
                          style={{ fontSize: 14, color: "rgba(255,255,255,0.6)", lineHeight: 1.5, margin: "0 0 24px -8px", maxWidth: 360, cursor: "pointer", border: selectedEl === 'heroSubheading' ? "1px dashed #fff" : "1px solid transparent", borderRadius: 8, padding: 8, transition: "all 0.2s" }}
                        >
                          {heroText.subheading}
                        </p>
                        
                        <div style={{ display: "flex", gap: 16 }}>
                          <button
                            onClick={(e) => { e.stopPropagation(); setSelectedEl('heroBtn'); }}
                            style={{
                              padding: btnProps.size === 'small' ? '0 18px' : btnProps.size === 'large' ? '0 36px' : '0 28px', 
                              height: btnProps.size === 'small' ? 38 : btnProps.size === 'large' ? 56 : 48,
                              fontSize: btnProps.size === 'small' ? 13 : btnProps.size === 'large' ? 16 : 14,
                              background: btnProps.color === "var(--c-main)" ? "linear-gradient(90deg, var(--c-main), var(--c-dark))" : btnProps.color,
                              borderRadius: btnProps.radius,
                              border: selectedEl === 'heroBtn' ? "2px solid #fff" : "none",
                              color: "#fff", fontWeight: 600, cursor: "pointer",
                              boxShadow: selectedEl === 'heroBtn' ? "0 0 0 4px rgba(255,255,255,0.2)" : "0 8px 24px rgba(var(--c-main-rgb),0.3)",
                              transition: "all 0.2s"
                            }}
                            onMouseEnter={e => e.currentTarget.style.transform = "scale(1.05)"}
                            onMouseLeave={e => e.currentTarget.style.transform = "scale(1)"}
                          >
                            {btnProps.text}
                          </button>
                          <button 
                            onClick={(e) => { e.stopPropagation(); setSelectedEl('heroDocBtn'); }}
                            style={{ padding: "0 24px", height: btnProps.size === 'small' ? 38 : btnProps.size === 'large' ? 56 : 48, background: "rgba(255,255,255,0.03)", borderRadius: btnProps.radius, border: selectedEl === 'heroDocBtn' ? "1px dashed #fff" : "1px solid rgba(255,255,255,0.1)", color: "#fff", fontSize: btnProps.size === 'small' ? 13 : btnProps.size === 'large' ? 16 : 14, fontWeight: 600, cursor: "pointer", transition: "all 0.2s" }} 
                            onMouseEnter={e => selectedEl !== 'heroDocBtn' && (e.currentTarget.style.background = "rgba(255,255,255,0.06)")} 
                            onMouseLeave={e => selectedEl !== 'heroDocBtn' && (e.currentTarget.style.background = "rgba(255,255,255,0.03)")}
                           >
                            {heroText.docBtn}
                          </button>
                        </div>
                      </div>

                      <div style={{ flex: 1, zIndex: 1, display: "flex", justifyContent: "flex-end" }}>
                        <div style={{ width: "100%", maxWidth: 340, height: 220, background: "rgba(0,0,0,0.4)", borderRadius: 12, border: "1px solid rgba(255,255,255,0.08)", padding: 20, boxShadow: "0 20px 40px rgba(0,0,0,0.5), inset 0 0 40px rgba(255,255,255,0.02)", backgroundImage: "linear-gradient(rgba(255,255,255,0.03) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.03) 1px, transparent 1px)", backgroundSize: "20px 20px" }}>
                          <div style={{ width: "40%", height: 10, background: "rgba(255,255,255,0.2)", borderRadius: 4, marginBottom: 20 }} />
                          <div style={{ display: "flex", gap: 12, marginBottom: 12 }}>
                            <div style={{ flex: 1, height: 60, background: "linear-gradient(135deg, rgba(var(--c-main-rgb),0.3), rgba(var(--c-main-rgb),0.1))", borderRadius: 8, border: "1px solid rgba(var(--c-main-rgb),0.3)" }} />
                            <div style={{ flex: 1, height: 60, background: "rgba(255,255,255,0.05)", borderRadius: 8, border: "1px solid rgba(255,255,255,0.05)" }} />
                          </div>
                          <div style={{ width: "100%", height: 50, background: "rgba(255,255,255,0.05)", borderRadius: 8, border: "1px solid rgba(255,255,255,0.05)" }} />
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {activeUi === 'pricing' && (
                  <div style={{ display: "flex", gap: 20, width: "100%", maxWidth: 840 }}>
                    {[
                      { features: ["1 Project", "Basic Generation", "Community Support"], color: "rgba(255,255,255,0.1)", bg: "rgba(255,255,255,0.02)" },
                      { features: ["Unlimited Projects", "Priority Generation", "24/7 Support", "Custom Domains"], color: "var(--c-main)", bg: "linear-gradient(180deg, rgba(var(--c-main-rgb),0.08) 0%, rgba(var(--c-main-rgb),0.02) 100%)", pop: true },
                      { features: ["Custom AI Models", "Dedicated Manager", "SLA Guarantee"], color: "rgba(255,255,255,0.1)", bg: "rgba(255,255,255,0.02)" },
                    ].map((tier, i) => (
                      <div key={i} style={{ flex: 1, background: tier.bg, border: `1px solid ${tier.pop ? "rgba(var(--c-main-rgb), 0.5)" : "rgba(255,255,255,0.05)"}`, borderRadius: 24, padding: "32px 24px", display: "flex", flexDirection: "column", position: "relative", transform: tier.pop ? "scale(1.05)" : "scale(1)", boxShadow: tier.pop ? "0 24px 48px rgba(0,0,0,0.4), 0 0 40px rgba(var(--c-main-rgb), 0.1) inset" : "none" }}>
                        {tier.pop && <div style={{ position: "absolute", top: -12, left: "50%", transform: "translateX(-50%)", background: "linear-gradient(90deg, var(--c-main), var(--c-dark))", color: "#fff", fontSize: 11, fontWeight: 800, padding: "6px 16px", borderRadius: 20, letterSpacing: "0.1em", boxShadow: "0 4px 12px rgba(var(--c-main-rgb),0.4)" }}>POPULAR</div>}
                        <h3 
                          onClick={(e) => { e.stopPropagation(); setSelectedEl(`pricingName${i}`); }}
                          onMouseEnter={e => selectedEl !== `pricingName${i}` && (e.currentTarget.style.background = "rgba(255,255,255,0.05)")}
                          onMouseLeave={e => selectedEl !== `pricingName${i}` && (e.currentTarget.style.background = "transparent")}
                          style={{ fontSize: 18, color: "#fff", fontWeight: 600, marginBottom: 8, margin: "-8px -8px 8px -8px", cursor: "pointer", border: selectedEl === `pricingName${i}` ? "1px dashed #fff" : "1px solid transparent", borderRadius: 8, padding: 8, transition: "all 0.2s" }}
                        >
                          {pricingText[i].name}
                        </h3>
                        <div style={{ display: "flex", alignItems: "baseline", gap: 4, marginBottom: 24 }}>
                          <span 
                            onClick={(e) => { e.stopPropagation(); setSelectedEl(`pricingPrice${i}`); }}
                            onMouseEnter={e => selectedEl !== `pricingPrice${i}` && (e.currentTarget.style.background = "rgba(255,255,255,0.05)")}
                            onMouseLeave={e => selectedEl !== `pricingPrice${i}` && (e.currentTarget.style.background = "transparent")}
                            style={{ fontSize: 42, fontWeight: 800, color: "#fff", letterSpacing: "-0.03em", cursor: "pointer", border: selectedEl === `pricingPrice${i}` ? "1px dashed #fff" : "1px solid transparent", borderRadius: 8, padding: "0 8px", margin: "0 -8px", transition: "all 0.2s" }}
                          >
                            {pricingText[i].price}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {activeUi === 'form' && (
                  <div style={{ width: "100%", maxWidth: 460, background: "rgba(20,20,20,0.6)", backdropFilter: "blur(20px)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: 24, padding: 24, display: "flex", flexDirection: "column", gap: 16, boxShadow: "0 32px 64px rgba(0,0,0,0.5), 0 0 40px rgba(var(--c-main-rgb), 0.08) inset" }}>
                    <div style={{ textAlign: "center" }}>
                      
                      <h3 
                        onClick={(e) => { e.stopPropagation(); setSelectedEl('formTitle'); }}
                        onMouseEnter={e => selectedEl !== 'formTitle' && (e.currentTarget.style.background = "rgba(255,255,255,0.05)")}
                        onMouseLeave={e => selectedEl !== 'formTitle' && (e.currentTarget.style.background = "transparent")}
                        style={{ fontSize: 22, fontWeight: 700, color: "#fff", marginBottom: 8, margin: "0 -8px", cursor: "pointer", border: selectedEl === 'formTitle' ? "1px dashed #fff" : "1px solid transparent", borderRadius: 8, padding: 8, transition: "all 0.2s" }}
                      >
                        {formText.title}
                      </h3>
                      <p 
                        onClick={(e) => { e.stopPropagation(); setSelectedEl('formSubtitle'); }}
                        onMouseEnter={e => selectedEl !== 'formSubtitle' && (e.currentTarget.style.background = "rgba(255,255,255,0.05)")}
                        onMouseLeave={e => selectedEl !== 'formSubtitle' && (e.currentTarget.style.background = "transparent")}
                        style={{ fontSize: 14, color: "rgba(255,255,255,0.5)", lineHeight: 1.5, margin: "0 -8px", cursor: "pointer", border: selectedEl === 'formSubtitle' ? "1px dashed #fff" : "1px solid transparent", borderRadius: 8, padding: 8, transition: "all 0.2s" }}
                      >
                        {formText.subtitle}
                      </p>
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                      <input 
                        type="text" 
                        placeholder={formText.input1}
                        onClick={(e) => { e.stopPropagation(); setSelectedEl('formInput1'); }}
                        onMouseEnter={e => selectedEl !== 'formInput1' && (e.target.style.borderColor = "var(--c-main)")}
                        onMouseLeave={e => selectedEl !== 'formInput1' && (e.target.style.borderColor = "rgba(255,255,255,0.1)")}
                        style={{ width: "100%", height: 44, background: "rgba(0,0,0,0.5)", border: selectedEl === 'formInput1' ? "1px dashed var(--c-main)" : "1px solid rgba(255,255,255,0.1)", borderRadius: 12, padding: "0 16px", color: "#fff", fontSize: 13, outline: "none", boxSizing: "border-box", transition: "all 0.2s", cursor: "pointer" }} 
                      />
                      <input 
                        type="email" 
                        placeholder={formText.input2}
                        onClick={(e) => { e.stopPropagation(); setSelectedEl('formInput2'); }}
                        onMouseEnter={e => selectedEl !== 'formInput2' && (e.target.style.borderColor = "var(--c-main)")}
                        onMouseLeave={e => selectedEl !== 'formInput2' && (e.target.style.borderColor = "rgba(255,255,255,0.1)")}
                        style={{ width: "100%", height: 44, background: "rgba(0,0,0,0.5)", border: selectedEl === 'formInput2' ? "1px dashed var(--c-main)" : "1px solid rgba(255,255,255,0.1)", borderRadius: 12, padding: "0 16px", color: "#fff", fontSize: 13, outline: "none", boxSizing: "border-box", transition: "all 0.2s", cursor: "pointer" }} 
                      />
                    </div>
                    <button 
                      onClick={(e) => { e.stopPropagation(); setSelectedEl('formBtn'); }}
                      onMouseEnter={e => selectedEl !== 'formBtn' && (e.currentTarget.style.transform = "scale(1.02)")}
                      onMouseLeave={e => selectedEl !== 'formBtn' && (e.currentTarget.style.transform = "scale(1)")}
                      style={{ width: "100%", height: 48, background: "linear-gradient(135deg, var(--c-main), var(--c-dark))", color: "#fff", borderRadius: 12, border: selectedEl === 'formBtn' ? "1px dashed #fff" : "none", fontWeight: 700, fontSize: 14, cursor: "pointer", boxShadow: "0 8px 24px rgba(var(--c-main-rgb), 0.3)", transition: "all 0.2s", marginTop: 4 }}
                    >
                      {formText.btn}
                    </button>
                  </div>
                )}

                {/* Property Editor Panel */}
                {selectedEl && (
                  <div
                    onClick={e => e.stopPropagation()}
                    style={{ position: "absolute", top: 20, right: 20, width: 260, background: "rgba(20,20,20,0.85)", backdropFilter: "blur(24px)", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 16, padding: 20, boxShadow: "0 24px 48px rgba(0,0,0,0.5), 0 0 0 1px rgba(var(--c-main-rgb),0.2)", animation: "fadeIn 0.2s ease-out", zIndex: 10 }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
                      <h4 style={{ fontSize: 12, fontWeight: 700, color: "#fff", margin: 0, letterSpacing: "0.05em", textTransform: "uppercase" }}>{selectedEl === 'heroBtn' ? 'Button' : 'Text'} Properties</h4>
                      <button onClick={() => setSelectedEl(null)} style={{ background: "none", border: "none", color: "rgba(255,255,255,0.4)", cursor: "pointer", padding: 4 }}>✕</button>
                    </div>

                    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                      {selectedEl.startsWith('hero') && selectedEl !== 'heroBtn' && (
                        <>
                          {selectedEl === 'heroHeading' && (
                            <>
                              <div>
                                <label style={{ display: "block", fontSize: 11, color: "rgba(255,255,255,0.5)", marginBottom: 6, fontWeight: 600 }}>Main Title Text</label>
                                <input type="text" value={heroText.heading1} onChange={e => setHeroText(p => ({ ...p, heading1: e.target.value }))} style={{ width: "100%", background: "rgba(0,0,0,0.4)", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 8, color: "#fff", padding: "8px 12px", fontSize: 13, outline: "none", boxSizing: "border-box", marginBottom: 12 }} />
                              </div>
                              <div>
                                <label style={{ display: "block", fontSize: 11, color: "rgba(255,255,255,0.5)", marginBottom: 6, fontWeight: 600 }}>Highlight Text</label>
                                <input type="text" value={heroText.heading2} onChange={e => setHeroText(p => ({ ...p, heading2: e.target.value }))} style={{ width: "100%", background: "rgba(0,0,0,0.4)", border: "1px solid rgba(var(--c-main-rgb), 0.5)", borderRadius: 8, color: "var(--c-main)", padding: "8px 12px", fontSize: 13, outline: "none", boxSizing: "border-box" }} />
                              </div>
                            </>
                          )}
                          {(selectedEl === 'heroBadge' || selectedEl === 'heroSubheading' || selectedEl === 'heroDocBtn') && (
                            <div>
                              <label style={{ display: "block", fontSize: 11, color: "rgba(255,255,255,0.5)", marginBottom: 6, fontWeight: 600 }}>Element Text</label>
                              <textarea 
                                value={selectedEl === 'heroBadge' ? heroText.badge : selectedEl === 'heroDocBtn' ? heroText.docBtn : heroText.subheading} 
                                onChange={e => {
                                  const val = e.target.value;
                                  if (selectedEl === 'heroBadge') setHeroText(p => ({ ...p, badge: val }));
                                  else if (selectedEl === 'heroDocBtn') setHeroText(p => ({ ...p, docBtn: val }));
                                  else setHeroText(p => ({ ...p, subheading: val }));
                                }} 
                                style={{ width: "100%", background: "rgba(0,0,0,0.4)", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 8, color: "#fff", padding: "8px 12px", fontSize: 13, outline: "none", boxSizing: "border-box", minHeight: selectedEl === 'heroSubheading' ? 80 : 40, resize: "vertical" }} 
                              />
                            </div>
                          )}
                        </>
                      )}

                      {selectedEl.startsWith('pricing') && (
                        <div>
                          <label style={{ display: "block", fontSize: 11, color: "rgba(255,255,255,0.5)", marginBottom: 6, fontWeight: 600 }}>{selectedEl.includes('Name') ? 'Tier Name' : 'Tier Price'}</label>
                          <input 
                            type="text" 
                            value={selectedEl.includes('Name') ? pricingText[parseInt(selectedEl.slice(-1))].name : pricingText[parseInt(selectedEl.slice(-1))].price} 
                            onChange={e => {
                              const idx = parseInt(selectedEl.slice(-1));
                              const isName = selectedEl.includes('Name');
                              setPricingText(prev => {
                                const newArr = [...prev];
                                newArr[idx] = { ...newArr[idx], [isName ? 'name' : 'price']: e.target.value };
                                return newArr;
                              });
                            }} 
                            style={{ width: "100%", background: "rgba(0,0,0,0.4)", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 8, color: "#fff", padding: "8px 12px", fontSize: 13, outline: "none", boxSizing: "border-box" }} 
                          />
                        </div>
                      )}

                      {selectedEl.startsWith('form') && (
                        <div>
                          <label style={{ display: "block", fontSize: 11, color: "rgba(255,255,255,0.5)", marginBottom: 6, fontWeight: 600 }}>
                            {selectedEl === 'formTitle' ? 'Form Title' : 
                             selectedEl === 'formSubtitle' ? 'Form Subtitle' : 
                             selectedEl === 'formInput1' ? 'Input 1 Placeholder' : 
                             selectedEl === 'formInput2' ? 'Input 2 Placeholder' : 'Button Text'}
                          </label>
                          {selectedEl === 'formSubtitle' ? (
                            <textarea 
                              value={formText.subtitle} 
                              onChange={e => setFormText(prev => ({ ...prev, subtitle: e.target.value }))} 
                              style={{ width: "100%", background: "rgba(0,0,0,0.4)", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 8, color: "#fff", padding: "8px 12px", fontSize: 13, outline: "none", boxSizing: "border-box", minHeight: 80, resize: "vertical" }} 
                            />
                          ) : (
                            <input 
                              type="text"
                              value={
                                selectedEl === 'formTitle' ? formText.title : 
                                selectedEl === 'formInput1' ? formText.input1 : 
                                selectedEl === 'formInput2' ? formText.input2 : formText.btn
                              } 
                              onChange={e => {
                                const val = e.target.value;
                                const key = selectedEl === 'formTitle' ? 'title' : 
                                            selectedEl === 'formInput1' ? 'input1' : 
                                            selectedEl === 'formInput2' ? 'input2' : 'btn';
                                setFormText(prev => ({ ...prev, [key]: val }));
                              }} 
                              style={{ width: "100%", background: "rgba(0,0,0,0.4)", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 8, color: "#fff", padding: "8px 12px", fontSize: 13, outline: "none", boxSizing: "border-box" }} 
                            />
                          )}
                        </div>
                      )}

                      {selectedEl === 'heroBtn' && (
                        <>
                      <div>
                        <label style={{ display: "block", fontSize: 11, color: "rgba(255,255,255,0.5)", marginBottom: 6, fontWeight: 600 }}>Text</label>
                        <input type="text" value={btnProps.text} onChange={e => setBtnProps(p => ({ ...p, text: e.target.value }))} style={{ width: "100%", background: "rgba(0,0,0,0.4)", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 8, color: "#fff", padding: "8px 12px", fontSize: 13, outline: "none", boxSizing: "border-box" }} />
                      </div>

                      <div>
                        <label style={{ display: "block", fontSize: 11, color: "rgba(255,255,255,0.5)", marginBottom: 6, fontWeight: 600 }}>Color</label>
                        <div style={{ display: "flex", gap: 8 }}>
                          {["var(--c-main)", "#ff4081", "#00e676", "#2979ff", "#ff9100"].map(c => (
                            <div key={c} onClick={() => setBtnProps(p => ({ ...p, color: c }))} style={{ width: 24, height: 24, borderRadius: "50%", background: c === "var(--c-main)" ? "linear-gradient(135deg, var(--c-main), var(--c-dark))" : c, cursor: "pointer", border: btnProps.color === c ? "2px solid #fff" : "2px solid transparent", boxShadow: btnProps.color === c ? "0 0 0 2px rgba(255,255,255,0.2)" : "none", transform: btnProps.color === c ? "scale(1.1)" : "scale(1)", transition: "all 0.2s" }} />
                          ))}
                        </div>
                      </div>

                      <div>
                        <label style={{ display: "block", fontSize: 11, color: "rgba(255,255,255,0.5)", marginBottom: 6, fontWeight: 600 }}>Size</label>
                        <div style={{ display: "flex", gap: 8 }}>
                          {["Small", "Medium", "Large"].map(s => (
                            <button key={s} onClick={() => setBtnProps(p => ({ ...p, size: s.toLowerCase() }))} style={{ flex: 1, padding: "6px 0", background: btnProps.size === s.toLowerCase() ? "var(--c-main)" : "rgba(255,255,255,0.05)", border: "none", borderRadius: 6, color: btnProps.size === s.toLowerCase() ? "#fff" : "rgba(255,255,255,0.5)", fontSize: 11, fontWeight: 600, cursor: "pointer", transition: "all 0.2s" }}>{s}</button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <label style={{ display: "block", fontSize: 11, color: "rgba(255,255,255,0.5)", marginBottom: 6, fontWeight: 600 }}>Border Radius: {btnProps.radius}px</label>
                        <input type="range" min="0" max="24" value={btnProps.radius} onChange={e => setBtnProps(p => ({ ...p, radius: parseInt(e.target.value) }))} style={{ width: "100%", accentColor: "var(--c-main)", cursor: "pointer" }} />
                      </div>
                        </>
                      )}
                    </div>
                  </div>
                )}

              </div>
            )}
          </div>

          {/* Quick Prompt Pills */}
          <div style={{ padding: isMobileCanvas ? "16px 16px 0" : "16px 24px 0", background: "rgba(10,10,10,0.9)", borderTop: "1px solid rgba(255,255,255,0.08)", display: "flex", gap: 10, overflowX: "auto", whiteSpace: "nowrap", zIndex: 2, WebkitOverflowScrolling: "touch" }}>
            {prompts.map((p, i) => (
              <button
                key={i}
                onClick={() => {
                  setPrompt(p);
                  handleGenerate(p);
                }}
                style={{ flexShrink: 0, padding: "8px 16px", background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: 50, color: "rgba(255,255,255,0.6)", fontSize: 13, cursor: "pointer", transition: "all 0.3s cubic-bezier(0.22, 1, 0.36, 1)" }}
                onMouseEnter={e => {
                  e.currentTarget.style.borderColor = "var(--c-main)";
                  e.currentTarget.style.color = "#fff";
                  e.currentTarget.style.background = "rgba(var(--c-main-rgb), 0.1)";
                }}
                onMouseLeave={e => {
                  e.currentTarget.style.borderColor = "rgba(255,255,255,0.08)";
                  e.currentTarget.style.color = "rgba(255,255,255,0.6)";
                  e.currentTarget.style.background = "rgba(255,255,255,0.03)";
                }}
              >
                {p}
              </button>
            ))}
          </div>

          {/* Input Bar */}
          <div style={{ padding: isMobileCanvas ? "16px" : "16px 24px 24px", background: "rgba(10,10,10,0.9)", display: "flex", flexDirection: isMobileCanvas ? "column" : "row", gap: 12, alignItems: isMobileCanvas ? "stretch" : "center", zIndex: 2 }}>
            <div style={{ flex: 1, minWidth: 0, position: "relative" }} onClick={onOpenModal}>
              <span style={{ position: "absolute", left: 16, top: "50%", transform: "translateY(-50%)", color: "var(--c-main)", fontSize: 16, zIndex: 2 }}>✨</span>
              <div style={{ position: "absolute", inset: 0, borderRadius: 12, background: "var(--c-main)", opacity: 0, transition: "opacity 0.4s", filter: "blur(12px)", zIndex: 0 }} />
              <div
                style={{ position: "relative", zIndex: 1, width: "100%", background: "rgba(25,25,25,0.6)", border: "1px solid rgba(var(--c-main-rgb), 0.25)", borderRadius: 12, padding: "16px 16px 16px 44px", color: "rgba(255,255,255,0.6)", fontSize: 15, cursor: "pointer", transition: "all 0.3s", boxShadow: "0 4px 20px rgba(0,0,0,0.4) inset", textOverflow: "ellipsis", overflow: "hidden", whiteSpace: "nowrap" }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.borderColor = "var(--c-main)";
                  e.currentTarget.style.background = "rgba(0,0,0,0.6)";
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.borderColor = "rgba(var(--c-main-rgb), 0.25)";
                  e.currentTarget.style.background = "rgba(25,25,25,0.6)";
                }}
              >
                {prompt || prompts[placeholderIdx]}
              </div>
            </div>
            <button
              onClick={onOpenModal}
              style={{ position: "relative", alignSelf: isMobileCanvas ? "center" : "auto", padding: "0 32px", width: isMobileCanvas ? "100%" : "auto", maxWidth: isMobileCanvas ? 260 : "none", height: 52, background: "linear-gradient(135deg, var(--c-main), var(--c-dark))", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 12, color: "#fff", fontWeight: 700, fontSize: 14, cursor: "pointer", transition: "all 0.3s cubic-bezier(0.22, 1, 0.36, 1)", boxShadow: "0 8px 32px rgba(var(--c-main-rgb), 0.4)", letterSpacing: "0.05em", overflow: "hidden" }}
              onMouseEnter={e => {
                e.currentTarget.style.transform = "translateY(-2px)";
                e.currentTarget.style.boxShadow = "0 16px 48px rgba(var(--c-main-rgb), 0.6)";
              }}
              onMouseLeave={e => {
                e.currentTarget.style.transform = "translateY(0)";
                e.currentTarget.style.boxShadow = "0 8px 32px rgba(var(--c-main-rgb), 0.4)";
              }}
            >
              <span style={{ position: "relative", zIndex: 1 }}>Build</span>
              <div style={{ position: "absolute", top: 0, left: "-100%", width: "50%", height: "100%", background: "linear-gradient(90deg, transparent, rgba(255,255,255,0.3), transparent)", transform: "skewX(-20deg)", animation: "shimmerSlide 3s infinite" }} />
            </button>
          </div>
        </div>
      </SpotlightCard>
    </div>
  );
}

function FAQItem({ q, a, index, isOpen, onToggle }) {
  return (
    <Reveal delay={0.06 * index}>
      <div onClick={onToggle} style={{ borderRadius: 20, border: "1px solid " + (isOpen ? "rgba(var(--c-main-rgb),0.4)" : "rgba(255,255,255,0.05)"), background: isOpen ? "rgba(var(--c-main-rgb),0.05)" : "#0e0e0e", padding: "24px 28px", cursor: "pointer", transition: "all 0.45s cubic-bezier(.22,1,.36,1)", marginBottom: 12, boxShadow: isOpen ? "0 12px 48px rgba(var(--c-main-rgb),0.12)" : "0 2px 16px rgba(0,0,0,0.4)" }}
        onMouseEnter={(e) => { if (!isOpen) e.currentTarget.style.borderColor = "rgba(255,255,255,0.15)"; }}
        onMouseLeave={(e) => { if (!isOpen) e.currentTarget.style.borderColor = "rgba(255,255,255,0.05)"; }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16 }}>
          <span style={{ fontWeight: 600, color: "#fff", letterSpacing: "-0.01em", lineHeight: 1.4, fontSize: 18 }}>{q}</span>
          <div style={{ width: 36, height: 36, borderRadius: 10, background: isOpen ? "linear-gradient(135deg,var(--c-main),var(--c-dark))" : "rgba(var(--c-main-rgb),0.08)", border: "1px solid " + (isOpen ? "transparent" : "rgba(var(--c-main-rgb),0.2)"), display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, transition: "all 0.4s cubic-bezier(.22,1,.36,1)", transform: isOpen ? "rotate(45deg)" : "rotate(0deg)" }}>
            <span style={{ color: isOpen ? "#fff" : "var(--c-main)", fontSize: 20, lineHeight: 1, display: "block", marginTop: -2 }}>+</span>
          </div>
        </div>
        <div style={{ overflow: "hidden", maxHeight: isOpen ? "400px" : "0px", transition: "max-height 0.5s cubic-bezier(.22,1,.36,1)", opacity: isOpen ? 1 : 0 }}>
          <p style={{ color: "rgba(255,255,255,0.5)", fontSize: 14, lineHeight: 1.8, fontWeight: 400, marginTop: 16, paddingRight: 52 }}>{a}</p>
        </div>
      </div>
    </Reveal>
  );
}

// ── 8. MAIN APP ──────────────────────────────────────────────────────────────
export default function App() {
  const [typed, setTyped] = useState("");
  const [promptIdx, setPromptIdx] = useState(0);
  const [activeFeature, setActiveFeature] = useState(0);
  const [activeThemeIdx, setActiveThemeIdx] = useState(0);
  const [showTop, setShowTop] = useState(false);
  const [navScrolled, setNavScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [openFaqIndex, setOpenFaqIndex] = useState(null);
  const scrollBarRef = useRef(null);

  // Interactive Brand Generator States
  const [brandIdx, setBrandIdx] = useState(0);
  const [isGeneratingBrand, setIsGeneratingBrand] = useState(false);

  // Global Theme Injector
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

  const { count: activeWaitlistCount, refresh: refreshWaitlist, incrementOptimistically } = useWaitlistCounter();
  const { wrapRef, currentY, targetY } = useSmoothScroll(0.068);
  useScrollProgress(currentY, scrollBarRef); // No longer returns state to avoid re-renders
  const { w } = useViewport();
  const isMobile = w < 640;
  const isTablet = w < 1024;

  const heroImgRef = useParallax(0.16, currentY);
  const orb1Ref = useParallax(0.07, currentY);
  const orb2Ref = useParallax(-0.05, currentY);

  // High-performance React refs for the hero mouse tracking
  const heroRef = useRef(null);
  const xrayGridRef = useRef(null);
  const tiltBoxRef = useRef(null);

  const mousePos = useRef({ x: -1000, y: -1000 });
  const rafHeroId = useRef(null);

  const handleHeroMouseMove = useCallback((e) => {
    if (!heroRef.current) return;
    const rect = heroRef.current.getBoundingClientRect();
    mousePos.current = { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }, []);

  useEffect(() => {
    const tick = () => {
      // 1. Update X-Ray Grid Mask
      if (xrayGridRef.current) {
        xrayGridRef.current.style.WebkitMaskImage = `radial-gradient(circle 350px at ${mousePos.current.x}px ${mousePos.current.y}px, black 0%, transparent 100%)`;
      }
      rafHeroId.current = requestAnimationFrame(tick);
    };
    rafHeroId.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafHeroId.current);
  }, []);

  const handleHeroMouseLeave = useCallback(() => {
    mousePos.current = { x: -1000, y: -1000 };
  }, []);

  useEffect(() => {
    const interval = setInterval(() => { setActiveThemeIdx((prev) => (prev + 1) % THEME_SETS.length); }, 4500);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    let raf;
    const tick = () => {
      const y = currentY.current;
      setShowTop(y > 500);
      setNavScrolled(y > 60);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [currentY]);

  useEffect(() => {
    let i = 0;
    setTyped("");
    const full = PROMPTS[promptIdx];
    const iv = setInterval(() => {
      if (i <= full.length) { setTyped(full.slice(0, i)); i++; }
      else { clearInterval(iv); setTimeout(() => setPromptIdx((p) => (p + 1) % PROMPTS.length), 2600); }
    }, 48);
    return () => clearInterval(iv);
  }, [promptIdx]);

  useEffect(() => {
    if (menuOpen) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "auto";
    }
    return () => { document.body.style.overflow = "auto"; };
  }, [menuOpen]);

  // Brand Generation Logic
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

  const features = [
    {
      tabLabel: "Generate", tag: "DESCRIBE YOUR BUSINESS", title: "Generate",
      desc: "Tell us what you do in a single sentence. Aakaario handles the rest—creating your website layout, writing the text, and even setting up your customer database.",
      preview: <GenerateSimulator />,
    },
    {
      tabLabel: "Customize", tag: "EASY TO EDIT", title: "Customize",
      desc: "No coding needed. Just click on anything you want to change. Easily swap images, edit text, or add new sections to match your exact brand.",
      preview: <CustomizeSimulator />,
    },
    {
      tabLabel: "Launch", tag: "GO LIVE INSTANTLY", title: "Launch",
      desc: "Stop worrying about hosting servers or buying complicated domains. Click one button, and your website is live and secure for the world to see.",
      preview: <LaunchSimulator />
    },
  ];

  const capabilities = [
    { icon: <Icons.Lightning />, title: "All-In-One Platform", desc: "You don't need a separate website builder, form tool, and database. Aakaario combines them all to save you money." },
    { icon: <Icons.Database />, title: "Ready-To-Use Database", desc: "Easily collect emails, save customer requests, or track inventory. A secure database is automatically created for your business." },
    { icon: <Icons.Palette />, title: "Custom Branding", desc: "Tell us the look you want. Our system automatically picks the perfect fonts, colors, and layout for your brand." },
    { icon: <Icons.Chart />, title: "Free Analytics", desc: "See exactly how many people are visiting your website without paying for confusing third-party tracking tools." },
    { icon: <Icons.Search />, title: "Fast & SEO Friendly", desc: "Your website is built to load instantly on phones and computers, helping you rank higher on Google search results." },
    { icon: <Icons.Rocket />, title: "You Own Your Data", desc: "Unlike other platforms, you can export your entire website and customer data at any time. You are never locked in." },
  ];

  const stats = [
    { value: "10", suffix: "+", label: "Tools Replaced" },
    { value: "0", suffix: "", label: "Setup Required" },
    { value: "100", suffix: "%", label: "Mobile Optimized" },
    { value: "24", suffix: "/7", label: "Secure Hosting" },
  ];

  const marqueeItems = ["Save Time", "Stop Overpaying", "Everything In One Place", "No Coding Needed", "Grow Your Business", "Fast Hosting Included", "Simple Setup"];
  const marqueeItems2 = ["Websites", "Online Stores", "Portfolios", "Landing Pages", "Customer Forms", "Analytics", "Custom Domains", "SEO Ready"];

  const capCols = isMobile ? "1fr" : isTablet ? "1fr 1fr" : "repeat(3,1fr)";
  const statCols = isMobile ? "1fr 1fr" : "repeat(4,1fr)";
  const brandCols = isMobile ? "1fr" : "1fr 1.2fr";
  const scaleCols = isMobile ? "1fr" : "1fr 1fr";
  const currentBrand = BRAND_THEMES[brandIdx];

  const socialBtnStyle = { width: 36, height: 36, borderRadius: 50, background: "rgba(255,255,255,0.07)", border: "1px solid rgba(255,255,255,0.1)", display: "flex", alignItems: "center", justifyContent: "center", color: "rgba(255,255,255,0.65)", transition: "all 0.3s cubic-bezier(.22,1,.36,1)", cursor: "pointer" };
  const socialHoverOn = (e) => { e.currentTarget.style.background = "rgba(var(--c-main-rgb),0.15)"; e.currentTarget.style.borderColor = "rgba(var(--c-main-rgb),0.4)"; e.currentTarget.style.color = "var(--c-main)"; e.currentTarget.style.transform = "translateY(-2px)"; };
  const socialHoverOff = (e) => { e.currentTarget.style.background = "rgba(255,255,255,0.07)"; e.currentTarget.style.borderColor = "rgba(255,255,255,0.1)"; e.currentTarget.style.color = "rgba(255,255,255,0.65)"; e.currentTarget.style.transform = ""; };

  return (
    <div style={{ fontFamily: "'Plus Jakarta Sans', sans-serif", background: "#09090b" }}>
      <style>{`
        @import url('${FONTS_URL}');
        *,*::before,*::after{box-sizing:border-box;margin:0;padding:0}
        html{overflow:hidden}
        body{overflow:hidden;font-family:'Plus Jakarta Sans', sans-serif;-webkit-font-smoothing:antialiased;background:#09090b}
        
        @keyframes shimmer{0%{background-position:-200% 0}100%{background-position:200% 0}}
        @keyframes gradShift{0%{background-position:0% 50%}50%{background-position:100% 50%}100%{background-position:0% 50%}}
        @keyframes blink{0%,49%{opacity:1}50%,100%{opacity:0}}
        @keyframes floatUp{0%,100%{transform:translateY(0)}50%{transform:translateY(-10px)}}
        @keyframes pulseGlow{0%,100%{box-shadow:0 0 0 0 rgba(var(--c-main-rgb),0.4)}50%{box-shadow:0 0 0 12px rgba(var(--c-main-rgb),0)}}
        @keyframes fadeSlide{from{opacity:0;transform:translateX(-10px)}to{opacity:1;transform:translateX(0)}}
        @keyframes scaleIn{from{opacity:0;transform:scale(0.5)}to{opacity:1;transform:scale(1)}}
        @keyframes scaleInPop{0%{opacity:0;transform:scale(0.85)}70%{transform:scale(1.02)}100%{opacity:1;transform:scale(1)}}
        @keyframes galleryFadeIn{from{opacity:0;transform:translateY(15px)}to{opacity:1;transform:translateY(0)}}
        @keyframes borderPulse{0%,100%{border-color:rgba(var(--c-main-rgb),0.2)}50%{border-color:rgba(var(--c-main-rgb),0.6)}}
        @keyframes progressBar{from{background-position:0% 50%}to{background-position:100% 50%}}
        @keyframes navSlideDown{from{opacity:0;transform:translateY(-14px)}to{opacity:1;transform:translateY(0)}}
        @keyframes dotPing{0%{transform:scale(1);opacity:1}100%{transform:scale(2.2);opacity:0}}
        @keyframes marqueeScroll{from{transform:translateX(0)}to{transform:translateX(-50%)}}
        @keyframes marqueeScrollR{from{transform:translateX(-50%)}to{transform:translateX(0)}}
        @keyframes rippleAnim{0%{width:0;height:0;opacity:0.5}100%{width:320px;height:320px;opacity:0}}
        @keyframes modalOverlayIn{from{opacity:0}to{opacity:1}}
        @keyframes modalBoxIn{from{opacity:0;transform:scale(0.9) translateY(28px)}to{opacity:1;transform:scale(1) translateY(0)}}
        @keyframes widthGrow{from{width:0}to{width:100%}}
        @keyframes rotate360{from{transform:scale(1) rotate(0deg)}to{transform:scale(1) rotate(360deg)}}

        .glitch-text{position:relative}
        .glitch-text::before,.glitch-text::after{content:attr(data-text);position:absolute;top:0;left:0;background:inherit;-webkit-background-clip:text;-webkit-text-fill-color:transparent;background-clip:text}
        .glitch-text:hover::before{animation:glitchMove1 0.45s steps(1) infinite;-webkit-text-fill-color:#ff4400}
        .glitch-text:hover::after{animation:glitchMove2 0.45s steps(1) infinite;-webkit-text-fill-color:var(--c-light)}
        @keyframes glitchMove1{0%,100%{clip-path:inset(0 0 90% 0);transform:translate(-3px,0)}20%{clip-path:inset(30% 0 50% 0);transform:translate(3px,0)}40%{clip-path:inset(70% 0 10% 0);transform:translate(-2px,0)}60%{clip-path:inset(10% 0 80% 0);transform:translate(2px,0)}80%{clip-path:inset(50% 0 30% 0);transform:translate(-1px,0)}}
        @keyframes glitchMove2{0%,100%{clip-path:inset(80% 0 5% 0);transform:translate(3px,0)}25%{clip-path:inset(20% 0 60% 0);transform:translate(-3px,0)}50%{clip-path:inset(60% 0 20% 0);transform:translate(2px,0)}75%{clip-path:inset(5% 0 85% 0);transform:translate(-2px,0)}}
        
        .orange-text{background:linear-gradient(130deg,var(--c-main) 0%,var(--c-light) 50%,var(--c-dark) 100%);background-size:200% 200%;animation:gradShift 4.5s ease infinite;-webkit-background-clip:text;-webkit-text-fill-color:transparent;background-clip:text}
        .cta-btn{font-family:'Plus Jakarta Sans', sans-serif;background:linear-gradient(90deg,var(--c-main) 0%,var(--c-dark) 50%,var(--c-main) 100%);background-size:200% 100%;animation:shimmer 3.5s linear infinite;border:none;cursor:pointer;color:#fff;font-weight:700;letter-spacing:0.02em;transition:transform 0.5s cubic-bezier(.22,1,.36,1),box-shadow 0.5s}
        .cta-btn:hover{transform:translateY(-4px) scale(1.02);box-shadow:0 22px 55px rgba(var(--c-main-rgb),0.42)}
        .outline-btn{font-family:'Plus Jakarta Sans', sans-serif;background:transparent;border:1px solid rgba(255,255,255,0.25);color:rgba(255,255,255,0.8);cursor:pointer;font-weight:500;letter-spacing:0.02em;transition:border-color 0.35s,color 0.35s,transform 0.4s,background 0.35s}
        .outline-btn:hover{border-color:var(--c-main);color:var(--c-main);transform:translateY(-2px);background:rgba(var(--c-main-rgb),0.05)}
        .light-card{background:#ffffff;border:1px solid rgba(0,0,0,0.05);border-radius:24px;transition:box-shadow 0.6s,transform 0.6s cubic-bezier(0.22,1,0.36,1)}
        .light-card:hover{box-shadow:0 32px 72px rgba(var(--c-main-rgb),0.1),0 0 0 1px rgba(var(--c-main-rgb),0.1);transform:translateY(-6px)}
        .cap-card:hover .cap-icon-wrapper { transform: translateY(-6px) scale(1.05); filter: drop-shadow(0 8px 16px rgba(var(--c-main-rgb),0.3)); }
        .cap-icon-wrapper { transition: transform 0.4s cubic-bezier(0.22, 1, 0.36, 1), filter 0.4s; }
        
        a{font-family:'Plus Jakarta Sans', sans-serif;cursor:pointer}
        a:hover{color:var(--c-main) !important}
        button{cursor:pointer}
        
        ::-webkit-scrollbar{display:none}

        /* --- NEW HOVER CSS FOR GALLERY CARDS --- */
        .gallery-card .overlay {
          opacity: 0;
          background: rgba(0,0,0,0.1);
          backdrop-filter: blur(0px);
          -webkit-backdrop-filter: blur(0px);
          transition: all 0.4s ease;
        }
        .gallery-card:hover .overlay {
          opacity: 1;
          background: rgba(0,0,0,0.4);
          backdrop-filter: blur(6px);
          -webkit-backdrop-filter: blur(6px);
        }
        .gallery-card .view-btn-container {
          opacity: 0;
          transform: translateY(15px) scale(0.9);
          transition: all 0.45s cubic-bezier(0.34, 1.56, 0.64, 1);
        }
        .gallery-card:hover .view-btn-container {
          opacity: 1;
          transform: translateY(0) scale(1);
          transition-delay: 0.05s;
        }
      `}</style>

      <PremiumCursor />
      <EarlyAccessModal 
        isOpen={modalOpen} 
        onClose={() => setModalOpen(false)} 
        onSuccess={() => {
          incrementOptimistically();
          setTimeout(refreshWaitlist, 1000); // Sync with server after a short delay
        }} 
      />

      {/* Progress */}
      <div style={{ position: "fixed", top: 0, left: 0, right: 0, height: 3, zIndex: 9999, background: "rgba(var(--c-main-rgb),0.08)" }}>
        <div ref={scrollBarRef} style={{ height: "100%", width: "0%", background: "linear-gradient(90deg,var(--c-dark),var(--c-main),var(--c-light))", backgroundSize: "200% 100%", animation: "progressBar 2s linear infinite", transition: "width 0.08s linear", boxShadow: "0 0 12px rgba(var(--c-main-rgb),0.7)" }} />
      </div>

      {/* Navbar */}
      <div style={{ position: "fixed", top: 16, left: 0, right: 0, zIndex: 10000, display: "flex", justifyContent: "center", padding: "0 20px", animation: "navSlideDown 0.8s cubic-bezier(0.16,1,0.3,1) 0.2s both" }}>
        <nav style={{ borderRadius: 50, display: "flex", alignItems: "center", justifyContent: "space-between", padding: isMobile ? "10px 18px" : "10px 12px 10px 20px", width: "100%", maxWidth: 900, background: navScrolled ? "rgba(10, 10, 10, 0.75)" : "rgba(10, 10, 10, 0.3)", backdropFilter: "blur(12px) saturate(160%)", WebkitBackdropFilter: "blur(12px) saturate(160%)", border: navScrolled ? "1px solid rgba(255,255,255,0.08)" : "1px solid rgba(255,255,255,0.03)", boxShadow: navScrolled ? "0 24px 60px rgba(0,0,0,0.4), inset 0 1px 0 rgba(255,255,255,0.05)" : "0 8px 32px rgba(0,0,0,0.2)", transition: "all 0.5s cubic-bezier(.22,1,.36,1)" }}>
          <a href="#" style={{ display: "flex", alignItems: "center", gap: 10, textDecoration: "none", flexShrink: 0 }}>
            <span style={{ fontSize: 18, fontWeight: 700, letterSpacing: "-0.02em", lineHeight: 1 }}>
              <span style={{ color: "var(--c-dark)" }}>Aakaar</span><span style={{ color: "rgba(255,255,255,0.85)", fontWeight: 500, fontSize: 16 }}>.io</span>
            </span>
          </a>
          {!isMobile ? (
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}><a href="" target="_blank" rel="noreferrer" style={socialBtnStyle} onMouseEnter={socialHoverOn} onMouseLeave={socialHoverOff}><IconDiscord /></a>
              <a href="https://www.linkedin.com/company/aakaario" target="_blank" rel="noreferrer" style={socialBtnStyle} onMouseEnter={socialHoverOn} onMouseLeave={socialHoverOff}><IconLinkedIn /></a>
              <a href="https://x.com/aakaario" target="_blank" rel="noreferrer" style={socialBtnStyle} onMouseEnter={socialHoverOn} onMouseLeave={socialHoverOff}><IconX /></a>
              <a href="https://www.instagram.com/aakaar.io/" target="_blank" rel="noreferrer" style={socialBtnStyle} onMouseEnter={socialHoverOn} onMouseLeave={socialHoverOff}><IconInstagram /></a>
              <div style={{ width: 1, height: 24, background: "rgba(255,255,255,0.15)", margin: "0 6px" }} />
              <RippleBtn className="cta-btn" style={{ fontSize: 13, padding: "10px 24px", borderRadius: 999 }} onClick={() => setModalOpen(true)}>Start Building</RippleBtn>
            </div>
          ) : (
            <button onClick={() => setMenuOpen((o) => !o)} style={{ padding: 8, background: "rgba(255,255,255,0.05)", border: "none", borderRadius: 999, display: "flex", alignItems: "center", justifyContent: "center", transition: "background 0.3s" }}>
              {menuOpen ? <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.9)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg> : <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.9)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="3" y1="6" x2="21" y2="6" /><line x1="3" y1="12" x2="21" y2="12" /><line x1="3" y1="18" x2="21" y2="18" /></svg>}
            </button>
          )}
        </nav>

        {isMobile && menuOpen && (
          <div style={{ position: "absolute", top: "calc(100% + 12px)", left: 16, right: 16, background: "rgba(17,24,39,0.97)", backdropFilter: "blur(24px)", WebkitBackdropFilter: "blur(24px)", borderRadius: 24, border: "1px solid rgba(107,114,128,0.3)", padding: "10px", boxShadow: "0 24px 70px rgba(0,0,0,0.7)", animation: "mobileMenuIn 0.35s cubic-bezier(0.34,1.56,0.64,1) both" }}>
            <div className="mobile-menu-item" style={{ padding: "10px 10px 6px" }}>
              <RippleBtn className="cta-btn" style={{ width: "100%", fontSize: 15, padding: "16px 0", borderRadius: 14, fontWeight: 700 }} onClick={() => setModalOpen(true)}>Start Building</RippleBtn>
              <div style={{ display: "flex", justifyContent: "center", gap: 16, marginTop: 16, paddingBottom: 6 }}>
                <a href="" target="_blank" rel="noreferrer" style={{ ...socialBtnStyle, width: 44, height: 44 }} onMouseEnter={socialHoverOn} onMouseLeave={socialHoverOff}><IconDiscord /></a>
                <a href="https://www.linkedin.com/company/aakaario" target="_blank" rel="noreferrer" style={{ ...socialBtnStyle, width: 44, height: 44 }} onMouseEnter={socialHoverOn} onMouseLeave={socialHoverOff}><IconLinkedIn /></a>
                <a href="https://x.com/aakaario" target="_blank" rel="noreferrer" style={{ ...socialBtnStyle, width: 44, height: 44 }} onMouseEnter={socialHoverOn} onMouseLeave={socialHoverOff}><IconX /></a>
                <a href="https://www.instagram.com/aakaar.io/" target="_blank" rel="noreferrer" style={{ ...socialBtnStyle, width: 44, height: 44 }} onMouseEnter={socialHoverOn} onMouseLeave={socialHoverOff}><IconInstagram /></a>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Scroll wrapper */}
      <div ref={wrapRef} style={{ position: "fixed", top: 0, left: 0, right: 0, willChange: "transform" }}>
        <div style={{ minHeight: "100vh", overflowX: "hidden", background: "#09090b", color: "#fff" }}>

          {/* 1. HERO SECTION (DARK) WITH X-RAY AND 3D TILT */}
          <section
            ref={heroRef}
            onMouseMove={handleHeroMouseMove}
            onMouseLeave={handleHeroMouseLeave}
            style={{ position: "relative", minHeight: "100vh", display: "flex", flexDirection: "column", overflow: "hidden" }}
          >
            <div ref={heroImgRef} style={{ position: "absolute", inset: "-10%", backgroundImage: "url(" + HERO_IMG + ")", backgroundSize: "cover", backgroundPosition: "center", willChange: "transform" }} />
            <div style={{ position: "absolute", inset: 0, background: "linear-gradient(180deg,rgba(9,9,11,0.86) 0%,rgba(9,9,11,0.45) 44%,rgba(9,9,11,0.7) 70%,#09090b 100%)" }} />

            {/* The Hidden X-Ray Blueprint Grid */}
            <div ref={xrayGridRef} style={{
              position: "absolute",
              inset: 0,
              backgroundImage: `
                linear-gradient(rgba(var(--c-main-rgb),0.15) 1px, transparent 1px), 
                linear-gradient(90deg, rgba(var(--c-main-rgb),0.15) 1px, transparent 1px)
              `,
              backgroundSize: "50px 50px",
              backgroundPosition: "center center",
              WebkitMaskImage: "radial-gradient(circle 400px at -1000px -1000px, black 0%, transparent 100%)", // Starts hidden off-screen
              transition: "opacity 0.3s",
              pointerEvents: "none",
              zIndex: 1
            }}>
              {/* Clean Background */}
              <div style={{ position: "absolute", inset: 0, background: "radial-gradient(circle at 50% -20%, rgba(var(--c-main-rgb), 0.15) 0%, transparent 60%)", pointerEvents: "none", zIndex: 1 }} />
              <div style={{ position: "absolute", top: "30%", left: "20%", color: "var(--c-main)", fontSize: 10, fontFamily: "monospace", opacity: 0.6 }}>{"<Deploying/>"}</div>
              <div style={{ position: "absolute", top: "60%", right: "25%", color: "var(--c-main)", fontSize: 10, fontFamily: "monospace", opacity: 0.6 }}>{"{ status: 'active' }"}</div>
            </div>

            {/* Clean Background Layer */}
            <div style={{ position: "absolute", inset: 0, background: "radial-gradient(circle at 50% -20%, rgba(var(--c-main-rgb), 0.12) 0%, transparent 65%)", pointerEvents: "none", zIndex: 1 }} />

            <div style={{ position: "relative", zIndex: 10, flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "flex-start", width: "100%", overflowX: "hidden", paddingTop: isMobile ? 90 : 110, paddingBottom: 60, paddingLeft: 20, paddingRight: 20 }}>
              <div className="hero-entrance" style={{ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", maxWidth: "100%", width: "100%", boxSizing: "border-box" }}>
                <Reveal delay={0}>
                  <div data-magnetic style={{ display: "inline-flex", alignItems: "center", gap: 8, borderRadius: 999, padding: isMobile ? "6px 18px" : "8px 24px", fontSize: isMobile ? 11 : 12, color: "rgba(255,255,255,0.75)", marginBottom: 8, background: "rgba(var(--c-main-rgb),0.06)", border: "1px solid rgba(var(--c-main-rgb),0.25)", backdropFilter: "blur(16px)", letterSpacing: "0.04em", fontWeight: 600 }}>
                    <span style={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "center", width: 10, height: 10 }}>
                      <span style={{ position: "absolute", width: "100%", height: "100%", borderRadius: "50%", background: "rgba(var(--c-main-rgb),0.4)", animation: "dotPing 2s ease-in-out infinite" }} />
                      <span style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--c-main)" }} />
                    </span>
                    <span style={{ color: "#fff", fontWeight: 800 }}>{activeWaitlistCount.toLocaleString()}</span> founders on the waitlist
                  </div>
                </Reveal>

                <Reveal delay={0.1}>
                  <h1 style={{ marginTop: 8, fontSize: isMobile ? "clamp(28px,7vw,36px)" : "clamp(32px,4vw,56px)", fontWeight: 700, lineHeight: 1.05, marginBottom: 8, color: "white", letterSpacing: "-0.03em" }}>
                    Your entire startup,<br />built in <span style={{ color: "var(--c-main)" }}>minutes</span>
                  </h1>
                </Reveal>

                <Reveal delay={0.2}>
                  <p style={{ color: "rgba(255,255,255,0.7)", fontSize: isMobile ? 13 : 15, marginBottom: 32, maxWidth: 520, margin: "0 auto", lineHeight: 1.6, fontWeight: 400 }}>
                    Stop paying for a dozen different tools. Aakaario builds your website, customer forms, and database all in one place.
                  </p>
                </Reveal>

                <Reveal delay={0.22} style={{ width: "100%", maxWidth: 540, marginTop: 24, marginBottom: 20, zIndex: 20 }}>
                  <div
                    style={{
                      padding: 1,
                      borderRadius: 20,
                      background: "rgba(255, 255, 255, 0.08)",
                      border: "1px solid rgba(255, 255, 255, 0.12)",
                      boxShadow: "0 10px 30px rgba(0,0,0,0.4), inset 0 1px 0 rgba(255,255,255,0.05)",
                      transition: "all 0.3s ease-out",
                      background: "rgba(10, 10, 12, 0.6)",
                      backdropFilter: "blur(20px)",
                      WebkitBackdropFilter: "blur(20px)"
                    }}>
                    <div style={{ borderRadius: 19, padding: isMobile ? "12px 16px" : "16px 20px", background: "rgba(255, 255, 255, 0.02)" }}>
                      <div style={{ color: "rgba(255,255,255,0.9)", textAlign: "left", minHeight: 24, fontSize: isMobile ? 12 : 14, fontWeight: 500, letterSpacing: "0.01em" }}>
                        {typed}<span style={{ display: "inline-block", width: 2, height: 16, background: "var(--c-main)", marginLeft: 4, verticalAlign: "middle", animation: "blink 1.1s step-end infinite" }} />
                      </div>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 10, transform: "translateZ(20px)" }}>
                        <div style={{ display: "flex", gap: 6 }}>
                          {(isMobile ? ["✦ Build"] : ["⌘ Start Fresh", "✦ Build"]).map((label) => (
                            <button key={label} style={{ fontSize: 11, color: "rgba(255,255,255,0.45)", background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)", padding: "6px 14px", borderRadius: 50, fontWeight: 600, transition: "all 0.35s", fontFamily: "inherit", letterSpacing: "0.02em", cursor: "pointer" }} onMouseEnter={(e) => { e.currentTarget.style.borderColor = "rgba(var(--c-main-rgb),0.4)"; e.currentTarget.style.color = "var(--c-main)"; }} onMouseLeave={(e) => { e.currentTarget.style.borderColor = "rgba(255,255,255,0.1)"; e.currentTarget.style.color = "rgba(255,255,255,0.45)"; }} onClick={() => setModalOpen(true)}>{label}</button>
                          ))}
                        </div>
                        <button
                          onClick={() => setModalOpen(true)}
                          style={{
                            padding: "8px 24px",
                            borderRadius: 12,
                            background: "linear-gradient(135deg, var(--c-main), var(--c-dark))",
                            color: "white",
                            border: "none",
                            fontSize: 13,
                            fontWeight: 700,
                            cursor: "pointer",
                            boxShadow: "0 10px 20px rgba(var(--c-main-rgb), 0.3)",
                            transition: "all 0.3s"
                          }}
                          onMouseEnter={(e) => { e.currentTarget.style.transform = "translateY(-2px)"; e.currentTarget.style.boxShadow = "0 14px 28px rgba(var(--c-main-rgb), 0.4)"; }}
                          onMouseLeave={(e) => { e.currentTarget.style.transform = "translateY(0)"; e.currentTarget.style.boxShadow = "0 10px 20px rgba(var(--c-main-rgb), 0.3)"; }}
                        >
                          Build Now
                        </button>
                      </div>
                    </div>
                  </div>
                </Reveal>
              </div>

              <Reveal delay={0.44} style={{ width: "100%", maxWidth: 680, zIndex: 10 }}>
                <div style={{ display: "grid", gridTemplateColumns: isMobile ? "repeat(2, 1fr)" : "repeat(4, 1fr)", gap: isMobile ? 12 : 16 }}>
                  {THEME_SETS[activeThemeIdx].map((card, i) => (
                    <div
                      className="gallery-card"
                      key={`${activeThemeIdx}-${i}`}
                      style={{
                        padding: 8,
                        borderRadius: 24,
                        background: "rgba(255, 255, 255, 0.03)",
                        backdropFilter: "blur(20px)",
                        WebkitBackdropFilter: "blur(20px)",
                        border: "1px solid rgba(255, 255, 255, 0.08)",
                        boxShadow: "0 16px 40px rgba(0,0,0,0.5), inset 0 1px 0 rgba(255,255,255,0.1)",
                        opacity: 0,
                        animation: `galleryFadeIn 0.8s cubic-bezier(0.22, 1, 0.36, 1) ${i * 0.15}s forwards`,
                        cursor: "pointer",
                        transition: "all 0.4s cubic-bezier(0.22, 1, 0.36, 1)"
                      }}
                      onClick={() => setModalOpen(true)}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.transform = "translateY(-6px)";
                        e.currentTarget.style.background = "rgba(255, 255, 255, 0.06)";
                        e.currentTarget.style.borderColor = "rgba(var(--c-main-rgb), 0.3)";
                        e.currentTarget.style.boxShadow = "0 24px 60px rgba(var(--c-main-rgb),0.15), inset 0 1px 0 rgba(255,255,255,0.2)";
                        e.currentTarget.querySelector('img').style.transform = "scale(1.08)";
                        e.currentTarget.querySelector('.overlay').style.opacity = "1";
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.transform = "translateY(0)";
                        e.currentTarget.style.background = "rgba(255, 255, 255, 0.03)";
                        e.currentTarget.style.borderColor = "rgba(255, 255, 255, 0.08)";
                        e.currentTarget.style.boxShadow = "0 16px 40px rgba(0,0,0,0.5), inset 0 1px 0 rgba(255,255,255,0.1)";
                        e.currentTarget.querySelector('img').style.transform = "scale(1)";
                        e.currentTarget.querySelector('.overlay').style.opacity = "0";
                      }}
                    >
                      <div style={{ height: isMobile ? 110 : 130, borderRadius: 16, overflow: "hidden", position: "relative", border: "1px solid rgba(0,0,0,0.4)", background: "#111" }}>
                        <img src={card.url} alt={card.label} style={{ width: "100%", height: "100%", objectFit: "cover", transition: "transform 0.6s cubic-bezier(.22,1,.36,1)" }} />

                        <div style={{ position: "absolute", bottom: 8, left: 8, background: "rgba(0,0,0,0.75)", backdropFilter: "blur(12px)", padding: "4px 10px", borderRadius: 8, border: "1px solid rgba(255,255,255,0.1)", color: "#fff", fontSize: 10, fontWeight: 700, letterSpacing: "0.02em", pointerEvents: "none", zIndex: 1, textTransform: "uppercase" }}>
                          {card.label}
                        </div>

                        {/* THE NEW HOVER OVERLAY */}
                        <div className="overlay" style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", pointerEvents: "none", background: "rgba(0,0,0,0.2)", opacity: 0, transition: "opacity 0.4s ease" }}>
                          <div className="view-btn-container" style={{ display: "flex", alignItems: "center", pointerEvents: "auto" }}>
                            {/* White Icon Circle */}
                            <div style={{ width: 36, height: 36, borderRadius: "50%", background: "#fff", display: "flex", alignItems: "center", justifyContent: "center", position: "relative", zIndex: 2, boxShadow: "0 8px 20px rgba(0,0,0,0.3)" }}>
                              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--c-main)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                <path d="m15 5 4 4" />
                                <path d="M13 7 8.7 2.7a2.41 2.41 0 0 0-3.4 0L2.7 5.3a2.41 2.41 0 0 0 0 3.4L7 13" />
                                <path d="m8 6 2-2" />
                                <path d="m2 22 5.5-5.5" />
                                <path d="m11.1 7.1 5.3 5.3" />
                              </svg>
                            </div>
                            {/* Blue 'View' Pill -> Changed to Theme Orange */}
                            <div style={{ background: "linear-gradient(90deg, var(--c-main), var(--c-dark))", color: "#fff", fontSize: 13, fontWeight: 700, padding: "8px 16px 8px 20px", borderRadius: 999, transform: "translateX(-16px)", position: "relative", zIndex: 1, boxShadow: "0 8px 20px rgba(var(--c-main-rgb),0.4)", letterSpacing: "0.02em" }}>
                              Preview
                            </div>
                          </div>
                        </div>

                      </div>
                    </div>
                  ))}
                </div>
              </Reveal>
            </div>
          </section>

          <div style={{ background: "#09090b" }}>
            <Marquee items={marqueeItems} />
            <Marquee items={marqueeItems2} reverse={true} />
          </div>

          {/* 2. HOW IT WORKS (DARK) */}
          <section style={{ background: "#09090b", padding: isMobile ? "80px 16px 60px" : "140px 20px 100px", position: "relative", overflow: "hidden" }}>
            <div style={{ position: "absolute", top: "20%", left: "-10%", width: 600, height: 600, borderRadius: "50%", background: "radial-gradient(circle,rgba(var(--c-main-rgb),0.03) 0%,transparent 65%)", pointerEvents: "none" }} />
            <NoiseOverlay opacity={0.02} />
            <div style={{ maxWidth: 1060, margin: "0 auto", position: "relative", zIndex: 2 }}>
              <Reveal style={{ textAlign: "center", marginBottom: isMobile ? 32 : 48 }}>
                <p style={{ color: "var(--c-main)", fontSize: 12, fontWeight: 700, letterSpacing: "0.15em", textTransform: "uppercase", marginBottom: 16 }}>Everything Under One Roof</p>
                <h2 style={{ fontSize: isMobile ? "clamp(36px,8vw,48px)" : "clamp(46px,5vw,64px)", fontWeight: 700, color: "#fff", letterSpacing: "-0.03em" }}>Stop duct-taping your tools</h2>
              </Reveal>

              <Reveal delay={0.1} style={{ display: "flex", justifyContent: "center", marginBottom: isMobile ? 40 : 64 }}>
                <div style={{ display: "inline-flex", background: "rgba(20,20,20,0.6)", border: "1px solid rgba(255,255,255,0.05)", borderRadius: 16, padding: 8, gap: 4, boxShadow: "0 12px 32px rgba(0,0,0,0.4)" }}>
                  {features.map((f, i) => (
                    <button key={i} onClick={() => setActiveFeature(i)} style={{ padding: isMobile ? "10px 20px" : "12px 36px", borderRadius: 10, fontSize: 14, fontWeight: 600, color: activeFeature === i ? "#000" : "rgba(255,255,255,0.5)", background: activeFeature === i ? "var(--c-main)" : "transparent", border: "none", transition: "all 0.4s cubic-bezier(0.22, 1, 0.36, 1)", letterSpacing: "0.01em", cursor: "pointer" }}>
                      {f.tabLabel}
                    </button>
                  ))}
                </div>
              </Reveal>

              <div style={{ display: "grid", gridTemplateColumns: isMobile || isTablet ? "1fr" : "1fr 1.2fr", gap: isMobile ? 40 : 80, alignItems: "center" }}>
                <Reveal delay={0.08} from="left">
                  <div style={{ display: "inline-flex", alignItems: "center", gap: 8, color: "var(--c-main)", fontSize: 12, fontWeight: 700, marginBottom: 20, letterSpacing: "0.1em", textTransform: "uppercase" }}>
                    <span>✦</span>
                    <span>{features[activeFeature].tag}</span>
                  </div>
                  <h3 style={{ fontSize: isMobile ? "clamp(36px,8vw,46px)" : "clamp(44px,4vw,54px)", fontWeight: 700, color: "#fff", marginBottom: 20, letterSpacing: "-0.03em", lineHeight: 1.1 }}>
                    {features[activeFeature].title}{" your business"}
                  </h3>
                  <p style={{ color: "rgba(255,255,255,0.6)", fontSize: 15, lineHeight: 1.7, marginBottom: 40, fontWeight: 400, maxWidth: 440 }}>
                    {features[activeFeature].desc}
                  </p>
                  <RippleBtn className="cta-btn" style={{ padding: "16px 36px", borderRadius: 12, fontSize: 14 }} onClick={() => setModalOpen(true)}>Try It For Free →</RippleBtn>
                </Reveal>

                <Reveal delay={0.2} from="right">
                  <div className="float-anim">
                    {features[activeFeature].preview}
                  </div>
                </Reveal>
              </div>
            </div>
          </section>

          {/* ── T1. DOWNWARD HORIZON SVG (DARK INTO LIGHT) ────────────────────────── */}
          <SectionDivider type="valley" glow={true} />

          {/* 3. CAPABILITIES (LIGHT) */}
          <section style={{ background: "#fafafa", padding: isMobile ? "60px 16px 80px" : "100px 20px 140px", position: "relative", overflow: "hidden" }}>
            <div style={{ maxWidth: 1060, margin: "0 auto", position: "relative", zIndex: 2 }}>
              <Reveal style={{ textAlign: "center", marginBottom: isMobile ? 40 : 56 }}>
                <p style={{ color: "var(--c-main)", fontSize: 12, fontWeight: 700, letterSpacing: "0.2em", textTransform: "uppercase", marginBottom: 20 }}>Everything You Need</p>
                <SplitReveal text="One platform. Zero headaches." highlight={["headaches", "headaches."]} style={{ fontSize: isMobile ? "clamp(34px,8vw,48px)" : "clamp(46px,5.5vw,76px)", fontWeight: 800, color: "#000", letterSpacing: "-0.04em", justifyContent: "center", marginBottom: 20, lineHeight: 1.1 }} delay={0.07} />
                <p style={{ color: "rgba(0,0,0,0.6)", maxWidth: 500, margin: "0 auto", fontSize: 16, lineHeight: 1.7, fontWeight: 400 }}>
                  We built Aakaario so you don't have to hire expensive developers or pay for multiple monthly subscriptions.
                </p>
              </Reveal>

              <div style={{ display: "grid", gridTemplateColumns: capCols, gap: isMobile ? 16 : 20 }}>
                {capabilities.map((cap, i) => (
                  <Reveal key={i} delay={0.06 * i} from={isMobile ? "bottom" : "bottom"}>
                    <SpotlightCard theme="light" style={{ padding: isMobile ? "32px 24px" : "40px 32px", height: "100%" }}>
                      <div className="cap-icon-wrapper" style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 54, height: 54, borderRadius: 14, background: "rgba(var(--c-main-rgb),0.08)", border: "1px solid rgba(var(--c-main-rgb),0.15)", marginBottom: 24 }}>
                        {cap.icon}
                      </div>
                      <h3 style={{ fontSize: 19, fontWeight: 700, color: "#000", marginBottom: 14, letterSpacing: "-0.01em" }}>{cap.title}</h3>
                      <p style={{ color: "rgba(0,0,0,0.6)", fontSize: 14, lineHeight: 1.7, fontWeight: 400 }}>{cap.desc}</p>
                    </SpotlightCard>
                  </Reveal>
                ))}
              </div>
            </div>
          </section>

          {/* ── T2. UPWARD HORIZON SVG (LIGHT INTO DARK) ───────────────────────────── */}
          <SectionDivider type="hill" glow={true} />

          {/* 4. SCALE (DARK) */}
          <section style={{ background: "#09090b", padding: isMobile ? "80px 16px 80px" : "140px 20px 140px", position: "relative", overflow: "hidden" }}>
            <div style={{ position: "absolute", inset: 0, background: "radial-gradient(ellipse 46% 50% at 78% 46%,rgba(var(--c-main-rgb),0.055) 0%,transparent 60%)", pointerEvents: "none" }} />
            <NoiseOverlay opacity={0.02} />
            <div style={{ maxWidth: 1060, margin: "0 auto", position: "relative", zIndex: 2 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", marginBottom: isMobile ? 40 : 56, flexWrap: "wrap", gap: 24 }}>
                <Reveal from="left">
                  <p style={{ color: "var(--c-main)", fontSize: 12, fontWeight: 700, letterSpacing: "0.2em", textTransform: "uppercase", marginBottom: 20 }}>Built-In Growth Tools</p>
                  <SplitReveal text="Grow without limits" style={{ fontSize: isMobile ? "clamp(28px,6vw,42px)" : "clamp(36px,4.5vw,60px)", fontWeight: 700, color: "#fff", letterSpacing: "-0.03em", lineHeight: 1.1 }} delay={0.09} />
                </Reveal>
                <Reveal delay={0.2} from="right">
                  <RippleBtn className="cta-btn" style={{ padding: "16px 36px", borderRadius: 50, fontSize: 13 }} onClick={() => setModalOpen(true)}>Start For Free →</RippleBtn>
                </Reveal>
              </div>

              <Reveal delay={0.1} style={{ display: "grid", gridTemplateColumns: statCols, gap: 16, marginBottom: 32 }}>
                {stats.map((s, i) => (
                  <SpotlightCard key={i} theme="dark" style={{ textAlign: "center", padding: isMobile ? "24px 16px" : "36px 20px", animationDelay: (i * 0.5) + "s" }}>
                    <div style={{ fontSize: isMobile ? 42 : 56, fontWeight: 800, marginBottom: 10, background: "linear-gradient(135deg,var(--c-dark),var(--c-main))", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text", lineHeight: 1, letterSpacing: "-0.02em" }}>
                      <Counter target={s.value} suffix={s.suffix} format={s.value > 100} />
                    </div>
                    <div style={{ color: "rgba(255,255,255,0.5)", fontSize: 12, fontWeight: 600, letterSpacing: "0.02em", textTransform: "uppercase" }}>{s.label}</div>
                  </SpotlightCard>
                ))}
              </Reveal>

              <div style={{ display: "grid", gridTemplateColumns: scaleCols, gap: 20 }}>
                <Reveal delay={0.12} from={isMobile ? "bottom" : "left"}>
                  <SpotlightCard theme="dark" style={{ padding: isMobile ? 24 : 40, height: '100%' }}>
                    <div style={{ display: "flex", gap: isMobile ? 20 : 40, marginBottom: 32, flexWrap: "wrap" }}>
                      {[
                        { label: "Visitors", target: 85458 },
                        { label: "Page Views", target: 258256 },
                        { label: "Bounce", target: 26, suffix: "%" }
                      ].map((stat) => (
                        <div key={stat.label}>
                          <div style={{ fontSize: 11, color: "rgba(255,255,255,0.4)", marginBottom: 8, letterSpacing: "0.05em", textTransform: "uppercase", fontWeight: 700 }}>{stat.label}</div>
                          <div style={{ fontSize: isMobile ? 24 : 32, fontWeight: 800, color: "#fff", lineHeight: 1, letterSpacing: "-0.02em" }}>
                            <Counter target={stat.target} suffix={stat.suffix || ""} format={stat.target > 100} />
                          </div>
                        </div>
                      ))}
                    </div>
                    <AnimatedBars />
                    <p style={{ color: "rgba(255,255,255,0.5)", fontSize: 13, marginTop: 24, fontWeight: 500, lineHeight: 1.6 }}>Track real-time visitors and performance for every live website.</p>
                  </SpotlightCard>
                </Reveal>

                <Reveal delay={0.26} from={isMobile ? "bottom" : "right"}>
                  <SpotlightCard theme="dark" style={{ padding: isMobile ? 24 : 40, height: '100%' }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 36 }}>
                      <div style={{ width: 22, height: 22, background: "var(--c-main)", borderRadius: 6, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, color: "white", fontWeight: 800 }}>G</div>
                      <span style={{ color: "#fff", fontSize: 14, fontWeight: 600 }}>Google Lighthouse</span>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: isMobile ? 12 : 24 }}>
                      <AnimatedCircle score={99} label="SEO" color="var(--c-main)" delay={0.2} />
                      <AnimatedCircle score={100} label="Performance" color="var(--c-dark)" delay={0.4} />
                      <AnimatedCircle score={98} label="Accessibility" color="var(--c-light)" delay={0.6} />
                    </div>
                    <p style={{ color: "rgba(255,255,255,0.5)", fontSize: 13, marginTop: 32, fontWeight: 500, lineHeight: 1.6 }}>SEO optimization that boosts your site's traffic and reach.</p>
                  </SpotlightCard>
                </Reveal>
              </div>

              {/* INTERACTIVE AI CANVAS SECTION */}
              <Reveal delay={0.1}>
                <div style={{ textAlign: "center", marginTop: 100, marginBottom: -10 }}>
                  <p style={{ color: "var(--c-main)", fontSize: 12, fontWeight: 700, letterSpacing: "0.2em", textTransform: "uppercase", marginBottom: 20 }}>AI Code & UI Generation</p>
                  <SplitReveal text="Prompt it. See it built." highlight={["built", "built."]} style={{ fontSize: w < 640 ? "clamp(28px,6vw,42px)" : "clamp(36px,4.5vw,60px)", fontWeight: 700, color: "#fff", letterSpacing: "-0.03em", lineHeight: 1.1, justifyContent: "center" }} delay={0.05} />
                  <p style={{ color: "rgba(255,255,255,0.35)", fontSize: 14, marginTop: 20, maxWidth: 600, margin: "20px auto 0", lineHeight: 1.6 }}>Describe the component you need in plain english and our AI engine instantly generates production-ready UI that perfectly matches your brand.</p>
                </div>
                <AICanvasSimulator onOpenModal={() => setModalOpen(true)} />
              </Reveal>

            </div>
          </section>

          {/* ── T3. DOWNWARD HORIZON SVG (DARK INTO LIGHT) ────────────────────────── */}
          <SectionDivider type="valley" glow={false} />

          {/* 5. BRAND (LIGHT) - INTERACTIVE GENERATOR */}
          <section style={{ background: "#fafafa", padding: isMobile ? "80px 16px 80px" : "140px 20px 140px", position: "relative", overflow: "hidden" }}>
            <div style={{ maxWidth: 1060, margin: "0 auto", position: "relative", zIndex: 2 }}>
              <Reveal style={{ textAlign: "center", marginBottom: isMobile ? 40 : 56 }}>
                <p style={{ color: currentBrand.primary, fontSize: 12, fontWeight: 700, letterSpacing: "0.2em", textTransform: "uppercase", marginBottom: 20, transition: "color 0.4s" }}>Look Professional</p>
                <SplitReveal text="Bring your brand to life" highlight={["life"]} style={{ fontSize: isMobile ? "clamp(32px,8vw,48px)" : "clamp(42px,5.5vw,72px)", fontWeight: 700, color: "#000", letterSpacing: "-0.03em", justifyContent: "center" }} delay={0.07} />
              </Reveal>
              <div style={{ display: "grid", gridTemplateColumns: brandCols, gap: 20, width: "100%", overflowX: "hidden" }}>

                <Reveal delay={0.1} from={isMobile ? "bottom" : "left"}>
                  <SpotlightCard theme="light" style={{ padding: isMobile ? 24 : 40, width: "100%", boxSizing: "border-box" }}>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 10, marginBottom: 32 }}>
                      {currentBrand.colors.map((bg, i) => (
                        <div key={i} style={{
                          height: 64, borderRadius: 14, background: bg, border: bg === "#ffffff" ? "1px solid #eee" : "none",
                          transform: isGeneratingBrand ? "scale(0.85)" : "scale(1)",
                          opacity: isGeneratingBrand ? 0.3 : 1,
                          transition: `all 0.4s cubic-bezier(.22,1,.36,1) ${isGeneratingBrand ? 0 : i * 0.08}s`, cursor: "pointer"
                        }}
                          onMouseEnter={(e) => { e.currentTarget.style.transform = "scale(1.1)"; e.currentTarget.style.boxShadow = "0 12px 32px " + bg + "44"; }}
                          onMouseLeave={(e) => { e.currentTarget.style.transform = isGeneratingBrand ? "scale(0.85)" : "scale(1)"; e.currentTarget.style.boxShadow = ""; }} />
                      ))}
                    </div>
                    <button onClick={handleGenerateBrand} style={{
                      width: "100%", display: "flex", alignItems: "center", justifyContent: "center", gap: 10,
                      background: currentBrand.bgLight, border: `1px solid ${currentBrand.primary}40`, borderRadius: 50,
                      padding: "16px 0", fontSize: 13, color: currentBrand.primary, fontWeight: 700, letterSpacing: "0.02em",
                      transition: "all 0.4s cubic-bezier(.22,1,.36,1)", cursor: isGeneratingBrand ? "default" : "pointer",
                      transform: isGeneratingBrand ? "scale(0.98)" : "scale(1)"
                    }}
                      onMouseEnter={(e) => { if (!isGeneratingBrand) { e.currentTarget.style.background = currentBrand.primary; e.currentTarget.style.color = "#fff"; e.currentTarget.style.transform = "translateY(-3px)"; e.currentTarget.style.boxShadow = `0 16px 48px ${currentBrand.primary}50`; } }}
                      onMouseLeave={(e) => { if (!isGeneratingBrand) { e.currentTarget.style.background = currentBrand.bgLight; e.currentTarget.style.color = currentBrand.primary; e.currentTarget.style.transform = "scale(1)"; e.currentTarget.style.boxShadow = ""; } }}>
                      {isGeneratingBrand ? (
                        <>
                          <div style={{ width: 14, height: 14, borderRadius: "50%", border: `2px solid ${currentBrand.primary}40`, borderTopColor: currentBrand.primary, animation: "rotate360 1s linear infinite" }} />
                          Generating {currentBrand.text}...
                        </>
                      ) : (
                        <>✦ Generate Brand Palette</>
                      )}
                    </button>
                    <p style={{ color: "rgba(0,0,0,0.6)", fontSize: 13, marginTop: 24, fontWeight: 500, lineHeight: 1.6 }}>
                      <span style={{ color: "#111", fontWeight: 700 }}>Don't have brand colors?</span> We will create a professional color palette for you.
                    </p>

                    <div style={{ marginTop: 24, paddingTop: 20, borderTop: "1px solid rgba(0,0,0,0.05)", display: "flex", flexWrap: "wrap", gap: 10, justifyContent: "center" }}>
                      {BRAND_THEMES.map((theme, i) => (
                        <div 
                          key={i} 
                          onClick={() => setBrandIdx(i)}
                          style={{
                            width: 24, height: 24, borderRadius: "50%", background: theme.primary, 
                            cursor: "pointer", transition: "all 0.2s cubic-bezier(0.22, 1, 0.36, 1)",
                            transform: brandIdx === i ? "scale(1.25)" : "scale(1)",
                            boxShadow: brandIdx === i ? `0 0 0 2px #fff, 0 0 0 4px ${theme.primary}` : "none",
                            opacity: (brandIdx === i || !isGeneratingBrand) ? 1 : 0.4
                          }}
                          onMouseEnter={(e) => { if(brandIdx !== i) e.currentTarget.style.transform = "scale(1.15)"; }}
                          onMouseLeave={(e) => { if(brandIdx !== i) e.currentTarget.style.transform = "scale(1)"; }}
                        />
                      ))}
                    </div>

                  </SpotlightCard>
                </Reveal>

                <Reveal delay={0.24} from={isMobile ? "bottom" : "right"}>
                  <SpotlightCard theme="light" style={{ padding: isMobile ? 24 : 40, width: "100%", boxSizing: "border-box", overflow: "hidden" }}>
                    <LogoSimulator activeColor={currentBrand.primary} />
                  </SpotlightCard>
                </Reveal>

              </div>
            </div>
          </section>

          {/* ── T4. UPWARD HORIZON SVG (LIGHT INTO DARK) ───────────────────────────── */}
          <SectionDivider type="hill" glow={false} />

          {/* 6. FAQ (DARK) */}
          <section style={{ background: "#09090b", padding: isMobile ? "80px 16px 100px" : "140px 20px 160px", position: "relative", overflow: "hidden", marginBottom: 0 }}>
            <div style={{ position: "absolute", inset: 0, background: "radial-gradient(ellipse 60% 50% at 50% 0%, rgba(var(--c-main-rgb),0.04) 0%, transparent 60%)", pointerEvents: "none" }} />
            <NoiseOverlay opacity={0.02} />
            <div style={{ maxWidth: 760, margin: "0 auto", position: "relative", zIndex: 2 }}>
              <Reveal style={{ textAlign: "center", marginBottom: isMobile ? 40 : 64 }}>
                <p style={{ color: "var(--c-main)", fontSize: 12, fontWeight: 700, letterSpacing: "0.2em", textTransform: "uppercase", marginBottom: 20 }}>Got Questions?</p>
                <SplitReveal text="Frequently Asked Questions" highlight={["Questions"]} style={{ fontSize: isMobile ? "clamp(34px,9vw,54px)" : "clamp(44px,5.5vw,76px)", fontWeight: 700, color: "#fff", letterSpacing: "-0.04em", justifyContent: "center", lineHeight: 1 }} delay={0.06} />
                <p style={{ color: "rgba(255,255,255,0.5)", fontSize: 15, marginTop: 24, lineHeight: 1.8, fontWeight: 500 }}>We tried to answer them all. But if we missed yours — we're just an email away.</p>
              </Reveal>

              {[
                { q: "What exactly is Aakaar?", a: "Aakaario is an all-in-one platform for small businesses and founders. We help you build your website, collect customer info, and host your business online without needing to hire a developer or buy multiple software subscriptions." },
                { q: "Do I need to know how to code?", a: "Not at all. If you can type a sentence describing your business, you can use our platform. We handle all the technical setup for you behind the scenes." },
                { q: "How is this different from other website builders?", a: "Other builders only give you a 'front page'. If you want forms, databases, or analytics, you have to pay extra or install plugins. Aakaario gives you everything in one simple package." },
                { q: "Can I use my own domain name (like www.mybusiness.com)?", a: "Yes! You can easily connect your own custom domain, and we will automatically secure it for you so your customers know your site is safe." },
                { q: "What if I decide to leave the platform?", a: "We never hold your business hostage. You can export your entire website and all your customer data at any time." },
              ].map((item, i) => (
                <FAQItem
                  key={i}
                  q={item.q}
                  a={item.a}
                  index={i}
                  isOpen={openFaqIndex === i}
                  onToggle={() => setOpenFaqIndex(openFaqIndex === i ? null : i)}
                />
              ))}

              <Reveal delay={0.3} style={{ textAlign: "center", marginTop: 64 }}>
                <p style={{ color: "rgba(255,255,255,0.5)", fontSize: 14, fontWeight: 500, marginBottom: 24 }}>Still not answered? We read every email.</p>
                <button onClick={(e) => { e.currentTarget.innerHTML = "support@aakaario.com"; }} style={{ display: "inline-flex", alignItems: "center", gap: 10, background: "rgba(var(--c-main-rgb),0.06)", border: "1px solid rgba(var(--c-main-rgb),0.25)", borderRadius: 50, padding: "14px 32px", fontSize: 14, color: "var(--c-dark)", fontWeight: 700, letterSpacing: "0.02em", transition: "all 0.4s cubic-bezier(.22,1,.36,1)", cursor: "pointer" }} onMouseEnter={(e) => { e.currentTarget.style.background = "var(--c-main)"; e.currentTarget.style.color = "#fff"; e.currentTarget.style.borderColor = "var(--c-main)"; e.currentTarget.style.transform = "translateY(-3px)"; e.currentTarget.style.boxShadow = "0 16px 48px rgba(var(--c-main-rgb),0.28)"; }} onMouseLeave={(e) => { e.currentTarget.style.background = "rgba(var(--c-main-rgb),0.06)"; e.currentTarget.style.color = "var(--c-dark)"; e.currentTarget.style.borderColor = "rgba(var(--c-main-rgb),0.25)"; e.currentTarget.style.transform = ""; e.currentTarget.style.boxShadow = ""; }}>
                  ✉ Contact us
                </button>
              </Reveal>
            </div>
          </section>

          {/* 7. CTA FOOTER */}
          <section style={{ position: "relative", minHeight: "86vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", overflow: "hidden", padding: isMobile ? "80px 16px" : "100px 20px", background: "#09090b", marginTop: -1 }}>
            <div style={{ position: "absolute", inset: 0, backgroundImage: "url(" + BOTTOM_IMG + ")", backgroundSize: "cover", backgroundPosition: "center 60%" }} />
            <div style={{ position: "absolute", inset: 0, background: "linear-gradient(180deg,rgba(9,9,11,1) 0%,rgba(9,9,11,0.45) 35%,rgba(9,9,11,0.85) 100%)" }} />
            <div style={{ position: "absolute", inset: 0, background: "radial-gradient(ellipse 56% 46% at 50% 55%,rgba(var(--c-main-rgb),0.16) 0%,transparent 68%)" }} />
            <NoiseOverlay opacity={0.016} />
            <div style={{ position: "relative", zIndex: 10, maxWidth: 640, margin: "0 auto", textAlign: "center" }}>
              <Reveal>
                <div style={{ display: "inline-flex", alignItems: "center", gap: 10, background: "rgba(var(--c-main-rgb),0.08)", border: "1px solid rgba(var(--c-main-rgb),0.25)", borderRadius: 999, padding: "8px 24px", fontSize: 11, color: "var(--c-main)", marginBottom: 40, fontWeight: 700, letterSpacing: "0.15em", textTransform: "uppercase" }}>
                  <span style={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "center", width: 10, height: 10 }}>
                    <span style={{ position: "absolute", width: "100%", height: "100%", borderRadius: "50%", background: "rgba(var(--c-main-rgb),0.4)", animation: "dotPing 2s ease-in-out infinite" }} />
                    <span style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--c-main)" }} />
                  </span>
                  <span style={{ color: "#fff", fontWeight: 800 }}>{activeWaitlistCount.toLocaleString()}</span> founders on the waitlist
                </div>
              </Reveal>
              <Reveal delay={0.14}>
                <h2 style={{ fontSize: isMobile ? "clamp(46px,11vw,72px)" : "clamp(54px,8.5vw,104px)", fontWeight: 700, marginBottom: 28, color: "white", letterSpacing: "-0.04em", lineHeight: 0.95 }}>
                  <span className="orange-text" style={{ fontWeight: 800 }}>Start building</span><br />for free today
                </h2>
              </Reveal>
              <Reveal delay={0.28}>
                <p style={{ color: "rgba(255,255,255,0.5)", fontSize: isMobile ? 14 : 16, marginBottom: 56, maxWidth: 440, margin: "0 auto 56px", lineHeight: 1.8, fontWeight: 500 }}>
                  Join thousands building their dream websites with Aakaar.io — no code, no DevOps, no limits.
                </p>
              </Reveal>
              <Reveal delay={0.4}>
                <div style={{ display: "flex", justifyContent: "center", gap: 16, flexWrap: "wrap" }}>
                  <RippleBtn className="cta-btn" style={{ padding: isMobile ? "16px 32px" : "18px 44px", borderRadius: 50, fontSize: 13, boxShadow: "0 14px 48px rgba(var(--c-main-rgb),0.4)", cursor: "pointer" }} onClick={() => setModalOpen(true)}>
                    Get Early Access →
                  </RippleBtn>
                  <button className="outline-btn" style={{ padding: isMobile ? "16px 32px" : "18px 44px", borderRadius: 50, fontSize: 13, cursor: "pointer" }} onClick={() => setModalOpen(true)}>
                    View Templates
                  </button>
                </div>
              </Reveal>
            </div>
          </section>

          <button onClick={() => { targetY.current = 0; }} style={{ position: "fixed", bottom: 32, right: 32, zIndex: 10001, width: 48, height: 48, borderRadius: "50%", background: "linear-gradient(135deg,var(--c-main),#FF4500)", border: "none", color: "white", fontSize: 18, display: "flex", alignItems: "center", justifyContent: "center", opacity: showTop ? 1 : 0, pointerEvents: showTop ? "auto" : "none", transition: "opacity 0.6s cubic-bezier(.22,1,.36,1),transform 0.6s cubic-bezier(.22,1,.36,1)", transform: showTop ? "scale(1)" : "scale(0.5)", boxShadow: "0 8px 32px rgba(var(--c-main-rgb),0.5)", cursor: "pointer" }}>↑</button>

        </div>
      </div>
      
      {/* Made with Aakaar Button */}
      <a href="#" onClick={(e) => { e.preventDefault(); setModalOpen(true); }} style={{ position: "fixed", bottom: 30, left: 20, zIndex: 99999, display: "flex", alignItems: "center", gap: 6, background: "#fff", color: "#111", padding: "10px 16px", borderRadius: 999, border: "1px solid rgba(0,0,0,0.1)", boxShadow: "0 8px 32px rgba(0,0,0,0.15)", textDecoration: "none", fontSize: 13, fontWeight: 500, fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif", letterSpacing: "-0.01em", transition: "transform 0.2s cubic-bezier(0.2, 0.8, 0.2, 1), box-shadow 0.2s", cursor: "pointer" }} onMouseEnter={(e) => { e.currentTarget.style.transform = "translateY(-2px)"; e.currentTarget.style.boxShadow = "0 12px 40px rgba(0,0,0,0.2)"; }} onMouseLeave={(e) => { e.currentTarget.style.transform = "translateY(0)"; e.currentTarget.style.boxShadow = "0 8px 32px rgba(0,0,0,0.15)"; }}>
        Made with <span style={{ fontWeight: 700, color: "var(--c-main)" }}>Aakaar</span>
      </a>

    </div>
  );
}